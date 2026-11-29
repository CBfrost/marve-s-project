@echo off
setlocal EnableExtensions
cd /d "%~dp0"

echo ============================================================
echo   FarmRoutes -- Step 1: Install Dependencies ^& AI Skill
echo ============================================================
echo.

set "PY="
where python >nul 2>nul && set "PY=python"
if not defined PY (
    where py >nul 2>nul && set "PY=py -3"
)
if not defined PY (
    echo [ERROR] Python 3 was not found on this PC.
    echo Please install Python 3.12+ from https://www.python.org/downloads/
    echo IMPORTANT: Check "Add python.exe to PATH" during installation.
    echo.
    pause
    exit /b 1
)

for /f "delims=" %%v in ('%PY% --version 2^>^&1') do echo [OK] Using %%v

echo.
echo [1/3] Installing Python packages (flask, numpy, scipy)...
%PY% -m pip install --upgrade pip >nul 2>nul
%PY% -m pip install -r "farmroutes\requirements.txt"
if errorlevel 1 (
    echo.
    echo [ERROR] Failed to install dependencies. Check your internet connection and retry.
    pause
    exit /b 1
)

echo.
echo [2/3] Installing FarmRoutes AI Safe-Edit workflow skill...
if exist ".agents\skills\farmroutes-safe-edit\SKILL.md" (
    set "SKILL_DST=%USERPROFILE%\.agents\skills\farmroutes-safe-edit"
    if exist "%SKILL_DST%" rmdir /s /q "%SKILL_DST%"
    xcopy ".agents\skills\farmroutes-safe-edit" "%SKILL_DST%\" /E /I /Q /Y >nul
    echo [OK] AI skill installed to "%SKILL_DST%"
) else (
    echo [WARN] Workspace skill folder not found; skipping global skill copy.
)

echo.
echo [3/3] Running quick system health check...
pushd "%~dp0farmroutes"
%PY% "..\.agents\skills\farmroutes-safe-edit\scripts\verify_farmroutes.py" --quick
set "VER_ERR=%ERRORLEVEL%"
popd

if not "%VER_ERR%"=="0" (
    echo.
    echo [WARN] Verification reported an issue above. Review before launching.
    pause
    exit /b %VER_ERR%
)

echo.
echo ============================================================
echo   SUCCESS! Everything is installed and verified.
echo   Next step: Double-click "2-Start-Server.bat" anytime!
echo ============================================================
echo.
pause
