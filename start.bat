@echo off
chcp 65001 >nul
title 个人工作安排软件

echo.
echo ================================================
echo   个人工作安排软件
echo ================================================
echo.

:: 检查 Python 是否安装
python --version >nul 2>&1
if %errorlevel% neq 0 (
    echo [错误] 未检测到 Python，请先安装 Python 3.x
    echo 下载地址: https://www.python.org/downloads/
    pause
    exit /b 1
)

:: 检查并安装依赖
echo [信息] 检查依赖...
pip show flask >nul 2>&1
if %errorlevel% neq 0 (
    echo [信息] 正在安装 Flask...
    pip install flask -i https://pypi.tuna.tsinghua.edu.cn/simple
)

:: 启动应用
echo [信息] 正在启动服务...
echo.
start "" http://127.0.0.1:5000
python app.py

pause
