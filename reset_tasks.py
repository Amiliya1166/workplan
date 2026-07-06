"""重置所有任务数据 — 删除数据库及相关文件，下次启动自动重建"""
import os
import sys
import socket

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(BASE_DIR, 'data')


def is_flask_running(port=5000):
    """检查 Flask 服务是否正在运行"""
    try:
        sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        sock.settimeout(1)
        result = sock.connect_ex(('127.0.0.1', port))
        sock.close()
        return result == 0
    except Exception:
        return False


def main():
    # 检查 Flask 是否在运行
    if is_flask_running():
        print()
        print('=' * 52)
        print('  [WARN] 检测到 Flask 服务正在运行！')
        print('=' * 52)
        print()
        print('  请先关闭 Flask 服务（关闭 start.bat 窗口），')
        print('  然后再运行本重置脚本。')
        print()
        print('  如果在服务运行时强制重置数据库，')
        print('  会导致运行中的服务出现异常。')
        print()
        input('  按回车键退出...')
        return

    print()
    print('=' * 52)
    print('    !! 警告：重置所有任务数据 !!')
    print('=' * 52)
    print()
    print('  此操作将 永久删除 以下所有数据：')
    print('  - 全部任务（tasks 表）')
    print('  - 全部变更日志（task_history 表）')
    print()
    print(f'  数据库位置：{DATA_DIR}')
    print()
    print('  此操作 不可撤销！')
    print()

    confirm = input('  确认重置？请输入 YES 继续（其他任意键取消）: ')

    if confirm != 'YES':
        print()
        print('  已取消，未做任何修改。')
        print()
        input('  按回车键退出...')
        return

    print()
    print('  正在重置...')

    # 删除所有数据库相关文件（含 WAL/SHM 残留）
    db_patterns = ['workplan.db', 'workplan.db-wal', 'workplan.db-shm']
    deleted_count = 0

    for pattern in db_patterns:
        filepath = os.path.join(DATA_DIR, pattern)
        if os.path.exists(filepath):
            try:
                os.remove(filepath)
                print(f'  [OK] 已删除: {pattern}')
                deleted_count += 1
            except PermissionError:
                print(f'  [ERROR] 删除失败: {pattern}')
                print('  请确认 Flask 服务已停止后重试。')
                print()
                input('  按回车键退出...')
                sys.exit(1)

    if deleted_count == 0:
        print('  [INFO] 数据库文件不存在，无需重置')

    # 确保 data 目录存在（为下次启动准备）
    os.makedirs(DATA_DIR, exist_ok=True)

    print()
    print('-' * 52)
    print('  [OK] 重置完成！所有任务数据已清空。')
    print()
    print('  下次启动 start.bat 时将自动重建空库。')
    print('-' * 52)
    print()
    input('  按回车键退出...')


if __name__ == '__main__':
    main()
