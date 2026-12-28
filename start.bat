@echo off
cd /d "%~dp0"
if not exist .venv\Scripts\python.exe call setup.bat
if not exist .venv\Lib\site-packages\pyvirtualcam call setup.bat
if not exist vendor\vision_bundle.mjs call setup.bat
if not exist vendor\face.task call setup.bat
if not exist vendor\hair.task call setup.bat
if not exist vendor\face.task exit /b 1
.venv\Scripts\python.exe studio.py
if errorlevel 1 pause
