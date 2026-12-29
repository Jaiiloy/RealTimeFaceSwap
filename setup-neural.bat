@echo off
cd /d "%~dp0"
if not exist .venv\Scripts\python.exe call setup.bat
if errorlevel 1 exit /b 1
.venv\Scripts\python.exe -m pip --disable-pip-version-check install --only-binary=:all: --index-url https://pypi.org/simple onnxruntime-directml==1.24.4 onnx==1.20.1
if errorlevel 1 (pause & exit /b 1)
.venv\Scripts\python.exe neural_models.py
if errorlevel 1 (pause & exit /b 1)
echo Verified. Restart Facet and choose Neural in Swap controls.
