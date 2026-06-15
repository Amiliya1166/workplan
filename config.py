"""应用配置模块"""

import os

# 项目根目录
BASE_DIR = os.path.dirname(os.path.abspath(__file__))

# 数据库配置
DATABASE_PATH = os.path.join(BASE_DIR, 'data', 'workplan.db')

# 日志配置
LOG_DIR = os.path.join(BASE_DIR, 'logs')
LOG_FILE = os.path.join(LOG_DIR, 'app.log')
LOG_LEVEL = 'INFO'
LOG_FORMAT = '%(asctime)s [%(levelname)s] %(message)s'
LOG_MAX_BYTES = 10 * 1024 * 1024  # 10MB 轮转
LOG_BACKUP_COUNT = 5

# Flask 配置
FLASK_HOST = '127.0.0.1'
FLASK_PORT = 5000
FLASK_DEBUG = True

# 工作时间配置（用于空闲时间分析）
WORK_START_HOUR = 8   # 工作日开始时间
WORK_END_HOUR = 20    # 工作日结束时间
WORK_DAYS = [0, 1, 2, 3, 4, 5, 6]  # 0=周一, 6=周日

# 任务分类默认颜色
CATEGORY_COLORS = {
    'work': '#4A90D9',
    'meeting': '#E85D75',
    'personal': '#50C878',
    'other': '#8E8E93',
}

# 任务优先级配置
PRIORITY_LEVELS = {
    'high': '高',
    'medium': '中',
    'low': '低',
}

PRIORITY_COLORS = {
    'high': '#E85D75',    # 红色 — 紧急
    'medium': '#F5A623',  # 橙色 — 中等
    'low': '#8E8E93',     # 灰色 — 低
}

# 默认标签
DEFAULT_TAGS = ['工作', '生活']
