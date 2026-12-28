@echo off
cd /d "%~dp0"
if not exist .venv\Scripts\python.exe py -3.13 -m venv .venv
.venv\Scripts\python.exe prepare.py
if errorlevel 1 (pause & exit /b 1)
echo Studio ready. Run start.bat.
