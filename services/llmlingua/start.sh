#!/usr/bin/env bash
set -e

DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" >/dev/null 2>&1 && pwd )"
cd "$DIR"

echo "=== Starting LLMLingua-2 Microservice ==="

if [ ! -d "venv" ]; then
    echo "Creating virtual environment in $DIR/venv..."
    python3 -m venv venv
fi

source venv/bin/activate

export PORT=${PORT:-5001}
echo "Starting Uvicorn server on http://0.0.0.0:$PORT..."
python main.py
