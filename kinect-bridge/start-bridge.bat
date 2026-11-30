@echo off
cd /d "%~dp0"
if not exist KinectBridge.exe (
  echo KinectBridge.exe not found. Run build.bat first.
  pause
  exit /b 1
)
KinectBridge.exe %*
