/**
 * 个人工作安排软件 — 前端主逻辑 v2.2
 * 新增：拖拽调整、多人比较、科技风 UI
 */

// ============================================================
// 常量
// ============================================================
const API_BASE = '/api';
const CATEGORY_COLORS = {
    work: '#3388ff',
    meeting: '#f87171',
    personal: '#34d399',
    other: '#94a3b8',
};
const PRIORITY_COLORS = {
    high: '#f87171',
    medium: '#fbbf24',
    low: '#64748b',
};
const PRIORITY_LABELS = {
    high: '高',
    medium: '中',
    low: '低',
};
/** 人员专属颜色调色板 */
const ASSIGNEE_COLORS = [
    '#00c6ff', '#7c5cfc', '#ff6b6b', '#2ed573', '#ffa502',
    '#ff6ec7', '#00d2a0', '#ffd93d', '#6c5ce7', '#a29bfe',
    '#48dbfb', '#ff9ff3', '#feca57', '#54a0ff', '#5f27cd',
];

// ============================================================
// 全局状态
// ============================================================
let calendar = null;
let editingTaskId = null;
let pendingStartTime = null;
let pendingEndTime = null;
let pendingConflictTaskData = null;

/** 当前选中的多个人员名单 */
let selectedAssignees = [];
/** 所有已知人员列表 */
let allAssignees = [];
/** 人员 → 颜色映射 */
let assigneeColorMap = {};

/** 全局已知标签集合（用于同步侧边栏筛选面板） */
let allKnownTags = new Set(['工作', '生活']);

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
    return isoStr.replace(' ', 'T').substring(0, 16);
}

function formatDisplay(dt) {
    if (!dt) return '';
    const d = new Date(dt);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatTimeOnly(dt) {
    if (!dt) return '';
    const d = new Date(dt);
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function inputToISO(inputVal) {
    if (!inputVal) return '';
    return inputVal.replace('T', ' ') + ':00';
}

function isoToInput(isoStr) {
    if (!isoStr) return '';
    return isoStr.replace(' ', 'T').substring(0, 16);
}

function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
}

// ============================================================
// Toast 通知
// ============================================================
function showToast(message, type = 'info') {
    const container = $('#toast-container');
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.innerHTML = `<span>${type === 'success' ? '✅' : type === 'warning' ? '⚠️' : type === 'error' ? '❌' : 'ℹ️'}</span> ${escapeHtml(message)}`;
    container.appendChild(toast);

    // 3秒后自动移除
    setTimeout(() => {
        if (toast.parentNode) {
            toast.remove();
        }
    }, 3000);
}

// ============================================================
// API 调用
// ============================================================
async function apiGetTasks(start, end) {
    const params = new URLSearchParams();
    if (start) params.set('start', start);
    if (end) params.set('end', end);
    params.set('include_recurring', 'true');

    // 人员筛选（支持多人）
    if (selectedAssignees.length > 0) {
        params.set('assignee', selectedAssignees.join(','));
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

async function apiCompare(assignees, date) {
    const params = new URLSearchParams({ assignees: assignees.join(','), date });
    const res = await fetch(`${API_BASE}/compare?${params}`);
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
        slotDuration: '00:30:00',
        slotEventOverlap: false,      // ★ 任务不重叠，占满列宽，边框更显眼
        height: '100%',
        nowIndicator: true,

        // ★ 启用拖拽和缩放调整时间
        editable: true,
        eventStartEditable: true,
        eventDurationEditable: true,
        eventResizableFromStart: true,
        selectable: true,
        selectMirror: true,

        // 事件交互回调
        select: handleDateSelect,
        eventClick: handleEventClick,
        eventDrop: handleEventDrop,
        eventResize: handleEventResize,

        // 事件数据源
        events: fetchEvents,
        eventDidMount: handleEventMount,
        datesSet: handleDatesChange,

        // 拖拽时显示详细时间提示
        dragScroll: true,
        dragRevertDuration: 300,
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

        // ★ 收集所有任务的标签，同步到侧边栏筛选面板
        tasks.forEach(task => {
            (task.tags || []).forEach(tag => {
                if (tag && typeof tag === 'string') allKnownTags.add(tag);
            });
        });
        rebuildTagFilter();

        const events = tasks.map(task => {
            const assignee = task.assignee || '';
            const displayTitle = assignee ? `[${assignee}] ${task.title}` : task.title;

            // 多人模式下用人员专属颜色，否则用分类颜色
            let bgColor = task.color || CATEGORY_COLORS[task.category] || CATEGORY_COLORS.other;
            if (selectedAssignees.length > 0 && assignee && assigneeColorMap[assignee]) {
                bgColor = assigneeColorMap[assignee];
            }

            const isRecurringInstance = task.is_recurring_instance;

            return {
                id: task.id,
                title: displayTitle,
                start: task.start_time,
                end: task.end_time,
                backgroundColor: bgColor,
                borderColor: bgColor,
                textColor: '#fff',
                editable: !isRecurringInstance,  // 重复实例不可拖拽
                startEditable: !isRecurringInstance,
                durationEditable: !isRecurringInstance,
                extendedProps: {
                    description: task.description,
                    status: task.status,
                    category: task.category,
                    isRecurring: task.is_recurring,
                    isRecurringInstance: isRecurringInstance,
                    recurrenceRule: task.recurrence_rule,
                    templateId: task.template_id,
                    assignee: assignee,
                    priority: task.priority || 'medium',
                    tags: task.tags || [],
                },
                classNames: [
                    task.is_recurring || isRecurringInstance ? 'recurring-event' : '',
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
 * 事件渲染回调：为重复实例添加提示
 */
function handleEventMount(info) {
    if (info.event.extendedProps.isRecurringInstance) {
        info.el.title = '重复任务实例（拖拽以编辑模板）';
    }
}

// ============================================================
// ★ 拖拽调整任务时间
// ============================================================

/**
 * 拖拽事件完成时调用
 */
async function handleEventDrop(dropInfo) {
    const event = dropInfo.event;
    const taskId = event.id;

    // 跳过重复任务实例（它们有虚拟 ID 如 rec_123_20240706...）
    if (String(taskId).startsWith('rec_')) {
        dropInfo.revert();
        showToast('重复任务实例不可直接拖拽，请编辑模板', 'warning');
        return;
    }

    // 跳过未实际变更的拖拽
    if (dropInfo.delta.milliseconds === 0) return;

    const newStart = event.start;
    const newEnd = event.end;

    if (!newStart || !newEnd) {
        dropInfo.revert();
        return;
    }

    try {
        const startStr = newStart.toISOString().replace('T', ' ').substring(0, 19);
        const endStr = newEnd.toISOString().replace('T', ' ').substring(0, 19);

        await apiSaveTaskById(taskId, {
            start_time: startStr,
            end_time: endStr,
        });

        showToast('任务时间已更新', 'success');

        // 刷新冲突检测
        const calStart = calendar.view.activeStart;
        const calEnd = calendar.view.activeEnd;
        if (calStart && calEnd) {
            loadConflicts(calStart.toISOString(), calEnd.toISOString());
        }

        // 日视图下刷新空闲时间
        if (calendar.view.type === 'timeGridDay') {
            const dateStr = newStart.toISOString().substring(0, 10);
            loadFreeTime(dateStr);
        }

        loadAssignees();
    } catch (err) {
        console.error('拖拽更新失败:', err);
        dropInfo.revert();
        showToast('更新失败: ' + err.message, 'error');
    }
}

/**
 * 缩放事件完成时调用
 */
async function handleEventResize(resizeInfo) {
    const event = resizeInfo.event;
    const taskId = event.id;

    // 跳过重复任务实例
    if (String(taskId).startsWith('rec_')) {
        resizeInfo.revert();
        showToast('重复任务实例不可缩放，请编辑模板', 'warning');
        return;
    }

    const newStart = event.start;
    const newEnd = event.end;

    if (!newStart || !newEnd) {
        resizeInfo.revert();
        return;
    }

    try {
        const startStr = newStart.toISOString().replace('T', ' ').substring(0, 19);
        const endStr = newEnd.toISOString().replace('T', ' ').substring(0, 19);

        await apiSaveTaskById(taskId, {
            start_time: startStr,
            end_time: endStr,
        });

        showToast('任务时长已更新', 'success');

        const calStart = calendar.view.activeStart;
        const calEnd = calendar.view.activeEnd;
        if (calStart && calEnd) {
            loadConflicts(calStart.toISOString(), calEnd.toISOString());
        }

        if (calendar.view.type === 'timeGridDay') {
            loadFreeTime(newStart.toISOString().substring(0, 10));
        }

        loadAssignees();
    } catch (err) {
        console.error('缩放更新失败:', err);
        resizeInfo.revert();
        showToast('更新失败: ' + err.message, 'error');
    }
}

/**
 * 通过 ID 更新任务（仅更新提供的字段，保留其他字段不变）
 */
async function apiSaveTaskById(taskId, partialData) {
    // 先获取完整任务数据
    const res = await fetch(`${API_BASE}/tasks/${taskId}`);
    const json = await res.json();
    if (!json.success) throw new Error(json.error);

    const fullTask = json.data;

    // 合并字段
    const updatedData = {
        title: fullTask.title,
        description: fullTask.description || '',
        start_time: fullTask.start_time,
        end_time: fullTask.end_time,
        category: fullTask.category || 'work',
        status: fullTask.status || 'pending',
        priority: fullTask.priority || 'medium',
        assignee: fullTask.assignee || '',
        tags: fullTask.tags || [],
        is_recurring: fullTask.is_recurring || 0,
        recurrence_rule: fullTask.recurrence_rule || null,
        ...partialData,
    };

    const putRes = await fetch(`${API_BASE}/tasks/${taskId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updatedData),
    });
    const putJson = await putRes.json();
    if (!putJson.success) throw new Error(putJson.error);
    return putJson.data;
}

// ============================================================
// 日历交互回调
// ============================================================

function handleDateSelect(selectInfo) {
    pendingStartTime = isoToInput(selectInfo.startStr);
    pendingEndTime = isoToInput(selectInfo.endStr);
    openTaskModal(null);
}

function handleEventClick(clickInfo) {
    const taskId = clickInfo.event.id;
    const props = clickInfo.event.extendedProps;

    if (props.isRecurringInstance && props.templateId) {
        openTaskModal(props.templateId);
    } else if (String(taskId).startsWith('rec_')) {
        showToast('请通过模板编辑重复任务', 'info');
    } else {
        openTaskModal(taskId);
    }
}

function handleDatesChange(dateInfo) {
    const startStr = dateInfo.startStr;
    const endStr = dateInfo.endStr;
    loadConflicts(startStr, endStr);

    if (dateInfo.view.type === 'timeGridDay') {
        loadFreeTime(startStr.substring(0, 10));
    } else {
        $('#freetime-list').innerHTML = '<p class="empty-hint">切换到日视图查看空闲时段</p>';
    }

    // 更新比较面板摘要
    updateCompareSummary();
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
                    <div class="task-names">"${escapeHtml(c.task1.title)}" ⚡ "${escapeHtml(c.task2.title)}"</div>
                    <div class="overlap-info">
                        重叠 ${c.overlap_minutes} 分钟<br>
                        ${formatDisplay(c.overlap_start)} ~ ${formatDisplay(c.overlap_end)}
                    </div>
                </div>
            `).join('');
        }

        markConflictEvents(data.conflicts);
    } catch (err) {
        console.error('加载冲突失败:', err);
    }
}

function markConflictEvents(conflicts) {
    if (!calendar) return;

    calendar.getEvents().forEach(event => {
        const base = [];
        if (event.extendedProps.isRecurring || event.extendedProps.isRecurringInstance) {
            base.push('recurring-event');
        }
        base.push('priority-' + (event.extendedProps.priority || 'medium'));
        event.setProp('classNames', base);
    });

    const conflictIds = new Set();
    conflicts.forEach(c => {
        conflictIds.add(String(c.task1.id));
        conflictIds.add(String(c.task2.id));
    });

    conflictIds.forEach(id => {
        const event = calendar.getEventById(id);
        if (event) {
            event.setProp('classNames', [...event.classNames, 'conflict-event']);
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
                <div style="margin-bottom:8px;font-weight:600;color:var(--success);">
                    今日空闲合计: ${escapeHtml(data.total_free_display)}
                </div>
                ${data.free_slots.map(s => `
                    <div class="freetime-item">
                        <div class="time-range">${formatDisplay(s.start)} ~ ${formatDisplay(s.end)}</div>
                        <div class="duration">时长: ${escapeHtml(s.duration_display)}</div>
                    </div>
                `).join('')}
            `;
        }
    } catch (err) {
        console.error('加载空闲时间失败:', err);
    }
}

// ============================================================
// ★ 人员多选下拉
// ============================================================
async function loadAssignees() {
    try {
        const res = await fetch(`${API_BASE}/assignees`);
        const json = await res.json();
        if (!json.success) return;

        allAssignees = json.data;

        // 更新多选下拉
        renderAssigneeDropdown();

        // 更新表单 datalist
        const datalist = $('#assignee-list');
        datalist.innerHTML = allAssignees.map(a => `<option value="${escapeHtml(a)}">`).join('');
    } catch (err) {
        console.error('加载人员列表失败:', err);
    }
}

function renderAssigneeDropdown() {
    const container = $('#assignee-options');
    if (!container) return;

    let html = '';
    allAssignees.forEach((name, idx) => {
        const color = ASSIGNEE_COLORS[idx % ASSIGNEE_COLORS.length];
        const checked = selectedAssignees.includes(name) ? 'checked' : '';
        html += `
            <label class="person-option">
                <input type="checkbox" value="${escapeHtml(name)}" ${checked} class="assignee-cb">
                <span class="color-dot" style="background:${color};box-shadow:0 0 6px ${color};"></span>
                <span>${escapeHtml(name)}</span>
            </label>
        `;
    });
    container.innerHTML = html;

    // 更新"全部"复选框状态
    const selectAllCb = $('#assignee-select-all');
    if (selectAllCb) {
        selectAllCb.checked = selectedAssignees.length === 0;
    }

    // 更新触发按钮文字
    updateAssigneeTriggerText();

    // 绑定事件
    bindAssigneeDropdownEvents();
}

function updateAssigneeTriggerText() {
    const triggerText = $('#assignee-trigger-text');
    if (!triggerText) return;

    if (selectedAssignees.length === 0) {
        triggerText.textContent = '👥 全部人员';
    } else if (selectedAssignees.length === 1) {
        triggerText.textContent = `👤 ${selectedAssignees[0]}`;
    } else {
        triggerText.textContent = `👥 ${selectedAssignees.length}人`;
    }
}

function bindAssigneeDropdownEvents() {
    // "全部"复选框
    const selectAllCb = $('#assignee-select-all');
    if (selectAllCb) {
        selectAllCb.onchange = () => {
            if (selectAllCb.checked) {
                selectedAssignees = [];
                updateAssigneeColorMap();
                renderAssigneeDropdown();
                if (calendar) calendar.refetchEvents();
                updateCompareSummary();
            }
        };
    }

    // 人员复选框
    $$('.assignee-cb').forEach(cb => {
        cb.onchange = () => {
            const name = cb.value;
            if (cb.checked) {
                if (!selectedAssignees.includes(name)) {
                    selectedAssignees.push(name);
                }
            } else {
                selectedAssignees = selectedAssignees.filter(n => n !== name);
            }

            // 如果选中了人员，取消"全部"
            const selectAll = $('#assignee-select-all');
            if (selectAll && selectedAssignees.length > 0) {
                selectAll.checked = false;
            }

            updateAssigneeColorMap();
            updateAssigneeTriggerText();

            // 刷新数据
            if (calendar) calendar.refetchEvents();
            updateCompareSummary();
        };
    });
}

function updateAssigneeColorMap() {
    assigneeColorMap = {};
    selectedAssignees.forEach((name, idx) => {
        assigneeColorMap[name] = ASSIGNEE_COLORS[idx % ASSIGNEE_COLORS.length];
    });
}

// ============================================================
// ★ 人员比较功能
// ============================================================

/**
 * 更新侧边栏比较摘要
 */
async function updateCompareSummary() {
    const panel = $('#panel-compare-summary');
    const summaryEl = $('#compare-summary');
    if (!panel || !summaryEl) return;

    if (selectedAssignees.length < 2) {
        panel.style.display = 'none';
        return;
    }

    panel.style.display = 'block';

    // 获取当前视图日期
    const currentDate = calendar
        ? calendar.getDate().toISOString().substring(0, 10)
        : new Date().toISOString().substring(0, 10);

    try {
        const data = await apiCompare(selectedAssignees, currentDate);
        summaryEl.innerHTML = data.assignees.map(p => `
            <div class="compare-person-row">
                <div class="person-color" style="background:${p.color};box-shadow:0 0 8px ${p.color};"></div>
                <div class="person-info">
                    <div class="person-name">${escapeHtml(p.name)}</div>
                    <div class="person-stats">
                        ${p.task_count}个任务 · 忙碌${p.busy_minutes}分钟 · 空闲${p.free_minutes}分钟
                    </div>
                </div>
            </div>
        `).join('');
    } catch (err) {
        console.error('加载比较数据失败:', err);
        summaryEl.innerHTML = '<p class="empty-hint">加载失败</p>';
    }
}

/**
 * 打开比较模态框
 */
async function openCompareModal() {
    // 如果尚未选择人员，提示用户
    if (selectedAssignees.length === 0 && allAssignees.length === 0) {
        showToast('暂无人员数据，请先创建带负责人的任务', 'warning');
        return;
    }

    $('#compare-overlay').style.display = 'flex';

    // 设置默认日期为当前视图日期
    const defaultDate = calendar
        ? calendar.getDate().toISOString().substring(0, 10)
        : new Date().toISOString().substring(0, 10);
    $('#compare-date').value = defaultDate;

    await refreshCompareTimeline();
}

function closeCompareModal() {
    $('#compare-overlay').style.display = 'none';
}

/**
 * 刷新比较时间线
 */
async function refreshCompareTimeline() {
    const dateStr = $('#compare-date').value;
    const timelineEl = $('#compare-timeline');

    if (!dateStr) {
        timelineEl.innerHTML = '<p class="empty-hint">请选择日期</p>';
        return;
    }

    // 使用当前选中的人员；若未选择则使用全部
    let compareList = selectedAssignees.length > 0 ? [...selectedAssignees] : [...allAssignees];
    if (compareList.length === 0) {
        timelineEl.innerHTML = '<p class="empty-hint">暂无人员数据，请先创建带负责人的任务</p>';
        return;
    }

    // 限制最多比较 8 人
    if (compareList.length > 8) {
        compareList = compareList.slice(0, 8);
    }

    try {
        const data = await apiCompare(compareList, dateStr);

        const WORK_START = 8;   // 08:00
        const WORK_END = 20;    // 20:00
        const totalMinutes = (WORK_END - WORK_START) * 60;

        // 构建时间标签
        const hourLabels = [];
        for (let h = WORK_START; h <= WORK_END; h++) {
            hourLabels.push(`${String(h).padStart(2, '0')}:00`);
        }

        let html = `
            <div class="compare-timeline-header">
                <div class="compare-timeline-time-labels">
                    ${hourLabels.map(l => `<div class="compare-timeline-time-label">${l}</div>`).join('')}
                </div>
            </div>
        `;

        data.assignees.forEach(person => {
            html += `
                <div class="compare-person-timeline">
                    <div class="compare-person-label">
                        <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${person.color};margin-right:6px;box-shadow:0 0 6px ${person.color};"></span>
                        ${escapeHtml(person.name)}
                    </div>
                    <div class="compare-person-bar">
            `;

            // 渲染任务块
            person.tasks.forEach(task => {
                const startDt = new Date(task.start_time);
                const endDt = new Date(task.end_time);

                // 计算分钟位置
                const startMinutes = (startDt.getHours() * 60 + startDt.getMinutes()) - WORK_START * 60;
                const endMinutes = (endDt.getHours() * 60 + endDt.getMinutes()) - WORK_START * 60;
                const durationMinutes = Math.max(endMinutes - startMinutes, 5);

                const leftPct = Math.max(0, (startMinutes / totalMinutes) * 100);
                const widthPct = Math.max(1, (durationMinutes / totalMinutes) * 100);

                html += `
                    <div class="compare-task-block"
                         style="left:${leftPct}%;width:${widthPct}%;background:${person.color};"
                         title="${escapeHtml(task.title)} — ${formatTimeOnly(task.start_time)}~${formatTimeOnly(task.end_time)}">
                    </div>
                `;
            });

            html += `
                    </div>
                </div>
            `;
        });

        // 图例
        if (data.assignees.length > 0) {
            html += `
                <div class="compare-legend">
                    ${data.assignees.map(p => `
                        <div class="compare-legend-item">
                            <span class="compare-legend-dot" style="background:${p.color};"></span>
                            ${escapeHtml(p.name)} (${p.task_count}项, 忙碌${p.busy_minutes}min)
                        </div>
                    `).join('')}
                </div>
            `;
        }

        timelineEl.innerHTML = html;
    } catch (err) {
        console.error('加载比较时间线失败:', err);
        timelineEl.innerHTML = '<p class="empty-hint">加载失败: ' + err.message + '</p>';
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
    // === 任务表单中的标签选择器 ===
    $$('#tag-selector .tag-chip').forEach(chip => {
        chip.addEventListener('click', (e) => {
            e.preventDefault(); // ★ 阻止浏览器默认的 label 切换行为，手动控制
            const cb = chip.querySelector('input');
            cb.checked = !cb.checked;
            chip.classList.toggle('active', cb.checked);
        });
    });

    // 自定义标签输入框（任务表单内）
    const tagCustomInput = $('#tag-custom-input');
    if (tagCustomInput) {
        tagCustomInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                const val = e.target.value.trim();
                if (val) {
                    // 检查是否已存在（按 data-tag 属性值匹配，避免 escapeHtml 差异）
                    const exists = [...$$('#tag-selector .tag-chip')].some(
                        chip => chip.dataset.tag === val
                    );
                    if (!exists) {
                        addTagChip(val, true);
                    }
                }
                e.target.value = '';
            }
        });
    }

    // === 侧边栏标签筛选面板的自定义输入框 ===
    const tagFilterInput = $('#tag-filter-input');
    if (tagFilterInput) {
        tagFilterInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                const val = e.target.value.trim();
                if (val) {
                    allKnownTags.add(val);
                    rebuildTagFilter();
                }
                e.target.value = '';
            }
        });
    }
}

function addTagChip(tagName, checked) {
    // 加入全局标签集合
    allKnownTags.add(tagName);

    const chip = document.createElement('label');
    chip.className = 'tag-chip' + (checked ? ' active' : '');
    chip.dataset.tag = tagName;
    chip.innerHTML = `<input type="checkbox" value="${escapeHtml(tagName)}"${checked ? ' checked' : ''}> ${escapeHtml(tagName)}`;
    chip.addEventListener('click', (e) => {
        e.preventDefault(); // ★ 阻止浏览器默认的 label 切换行为
        const cb = chip.querySelector('input');
        cb.checked = !cb.checked;
        chip.classList.toggle('active', cb.checked);
    });
    $('#tag-custom-input').before(chip);

    // 同步更新侧边栏筛选面板
    rebuildTagFilter();
}

/**
 * 重建侧边栏标签筛选面板（从 allKnownTags 集合同步）
 */
function rebuildTagFilter() {
    const filterContainer = $('#tag-filter');
    if (!filterContainer) return;

    // 记录当前激活的筛选标签
    const activeTags = getActiveTagFilters();

    // 移除所有旧的 tag-chip（保留自定义输入框）
    filterContainer.querySelectorAll('.tag-chip').forEach(chip => chip.remove());

    // 按默认标签优先排序
    const sortedTags = [...allKnownTags].sort((a, b) => {
        const aIsDefault = (a === '工作' || a === '生活') ? 0 : 1;
        const bIsDefault = (b === '工作' || b === '生活') ? 0 : 1;
        if (aIsDefault !== bIsDefault) return aIsDefault - bIsDefault;
        return a.localeCompare(b, 'zh-CN');
    });

    const customInput = $('#tag-filter-input');

    sortedTags.forEach(tag => {
        const chip = document.createElement('label');
        chip.className = 'tag-chip';
        chip.dataset.tag = tag;

        const isChecked = activeTags.includes(tag);
        if (isChecked) chip.classList.add('active');

        chip.innerHTML = `<input type="checkbox" value="${escapeHtml(tag)}"${isChecked ? ' checked' : ''}> ${escapeHtml(tag)}`;

        chip.addEventListener('click', (e) => {
            e.preventDefault(); // ★ 阻止浏览器默认的 label 切换行为
            const cb = chip.querySelector('input');
            cb.checked = !cb.checked;
            chip.classList.toggle('active', cb.checked);
            if (calendar) calendar.refetchEvents();
        });

        filterContainer.insertBefore(chip, customInput);
    });
}

function getSelectedTags() {
    const tags = [];
    $$('#tag-selector input[type="checkbox"]:checked').forEach(cb => tags.push(cb.value));
    return tags;
}

function setSelectedTags(tags) {
    // 第一步：取消所有已选中并移除 active 样式
    $$('#tag-selector .tag-chip').forEach(chip => {
        const cb = chip.querySelector('input');
        cb.checked = false;
        chip.classList.remove('active');
    });

    // 第二步：移除非默认的自定义标签 chip（保留"工作""生活"）
    $$('#tag-selector .tag-chip').forEach(chip => {
        const tagVal = chip.dataset.tag;
        if (tagVal !== '工作' && tagVal !== '生活') {
            chip.remove();
        }
    });

    // 第三步：为任务已有的标签重新勾选（或新建 chip）
    (tags || []).forEach(tag => {
        // 使用 dataset 匹配而非 CSS 选择器，避免特殊字符转义问题
        const chip = [...$$('#tag-selector .tag-chip')].find(
            c => c.dataset.tag === tag
        );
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

        if (task.is_recurring && task.recurrence_rule) {
            $('#task-recurring').checked = true;
            $('#recurring-options').style.display = 'block';

            const rule = typeof task.recurrence_rule === 'string'
                ? JSON.parse(task.recurrence_rule) : task.recurrence_rule;

            $('#recur-frequency').value = rule.frequency || 'weekly';
            $('#recur-interval').value = rule.interval || 1;
            $('#recur-end-date').value = rule.end_date ? rule.end_date.substring(0, 10) : '';

            if (rule.days_of_week) {
                $$('#day-selector input').forEach(cb => {
                    cb.checked = rule.days_of_week.includes(parseInt(cb.value));
                });
            }

            if (rule.days_of_month) {
                $('#recur-month-days').value = rule.days_of_month.join(',');
            }

            handleRecurFrequencyChange();
        }
    } catch (err) {
        console.error('加载任务详情失败:', err);
        showToast('加载任务详情失败: ' + err.message, 'error');
    }
}

async function saveTask() {
    const title = $('#task-title').value.trim();
    const startTime = $('#task-start').value;
    const endTime = $('#task-end').value;

    if (!title) {
        showToast('请输入任务标题', 'warning');
        return;
    }
    if (!startTime || !endTime) {
        showToast('请设置开始和结束时间', 'warning');
        return;
    }
    if (startTime >= endTime) {
        showToast('结束时间必须晚于开始时间', 'warning');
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
                showToast('请选择至少一个重复日', 'warning');
                return;
            }
        }

        if (rule.frequency === 'monthly') {
            const daysStr = $('#recur-month-days').value.trim();
            if (daysStr) {
                rule.days_of_month = daysStr.split(',').map(s => parseInt(s.trim())).filter(n => !isNaN(n));
            }
            if (!rule.days_of_month || rule.days_of_month.length === 0) {
                showToast('请输入每月重复的日期', 'warning');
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
        const conflictCheck = await checkTaskConflicts(taskData);
        if (conflictCheck.hasConflict) {
            pendingConflictTaskData = taskData;
            $('#conflict-alert').style.display = 'block';
            $('#conflict-alert-text').textContent = conflictCheck.message;
            $('#conflict-actions').style.display = 'flex';
            $('#btn-save').style.display = 'none';
            return;
        }

        await doSaveTask(taskData);
    } catch (err) {
        showToast('保存失败: ' + err.message, 'error');
    }
}

async function doSaveTask(taskData) {
    try {
        await apiSaveTask(taskData);
        closeTaskModal();
        calendar.refetchEvents();
        loadAssignees();
        showToast('任务保存成功', 'success');
    } catch (err) {
        showToast('保存失败: ' + err.message, 'error');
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

async function checkTaskConflicts(taskData) {
    try {
        const startDate = taskData.start_time.substring(0, 10);
        const endDate = taskData.end_time.substring(0, 10);
        const conflicts = await apiGetConflicts(startDate, endDate);

        const newStart = new Date(taskData.start_time);
        const newEnd = new Date(taskData.end_time);

        for (const c of conflicts.conflicts) {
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
        loadAssignees();
        showToast('任务已删除', 'info');
    } catch (err) {
        showToast('删除失败: ' + err.message, 'error');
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

        const pagEl = $('#history-pagination');
        pagEl.innerHTML = '';
        for (let p = 1; p <= data.total_pages; p++) {
            const btn = document.createElement('button');
            btn.textContent = p;
            btn.className = 'btn ' + (p === page ? 'btn-primary' : 'btn-outline');
            btn.style.padding = '4px 12px';
            btn.onclick = () => loadHistory(p);
            pagEl.appendChild(btn);
        }
    } catch (err) {
        console.error('加载历史失败:', err);
        $('#history-list').innerHTML = '<p class="empty-hint">加载失败</p>';
    }
}

// ============================================================
// 事件绑定
// ============================================================
function bindEvents() {
    // 新建任务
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

    // 重复任务
    $('#task-recurring').addEventListener('change', (e) => {
        $('#recurring-options').style.display = e.target.checked ? 'block' : 'none';
        if (e.target.checked) handleRecurFrequencyChange();
    });
    $('#recur-frequency').addEventListener('change', handleRecurFrequencyChange);

    // 变更日志
    $('#btn-history').addEventListener('click', openHistoryModal);
    $('#btn-close-history').addEventListener('click', closeHistoryModal);
    $('#history-overlay').addEventListener('click', (e) => {
        if (e.target === $('#history-overlay')) closeHistoryModal();
    });

    // 冲突确认
    $('#btn-conflict-force').addEventListener('click', confirmConflictSave);
    $('#btn-conflict-cancel').addEventListener('click', cancelConflictSave);

    // ★ 人员多选下拉开关
    $('#assignee-trigger').addEventListener('click', (e) => {
        e.stopPropagation();
        const ms = $('#assignee-multiselect');
        ms.classList.toggle('open');
    });

    // 点击外部关闭下拉
    document.addEventListener('click', (e) => {
        const ms = $('#assignee-multiselect');
        if (ms && !ms.contains(e.target)) {
            ms.classList.remove('open');
        }
    });

    // ★ 人员比较
    $('#btn-compare').addEventListener('click', openCompareModal);
    $('#btn-close-compare').addEventListener('click', closeCompareModal);
    $('#compare-overlay').addEventListener('click', (e) => {
        if (e.target === $('#compare-overlay')) closeCompareModal();
    });
    $('#btn-compare-refresh').addEventListener('click', refreshCompareTimeline);

    // ESC 关闭
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            if ($('#modal-overlay').style.display === 'flex') closeTaskModal();
            if ($('#history-overlay').style.display === 'flex') closeHistoryModal();
            if ($('#compare-overlay').style.display === 'flex') closeCompareModal();
            $('#assignee-multiselect').classList.remove('open');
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
    rebuildTagFilter();  // ★ 初始化侧边栏标签筛选面板
    updateAssigneeColorMap();
    console.log('📋 个人工作安排软件 v2.2 已就绪');
}

document.addEventListener('DOMContentLoaded', init);
