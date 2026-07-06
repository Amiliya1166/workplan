@echo off
title Work Plan
cd /d "%~dp0"

:: Check Python
python --version >nul 2>&1
if %errorlevel% neq 0 (
    echo [ERROR] Python not found. Please install Python 3.x
    echo Download: https://www.python.org/downloads/
    pause
    exit /b 1
)

:: Start application
python start.py
pause
