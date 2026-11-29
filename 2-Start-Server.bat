@echo off
setlocal EnableExtensions
cd /d "%~dp0farmroutes"

echo ============================================================
echo   FarmRoutes -- Step 2: Start Server ^& Open Browser
echo ============================================================
echo.

set "PY="
where python >nul 2>nul && set "PY=python"
if not defined PY (
    where py >nul 2>nul && set "PY=py -3"
)
if not defined PY (
    echo [ERROR] Python 3 not found. Please run "1-Install-Dependencies.bat" after installing Python.
    pause
    exit /b 1
)

%PY% -c "import flask, numpy, scipy" >nul 2>nul
if errorlevel 1 (
    echo [INFO] Dependencies missing. Running quick install first...
    %PY% -m pip install -r requirements.txt
    if errorlevel 1 (
        echo [ERROR] Install failed. Double-click "1-Install-Dependencies.bat" to troubleshoot.
        pause
        exit /b 1
    )
)

%PY% -c "import socket,sys; s=socket.socket(); s.settimeout(0.5); rc=s.connect_ex(('127.0.0.1',5000)); s.close(); sys.exit(0 if rc==0 else 1)"
if not errorlevel 1 (
    echo [OK] FarmRoutes server is already running on port 5000.
    echo Opening http://localhost:5000/demo in your browser...
    start "" "http://localhost:5000/demo"
    timeout /t 2 /nobreak >nul
    exit /b 0
)

echo Starting FarmRoutes server at http://localhost:5000/demo ...
echo Keep this window open while using FarmRoutes (press Ctrl+C to stop).
echo.
start "" cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:5000/demo"
%PY% app.py
echo.
echo Server stopped.
pause
