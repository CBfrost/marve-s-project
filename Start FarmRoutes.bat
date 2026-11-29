@echo off
setlocal
cd /d "%~dp0"

echo ============================================================
echo   FarmRoutes -- Quick Setup & Launcher
echo ============================================================

where python >nul 2>nul
if errorlevel 1 (
    echo [ERROR] Python 3 is not installed or not on PATH.
    echo Download Python 3.12+ from https://www.python.org/downloads/
    echo Check "Add python.exe to PATH" during setup, then double-click again.
    pause
    exit /b 1
)

if exist ".agents\skills\farmroutes-safe-edit\SKILL.md" (
    set "SKILL_DST=%USERPROFILE%\.agents\skills\farmroutes-safe-edit"
    if not exist "%SKILL_DST%\SKILL.md" (
        echo Installing FarmRoutes AI Safe-Edit skill globally...
        xcopy ".agents\skills\farmroutes-safe-edit" "%SKILL_DST%\" /E /I /Q /Y >nul
    )
)

cd /d "%~dp0farmroutes"
python -c "import flask, numpy, scipy" >nul 2>nul
if errorlevel 1 (
    echo Installing required Python packages (flask, numpy, scipy)...
    pip install -r requirements.txt
    if errorlevel 1 (
        echo [ERROR] Package installation failed. Check internet connection and retry.
        pause
        exit /b 1
    )
)

echo.
echo Starting FarmRoutes server at http://localhost:5000/demo ...
echo Keep this window open while using the app. Press Ctrl+C to stop.
echo.
start "" cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:5000/demo"
python app.py
pause
