@echo off
rem Builds KinectBridge.exe with the C# compiler that ships with Windows (.NET Framework 4).
rem Needs the Kinect for Windows SDK 2.0 installed first.
setlocal
cd /d "%~dp0"
set CSC=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe
if not exist "%CSC%" set CSC=%WINDIR%\Microsoft.NET\Framework\v4.0.30319\csc.exe
set KINECT_DLL=%KINECTSDK20_DIR%Assemblies\Microsoft.Kinect.dll
if not exist "%KINECT_DLL%" set KINECT_DLL=C:\Program Files\Microsoft SDKs\Kinect\v2.0_1409\Assemblies\Microsoft.Kinect.dll
if not exist "%KINECT_DLL%" (
  echo [X] Microsoft.Kinect.dll not found. Install "Kinect for Windows SDK 2.0" first.
  pause
  exit /b 1
)
"%CSC%" /nologo /optimize /platform:x64 /out:KinectBridge.exe /reference:"%KINECT_DLL%" KinectBridge.cs
if errorlevel 1 (
  echo [X] Build failed. See the messages above.
  pause
  exit /b 1
)
echo [OK] KinectBridge.exe is ready. Run start-bridge.bat
pause
