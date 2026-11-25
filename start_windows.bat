@echo off
title Tacloban Evacuation & Relief Coordination System (SAD + IAS Hardened)
echo ============================================================================
echo  Tacloban CDRRMO - Evacuation & Relief Resource Coordination System (v2 IAS)
echo  Starting Python FastAPI Backend (Port 8000) & React Vite Frontend (Port 5173)
echo ============================================================================
echo.

cd /d "%~dp0"

echo [1/2] Starting Python FastAPI Backend...
start "Backend - FastAPI (Port 8000)" cmd /k "cd /d "%~dp0backend" && python -m uvicorn main:app --reload --host 127.0.0.1 --port 8000"

timeout /t 2 /nobreak >nul

echo [2/2] Starting React Vite Frontend...
start "Frontend - React Vite (Port 5173)" cmd /k "cd /d "%~dp0frontend" && npm run dev"

timeout /t 3 /nobreak >nul
start http://localhost:5173
echo.
echo System launched! Open http://localhost:5173 in your browser.
pause
