"""Flask 应用入口"""

from flask import Flask, jsonify, render_template
from database.db import init_db
from config import FLASK_HOST, FLASK_PORT, FLASK_DEBUG
from models.task import register_task_routes
from services.logger import register_history_routes
from services.scheduler import register_scheduler_routes

app = Flask(__name__)


@app.route('/')
def index():
    """首页"""
    return render_template('index.html')


@app.route('/api/health')
def health_check():
    """健康检查接口"""
    return jsonify({'status': 'ok', 'message': '服务运行正常'})


def main():
    """应用启动入口"""
    # 初始化数据库
    init_db()

    # 注册路由
    register_task_routes(app)
    register_history_routes(app)
    register_scheduler_routes(app)

    print(f"\n{'='*50}")
    print(f"  个人工作安排软件")
    print(f"  请在浏览器中访问: http://{FLASK_HOST}:{FLASK_PORT}")
    print(f"{'='*50}\n")

    app.run(host=FLASK_HOST, port=FLASK_PORT, debug=FLASK_DEBUG)


if __name__ == '__main__':
    main()
