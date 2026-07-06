"""调度服务：冲突检测、空闲时间分析、重复任务实例生成"""

import json
from datetime import datetime, timedelta
from flask import request, jsonify
from models.task import get_tasks
from config import WORK_START_HOUR, WORK_END_HOUR, WORK_DAYS


def parse_datetime(dt_str):
    """解析日期时间字符串"""
    if not dt_str:
        return None
    # 支持多种格式
    formats = [
        '%Y-%m-%dT%H:%M:%S',
        '%Y-%m-%d %H:%M:%S',
        '%Y-%m-%dT%H:%M',
        '%Y-%m-%d %H:%M',
        '%Y-%m-%d',
    ]
    for fmt in formats:
        try:
            return datetime.strptime(dt_str, fmt)
        except ValueError:
            continue
    return None


def generate_recurring_instances(task, range_start, range_end):
    """
    根据重复任务模板生成时间范围内的实例
    :param task: 重复任务模板（dict）
    :param range_start: 范围开始日期
    :param range_end: 范围结束日期
    :return: 实例列表
    """
    rule = task.get('recurrence_rule')
    if not rule:
        return []

    if isinstance(rule, str):
        try:
            rule = json.loads(rule)
        except json.JSONDecodeError:
            return []

    frequency = rule.get('frequency', 'weekly')  # daily / weekly / monthly
    interval = rule.get('interval', 1)            # 间隔（每N天/周/月）
    days_of_week = rule.get('days_of_week', [])   # [0,2,4] = 周一,三,五 (仅weekly)
    days_of_month = rule.get('days_of_month', []) # [1,15] = 每月1日和15日 (仅monthly)
    rule_end_date_str = rule.get('end_date')       # 重复截止日期字符串

    range_end_dt = parse_datetime(range_end)
    if not range_end_dt:
        return []

    # 确定重复截止日期（datetime 对象）
    if rule_end_date_str:
        rule_end_date_dt = parse_datetime(rule_end_date_str)
        if rule_end_date_dt:
            rule_end_date_dt = min(rule_end_date_dt, range_end_dt)
        else:
            rule_end_date_dt = range_end_dt
    else:
        rule_end_date_dt = range_end_dt

    # 原始任务的时间信息
    orig_start = parse_datetime(task['start_time'])
    orig_end = parse_datetime(task['end_time'])
    if not orig_start or not orig_end:
        return []

    duration = orig_end - orig_start
    instances = []

    if frequency == 'daily':
        # 每天重复
        delta = timedelta(days=interval)
        cursor = orig_start
        while cursor <= range_end_dt:
            instance_start = cursor
            instance_end = cursor + duration
            # 检查是否超过截止日期
            if rule_end_date_dt and instance_start.date() > rule_end_date_dt.date():
                break
            if instance_start.date() >= orig_start.date() and instance_start != orig_start:
                instances.append({
                    'id': f"rec_{task['id']}_{instance_start.strftime('%Y%m%d%H%M')}",
                    'title': task['title'],
                    'description': task['description'],
                    'start_time': instance_start.strftime('%Y-%m-%dT%H:%M:%S'),
                    'end_time': instance_end.strftime('%Y-%m-%dT%H:%M:%S'),
                    'status': task['status'],
                    'category': task['category'],
                    'color': task['color'],
                    'is_recurring_instance': True,
                    'template_id': task['id'],
                    'assignee': task.get('assignee', ''),
                    'priority': task.get('priority', 'medium'),
                    'tags': task.get('tags', '[]'),
                })
            cursor += delta

    elif frequency == 'weekly':
        # 每周指定星期几重复
        if not days_of_week:
            days_of_week = [orig_start.weekday()]  # 默认与原始任务同星期
        week_start = orig_start.date()
        while week_start <= range_end_dt.date():
            # 检查是否超过截止日期
            if rule_end_date_dt and week_start > rule_end_date_dt.date():
                break
            for dow in sorted(days_of_week):
                target_date = week_start + timedelta(days=(dow - week_start.weekday()) % 7)
                instance_start = datetime.combine(target_date, orig_start.time())
                instance_end = instance_start + duration
                if instance_start > range_end_dt:
                    continue
                if instance_start.date() >= orig_start.date() and instance_start != orig_start:
                    instances.append({
                        'id': f"rec_{task['id']}_{instance_start.strftime('%Y%m%d%H%M')}",
                        'title': task['title'],
                        'description': task['description'],
                        'start_time': instance_start.strftime('%Y-%m-%dT%H:%M:%S'),
                        'end_time': instance_end.strftime('%Y-%m-%dT%H:%M:%S'),
                        'status': task['status'],
                        'category': task['category'],
                        'color': task['color'],
                        'is_recurring_instance': True,
                        'template_id': task['id'],
                        'assignee': task.get('assignee', ''),
                        'priority': task.get('priority', 'medium'),
                        'tags': task.get('tags', '[]'),
                    })
            week_start += timedelta(days=7 * interval)

    elif frequency == 'monthly':
        # 每月指定日期重复
        if not days_of_month:
            days_of_month = [orig_start.day]
        cursor = orig_start
        while cursor <= range_end_dt:
            if rule_end_date_dt and cursor.date() > rule_end_date_dt.date():
                break
            for dom in sorted(days_of_month):
                try:
                    instance_start = cursor.replace(day=min(dom, 28))
                    instance_start = datetime.combine(instance_start.date(), orig_start.time())
                    instance_end = instance_start + duration
                    if instance_start > range_end_dt:
                        continue
                    if instance_start.date() >= orig_start.date() and instance_start != orig_start:
                        instances.append({
                            'id': f"rec_{task['id']}_{instance_start.strftime('%Y%m%d%H%M')}",
                            'title': task['title'],
                            'description': task['description'],
                            'start_time': instance_start.strftime('%Y-%m-%dT%H:%M:%S'),
                            'end_time': instance_end.strftime('%Y-%m-%dT%H:%M:%S'),
                            'status': task['status'],
                            'category': task['category'],
                            'color': task['color'],
                            'is_recurring_instance': True,
                            'template_id': task['id'],
                            'assignee': task.get('assignee', ''),
                            'priority': task.get('priority', 'medium'),
                            'tags': task.get('tags', '[]'),
                        })
                except ValueError:
                    continue
            # 移动到下个月
            month = cursor.month + interval
            year = cursor.year + (month - 1) // 12
            month = (month - 1) % 12 + 1
            try:
                cursor = cursor.replace(year=year, month=month)
            except ValueError:
                cursor += timedelta(days=30 * interval)

    return instances


def get_all_tasks_in_range(start, end):
    """
    获取指定范围内的所有任务（包括重复任务实例）
    :param start: 开始日期字符串
    :param end: 结束日期字符串
    :return: 任务列表（包含生成的重复实例）
    """
    tasks = get_tasks(start=start, end=end, include_recurring=True)
    all_tasks = []

    for task in tasks:
        if task.get('is_recurring') and task.get('recurrence_rule'):
            # 是重复任务模板：保留模板自身 + 生成实例
            all_tasks.append(task)
            instances = generate_recurring_instances(task, start, end)
            all_tasks.extend(instances)
        else:
            all_tasks.append(task)

    # 按开始时间排序
    all_tasks.sort(key=lambda t: t['start_time'])
    return all_tasks


def detect_conflicts(start, end):
    """
    检测指定范围内的任务时间冲突
    :param start: 开始日期
    :param end: 结束日期
    :return: 冲突信息列表
    """
    tasks = get_all_tasks_in_range(start, end)
    conflicts = []

    for i in range(len(tasks)):
        for j in range(i + 1, len(tasks)):
            t1 = tasks[i]
            t2 = tasks[j]

            # 跳过重复模板自身之间的比较
            if t1.get('is_recurring') and t2.get('is_recurring'):
                continue

            s1 = parse_datetime(t1['start_time'])
            e1 = parse_datetime(t1['end_time'])
            s2 = parse_datetime(t2['start_time'])
            e2 = parse_datetime(t2['end_time'])

            if not all([s1, e1, s2, e2]):
                continue

            # 检测重叠: max(start1, start2) < min(end1, end2)
            overlap_start = max(s1, s2)
            overlap_end = min(e1, e2)

            if overlap_start < overlap_end:
                overlap_minutes = int((overlap_end - overlap_start).total_seconds() / 60)
                conflicts.append({
                    'task1': {
                        'id': t1['id'],
                        'title': t1['title'],
                        'start_time': t1['start_time'],
                        'end_time': t1['end_time'],
                        'color': t1.get('color', ''),
                    },
                    'task2': {
                        'id': t2['id'],
                        'title': t2['title'],
                        'start_time': t2['start_time'],
                        'end_time': t2['end_time'],
                        'color': t2.get('color', ''),
                    },
                    'overlap_start': overlap_start.strftime('%Y-%m-%dT%H:%M:%S'),
                    'overlap_end': overlap_end.strftime('%Y-%m-%dT%H:%M:%S'),
                    'overlap_minutes': overlap_minutes,
                })

    return conflicts


def find_free_time(date_str, work_start=None, work_end=None, tasks=None):
    """
    查找指定日期的空闲时间段
    :param date_str: 日期字符串 (YYYY-MM-DD)
    :param work_start: 工作开始小时（可选，默认使用配置）
    :param work_end: 工作结束小时（可选，默认使用配置）
    :param tasks: 可选，传入预筛选的任务列表（用于按人员计算空闲时间）
    :return: 空闲时段列表
    """
    if work_start is None:
        work_start = WORK_START_HOUR
    if work_end is None:
        work_end = WORK_END_HOUR

    date = parse_datetime(date_str)
    if not date:
        try:
            date = datetime.strptime(date_str, '%Y-%m-%d')
        except ValueError:
            return []

    day_start = date.replace(hour=work_start, minute=0, second=0, microsecond=0)
    day_end = date.replace(hour=work_end, minute=0, second=0, microsecond=0)

    # 使用传入的任务列表，或获取当天所有任务
    if tasks is None:
        range_start = day_start.strftime('%Y-%m-%d %H:%M:%S')
        range_end = day_end.strftime('%Y-%m-%d %H:%M:%S')
        tasks = get_all_tasks_in_range(range_start, range_end)

    # 过滤当天的任务并转换为时间段
    occupied = []
    for t in tasks:
        s = parse_datetime(t['start_time'])
        e = parse_datetime(t['end_time'])
        if s and e:
            s = max(s, day_start)
            e = min(e, day_end)
            if s < e:
                occupied.append((s, e))

    # 合并重叠的时间段
    occupied.sort(key=lambda x: x[0])
    merged = []
    for s, e in occupied:
        if merged and s <= merged[-1][1]:
            merged[-1] = (merged[-1][0], max(merged[-1][1], e))
        else:
            merged.append((s, e))

    # 找出空闲时段
    free_slots = []
    cursor = day_start

    for s, e in merged:
        if cursor < s:
            gap_minutes = int((s - cursor).total_seconds() / 60)
            free_slots.append({
                'start': cursor.strftime('%Y-%m-%dT%H:%M:%S'),
                'end': s.strftime('%Y-%m-%dT%H:%M:%S'),
                'duration_minutes': gap_minutes,
                'duration_display': f"{gap_minutes // 60}小时{gap_minutes % 60}分钟",
            })
        cursor = max(cursor, e)

    if cursor < day_end:
        gap_minutes = int((day_end - cursor).total_seconds() / 60)
        free_slots.append({
            'start': cursor.strftime('%Y-%m-%dT%H:%M:%S'),
            'end': day_end.strftime('%Y-%m-%dT%H:%M:%S'),
            'duration_minutes': gap_minutes,
            'duration_display': f"{gap_minutes // 60}小时{gap_minutes % 60}分钟",
        })

    return free_slots


def register_scheduler_routes(app):
    """注册调度相关路由"""

    @app.route('/api/conflicts', methods=['GET'])
    def api_conflicts():
        """检测时间冲突"""
        start = request.args.get('start', '')
        end = request.args.get('end', '')

        if not start or not end:
            return jsonify({'success': False, 'error': '请提供 start 和 end 参数'}), 400

        try:
            conflicts = detect_conflicts(start, end)
            return jsonify({
                'success': True,
                'data': {
                    'conflicts': conflicts,
                    'count': len(conflicts),
                }
            })
        except Exception as e:
            return jsonify({'success': False, 'error': str(e)}), 500

    @app.route('/api/freetime', methods=['GET'])
    def api_free_time():
        """查询空闲时间"""
        date = request.args.get('date', '')
        work_start = request.args.get('work_start', type=int)
        work_end = request.args.get('work_end', type=int)

        if not date:
            return jsonify({'success': False, 'error': '请提供 date 参数 (YYYY-MM-DD)'}), 400

        try:
            slots = find_free_time(date, work_start=work_start, work_end=work_end)
            total_free = sum(s['duration_minutes'] for s in slots)
            return jsonify({
                'success': True,
                'data': {
                    'date': date,
                    'free_slots': slots,
                    'total_free_minutes': total_free,
                    'total_free_display': f"{total_free // 60}小时{total_free % 60}分钟",
                }
            })
        except Exception as e:
            return jsonify({'success': False, 'error': str(e)}), 500

    @app.route('/api/tasks/recurring', methods=['GET'])
    def api_recurring_tasks():
        """获取重复任务模板列表"""
        try:
            tasks = get_tasks(include_recurring=True)
            recurring = [t for t in tasks if t.get('is_recurring')]
            return jsonify({'success': True, 'data': recurring})
        except Exception as e:
            return jsonify({'success': False, 'error': str(e)}), 500

    @app.route('/api/compare', methods=['GET'])
    def api_compare():
        """人员时间比较：获取多人的日程和空闲时段"""
        assignees_str = request.args.get('assignees', '')
        date_str = request.args.get('date', '')

        if not assignees_str or not date_str:
            return jsonify({'success': False, 'error': '请提供 assignees 和 date 参数'}), 400

        names = [n.strip() for n in assignees_str.split(',') if n.strip()]
        if not names:
            return jsonify({'success': False, 'error': '请提供至少一个人员姓名'}), 400

        try:
            # 解析日期，构建当天范围
            day_start = f"{date_str} 00:00:00"
            day_end = f"{date_str} 23:59:59"

            # 获取当天所有任务
            all_tasks = get_all_tasks_in_range(day_start, day_end)

            # 按人员分组
            result = []
            color_palette = [
                '#00c6ff', '#7c5cfc', '#ff6b6b', '#2ed573', '#ffa502',
                '#ff6ec7', '#00d2a0', '#ffd93d', '#6c5ce7', '#a29bfe',
                '#48dbfb', '#ff9ff3', '#feca57', '#54a0ff', '#5f27cd',
            ]

            for idx, name in enumerate(names):
                # 筛选该人员的任务
                person_tasks = [
                    t for t in all_tasks
                    if t.get('assignee', '') == name
                    and not t.get('is_recurring')  # 排除重复模板本身
                ]

                # 计算该人员的空闲时段（仅基于该人员的任务）
                free_slots = find_free_time(date_str, tasks=person_tasks)

                # 计算忙碌/空闲时长
                busy_minutes = sum(
                    int((parse_datetime(t['end_time']) - parse_datetime(t['start_time'])).total_seconds() / 60)
                    for t in person_tasks
                    if parse_datetime(t['start_time']) and parse_datetime(t['end_time'])
                )
                work_total = (WORK_END_HOUR - WORK_START_HOUR) * 60
                free_minutes = max(0, work_total - busy_minutes)

                result.append({
                    'name': name,
                    'color': color_palette[idx % len(color_palette)],
                    'tasks': person_tasks,
                    'free_slots': free_slots,
                    'busy_minutes': busy_minutes,
                    'free_minutes': free_minutes,
                    'task_count': len(person_tasks),
                })

            return jsonify({'success': True, 'data': {
                'date': date_str,
                'assignees': result,
            }})
        except Exception as e:
            return jsonify({'success': False, 'error': str(e)}), 500
