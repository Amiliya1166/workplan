"""Task 数据模型与 CRUD 操作"""

from datetime import datetime
from flask import request, jsonify
from database.db import get_connection


def dict_from_row(row):
    """将 sqlite3.Row 转换为字典"""
    if not row:
        return None
    d = dict(row)
    import json
    # 处理 recurrence_rule JSON 字符串
    if d.get('recurrence_rule') and isinstance(d['recurrence_rule'], str):
        try:
            d['recurrence_rule'] = json.loads(d['recurrence_rule'])
        except json.JSONDecodeError:
            d['recurrence_rule'] = None
    # 处理 tags JSON 字符串
    if d.get('tags') and isinstance(d['tags'], str):
        try:
            d['tags'] = json.loads(d['tags'])
        except json.JSONDecodeError:
            d['tags'] = []
    elif not d.get('tags'):
        d['tags'] = []
    return d


def get_tasks(start=None, end=None, include_recurring=True):
    """
    获取任务列表
    :param start: 开始日期范围 (YYYY-MM-DD 或 ISO 格式)
    :param end: 结束日期范围
    :param include_recurring: 是否同时返回重复任务模板
    """
    conn = get_connection()
    cursor = conn.cursor()

    conditions = ['is_recurring = 0']  # 默认只取非重复模板的单次任务
    params = []

    if include_recurring:
        conditions = []  # 取所有任务（包括重复模板）

    if start and end:
        # 时间范围过滤：任务的开始和结束时间与查询范围有交集
        conditions.append('start_time < ? AND end_time > ?')
        params.extend([end, start])
    elif start:
        conditions.append('end_time >= ?')
        params.append(start)
    elif end:
        conditions.append('start_time <= ?')
        params.append(end)

    where_clause = ' AND '.join(conditions) if conditions else '1=1'
    query = f'SELECT * FROM tasks WHERE {where_clause} ORDER BY start_time ASC'

    cursor.execute(query, params)
    rows = cursor.fetchall()
    conn.close()

    return [dict_from_row(r) for r in rows]


def get_task(task_id):
    """获取单个任务"""
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute('SELECT * FROM tasks WHERE id = ?', (task_id,))
    row = cursor.fetchone()
    conn.close()
    return dict_from_row(row)


def create_task(data):
    """创建新任务"""
    conn = get_connection()
    cursor = conn.cursor()

    title = data.get('title', '').strip()
    if not title:
        conn.close()
        raise ValueError('任务标题不能为空')

    cursor.execute('''
        INSERT INTO tasks (title, description, start_time, end_time,
                          status, category, color, is_recurring, recurrence_rule,
                          assignee, priority, tags)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ''', (
        title,
        data.get('description', ''),
        data.get('start_time'),
        data.get('end_time'),
        data.get('status', 'pending'),
        data.get('category', 'work'),
        data.get('color', ''),
        data.get('is_recurring', 0),
        data.get('recurrence_rule'),
        data.get('assignee', ''),
        data.get('priority', 'medium'),
        data.get('tags', '[]'),
    ))

    task_id = cursor.lastrowid
    conn.commit()
    conn.close()

    return get_task(task_id)


def update_task(task_id, data):
    """更新任务"""
    existing = get_task(task_id)
    if not existing:
        raise ValueError(f'任务不存在: id={task_id}')

    conn = get_connection()
    cursor = conn.cursor()

    # 构建更新字段
    fields = {
        'title': data.get('title', existing['title']),
        'description': data.get('description', existing['description']),
        'start_time': data.get('start_time', existing['start_time']),
        'end_time': data.get('end_time', existing['end_time']),
        'status': data.get('status', existing['status']),
        'category': data.get('category', existing['category']),
        'color': data.get('color', existing['color']),
        'is_recurring': data.get('is_recurring', existing['is_recurring']),
        'recurrence_rule': data.get('recurrence_rule', existing['recurrence_rule']),
        'assignee': data.get('assignee', existing.get('assignee', '')),
        'priority': data.get('priority', existing.get('priority', 'medium')),
        'tags': data.get('tags', existing.get('tags', '[]')),
        'updated_at': datetime.now().strftime('%Y-%m-%d %H:%M:%S'),
    }

    if not fields['title'].strip():
        conn.close()
        raise ValueError('任务标题不能为空')

    set_clause = ', '.join(f'{k} = ?' for k in fields.keys())
    values = list(fields.values()) + [task_id]

    cursor.execute(f'UPDATE tasks SET {set_clause} WHERE id = ?', values)
    conn.commit()
    conn.close()

    return get_task(task_id)


def delete_task(task_id):
    """删除任务"""
    existing = get_task(task_id)
    if not existing:
        raise ValueError(f'任务不存在: id={task_id}')

    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute('DELETE FROM tasks WHERE id = ?', (task_id,))
    conn.commit()
    conn.close()

    return existing


def register_task_routes(app):
    """注册 Task 相关路由"""

    @app.route('/api/tasks', methods=['GET'])
    def api_get_tasks():
        """获取任务列表"""
        start = request.args.get('start')
        end = request.args.get('end')
        include_recurring = request.args.get('include_recurring', 'true').lower() == 'true'

        try:
            tasks = get_tasks(start=start, end=end, include_recurring=include_recurring)

            # --- 额外筛选（在内存中完成，因 get_tasks 使用动态条件不便扩展） ---

            # 按负责人筛选（支持逗号分隔多值）
            assignee = request.args.get('assignee', '').strip()
            if assignee and assignee != '__all__':
                names = [n.strip() for n in assignee.split(',') if n.strip()]
                if names:
                    tasks = [t for t in tasks if t.get('assignee', '') in names]

            # 按优先级筛选
            priority = request.args.get('priority', '').strip()
            if priority and priority in ('high', 'medium', 'low'):
                tasks = [t for t in tasks if t.get('priority') == priority]

            # 按标签筛选（支持逗号分隔多值，OR 逻辑）
            tags_filter = request.args.get('tags', '').strip()
            if tags_filter:
                tag_list = [t.strip() for t in tags_filter.split(',') if t.strip()]
                if tag_list:
                    tasks = [
                        t for t in tasks
                        if any(tag in (t.get('tags') or []) for tag in tag_list)
                    ]

            return jsonify({'success': True, 'data': tasks})
        except Exception as e:
            return jsonify({'success': False, 'error': str(e)}), 500

    @app.route('/api/tasks/<int:task_id>', methods=['GET'])
    def api_get_task(task_id):
        """获取单个任务"""
        try:
            task = get_task(task_id)
            if task:
                return jsonify({'success': True, 'data': task})
            return jsonify({'success': False, 'error': '任务不存在'}), 404
        except Exception as e:
            return jsonify({'success': False, 'error': str(e)}), 500

    @app.route('/api/tasks', methods=['POST'])
    def api_create_task():
        """创建任务"""
        try:
            from services.logger import log_action
            data = request.get_json()
            if not data:
                return jsonify({'success': False, 'error': '请求数据为空'}), 400

            # 处理 recurrence_rule JSON
            if data.get('recurrence_rule') and isinstance(data['recurrence_rule'], dict):
                import json
                data['recurrence_rule'] = json.dumps(data['recurrence_rule'], ensure_ascii=False)

            # 处理 tags JSON
            if data.get('tags') and isinstance(data['tags'], list):
                import json
                data['tags'] = json.dumps(data['tags'], ensure_ascii=False)

            task = create_task(data)
            log_action(task['id'], task['title'], 'CREATE', {'new': task})
            return jsonify({'success': True, 'data': task}), 201
        except ValueError as e:
            return jsonify({'success': False, 'error': str(e)}), 400
        except Exception as e:
            return jsonify({'success': False, 'error': str(e)}), 500

    @app.route('/api/tasks/<int:task_id>', methods=['PUT'])
    def api_update_task(task_id):
        """更新任务"""
        try:
            from services.logger import log_action
            data = request.get_json()
            if not data:
                return jsonify({'success': False, 'error': '请求数据为空'}), 400

            old_task = get_task(task_id)
            if not old_task:
                return jsonify({'success': False, 'error': '任务不存在'}), 404

            # 处理 recurrence_rule JSON
            if data.get('recurrence_rule') and isinstance(data['recurrence_rule'], dict):
                import json
                data['recurrence_rule'] = json.dumps(data['recurrence_rule'], ensure_ascii=False)

            # 处理 tags JSON
            if data.get('tags') and isinstance(data['tags'], list):
                import json
                data['tags'] = json.dumps(data['tags'], ensure_ascii=False)

            task = update_task(task_id, data)

            # 计算变更内容
            changes = {'before': old_task, 'after': task}
            log_action(task['id'], task['title'], 'UPDATE', changes)
            return jsonify({'success': True, 'data': task})
        except ValueError as e:
            return jsonify({'success': False, 'error': str(e)}), 400
        except Exception as e:
            return jsonify({'success': False, 'error': str(e)}), 500

    @app.route('/api/tasks/<int:task_id>', methods=['DELETE'])
    def api_delete_task(task_id):
        """删除任务"""
        try:
            from services.logger import log_action
            old_task = get_task(task_id)
            if not old_task:
                return jsonify({'success': False, 'error': '任务不存在'}), 404

            delete_task(task_id)
            log_action(old_task['id'], old_task['title'], 'DELETE', {'deleted': old_task})
            return jsonify({'success': True, 'data': old_task})
        except Exception as e:
            return jsonify({'success': False, 'error': str(e)}), 500

    @app.route('/api/assignees', methods=['GET'])
    def api_get_assignees():
        """获取所有人员列表"""
        try:
            conn = get_connection()
            cursor = conn.cursor()
            cursor.execute(
                "SELECT DISTINCT assignee FROM tasks "
                "WHERE assignee IS NOT NULL AND assignee != '' "
                "ORDER BY assignee"
            )
            rows = cursor.fetchall()
            conn.close()
            assignees = [row[0] for row in rows]
            return jsonify({'success': True, 'data': assignees})
        except Exception as e:
            return jsonify({'success': False, 'error': str(e)}), 500
