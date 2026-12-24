# Isolated synthetic Google Health gateway used only by docker-compose.demo.yml.
# It contains no credentials and never forwards traffic to Google. Build context: repository root.
FROM python:3.12-slim

WORKDIR /demo
COPY demo/synthetic-fixtures.json ./synthetic-fixtures.json
COPY scripts/mock-google-health.py /usr/local/bin/mock-google-health.py

EXPOSE 4100
USER nobody:nogroup
ENTRYPOINT ["python", "/usr/local/bin/mock-google-health.py", "4100", "0.0.0.0"]
