/**
 * 个人工作安排软件 — 前端主逻辑
 */

// ============================================================
// 常量
// ============================================================
const API_BASE = '/api';
const CATEGORY_COLORS = {
    work: '#4A90D9',
    meeting: '#E85D75',
    personal: '#50C878',
    other: '#8E8E93',
};
const PRIORITY_COLORS = {
    high: '#E85D75',
    medium: '#F5A623',
    low: '#8E8E93',
};
const PRIORITY_LABELS = {
    high: '高',
    medium: '中',
    low: '低',
};

// ============================================================
// 全局状态
// ============================================================
let calendar = null;
let editingTaskId = null;       // 当前正在编辑的任务 ID（null 表示新建）
let pendingStartTime = null;    // 从日历点击传入的预设开始时间
let pendingEndTime = null;      // 从日历点击传入的预设结束时间
let pendingConflictTaskData = null;  // 冲突待确认的任务数据

// ============================================================
// DOM 引用
// ============================================================
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

// ============================================================
// 工具函数
// ============================================================
function formatDateTime(isoStr) {
    if (!isoStr) return '';
    // 将 ISO 格式转为 YYYY-MM-DDTHH:MM 格式（datetime-local input 需要）
    return isoStr.replace(' ', 'T').substring(0, 16);
}

function formatDisplay(dt) {
    if (!dt) return '';
    const d = new Date(dt);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * 将 datetime-local input 值转为后端需要的格式
 */
function inputToISO(inputVal) {
    if (!inputVal) return '';
    return inputVal.replace('T', ' ') + ':00';
}

/**
 * 将后端日期时间转为 datetime-local input 值
 */
function isoToInput(isoStr) {
    if (!isoStr) return '';
    return isoStr.replace(' ', 'T').substring(0, 16);
}

// ============================================================
// API 调用
// ============================================================
async function apiGetTasks(start, end) {
    const params = new URLSearchParams();
    if (start) params.set('start', start);
    if (end) params.set('end', end);
    params.set('include_recurring', 'true');

    // 人员筛选
    const assignee = $('#assignee-filter').value;
    if (assignee && assignee !== '__all__') {
        params.set('assignee', assignee);
    }

    // 标签筛选
    const activeTags = getActiveTagFilters();
    if (activeTags.length > 0) {
        params.set('tags', activeTags.join(','));
    }

    const res = await fetch(`${API_BASE}/tasks?${params}`);
    const json = await res.json();
    if (!json.success) throw new Error(json.error);
    return json.data;
}

async function apiGetConflicts(start, end) {
    const params = new URLSearchParams({ start, end });
    const res = await fetch(`${API_BASE}/conflicts?${params}`);
    const json = await res.json();
    if (!json.success) throw new Error(json.error);
    return json.data;
}

async function apiGetFreeTime(date) {
    const params = new URLSearchParams({ date });
    const res = await fetch(`${API_BASE}/freetime?${params}`);
    const json = await res.json();
    if (!json.success) throw new Error(json.error);
    return json.data;
}

async function apiSaveTask(taskData) {
    const method = editingTaskId ? 'PUT' : 'POST';
    const url = editingTaskId ? `${API_BASE}/tasks/${editingTaskId}` : `${API_BASE}/tasks`;

    const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(taskData),
    });
    const json = await res.json();
    if (!json.success) throw new Error(json.error);
    return json.data;
}

async function apiDeleteTask(taskId) {
    const res = await fetch(`${API_BASE}/tasks/${taskId}`, { method: 'DELETE' });
    const json = await res.json();
    if (!json.success) throw new Error(json.error);
    return json.data;
}

async function apiGetHistory(page = 1) {
    const res = await fetch(`${API_BASE}/history?page=${page}&page_size=30`);
    const json = await res.json();
    if (!json.success) throw new Error(json.error);
    return json.data;
}

// ============================================================
// 日历初始化
// ============================================================
function initCalendar() {
    const calendarEl = document.getElementById('calendar');

    calendar = new FullCalendar.Calendar(calendarEl, {
        initialView: 'timeGridDay',
        headerToolbar: {
            left: 'prev,next today',
            center: 'title',
            right: 'timeGridDay,dayGridWeek',
        },
        buttonText: {
            today: '今天',
            timeGridDay: '日视图',
            dayGridWeek: '周视图',
        },
        locale: 'zh-cn',
        allDaySlot: false,
        slotMinTime: '06:00:00',
        slotMaxTime: '22:00:00',
        height: '100%',
        nowIndicator: true,
        editable: false,
        selectable: true,
        selectMirror: true,
        select: handleDateSelect,
        eventClick: handleEventClick,
        events: fetchEvents,
        eventDidMount: handleEventMount,
        datesSet: handleDatesChange,
    });

    calendar.render();
}

/**
 * FullCalendar 事件源：从后端加载任务
 */
async function fetchEvents(info, successCallback, failureCallback) {
    try {
        const startStr = info.startStr.substring(0, 10);
        const endStr = info.endStr.substring(0, 10);

        const tasks = await apiGetTasks(startStr, endStr);

        const events = tasks.map(task => {
            // 事件标题：带负责人前缀
            const displayTitle = task.assignee ? `[${task.assignee}] ${task.title}` : task.title;

            return {
                id: task.id,
                title: displayTitle,
                start: task.start_time,
                end: task.end_time,
                backgroundColor: task.color || CATEGORY_COLORS[task.category] || CATEGORY_COLORS.other,
                borderColor: task.color || CATEGORY_COLORS[task.category] || CATEGORY_COLORS.other,
                extendedProps: {
                    description: task.description,
                    status: task.status,
                    category: task.category,
                    isRecurring: task.is_recurring,
                    isRecurringInstance: task.is_recurring_instance,
                    recurrenceRule: task.recurrence_rule,
                    templateId: task.template_id,
                    assignee: task.assignee || '',
                    priority: task.priority || 'medium',
                    tags: task.tags || [],
                },
                classNames: [
                    task.is_recurring || task.is_recurring_instance ? 'recurring-event' : '',
                    'priority-' + (task.priority || 'medium'),
                ].filter(Boolean),
            };
        });

        successCallback(events);
    } catch (err) {
        console.error('加载任务失败:', err);
        failureCallback(err);
    }
}

/**
 * 事件渲染后添加冲突样式
 */
function handleEventMount(info) {
    // 冲突标记将在 loadConflicts 中统一处理
}

/**
 * 点击日历空白区域 — 创建任务
 */
function handleDateSelect(selectInfo) {
    pendingStartTime = isoToInput(selectInfo.startStr);
    pendingEndTime = isoToInput(selectInfo.endStr);
    openTaskModal(null);
}

/**
 * 点击已有事件 — 编辑任务
 */
function handleEventClick(clickInfo) {
    const taskId = clickInfo.event.id;

    // 如果是重复任务实例，打开模板
    const props = clickInfo.event.extendedProps;
    if (props.isRecurringInstance && props.templateId) {
        openTaskModal(props.templateId);
    } else {
        openTaskModal(taskId);
    }
}

/**
 * 日期范围变化时刷新冲突和空闲时间
 */
function handleDatesChange(dateInfo) {
    loadConflicts(dateInfo.startStr, dateInfo.endStr);

    // 日视图时加载空闲时间
    if (dateInfo.view.type === 'timeGridDay') {
        loadFreeTime(dateInfo.startStr.substring(0, 10));
    } else {
        // 周视图时清空空闲时间
        $('#freetime-list').innerHTML = '<p class="empty-hint">切换到日视图查看空闲时段</p>';
    }
}

// ============================================================
// 冲突检测加载
// ============================================================
async function loadConflicts(startStr, endStr) {
    try {
        const start = startStr.substring(0, 10);
        const end = endStr.substring(0, 10);
        const data = await apiGetConflicts(start, end);

        const countEl = $('#conflict-count');
        const listEl = $('#conflict-list');
        countEl.textContent = data.count;

        if (data.count === 0) {
            listEl.innerHTML = '<p class="empty-hint">✅ 暂无时间冲突</p>';
        } else {
            listEl.innerHTML = data.conflicts.map(c => `
                <div class="conflict-item">
                    <div class="task-names">"${c.task1.title}" ⚡ "${c.task2.title}"</div>
                    <div class="overlap-info">
                        重叠 ${c.overlap_minutes} 分钟<br>
                        ${formatDisplay(c.overlap_start)} ~ ${formatDisplay(c.overlap_end)}
                    </div>
                </div>
            `).join('');
        }

        // 在日历上标记冲突事件
        markConflictEvents(data.conflicts);
    } catch (err) {
        console.error('加载冲突失败:', err);
    }
}

function markConflictEvents(conflicts) {
    if (!calendar) return;

    // 清除所有冲突标记
    calendar.getEvents().forEach(event => {
        event.setProp('classNames', event.extendedProps.isRecurring || event.extendedProps.isRecurringInstance ? ['recurring-event'] : []);
    });

    // 收集冲突的任务 ID
    const conflictIds = new Set();
    conflicts.forEach(c => {
        conflictIds.add(String(c.task1.id));
        conflictIds.add(String(c.task2.id));
    });

    // 添加冲突样式
    conflictIds.forEach(id => {
        const event = calendar.getEventById(id);
        if (event) {
            const classes = event.classNames.concat(['conflict-event']);
            event.setProp('classNames', classes);
        }
    });
}

// ============================================================
// 空闲时间加载
// ============================================================
async function loadFreeTime(dateStr) {
    try {
        const data = await apiGetFreeTime(dateStr);
        const listEl = $('#freetime-list');

        if (data.free_slots.length === 0) {
            listEl.innerHTML = '<p class="empty-hint">当天无空闲时段</p>';
        } else {
            listEl.innerHTML = `
                <div style="margin-bottom:8px;font-weight:600;color:var(--primary);">
                    今日空闲合计: ${data.total_free_display}
                </div>
                ${data.free_slots.map(s => `
                    <div class="freetime-item">
                        <div class="time-range">${formatDisplay(s.start)} ~ ${formatDisplay(s.end)}</div>
                        <div class="duration">时长: ${s.duration_display}</div>
                    </div>
                `).join('')}
            `;
        }
    } catch (err) {
        console.error('加载空闲时间失败:', err);
    }
}

// ============================================================
// 人员列表加载
// ============================================================
async function loadAssignees() {
    try {
        const res = await fetch(`${API_BASE}/assignees`);
        const json = await res.json();
        if (!json.success) return;

        const assignees = json.data;

        // 更新筛选下拉框
        const filter = $('#assignee-filter');
        const currentValue = filter.value;
        filter.innerHTML = '<option value="__all__">👥 全部人员</option>';
        assignees.forEach(a => {
            filter.innerHTML += `<option value="${escapeHtml(a)}">${escapeHtml(a)}</option>`;
        });
        filter.value = currentValue;

        // 更新表单 datalist
        const datalist = $('#assignee-list');
        datalist.innerHTML = assignees.map(a => `<option value="${escapeHtml(a)}">`).join('');
    } catch (err) {
        console.error('加载人员列表失败:', err);
    }
}

// ============================================================
// 标签筛选
// ============================================================
function getActiveTagFilters() {
    const tags = [];
    $$('#tag-filter input:checked').forEach(cb => tags.push(cb.value));
    return tags;
}

function initTagSelector() {
    // 表单标签 chip 点击切换
    $$('#tag-selector .tag-chip').forEach(chip => {
        chip.addEventListener('click', () => {
            const cb = chip.querySelector('input');
            cb.checked = !cb.checked;
            chip.classList.toggle('active', cb.checked);
        });
    });

    // 自定义标签输入（回车创建）
    $('#tag-custom-input').addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            const val = e.target.value.trim();
            if (val && !document.querySelector(`#tag-selector [data-tag="${escapeHtml(val)}"]`)) {
                addTagChip(val, true);
            }
            e.target.value = '';
        }
    });

    // 侧边栏筛选芯片
    $$('#tag-filter .tag-chip').forEach(chip => {
        chip.addEventListener('click', () => {
            const cb = chip.querySelector('input');
            cb.checked = !cb.checked;
            chip.classList.toggle('active', cb.checked);
            // 刷新日历以应用筛选
            if (calendar) calendar.refetchEvents();
        });
    });
}

function addTagChip(tagName, checked) {
    const chip = document.createElement('label');
    chip.className = 'tag-chip' + (checked ? ' active' : '');
    chip.dataset.tag = tagName;
    chip.innerHTML = `<input type="checkbox" value="${escapeHtml(tagName)}"${checked ? ' checked' : ''}> ${escapeHtml(tagName)}`;
    chip.addEventListener('click', () => {
        const cb = chip.querySelector('input');
        cb.checked = !cb.checked;
        chip.classList.toggle('active', cb.checked);
    });
    $('#tag-custom-input').before(chip);
}

function getSelectedTags() {
    const tags = [];
    $$('#tag-selector input[type="checkbox"]:checked').forEach(cb => tags.push(cb.value));
    return tags;
}

function setSelectedTags(tags) {
    // 清除所有选中
    $$('#tag-selector .tag-chip').forEach(chip => {
        const cb = chip.querySelector('input');
        cb.checked = false;
        chip.classList.remove('active');
    });

    // 删除所有自定义 chip（保留预定义）
    $$('#tag-selector .tag-chip').forEach(chip => {
        const tagVal = chip.dataset.tag;
        if (tagVal !== '工作' && tagVal !== '生活') {
            chip.remove();
        }
    });

    (tags || []).forEach(tag => {
        const chip = document.querySelector(`#tag-selector [data-tag="${escapeHtml(tag)}"]`);
        if (chip) {
            chip.querySelector('input').checked = true;
            chip.classList.add('active');
        } else {
            addTagChip(tag, true);
        }
    });
}

// ============================================================
// 任务模态框
// ============================================================
function openTaskModal(taskId) {
    editingTaskId = taskId;
    const modalTitle = $('#modal-title');
    const overlay = $('#modal-overlay');

    if (taskId) {
        modalTitle.textContent = '编辑任务';
        $('#btn-delete-task').style.display = 'inline-flex';
        loadTaskToForm(taskId);
    } else {
        modalTitle.textContent = '新建任务';
        $('#btn-delete-task').style.display = 'none';
        resetForm();
        // 使用预设时间
        if (pendingStartTime) {
            $('#task-start').value = pendingStartTime;
            $('#task-end').value = pendingEndTime;
        }
    }

    overlay.style.display = 'flex';
    $('#conflict-alert').style.display = 'none';
}

function closeTaskModal() {
    $('#modal-overlay').style.display = 'none';
    editingTaskId = null;
    pendingStartTime = null;
    pendingEndTime = null;
    resetForm();
}

function resetForm() {
    $('#task-title').value = '';
    $('#task-desc').value = '';
    $('#task-start').value = '';
    $('#task-end').value = '';
    $('#task-category').value = 'work';
    $('#task-status').value = 'pending';
    $('#task-priority').value = 'medium';
    $('#task-assignee').value = '';
    setSelectedTags([]);
    $('#task-recurring').checked = false;
    $('#recurring-options').style.display = 'none';
    $('#recur-frequency').value = 'weekly';
    $('#recur-interval').value = 1;
    $('#recur-end-date').value = '';
    $('#recur-month-days').value = '';
    $$('#day-selector input').forEach(cb => cb.checked = false);
    hideConflictBlock();
    pendingConflictTaskData = null;
}

async function loadTaskToForm(taskId) {
    try {
        const res = await fetch(`${API_BASE}/tasks/${taskId}`);
        const json = await res.json();
        if (!json.success) throw new Error(json.error);

        const task = json.data;
        $('#task-title').value = task.title || '';
        $('#task-desc').value = task.description || '';
        $('#task-start').value = isoToInput(task.start_time);
        $('#task-end').value = isoToInput(task.end_time);
        $('#task-category').value = task.category || 'work';
        $('#task-status').value = task.status || 'pending';
        $('#task-priority').value = task.priority || 'medium';
        $('#task-assignee').value = task.assignee || '';
        setSelectedTags(task.tags || []);

        // 重复设置
        if (task.is_recurring && task.recurrence_rule) {
            $('#task-recurring').checked = true;
            $('#recurring-options').style.display = 'block';

            const rule = typeof task.recurrence_rule === 'string'
                ? JSON.parse(task.recurrence_rule) : task.recurrence_rule;

            $('#recur-frequency').value = rule.frequency || 'weekly';
            $('#recur-interval').value = rule.interval || 1;
            $('#recur-end-date').value = rule.end_date ? rule.end_date.substring(0, 10) : '';

            // 设置星期几
            if (rule.days_of_week) {
                $$('#day-selector input').forEach(cb => {
                    cb.checked = rule.days_of_week.includes(parseInt(cb.value));
                });
            }

            if (rule.days_of_month) {
                $('#recur-month-days').value = rule.days_of_month.join(',');
            }

            // 显示/隐藏对应选项
            handleRecurFrequencyChange();
        }
    } catch (err) {
        console.error('加载任务详情失败:', err);
        alert('加载任务详情失败: ' + err.message);
    }
}

async function saveTask() {
    const title = $('#task-title').value.trim();
    const startTime = $('#task-start').value;
    const endTime = $('#task-end').value;

    if (!title) {
        alert('请输入任务标题');
        return;
    }
    if (!startTime || !endTime) {
        alert('请设置开始和结束时间');
        return;
    }
    if (startTime >= endTime) {
        alert('结束时间必须晚于开始时间');
        return;
    }

    const taskData = {
        title,
        description: $('#task-desc').value.trim(),
        start_time: inputToISO(startTime),
        end_time: inputToISO(endTime),
        category: $('#task-category').value,
        status: $('#task-status').value,
        color: CATEGORY_COLORS[$('#task-category').value],
        priority: $('#task-priority').value,
        assignee: $('#task-assignee').value.trim(),
        tags: getSelectedTags(),
        is_recurring: $('#task-recurring').checked ? 1 : 0,
    };

    // 处理重复规则
    if (taskData.is_recurring) {
        const rule = {
            frequency: $('#recur-frequency').value,
            interval: parseInt($('#recur-interval').value) || 1,
        };

        if (rule.frequency === 'weekly') {
            rule.days_of_week = [];
            $$('#day-selector input:checked').forEach(cb => {
                rule.days_of_week.push(parseInt(cb.value));
            });
            if (rule.days_of_week.length === 0) {
                alert('请选择至少一个重复日');
                return;
            }
        }

        if (rule.frequency === 'monthly') {
            const daysStr = $('#recur-month-days').value.trim();
            if (daysStr) {
                rule.days_of_month = daysStr.split(',').map(s => parseInt(s.trim())).filter(n => !isNaN(n));
            }
            if (!rule.days_of_month || rule.days_of_month.length === 0) {
                alert('请输入每月重复的日期');
                return;
            }
        }

        const endDate = $('#recur-end-date').value;
        if (endDate) {
            rule.end_date = endDate;
        }

        taskData.recurrence_rule = rule;
    } else {
        taskData.recurrence_rule = null;
    }

    try {
        // 保存前检查冲突
        const conflictCheck = await checkTaskConflicts(taskData);
        if (conflictCheck.hasConflict) {
            // 阻止直接保存，显示冲突确认按钮
            pendingConflictTaskData = taskData;
            $('#conflict-alert').style.display = 'block';
            $('#conflict-alert-text').textContent = conflictCheck.message;
            $('#conflict-actions').style.display = 'flex';
            $('#btn-save').style.display = 'none';
            return;  // 等待用户决策
        }

        // 无冲突：直接保存
        await doSaveTask(taskData);
    } catch (err) {
        alert('保存失败: ' + err.message);
    }
}

async function doSaveTask(taskData) {
    try {
        await apiSaveTask(taskData);
        closeTaskModal();
        calendar.refetchEvents();
        loadAssignees();  // 刷新人员列表
    } catch (err) {
        alert('保存失败: ' + err.message);
    }
}

function confirmConflictSave() {
    hideConflictBlock();
    if (pendingConflictTaskData) {
        doSaveTask(pendingConflictTaskData);
        pendingConflictTaskData = null;
    }
}

function cancelConflictSave() {
    hideConflictBlock();
    pendingConflictTaskData = null;
}

function hideConflictBlock() {
    $('#conflict-alert').style.display = 'none';
    $('#conflict-actions').style.display = 'none';
    $('#btn-save').style.display = 'inline-flex';
}

/**
 * 保存前检查与已有任务的冲突
 */
async function checkTaskConflicts(taskData) {
    try {
        const startDate = taskData.start_time.substring(0, 10);
        const endDate = taskData.end_time.substring(0, 10);
        const conflicts = await apiGetConflicts(startDate, endDate);

        const newStart = new Date(taskData.start_time);
        const newEnd = new Date(taskData.end_time);

        for (const c of conflicts.conflicts) {
            // 如果是编辑模式，跳过与自身的冲突
            if (editingTaskId && (String(c.task1.id) === String(editingTaskId) || String(c.task2.id) === String(editingTaskId))) {
                continue;
            }

            const otherTitle = c.task1.title || c.task2.title;
            return {
                hasConflict: true,
                message: `与"${otherTitle}"存在时间重叠（${c.overlap_minutes}分钟），请确认是否继续保存`,
            };
        }

        return { hasConflict: false, message: '' };
    } catch {
        return { hasConflict: false, message: '' };
    }
}

async function deleteCurrentTask() {
    if (!editingTaskId) return;
    if (!confirm('确定要删除这个任务吗？此操作不可恢复。')) return;

    try {
        await apiDeleteTask(editingTaskId);
        closeTaskModal();
        calendar.refetchEvents();
    } catch (err) {
        alert('删除失败: ' + err.message);
    }
}

// ============================================================
// 重复频率切换
// ============================================================
function handleRecurFrequencyChange() {
    const freq = $('#recur-frequency').value;
    $('#weekly-days-group').style.display = freq === 'weekly' ? 'block' : 'none';
    $('#monthly-days-group').style.display = freq === 'monthly' ? 'block' : 'none';
}

// ============================================================
// 变更日志模态框
// ============================================================
let historyPage = 1;

async function openHistoryModal() {
    $('#history-overlay').style.display = 'flex';
    historyPage = 1;
    await loadHistory(historyPage);
}

function closeHistoryModal() {
    $('#history-overlay').style.display = 'none';
}

async function loadHistory(page) {
    historyPage = page;
    try {
        const data = await apiGetHistory(page);
        const listEl = $('#history-list');

        if (data.items.length === 0) {
            listEl.innerHTML = '<p class="empty-hint">暂无变更记录</p>';
        } else {
            listEl.innerHTML = data.items.map(item => {
                const actionLabel = { CREATE: '创建', UPDATE: '更新', DELETE: '删除' }[item.action] || item.action;
                return `
                    <div class="history-item">
                        <span class="action-badge ${item.action.toLowerCase()}">${actionLabel}</span>
                        <strong>${escapeHtml(item.task_title)}</strong>
                        <span class="meta">${formatDisplay(item.changed_at)}</span>
                    </div>
                `;
            }).join('');
        }

        // 分页
        const pagEl = $('#history-pagination');
        pagEl.innerHTML = '';
        for (let p = 1; p <= data.total_pages; p++) {
            const btn = document.createElement('button');
            btn.textContent = p;
            btn.className = 'btn ' + (p === page ? 'btn-primary' : 'btn-outline');
            btn.style.padding = '4px 10px';
            btn.onclick = () => loadHistory(p);
            pagEl.appendChild(btn);
        }
    } catch (err) {
        console.error('加载历史失败:', err);
        $('#history-list').innerHTML = '<p class="empty-hint">加载失败</p>';
    }
}

function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
}

// ============================================================
// 事件绑定
// ============================================================
function bindEvents() {
    // 新建任务按钮
    $('#btn-new-task').addEventListener('click', () => openTaskModal(null));

    // 关闭模态框
    $('#btn-close-modal').addEventListener('click', closeTaskModal);
    $('#btn-cancel').addEventListener('click', closeTaskModal);
    $('#modal-overlay').addEventListener('click', (e) => {
        if (e.target === $('#modal-overlay')) closeTaskModal();
    });

    // 保存与删除
    $('#btn-save').addEventListener('click', saveTask);
    $('#btn-delete-task').addEventListener('click', deleteCurrentTask);

    // 重复任务开关
    $('#task-recurring').addEventListener('change', (e) => {
        $('#recurring-options').style.display = e.target.checked ? 'block' : 'none';
        if (e.target.checked) handleRecurFrequencyChange();
    });

    // 重复频率切换
    $('#recur-frequency').addEventListener('change', handleRecurFrequencyChange);

    // 分类切换时更新颜色预览
    $('#task-category').addEventListener('change', (e) => {
        // 可在保存时自动使用分类颜色
    });

    // 变更日志
    $('#btn-history').addEventListener('click', openHistoryModal);
    $('#btn-close-history').addEventListener('click', closeHistoryModal);
    $('#history-overlay').addEventListener('click', (e) => {
        if (e.target === $('#history-overlay')) closeHistoryModal();
    });

    // 冲突确认按钮
    $('#btn-conflict-force').addEventListener('click', confirmConflictSave);
    $('#btn-conflict-cancel').addEventListener('click', cancelConflictSave);

    // 人员筛选器
    $('#assignee-filter').addEventListener('change', () => {
        if (calendar) calendar.refetchEvents();
    });

    // ESC 关闭模态框
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            if ($('#modal-overlay').style.display === 'flex') closeTaskModal();
            if ($('#history-overlay').style.display === 'flex') closeHistoryModal();
        }
    });
}

// ============================================================
// 应用初始化
// ============================================================
function init() {
    initCalendar();
    bindEvents();
    loadAssignees();
    initTagSelector();
    console.log('📋 个人工作安排软件已就绪');
}

document.addEventListener('DOMContentLoaded', init);
