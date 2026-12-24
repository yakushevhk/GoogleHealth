.PHONY: build test lint clean docker docker-stop docker-demo docker-demo-stop bench test-py parity update-spec mock-conformance reliability-check packaging-check docs-check clean-clone-smoke

# Python requires >=3.11 (pyproject.toml). Prefer the project venv when present,
# then an explicit python3.11 binary; both remain overridable: make PYTHON=python3.12.
PYTHON ?= $(shell if [ -x $(CURDIR)/py/.venv/bin/python ]; then echo $(CURDIR)/py/.venv/bin/python; elif command -v python3.11 >/dev/null 2>&1; then echo python3.11; else echo python3; fi)
RUFF ?= $(shell if [ -x $(CURDIR)/py/.venv/bin/ruff ]; then echo $(CURDIR)/py/.venv/bin/ruff; else echo ruff; fi)

# ── Build full-parity implementations (Rust, Go, TS, Python) ────────────────────────────────────────────────

build: build-rust build-go build-ts build-py

build-rust:
	cargo build --release

build-go:
	cd go && go build -o google-health-mcp .

build-ts:
	cd ts && bun install --frozen-lockfile

build-py:
	cd py && $(PYTHON) -m pip install -e .

# ── Run all tests ───────────────────────────────────────────────────────────

test: test-rust test-go test-ts test-py test-astro parity

test-rust:
	cargo test

test-go:
	cd go && go test ./... -v

test-ts:
	cd ts && bun install --frozen-lockfile && bun test && bunx tsc --noEmit

test-astro:
	cd astrojs && npm test
test-py:
	cd py && $(PYTHON) -m unittest discover -s tests && GOOGLE_CLIENT_ID=test GOOGLE_CLIENT_SECRET=test GOOGLE_REFRESH_TOKEN=test $(PYTHON) -c "from google_health_mcp.server import *; print('OK')"

# ── Cross-language conformance ──────────────────────────────────────────────

parity:
	python3 scripts/check-parity.py

update-spec:
	python3 scripts/check-parity.py --update-spec

mock-conformance:
	python3 scripts/check-mock-conformance.py

reliability-check:
	python3 scripts/check-reliability.py

packaging-check:
	python3 scripts/check-packaging.py

docs-check:
	python3 scripts/check-docs.py

clean-clone-smoke:
	python3 scripts/clean-clone-smoke.py

# ── Lint ────────────────────────────────────────────────────────────────────

lint: lint-rust lint-go lint-ts lint-py

lint-rust:
	cargo fmt --check && cargo clippy --all-targets -- -D warnings

lint-go:
	cd go && test -z "$$(gofmt -l .)" && go vet ./...

lint-ts:
	cd ts && bunx tsc --noEmit

lint-py:
	$(RUFF) check py/ oauth_health.py scripts/

lint-php:
	@command -v php >/dev/null && php -l php/main.php && php -l php/metadata.php || echo "php not installed, skipping"

# ── Clean build artifacts ───────────────────────────────────────────────────

clean:
	cargo clean
	rm -f go/google-health-mcp go/googlehealth-mcp-go
	rm -rf ts/node_modules
	rm -rf py/dist py/build
	find . -type d -name __pycache__ -exec rm -rf {} +

# ── Docker ──────────────────────────────────────────────────────────────────

docker:
	docker compose up -d

docker-stop:
	docker compose down

docker-demo:
	docker compose -f docker-compose.demo.yml up --build

docker-demo-stop:
	docker compose -f docker-compose.demo.yml down
# ── Benchmark ───────────────────────────────────────────────────────────────

bench:
	python3 scripts/benchmark-stdio.py 50
