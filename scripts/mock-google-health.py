#!/usr/bin/env python3
"""Isolated synthetic Google Health API gateway for local demos and conformance tests.

This server is deliberately not a Google API emulator of record. It implements the
small, documented response surface needed by this repository's smoke tests with
self-contained fictional data. It never contacts Google and never accepts real
credentials. Runtime writes are stored only in memory and are intended solely to
prove request/response wiring; the MCP write safety gates remain upstream of it.
"""

import json
import os
import re
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

ROOT = Path(__file__).resolve().parent.parent
FIXTURE_PATH = Path(os.environ.get("GOOGLE_HEALTH_MOCK_FIXTURES", ROOT / "demo" / "synthetic-fixtures.json"))
if not FIXTURE_PATH.exists() and Path("/demo/synthetic-fixtures.json").exists():
    FIXTURE_PATH = Path("/demo/synthetic-fixtures.json")
FIXTURES = json.loads(FIXTURE_PATH.read_text())


def kebab_to_camel(value: str) -> str:
    parts = value.split("-")
    return parts[0] + "".join(part.capitalize() for part in parts[1:])


def error_payload(status: int, code: str, message: str) -> dict:
    return {"error": {"code": status, "status": code, "message": message, "synthetic": True}}


class MockState:
    def __init__(self):
        self.lock = threading.Lock()
        self.token_counter = 0
        self.token_requests = 0
        self.api_requests = []
        self.fail_next = []
        self.created = []

    def issue_token(self) -> dict:
        with self.lock:
            self.token_counter += 1
            self.token_requests += 1
            body = dict(FIXTURES["token"])
            body["access_token"] = f"synthetic-access-token-{self.token_counter}"
            return body

    def next_failure(self, path: str):
        with self.lock:
            for index, rule in enumerate(self.fail_next):
                if rule["path"] in path:
                    return self.fail_next.pop(index)
        return None

    def record_api(self, method: str, path: str, body=None):
        with self.lock:
            entry = {"method": method, "path": path, "at": time.time()}
            if body is not None:
                entry["body"] = body
            self.api_requests.append(entry)


STATE = MockState()


class Handler(BaseHTTPRequestHandler):
    server_version = "SyntheticGoogleHealthMock/0.2"

    def log_message(self, fmt, *args):  # keep CI logs deterministic and credential-free
        return

    def send_json(self, body: dict, status: int = 200, headers=None):
        raw = json.dumps(body, separators=(",", ":")).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        for key, value in (headers or {}).items():
            self.send_header(key, value)
        self.end_headers()
        self.wfile.write(raw)

    def send_text(self, body: str, status: int = 200, content_type="text/plain"):
        raw = body.encode()
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def read_json(self) -> dict:
        # POST/PATCH bodies are recorded once for diagnostics and then reused by
        # route handlers. Re-reading the finite HTTP stream would otherwise
        # deadlock the mock on write endpoints.
        cached = getattr(self, "_cached_json_body", None)
        if cached is not None:
            return dict(cached)
        length = int(self.headers.get("content-length", "0") or 0)
        if length == 0:
            return {}
        try:
            body = json.loads(self.rfile.read(length).decode())
        except json.JSONDecodeError:
            body = {}
        self._cached_json_body = body
        return dict(body)

    def authenticated(self, parsed) -> bool:
        if not (parsed.path.startswith("/v4/") or parsed.path.startswith("/v4beta/")):
            return True
        token = self.headers.get("authorization", "")
        if token.startswith("Bearer synthetic-access-token-"):
            return True
        self.send_json(error_payload(401, "UNAUTHENTICATED", "synthetic bearer token is missing, invalid, or expired"), 401)
        return False

    def maybe_inject_failure(self, method: str, parsed) -> bool:
        rule = STATE.next_failure(parsed.path)
        if not rule:
            return False
        status = int(rule.get("status", 500))
        headers = {}
        if rule.get("retry_after") is not None:
            headers["Retry-After"] = str(rule["retry_after"])
        self.send_json(error_payload(status, "RESOURCE_EXHAUSTED" if status == 429 else "UNAVAILABLE", "injected synthetic failure"), status, headers)
        return True

    def handle_token(self):
        form = self.rfile.read(int(self.headers.get("content-length", "0") or 0)).decode(errors="replace")
        values = parse_qs(form)
        refresh = values.get("refresh_token", [""])[0]
        if "invalid" in refresh:
            self.send_json({"error": "invalid_grant", "error_description": "synthetic invalid refresh token"}, 400)
            return
        if "insufficient-scope" in refresh:
            self.send_json({"error": "invalid_scope", "error_description": "synthetic insufficient scope"}, 400)
            return
        self.send_json(STATE.issue_token())

    def static_resource(self, resource: str) -> bool:
        mapping = {
            "profile": FIXTURES["profile"],
            "settings": FIXTURES["settings"],
            "identity": FIXTURES["identity"],
            "irnProfile": FIXTURES["irnProfile"],
            "pairedDevices": FIXTURES["pairedDevices"],
        }
        if resource not in mapping:
            return False
        self.send_json(mapping[resource])
        return True

    def type_points(self, data_type: str) -> list:
        if data_type in FIXTURES["betaPoints"]:
            return list(FIXTURES["betaPoints"][data_type])
        if data_type == "sleep":
            return list(FIXTURES["sleep"])
        if data_type == "exercise":
            return list(FIXTURES["exercise"])
        if data_type == "activity-level":
            return list(FIXTURES["activityLevel"])
        field = kebab_to_camel(data_type)
        if field in FIXTURES["dailyValues"]:
            value = FIXTURES["dailyValues"][field]
        elif field in FIXTURES["sampleValues"]:
            value = FIXTURES["sampleValues"][field]
        elif field in FIXTURES["rollupValues"]:
            value = FIXTURES["rollupValues"][field]
        else:
            value = {"synthetic": True}
        point = {
            "name": f"users/synthetic-demo-user/dataTypes/{data_type}/dataPoints/synthetic-{data_type}-1",
            "dataType": data_type,
            field: value,
        }
        if data_type.startswith("daily-"):
            point["date"] = "2026-01-02"
        else:
            point["sampleTime"] = {"physicalTime": "2026-01-02T12:00:00Z", "civilTime": "2026-01-02"}
            point["interval"] = {
                "startTime": "2026-01-02T12:00:00Z",
                "endTime": "2026-01-02T12:30:00Z",
                "startUtcOffset": "0s",
                "endUtcOffset": "0s",
                "civilStartTime": "2026-01-02",
                "civilEndTime": "2026-01-02",
            }
        return [point]

    def list_points(self, data_type: str, query):
        points = self.type_points(data_type)
        try:
            page_size = int((query.get("pageSize") or ["1440"])[0])
        except ValueError:
            page_size = 1440
        page_size = max(1, min(page_size, 10000))
        try:
            offset = int((query.get("pageToken") or ["0"])[0] or 0)
        except ValueError:
            self.send_json(error_payload(400, "INVALID_ARGUMENT", "invalid synthetic pageToken"), 400)
            return
        page = points[offset:offset + page_size]
        body = {"dataPoints": page}
        next_offset = offset + page_size
        if next_offset < len(points):
            body["nextPageToken"] = str(next_offset)
        self.send_json(body)

    def rollup(self, data_type: str):
        field = kebab_to_camel(data_type)
        value = FIXTURES["rollupValues"].get(field, {"synthetic": True})
        point = {
            "dataType": data_type,
            field: value,
            "startTime": "2026-01-02T00:00:00Z",
            "endTime": "2026-01-03T00:00:00Z",
        }
        self.send_json({"rollupDataPoints": [point]})

    def handle_api(self, method: str):
        parsed = urlparse(self.path)
        path = unquote(parsed.path)
        query = parse_qs(parsed.query)
        if not self.authenticated(parsed):
            return
        if self.maybe_inject_failure(method, parsed):
            return
        request_body = self.read_json() if method in {"POST", "PATCH"} else None
        STATE.record_api(method, path + (("?" + parsed.query) if parsed.query else ""), request_body)

        match = re.fullmatch(r"/v4(?:beta)?/users/me/([^/]+)", path)
        if match and method == "GET" and self.static_resource(match.group(1)):
            return

        match = re.fullmatch(r"/v4(?:beta)?/users/me/dataTypes/([^/]+)/dataPoints(?::(dailyRollUp|rollUp|reconcile))?", path)
        if match:
            data_type, action = match.groups()
            if method == "GET" and not action:
                self.list_points(data_type, query)
                return
            if method == "POST" and action in {"dailyRollUp", "rollUp"}:
                self.rollup(data_type)
                return
            if method == "POST" and action == "reconcile":
                self.list_points(data_type, query)
                return
            if method == "POST" and not action:
                body = self.read_json()
                STATE.created.append({"dataType": data_type, "body": body})
                body.setdefault("name", f"users/synthetic-demo-user/dataTypes/{data_type}/dataPoints/synthetic-created-{len(STATE.created)}")
                self.send_json(body, 200)
                return

        match = re.fullmatch(r"/v4(?:beta)?/(users/[^/]+/dataTypes/[^/]+/dataPoints/[^/:]+)(:exportExerciseTcx)?", path)
        if match:
            resource, export = match.groups()
            if export and method == "GET":
                self.send_text('<?xml version="1.0" encoding="UTF-8"?><TrainingCenterDatabase><Activities><Activity Sport="Other"><Id>2026-01-02T18:00:00Z</Id></Activity></Activities></TrainingCenterDatabase>', content_type="application/xml")
                return
            if method == "GET":
                data_type = resource.split("/dataTypes/", 1)[1].split("/dataPoints/", 1)[0]
                point = self.type_points(data_type)[0]
                point["name"] = resource
                self.send_json(point)
                return
            if method == "PATCH":
                body = self.read_json()
                body["name"] = resource
                self.send_json(body)
                return
            if method == "DELETE":
                self.send_json({"deleted": True, "name": resource, "synthetic": True})
                return

        match = re.fullmatch(r"/v4(?:beta)?/users/me/dataTypes/([^/]+)/dataPoints/([^/:]+)", path)
        if match and method == "GET":
            data_type, point_id = match.groups()
            point = self.type_points(data_type)[0]
            point["name"] = f"users/synthetic-demo-user/dataTypes/{data_type}/dataPoints/{point_id}"
            self.send_json(point)
            return

        self.send_json(error_payload(404, "NOT_FOUND", f"synthetic mock route not implemented: {method} {path}"), 404)

    def handle_control(self, method: str):
        parsed = urlparse(self.path)
        if parsed.path == "/health" and method == "GET":
            self.send_json({"status": "ok", "synthetic": True})
            return True
        if parsed.path == "/__mock/fail-next" and method == "POST":
            rule = self.read_json()
            STATE.fail_next.append(rule)
            self.send_json({"ok": True, "rule": {k: v for k, v in rule.items() if k != "secret"}})
            return True
        if parsed.path == "/__mock/stats" and method == "GET":
            with STATE.lock:
                self.send_json({
                    "tokenRequests": STATE.token_requests,
                    "apiRequests": list(STATE.api_requests),
                    "createdCount": len(STATE.created),
                })
            return True
        if parsed.path == "/__mock/reset" and method == "POST":
            with STATE.lock:
                STATE.fail_next.clear()
                STATE.api_requests.clear()
                STATE.created.clear()
            self.send_json({"ok": True})
            return True
        return False

    def dispatch(self, method: str):
        parsed = urlparse(self.path)
        if self.handle_control(method):
            return
        if parsed.path in {"/token", "/oauth2/token"} and method == "POST":
            self.handle_token()
            return
        self.handle_api(method)

    def do_GET(self):
        self.dispatch("GET")

    def do_POST(self):
        self.dispatch("POST")

    def do_PATCH(self):
        self.dispatch("PATCH")

    def do_DELETE(self):
        self.dispatch("DELETE")


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 4100
    host = sys.argv[2] if len(sys.argv) > 2 else "127.0.0.1"
    server = ThreadingHTTPServer((host, port), Handler)
    print(f"synthetic Google Health mock listening on http://{host}:{port}", file=sys.stderr)
    server.serve_forever()


if __name__ == "__main__":
    main()
