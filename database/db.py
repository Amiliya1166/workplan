"""数据库初始化与连接管理模块"""

import sqlite3
import os
from config import DATABASE_PATH, BASE_DIR

# 确保 data 目录存在
os.makedirs(os.path.dirname(DATABASE_PATH), exist_ok=True)


def get_connection():
    """获取数据库连接"""
    conn = sqlite3.connect(DATABASE_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


def init_db():
    """初始化数据库表结构"""
    conn = get_connection()
    cursor = conn.cursor()

    # 创建 tasks 表
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS tasks (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            description TEXT DEFAULT '',
            start_time DATETIME NOT NULL,
            end_time DATETIME NOT NULL,
            status TEXT DEFAULT 'pending',
            category TEXT DEFAULT 'work',
            color TEXT DEFAULT '',
            is_recurring INTEGER DEFAULT 0,
            recurrence_rule TEXT DEFAULT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
    ''')

    # 创建 task_history 表
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS task_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            task_id INTEGER,
            task_title TEXT NOT NULL,
            action TEXT NOT NULL,
            changes TEXT DEFAULT NULL,
            changed_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
    ''')

    # 创建索引
    cursor.execute('''
        CREATE INDEX IF NOT EXISTS idx_tasks_start_time
        ON tasks(start_time)
    ''')
    cursor.execute('''
        CREATE INDEX IF NOT EXISTS idx_tasks_end_time
        ON tasks(end_time)
    ''')
    cursor.execute('''
        CREATE INDEX IF NOT EXISTS idx_history_changed_at
        ON task_history(changed_at)
    ''')

    conn.commit()
    conn.close()
    print(f"[DB] 数据库初始化完成: {DATABASE_PATH}")


if __name__ == '__main__':
    init_db()
