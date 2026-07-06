"""启动脚本 — 等待 Flask 就绪后打开浏览器"""
import sys
import time
import urllib.request
import os
import socket
import subprocess
import threading

# 将项目目录加入路径
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, BASE_DIR)

from database.db import init_db
from config import FLASK_HOST, FLASK_PORT
from app import app
from models.task import register_task_routes
from services.logger import register_history_routes
from services.scheduler import register_scheduler_routes

HOST = FLASK_HOST
PORT = FLASK_PORT
URL = f'http://{HOST}:{PORT}'


def is_port_in_use(port):
    """检查端口是否已被占用"""
    try:
        sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        sock.settimeout(1)
        result = sock.connect_ex(('127.0.0.1', port))
        sock.close()
        return result == 0
    except Exception:
        return False


def kill_process_on_port(port):
    """查找并终止占用指定端口的进程（仅本机 127.0.0.1 上的进程）"""
    killed = False
    try:
        # Windows: 用 netstat 找到占用端口的 PID，然后 taskkill
        result = subprocess.run(
            ['netstat', '-ano'],
            capture_output=True, text=True, timeout=10
        )
        for line in result.stdout.split('\n'):
            if f':{port}' in line and 'LISTENING' in line:
                parts = line.split()
                pid = parts[-1]
                print(f'[INFO] 发现占用端口 {port} 的进程 (PID: {pid})，正在终止...')
                kill_result = subprocess.run(
                    ['taskkill', '/F', '/PID', pid],
                    capture_output=True, text=True, timeout=10
                )
                if kill_result.returncode == 0:
                    print(f'[OK] 已终止旧进程 (PID: {pid})')
                    killed = True
                else:
                    print(f'[WARN] 无法终止进程: {kill_result.stderr.strip()}')
                # 等待端口释放
                time.sleep(0.5)
    except Exception as e:
        print(f'[WARN] 查找/终止进程时出错: {e}')
    return killed


def open_browser_when_ready():
    """等待服务就绪后打开浏览器"""
    print('[INFO] 等待服务就绪...')
    max_wait = 15
    for i in range(max_wait):
        try:
            req = urllib.request.Request(f'{URL}/api/health')
            resp = urllib.request.urlopen(req, timeout=1)
            if resp.status == 200:
                print(f'[OK] 服务已就绪')
                print(f'[INFO] 打开浏览器: {URL}')
                os.startfile(URL)
                return
        except Exception:
            pass
        time.sleep(1)

    print(f'[WARN] 服务启动超时 ({max_wait}s)')
    print(f'[WARN] 请手动打开浏览器访问 {URL}')


def main():
    print()
    print('=' * 50)
    print('   个人工作安排软件')
    print('=' * 50)
    print()

    # 检查端口是否已被占用，如果占用则强制终止旧进程
    if is_port_in_use(PORT):
        print(f'[WARN] 端口 {PORT} 已被占用，可能有旧的 Flask 实例在运行')
        print()
        killed = kill_process_on_port(PORT)
        if killed:
            # 再确认一次端口已释放
            time.sleep(0.5)
            if is_port_in_use(PORT):
                print(f'[ERROR] 端口 {PORT} 仍被占用，无法启动')
                print(f'[INFO] 请手动关闭占用该端口的程序后重试')
                print()
                input('  按回车键退出...')
                return
        else:
            print(f'[INFO] 无法自动终止旧进程')
            print(f'[INFO] 正在尝试直接打开浏览器连接已有服务...')
            os.startfile(URL)
            print()
            input('  按回车键退出...')
            return

    # 检查依赖
    print('[INFO] 检查依赖...')
    try:
        import flask
    except ImportError:
        print('[INFO] 正在安装 Flask...')
        subprocess.check_call([
            sys.executable, '-m', 'pip', 'install', 'flask',
            '-i', 'https://pypi.tuna.tsinghua.edu.cn/simple'
        ])

    # 初始化数据库
    init_db()

    # 注册路由
    register_task_routes(app)
    register_history_routes(app)
    register_scheduler_routes(app)

    # 启动浏览器检测线程
    browser_thread = threading.Thread(target=open_browser_when_ready, daemon=True)
    browser_thread.start()

    # 启动 Flask（阻塞，在主线程中运行）
    print(f'[INFO] 正在启动服务...')
    print()
    print(f'  服务地址 → {URL}')
    print(f'  关闭此窗口将停止服务')
    print()

    app.run(host=HOST, port=PORT, debug=False, use_reloader=False)


if __name__ == '__main__':
    main()
