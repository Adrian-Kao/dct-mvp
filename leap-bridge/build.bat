@echo off
rem Builds LeapBridge.exe with the C# compiler that ships with Windows (.NET Framework 4).
rem LeapC.dll is only needed when it runs (start-bridge.bat finds it), not to build.
setlocal
cd /d "%~dp0"
set CSC=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe
if not exist "%CSC%" set CSC=%WINDIR%\Microsoft.NET\Framework\v4.0.30319\csc.exe
"%CSC%" /nologo /optimize /platform:x64 /out:LeapBridge.exe LeapBridge.cs
if errorlevel 1 (
  echo [X] Build failed. See the messages above.
  pause
  exit /b 1
)
echo [OK] LeapBridge.exe is ready. Run start-bridge.bat
pause
