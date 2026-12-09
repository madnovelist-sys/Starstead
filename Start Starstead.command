#!/bin/bash
# Double-click to start Starstead on this Mac. Other devices on your Wi-Fi can join too.
cd "$(dirname "$0")" || exit 1
PORT=8766
if ! command -v python3 >/dev/null 2>&1; then
  echo "Starstead needs Python 3. Install it from https://www.python.org/downloads/ and try again."
  read -r -p "Press Return to close." _
  exit 1
fi
# A Starstead left running (an older version, or a copy in another folder) would keep this one from starting
# and the browser would show the old game. Stop it first. Its save is safe: every change is already on disk.
if curl -s -m 2 -o /dev/null -D - "http://127.0.0.1:$PORT/" 2>/dev/null | grep -qi '^server: Starstead'; then
  echo "  Another Starstead was already running. Stopping it so this one can start..."
  for pid in $(lsof -ti "tcp:$PORT" -sTCP:LISTEN 2>/dev/null); do kill "$pid" 2>/dev/null; done
  for _ in 1 2 3 4 5 6 7 8 9 10; do lsof -ti "tcp:$PORT" -sTCP:LISTEN >/dev/null 2>&1 || break; sleep 0.5; done
fi
( sleep 1.5; open "http://localhost:$PORT/?v=alpha45" ) &
python3 server.py --host 0.0.0.0 --port "$PORT"
status=$?
if [ $status -ne 0 ]; then read -r -p "Press Return to close." _; fi
