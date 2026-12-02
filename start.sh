#!/usr/bin/env bash
cd "$(dirname "$0")"
source .venv/bin/activate
exec uvicorn reader:app --host 127.0.0.1 --port 8080
