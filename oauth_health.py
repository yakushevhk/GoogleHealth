#!/usr/bin/env python3
"""Interactive Google Health OAuth bootstrapper.

Defaults are intentionally read-only. Pass --write only when the MCP server will
be used with GOOGLE_HEALTH_ENABLE_WRITES=true and write scopes are actually needed.
The loopback flow uses PKCE S256 and a one-time state value; credentials are stored
locally with owner-only permissions and are never printed to the terminal.
"""

import argparse
import base64
import hashlib
import http.server
import json
import os
import secrets
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
from pathlib import Path

try:
    from dotenv import load_dotenv

    load_dotenv()
except ImportError:
    # Fallback: parse .env manually (KEY=VALUE lines).
    env_path = Path(".env")
    if env_path.exists():
        for line in env_path.read_text().splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                key, value = line.split("=", 1)
                os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))

READ_SCOPES = [
    "https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly",
    "https://www.googleapis.com/auth/googlehealth.health_metrics_and_measurements.readonly",
    "https://www.googleapis.com/auth/googlehealth.sleep.readonly",
    "https://www.googleapis.com/auth/googlehealth.nutrition.readonly",
    "https://www.googleapis.com/auth/googlehealth.location.readonly",
    "https://www.googleapis.com/auth/googlehealth.ecg.readonly",
    "https://www.googleapis.com/auth/googlehealth.irn.readonly",
    "https://www.googleapis.com/auth/googlehealth.mindfulness.readonly",
    "https://www.googleapis.com/auth/googlehealth.profile.readonly",
    "https://www.googleapis.com/auth/googlehealth.settings.readonly",
]

WRITE_SCOPES = [
    "https://www.googleapis.com/auth/googlehealth.activity_and_fitness.writeonly",
    "https://www.googleapis.com/auth/googlehealth.health_metrics_and_measurements.writeonly",
    "https://www.googleapis.com/auth/googlehealth.sleep.writeonly",
    "https://www.googleapis.com/auth/googlehealth.nutrition.writeonly",
    "https://www.googleapis.com/auth/googlehealth.mindfulness.writeonly",
    "https://www.googleapis.com/auth/googlehealth.reproductive_health.writeonly",
    "https://www.googleapis.com/auth/googlehealth.logged_symptoms.writeonly",
    "https://www.googleapis.com/auth/googlehealth.profile.writeonly",
    "https://www.googleapis.com/auth/googlehealth.settings.writeonly",
]


def base64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode().rstrip("=")


def update_env_refresh_token(env_file: Path, refresh_token: str) -> None:
    lines = env_file.read_text().splitlines() if env_file.exists() else []
    replaced = False
    output = []
    for line in lines:
        if line.startswith("GOOGLE_REFRESH_TOKEN="):
            output.append(f"GOOGLE_REFRESH_TOKEN={refresh_token}")
            replaced = True
        else:
            output.append(line)
    if not replaced:
        output.append(f"GOOGLE_REFRESH_TOKEN={refresh_token}")
    fd = os.open(env_file, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as handle:
        handle.write("\n".join(output) + "\n")
    os.chmod(env_file, 0o600)


def main() -> int:
    parser = argparse.ArgumentParser(description="Authorize Google Health API access over loopback OAuth.")
    parser.add_argument("--write", action="store_true", help="request write-only scopes in addition to read-only scopes")
    parser.add_argument("--redirect-uri", default="http://127.0.0.1:8086/callback", help="loopback redirect URI registered for the OAuth client")
    parser.add_argument("--token-file", default="health_token.json", help="output token JSON path (written mode 0600)")
    parser.add_argument("--env-file", default=".env", help=".env file to update with GOOGLE_REFRESH_TOKEN")
    parser.add_argument("--timeout", type=int, default=300, help="seconds to wait for the browser callback")
    parser.add_argument("--no-browser", action="store_true", help="print the authorization URL instead of opening a browser")
    args = parser.parse_args()

    client_id = os.environ.get("GOOGLE_CLIENT_ID", "YOUR_CLIENT_ID")
    client_secret = os.environ.get("GOOGLE_CLIENT_SECRET", "YOUR_CLIENT_SECRET")
    if client_id == "YOUR_CLIENT_ID" or client_secret == "YOUR_CLIENT_SECRET":
        print("ERROR: set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env (see .env.example)", file=sys.stderr)
        return 1

    redirect = urllib.parse.urlparse(args.redirect_uri)
    if redirect.scheme != "http" or redirect.hostname not in {"127.0.0.1", "localhost"} or not redirect.port:
        print("ERROR: redirect URI must be a loopback http://127.0.0.1:<port>/... or http://localhost:<port>/... URL", file=sys.stderr)
        return 1

    scopes = READ_SCOPES + (WRITE_SCOPES if args.write else [])
    state = secrets.token_urlsafe(32)
    verifier = base64url(secrets.token_bytes(64))
    challenge = base64url(hashlib.sha256(verifier.encode()).digest())
    query = urllib.parse.urlencode({
        "client_id": client_id,
        "redirect_uri": args.redirect_uri,
        "response_type": "code",
        "scope": " ".join(scopes),
        "access_type": "offline",
        "prompt": "consent",
        "state": state,
        "code_challenge": challenge,
        "code_challenge_method": "S256",
    })
    auth_url = f"https://accounts.google.com/o/oauth2/v2/auth?{query}"

    callback = {"code": None, "error": None}

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            parsed = urllib.parse.urlparse(self.path)
            if parsed.path != redirect.path:
                self.send_response(404)
                self.end_headers()
                return
            params = urllib.parse.parse_qs(parsed.query)
            if params.get("state", [""])[0] != state:
                callback["error"] = "OAuth state mismatch; possible CSRF or stale callback"
            elif "error" in params:
                callback["error"] = params.get("error_description", params["error"])[0]
            else:
                callback["code"] = params.get("code", [None])[0]
            self.send_response(200 if callback["code"] else 400)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.end_headers()
            message = "Authorization complete. You can close this tab." if callback["code"] else "Authorization failed; return to the terminal."
            self.wfile.write(f"<h1>{message}</h1>".encode())

        def log_message(self, format, *args):
            pass

    host = redirect.hostname or "127.0.0.1"
    server = http.server.HTTPServer((host, redirect.port), Handler)
    server.timeout = args.timeout

    print(f"Opening browser for {'read-write' if args.write else 'read-only'} Google Health authorization...")
    print(f"Redirect URI: {args.redirect_uri}")
    if args.no_browser or not webbrowser.open(auth_url):
        print("Open this URL manually:")
        print(auth_url)

    deadline = time.monotonic() + args.timeout
    while callback["code"] is None and callback["error"] is None and time.monotonic() < deadline:
        server.handle_request()
    server.server_close()

    if callback["error"]:
        print(f"ERROR: {callback['error']}", file=sys.stderr)
        return 1
    if not callback["code"]:
        print("ERROR: no authorization code received before timeout", file=sys.stderr)
        return 1

    token_request = urllib.parse.urlencode({
        "code": callback["code"],
        "client_id": client_id,
        "client_secret": client_secret,
        "redirect_uri": args.redirect_uri,
        "grant_type": "authorization_code",
        "code_verifier": verifier,
    }).encode()
    request = urllib.request.Request("https://oauth2.googleapis.com/token", data=token_request)
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            token_response = json.loads(response.read())
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode(errors="replace")
        print(f"ERROR: token exchange failed (HTTP {exc.code}): {detail}", file=sys.stderr)
        return 1

    refresh_token = token_response.get("refresh_token")
    if not refresh_token:
        print(f"ERROR: token response did not contain refresh_token: {token_response}", file=sys.stderr)
        return 1

    token_file = Path(args.token_file)
    fd = os.open(token_file, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as handle:
        json.dump(token_response, handle, indent=2)
    os.chmod(token_file, 0o600)

    env_file = Path(args.env_file)
    update_env_refresh_token(env_file, refresh_token)
    print(f"Saved token response to {token_file} (mode 0600)")
    print(f"Updated GOOGLE_REFRESH_TOKEN in {env_file} (mode 0600)")
    print("Scope mode:", "read-write" if args.write else "read-only")
    return 0


if __name__ == "__main__":
    sys.exit(main())
