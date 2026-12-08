@echo off
rem Starts the Leap Motion bridge. Usage: start-bridge.bat [port]   (default 8282)
cd /d "%~dp0"
if not exist LeapBridge.exe (
  echo LeapBridge.exe not found. Run build.bat first.
  pause
  exit /b 1
)
rem LeapC.dll comes with the Ultraleap tracking software (Hyperion or Gemini). Look in the usual places.
if exist LeapC.dll goto run
for %%D in (
  "%ProgramFiles%\Ultraleap\LeapSDK\lib\x64"
  "%ProgramFiles%\Ultraleap\LeapSDK\lib"
  "%ProgramFiles%\Ultraleap\TrackingService\bin"
  "%ProgramFiles%\Ultraleap\TrackingService"
  "%ProgramFiles%\Ultraleap\Hyperion\LeapSDK\lib\x64"
) do (
  if exist "%%~D\LeapC.dll" (
    echo Using LeapC.dll from %%~D
    set "PATH=%%~D;%PATH%"
    goto run
  )
)
echo [!] Could not find LeapC.dll in the usual Ultraleap folders.
echo     Search for LeapC.dll under C:\Program Files\Ultraleap and copy it next to LeapBridge.exe.
:run
LeapBridge.exe %*
