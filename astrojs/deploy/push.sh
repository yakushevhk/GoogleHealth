#!/usr/bin/env bash
# Runs LOCALLY: builds the dashboard and uploads it to the server.
# Usage: ./deploy/push.sh root@<server-ip>
set -euo pipefail
cd "$(dirname "$0")/.."   # GoogleHealth/astrojs

SERVER="${1:?Usage: ./deploy/push.sh root@<server-ip>}"
APP_DIR=/opt/googlehealth-dashboard

echo "→ Building..."
npm run build

echo "→ Preparing .env..."
if [[ ! -f .env ]]; then
  python3 - <<'EOF'
import json
import os
from pathlib import Path

values = {}
env_path = Path('../.env')
if env_path.exists():
    for line in env_path.read_text().splitlines():
        line = line.strip()
        if line and not line.startswith('#') and '=' in line:
            key, value = line.split('=', 1)
            values[key.strip()] = value.strip().strip('"').strip("'")

cid = values.get('GOOGLE_CLIENT_ID') or os.environ.get('GOOGLE_CLIENT_ID')
csec = values.get('GOOGLE_CLIENT_SECRET') or os.environ.get('GOOGLE_CLIENT_SECRET')
rt = values.get('GOOGLE_REFRESH_TOKEN') or os.environ.get('GOOGLE_REFRESH_TOKEN')
if not rt and Path('../health_token.json').exists():
    rt = json.load(open('../health_token.json'))['refresh_token']

missing = [name for name, value in [
    ('GOOGLE_CLIENT_ID', cid),
    ('GOOGLE_CLIENT_SECRET', csec),
    ('GOOGLE_REFRESH_TOKEN', rt),
] if not value]
if missing:
    raise SystemExit('ERROR: missing ' + ', '.join(missing) + '; create astrojs/.env or ../.env first')

Path('.env').write_text(
    f"GOOGLE_CLIENT_ID={cid}\nGOOGLE_CLIENT_SECRET={csec}\nGOOGLE_REFRESH_TOKEN={rt}\n"
)
os.chmod('.env', 0o600)
print('  .env created from ../.env/environment + health_token.json fallback')
EOF
fi

echo "→ Uploading to $SERVER..."
ssh "$SERVER" "mkdir -p $APP_DIR"
rsync -az --delete dist/ "$SERVER:$APP_DIR/dist/"
rsync -az package.json package-lock.json server.mjs "$SERVER:$APP_DIR/"
rsync -az .env "$SERVER:$APP_DIR/.env"
ssh "$SERVER" "cd $APP_DIR && npm ci --omit=dev \
  && chmod 600 .env \
  && if id www >/dev/null 2>&1; then chown -R www:www $APP_DIR; fi \
  && if systemctl cat googlehealth-dashboard.service >/dev/null 2>&1; then systemctl restart googlehealth-dashboard; fi"

echo "
Done. Now on the server:
  scp -r deploy/ $SERVER:/tmp/gh-deploy/ && ssh $SERVER 'bash /tmp/gh-deploy/server-setup.sh'
(or run the steps from deploy/README.md manually once)"
