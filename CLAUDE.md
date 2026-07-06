# 个人工作安排软件 — 项目规范

## 项目概述

一个本地运行的个人工作安排管理 Web 应用。通过 Python Flask 后端 + SQLite 数据库 + 浏览器前端实现任务管理、冲突检测（可人工通过并创建并行任务）、空闲时间查找、多人工作计划、标签系统和变更日志功能。

## 技术栈

- **后端**: Python 3 + Flask
- **数据库**: SQLite（本地文件存储，零配置）
- **前端**: 原生 HTML5 + CSS3 + Vanilla JS + FullCalendar v6 (CDN)
- **日志**: Python logging 模块（文件轮转）
- **运行方式**: `start.bat` 双击启动，浏览器访问 `http://127.0.0.1:5000`

## 项目结构

```
workplan/
├── app.py                    # Flask 应用入口，路由注册
├── config.py                 # 配置项
├── requirements.txt          # 依赖：flask
├── start.bat                 # Windows 启动脚本
├── CLAUDE.md                 # 本文件：项目规范
├── database/
│   ├── __init__.py
│   └── db.py                 # SQLite 连接、建表
├── models/
│   ├── __init__.py
│   └── task.py               # Task 模型与 CRUD + 路由注册
├── services/
│   ├── __init__.py
│   ├── scheduler.py          # 冲突检测、空闲时间、重复任务实例生成
│   └── logger.py             # 变更日志记录 + 路由注册
├── static/
│   ├── css/style.css
│   └── js/app.js
├── templates/
│   └── index.html            # 主页面
├── logs/                     # 运行日志（自动创建）
└── data/                     # SQLite 数据库文件（自动创建）
```

## 数据库设计

### tasks 表
| 字段 | 类型 | 说明 |
|------|------|------|
| id | INTEGER PK | 主键 |
| title | TEXT NOT NULL | 任务标题 |
| description | TEXT | 描述 |
| start_time | DATETIME NOT NULL | 开始时间 |
| end_time | DATETIME NOT NULL | 结束时间 |
| status | TEXT | pending/in_progress/completed |
| category | TEXT | work/meeting/personal/other |
| color | TEXT | 自定义颜色 hex |
| is_recurring | INTEGER | 是否重复任务模板 |
| recurrence_rule | TEXT | JSON 重复规则 |
| assignee | TEXT | 负责人姓名（默认为''） |
| priority | TEXT | high/medium/low（默认为medium） |
| tags | TEXT | JSON 数组，如 ["工作","项目A"]（默认为[]） |
| created_at | DATETIME | 创建时间 |
| updated_at | DATETIME | 更新时间 |

### task_history 表
| 字段 | 类型 | 说明 |
|------|------|------|
| id | INTEGER PK | 主键 |
| task_id | INTEGER | 关联任务ID |
| task_title | TEXT | 任务标题 |
| action | TEXT | CREATE/UPDATE/DELETE |
| changes | TEXT | JSON变更详情 |
| changed_at | DATETIME | 变更时间 |

## API 接口

| 方法 | 路由 | 说明 |
|------|------|------|
| GET | `/` | 主页面 |
| GET | `/api/health` | 健康检查 |
| GET | `/api/tasks` | 任务列表（?start=&end=&assignee=&priority=&tags=） |
| POST | `/api/tasks` | 创建任务 |
| GET | `/api/tasks/<id>` | 任务详情 |
| PUT | `/api/tasks/<id>` | 更新任务 |
| DELETE | `/api/tasks/<id>` | 删除任务 |
| GET | `/api/conflicts` | 冲突检测（?start=&end=） |
| GET | `/api/freetime` | 空闲时间（?date=） |
| GET | `/api/history` | 变更日志（?page=&page_size=） |
| GET | `/api/tasks/recurring` | 重复任务模板列表 |
| GET | `/api/assignees` | 获取所有人员列表 |

## 核心业务逻辑

### 冲突检测与并行任务
- 获取范围内所有任务（含重复实例），按开始时间排序
- 两两比较：`max(start1, start2) < min(end1, end2)` 即存在重叠
- 返回冲突对列表，含重叠时长
- **并行任务支持**：冲突检测为软警告机制，创建任务时若检测到冲突会弹出提示，用户可选择"忽略冲突并保存"来创建并行（时间重叠）的活动

### 多人工作计划
- 每个任务可通过 `assignee` 字段指定负责人
- 顶部筛选器支持按人员过滤视图（默认显示全部人员）
- 可选择特定人员查看其专属计划，也可选择多人合并显示
- 人员列表自动从已有任务中提取

### 任务优先级
- 三个级别：高(high)/中(medium)/低(low)
- 日/周视图中通过左边框颜色区分：红色(高)、橙色(中)、灰色(低)
- 并行任务场景下优先级尤为重要——帮助判断同一时段多个任务的关注顺序

### 标签系统
- 默认标签：工作、生活
- 支持自定义标签（创建任务时输入新标签名，回车添加）
- 任务可同时拥有多个标签
- 侧边栏标签筛选面板：按标签过滤日历显示
- 标签存储为 JSON 数组格式

### 空闲时间查找
- 默认工作时段 08:00-20:00（可在 config.py 配置）
- 获取当天任务，合并重叠时段
- 计算任务间的空白间隙

### 重复任务
- 存储模板 + 重复规则，不展开存储实例
- 查询时根据规则动态生成：daily/weekly/monthly
- 支持 interval 间隔、days_of_week、days_of_month
- 重复实例继承模板的 assignee、priority、tags

### 变更日志
- 每次 CRUD 自动写入 task_history 表
- 同时写入 logs/app.log（带轮转）

## 配置项（config.py）

- `WORK_START_HOUR` / `WORK_END_HOUR`: 工作日时段
- `WORK_DAYS`: 工作日定义
- `CATEGORY_COLORS`: 分类颜色映射
- `PRIORITY_LEVELS` / `PRIORITY_COLORS`: 优先级级别与颜色
- `DEFAULT_TAGS`: 默认标签列表
- `FLASK_HOST` / `FLASK_PORT`: 服务地址
- `LOG_*`: 日志配置

## 编码规范

1. 后端使用 Python 标准库 + Flask，避免引入重型框架
2. 前端使用原生 JS，不依赖构建工具
3. API 返回统一 JSON 格式：`{"success": bool, "data": ..., "error": ...}`
4. 时间格式统一使用 `YYYY-MM-DD HH:MM:SS`（存储）和 ISO 8601（API交换）
5. 所有数据库操作在 `database/db.py` 管理连接，其他模块通过 `get_connection()` 获取
6. 变更日志在 CRUD 操作的路由层记录，不在模型层（保持模型纯净）
7. 数据库迁移通过 `migrate_db()` 实现，兼容旧数据库（检查缺失列后 ALTER TABLE ADD COLUMN）

## 启动方式

```bash
# 方式1：双击 start.bat
# 方式2：命令行
pip install flask
python app.py
# 浏览器访问 http://127.0.0.1:5000
```

## 特殊要求

- 每一次添加新功能，或对功能进行修改、调整、更新等，均需形成markdown文件，并保存至version文件夹中，同时需要在README.md中说明
- 每一次对项目修改后的新版本均要确保记录在git仓库中
- 当未来可拓展功能中的功能在版本更新中实现了，需要自动删除本文件中未来可拓展功能中的相关内容


## 未来可扩展功能

- 任务提醒/通知
- 数据导出（CSV/JSON）
- 多日历视图（月视图、列表视图）
- 周末/节假日特殊处理
- 数据备份与恢复
