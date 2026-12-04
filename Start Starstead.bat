@echo off
cd /d "%~dp0"
start "" http://localhost:8766
py server.py --host 0.0.0.0 || python server.py --host 0.0.0.0
pause
