"""变更日志服务"""

import json
import logging
import os
from datetime import datetime
from logging.handlers import RotatingFileHandler
from flask import request, jsonify
from database.db import get_connection
from config import LOG_FILE, LOG_LEVEL, LOG_FORMAT, LOG_MAX_BYTES, LOG_BACKUP_COUNT, LOG_DIR

# ============================================================
# Python logging 配置（记录到 logs/app.log）
# ============================================================
os.makedirs(LOG_DIR, exist_ok=True)

file_handler = RotatingFileHandler(
    LOG_FILE,
    maxBytes=LOG_MAX_BYTES,
    backupCount=LOG_BACKUP_COUNT,
    encoding='utf-8',
)
file_handler.setFormatter(logging.Formatter(LOG_FORMAT))
file_handler.setLevel(getattr(logging, LOG_LEVEL))

app_logger = logging.getLogger('workplan')
app_logger.setLevel(logging.DEBUG)
app_logger.addHandler(file_handler)
# 同时输出到控制台
console_handler = logging.StreamHandler()
console_handler.setFormatter(logging.Formatter(LOG_FORMAT))
app_logger.addHandler(console_handler)


def log_action(task_id, task_title, action, changes=None):
    """
    记录任务变更到数据库和日志文件
    :param task_id: 任务ID
    :param task_title: 任务标题
    :param action: 操作类型 CREATE / UPDATE / DELETE
    :param changes: 变更内容字典
    """
    # 写入数据库
    conn = get_connection()
    cursor = conn.cursor()
    changes_json = json.dumps(changes, ensure_ascii=False, default=str) if changes else None
    cursor.execute('''
        INSERT INTO task_history (task_id, task_title, action, changes)
        VALUES (?, ?, ?, ?)
    ''', (task_id, task_title, action, changes_json))
    conn.commit()
    conn.close()

    # 写入日志文件
    app_logger.info(f"[{action}] 任务#{task_id} '{task_title}' - 变更: {changes_json}")


def get_history(page=1, page_size=50):
    """
    获取变更历史（分页）
    :param page: 页码（从1开始）
    :param page_size: 每页条数
    """
    conn = get_connection()
    cursor = conn.cursor()

    # 计算总数
    cursor.execute('SELECT COUNT(*) FROM task_history')
    total = cursor.fetchone()[0]

    # 分页查询
    offset = (page - 1) * page_size
    cursor.execute('''
        SELECT * FROM task_history
        ORDER BY changed_at DESC
        LIMIT ? OFFSET ?
    ''', (page_size, offset))
    rows = cursor.fetchall()
    conn.close()

    history = []
    for row in rows:
        d = dict(row)
        # 解析 changes JSON
        if d.get('changes') and isinstance(d['changes'], str):
            try:
                d['changes'] = json.loads(d['changes'])
            except json.JSONDecodeError:
                d['changes'] = None
        history.append(d)

    return {
        'items': history,
        'total': total,
        'page': page,
        'page_size': page_size,
        'total_pages': max(1, (total + page_size - 1) // page_size),
    }


def register_history_routes(app):
    """注册变更历史相关路由"""

    @app.route('/api/history', methods=['GET'])
    def api_get_history():
        """获取变更历史"""
        try:
            page = request.args.get('page', 1, type=int)
            page_size = request.args.get('page_size', 50, type=int)
            page_size = min(page_size, 200)  # 限制最大每页条数
            page = max(page, 1)

            result = get_history(page=page, page_size=page_size)
            return jsonify({'success': True, 'data': result})
        except Exception as e:
            app_logger.error(f'获取历史记录失败: {e}')
            return jsonify({'success': False, 'error': str(e)}), 500
