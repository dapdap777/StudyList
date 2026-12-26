const $ = (selector) => document.querySelector(selector);
const modal = $('#modal');
const confirmBox = $('#confirm');
const labels = ['日', '一', '二', '三', '四', '五', '六'];
const subjects = ['英语', '数学', '计算机', '阅读', '专业课', '其他'];
const priorities = { high: '高优先级', normal: '普通', low: '低优先级' };
const priorityRank = { high: 0, normal: 1, low: 2 };
const types = { once: '单次任务', daily: '每天重复', long: '长期计划' };
const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-');
const parse = (day) => new Date(day + 'T12:00:00');
function shift(day, delta) {
  const d = parse(day);
  d.setDate(d.getDate() + delta);
  return iso(d);
}
const shortDate = (day) => day.slice(5).replace('-', '/');
const fullDate = (day) => day.replace('-', '年').replace('-', '月') + '日';
const weekDay = (day) => labels[parse(day).getDay()];
const page = () =>
  ['calendar', 'stats'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'tasks';
const color = (t) => Math.max(0, subjects.indexOf(t.subject) + 1);
const active = (t, d) =>
  t.start <= d && (!t.end || d <= t.end) && (!t.finished || d < t.finished || t.checks.includes(d));
const done = (t, d) => t.checks.includes(d);
const byTime = (a, b) => (a.reminder || '99').localeCompare(b.reminder || '99');
let state = { tasks: [], name: '', today: iso(new Date()) };
let tab = 'today',
  selected = state.today,
  filter = '',
  priorityFilter = '',
  keyword = '',
  statusFilter = '',
  menuId = null,
  pending = false;
const dayTasks = (d) => state.tasks.filter((t) => active(t, d));
const findTask = (id) => state.tasks.find((t) => t.id === Number(id));
const taskDay = (t) => (page() === 'calendar' ? selected : t.kind === 'once' ? t.start : state.today);
const getAlarms = () =>
  dayTasks(state.today)
    .filter((t) => t.reminder && !done(t, state.today))
    .sort(byTime);
const nowTime = () => new Date().toTimeString().slice(0, 5);
const nextAlarms = () => getAlarms().filter((t) => t.reminder >= nowTime());
const button = (action, ico, title, id = '') =>
  `<button class="iconbtn" title="${title}" aria-label="${title}" data-action="${action}" data-id="${id}">${icon(ico, 20)}</button>`;
const addButton = `<button class="primary" data-action="add">${icon('plus', 19)}新建任务</button>`;

async function request(path = '/api/state', method = 'GET', data) {
  const response = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Account': state.username || '' },
    body: JSON.stringify(data),
  });
  const result = await response.json();
  if (path !== '/api/login' && path !== '/api/register' && (response.status === 401 || response.status===409)) {
    if(state.username || response.status===409) location.reload();
    else if(!$('#access')) showAccess(false);
  }
  if (!response.ok) throw Error(result.error || '请求失败');
  return result;
}
let toastTimer;
function toast(msg) {
  const box = $('#toast');
  box.textContent = msg;
  box.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove('visible'), 2700);
}
async function save(path, method, data, message, after) {
  if (pending) return;
  pending = true;
  try {
    state = await request('/api/' + path, method, data);
    menuId = null;
    confirmBox.close();
    modal.close();
    after?.();
    render();
    toast(message);
    remind();
  } catch (e) {
    const box = $('dialog[open] .error');
    const message = e instanceof TypeError ? '无法连接，请确认云端服务正在运行' : e.message;
    if (box) box.textContent = message;
    else toast(message);
  } finally {
    pending = false;
  }
}

function streak() {
  const days = new Set(state.tasks.flatMap((t) => t.checks));
  let d = state.today,
    n = 0;
  if (!days.has(d)) d = shift(d, -1);
  while (days.has(d)) {
    n++;
    d = shift(d, -1);
  }
  return n;
}
function progress(day) {
  const list = dayTasks(day);
  const count = list.filter((t) => done(t, day)).length;
  return {
    count,
    total: list.length,
    percent: list.length ? Math.round((count / list.length) * 100) : 0,
  };
}
function hero() {
  const d = state.today,
    hour = new Date().getHours();
  const greeting = hour < 6 ? '夜深了' : hour < 12 ? '上午好' : hour < 18 ? '下午好' : '晚上好';
  const { count, total } = progress(d);
  const prompt = !total
    ? '从一个小目标开始，安排今天的学习吧！'
    : count === total
      ? '今天的任务全部完成啦，好好休息一下吧！'
      : `今天还有 <strong>${total - count}</strong> 项任务待完成<span class="cheer">，继续加油呀！</span>`;
  return `<section class="hero"><div>${icon('calendar', 16)}${fullDate(d)}　星期${weekDay(d)}</div>
  <h1>${greeting}，${esc(state.name)}！</h1><p>${prompt}</p></section>`;
}
function progressCard() {
  const d = state.today,
    { count, total, percent } = progress(d);
  const days = Array.from({ length: 7 }, (_, i) => shift(d, i - 6));
  return `<section class="card progress"><h2>今日进度<button class="link" data-action="stats">查看统计 ${icon('next', 15)}</button></h2>
  <div class="summary">
  <div class="ring" style="--value:${percent}%"><b>${percent}<small>%</small></b></div>
  <div class="counts"><div class="count"><em></em>已完成 <strong>${count}</strong> 项</div>
  <div class="count"><em></em>待完成 <strong>${total - count}</strong> 项</div></div>
  </div>
  <div class="streak">${icon('fire', 18)} 连续打卡 <strong>${streak()}</strong> 天 <small>近 7 天</small></div>
  <div class="week">${days.map((day) => `<button data-action="date" data-day="${day}" title="${day}" class="${day === d ? 'today' : ''}"><span>${day === d ? '今' : weekDay(day)}</span><i class="${progress(day).count ? 'yes' : ''}">${progress(day).count ? icon('check', 16) : Number(day.slice(8))}</i></button>`).join('')}</div></section>`;
}
function alarmRow(t, detail = false) {
  const past = t.reminder < nowTime();
  return `<button class="alarm c${color(t)}" data-action="edit" data-id="${t.id}"><time>${t.reminder}</time><i></i><span>${esc(t.title)}</span>${detail ? `<small>${past ? '已到时' : '待提醒'}</small>` : ''}</button>`;
}
function alarmCard() {
  const list = nextAlarms();
  return `<section class="card reminders"><h2>即将提醒<button class="link" data-action="reminders">全部 ${icon('next', 15)}</button></h2>
   ${
     list
       .slice(0, 3)
       .map((t) => alarmRow(t))
       .join('') || '<div class="empty mini">今天没有待触发的提醒了</div>'
   }
   <button class="notify" data-action="${enabled() ? 'reminders' : 'notify'}">${icon('bell', 16)} ${noticeLabel()}</button></section>`;
}
function row(t) {
  const d = taskDay(t),
    finished = done(t, d),
    today = state.today;
  const locked = d > today || !active(t, d);
  const type =
    t.kind === 'daily'
      ? '每天'
      : t.kind === 'long'
        ? `长期 · 至 ${shortDate(t.end)}`
        : t.start === today
          ? '今天'
          : (t.start < today && !finished ? '已逾期 · ' : '') + shortDate(t.start);
  const label = finished ? '撤销打卡' : d < today ? '补打卡' : '打卡';
  let meta = [];
  if (t.priority === 'high' || t.priority === 'low')
    meta.push(`<b class="priority ${t.priority}">${priorities[t.priority]}</b>`);
  if (t.reminder) meta.push(icon('bell', 15) + t.reminder);
  meta.push(icon(t.kind === 'daily' ? 'repeat' : t.kind === 'long' ? 'flag' : 'calendar', 15) + type);
  if (t.finished) meta.push('已结束');
  else if (t.start > today) meta.push('未开始');
  else if (t.kind === 'long' && t.end < today) meta.push('已到期');
  else if (t.kind === 'long' && tab === 'long' && page() === 'tasks')
    meta.push('已打卡 ' + t.checks.length + ' 天');
  return `<article class="task c${color(t)} ${finished ? 'completed' : ''}" data-task="${t.id}">
  <button class="tick" data-action="check" data-id="${t.id}" aria-label="${label} · ${esc(t.title)}" title="${locked ? '该日期暂不可打卡' : label}" ${locked ? 'disabled' : ''}>${icon('check', 16)}</button>
  <button class="details" data-action="edit" data-id="${t.id}"><div class="task-title"><span>${esc(t.title)}</span><small>${esc(t.subject)}</small></div>
  <div class="meta">${meta.map((m) => `<span>${m}</span>`).join('')}</div></button>
  ${button('more', 'dots', '更多操作', t.id)}
  </article>`;
}
const empty = (title, sub = '') => `<div class="empty">${icon('book', 34)}<h3>${title}</h3>${sub}</div>`;
function taskCard() {
  const all = state.tasks;
  const today = dayTasks(state.today);
  const groups = { today, long: all.filter((t) => t.kind === 'long'), all };
  const tabs = { today: '今日任务', long: '长期计划', all: '全部任务' };
  const filtered = filter || statusFilter || priorityFilter || keyword;
  const needle = keyword.toLowerCase();
  const list = groups[tab].filter(
    (t) =>
      (!filter || t.subject === filter) &&
      (!priorityFilter || t.priority === priorityFilter) &&
      (!needle || [t.title, t.subject, t.notes].some((v) => v.toLowerCase().includes(needle))) &&
      (!statusFilter ||
        (statusFilter === 'checked' ? done(t, taskDay(t)) : !done(t, taskDay(t)) && !t.finished)),
  );
  const rank = (t) =>
    t.finished
      ? 4
      : t.end && t.end < state.today
        ? 3
        : t.start > state.today
          ? 2
          : done(t, state.today)
            ? 1
            : 0;
  list.sort((a, b) => rank(a) - rank(b) || priorityRank[a.priority] - priorityRank[b.priority] || byTime(a, b));
  return `<section class="card tasks"><div class="task-head"><div class="tabs">${Object.entries(tabs)
    .map(
      ([k, v]) =>
        `<button class="${tab === k ? 'active' : ''}" data-action="tab" data-tab="${k}">${v}${tab === k ? `<small>${list.length}</small>` : ''}</button>`,
    )
    .join('')}</div>
  <div class="actions"><button data-action="filter" class="filter ${filtered ? 'on' : ''}">${icon('filter', 17)}搜索筛选</button>${addButton}</div></div>
  ${filtered ? `<button class="clear-filter" data-action="clear">${[keyword && '“' + esc(keyword) + '”', esc(filter), priorities[priorityFilter], statusFilter === 'checked' ? '已打卡' : statusFilter ? '未打卡' : ''].filter(Boolean).join(' · ')} ${icon('close', 14)}</button>` : ''}
  <div class="rows">${list.map(row).join('') || empty(filtered ? '没有符合条件的任务' : '这里还没有任务', filtered ? '试试其他筛选条件' : '点击「新建任务」，开始你的学习计划')}</div></section>`;
}
function home() {
  return hero() + `<div class="grid">${taskCard()}<aside>${progressCard()}${alarmCard()}</aside></div>`;
}
function calendar() {
  const d = parse(selected),
    month = selected.slice(0, 7);
  const first = month + '-01',
    offset = (parse(first).getDay() + 6) % 7;
  const rows = Math.ceil((offset + new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()) / 7);
  const days = Array.from({ length: rows * 7 }, (_, i) => shift(first, i - offset));
  const tasks = dayTasks(selected).sort(byTime);
  return `<div class="title"><h1>学习日历</h1>${addButton}</div><div class="grid calendar-layout">
  <section class="card calendar"><h2>${d.getFullYear()} 年 ${d.getMonth() + 1} 月 <div class="actions">${button('prev', 'prev', '上个月')}<button class="filter" data-action="today">今天</button>${button('next', 'next', '下个月')}</div></h2>
  <div class="month">${'一二三四五六日'
    .split('')
    .map((s) => '<small>周' + s + '</small>')
    .join('')}
  ${days
    .map((day) => {
      const p = progress(day);
      return `<button data-action="date" data-day="${day}" class="${day === selected ? 'active' : ''} ${day === state.today ? 'current' : ''} ${day.startsWith(month) ? '' : 'muted'}">${Number(day.slice(-2))}<small>${p.total ? p.count + ' / ' + p.total : '&nbsp;'}</small></button>`;
    })
    .join(
      '',
    )}</div><p class="hint">日期下方为当日已打卡数 / 任务总数，选择日期可查看或补打卡。</p></section>
  <section class="card daily"><h2>${d.getMonth() + 1} 月 ${d.getDate()} 日 · 星期${weekDay(selected)}<small>${tasks.length} 项任务</small></h2>
  ${tasks.map(row).join('') || empty('这天还没有安排')}</section></div>`;
}
function stats() {
  const days = Array.from({ length: 7 }, (_, i) => shift(state.today, i - 6));
  const all = state.tasks.flatMap((t) => t.checks);
  const max = Math.max(1, ...days.map((d) => progress(d).total));
  const totals = new Map();
  for (const t of state.tasks)
    if (t.checks.length) totals.set(t.subject, (totals.get(t.subject) || 0) + t.checks.length);
  const metrics = [
    ['连续打卡', streak(), '天', 'fire'],
    ['累计打卡天数', new Set(all).size, '天', 'calendar'],
    ['累计打卡次数', all.length, '次', 'check'],
    ['近七天打卡', all.filter((d) => d >= days[0]).length, '次', 'chart'],
  ];
  return `<div class="title"><h1>打卡统计</h1><div class="actions"><button class="primary" data-action="export">导出记录</button><button class="filter" data-action="today">${icon('calendar')}学习日历</button></div></div>
  <div class="metrics">${metrics.map(([label, n, unit, i]) => `<section class="card"><span>${icon(i)}${label}</span><p><strong>${n}</strong> ${unit}</p></section>`).join('')}</div>
  <div class="grid"><section class="card chart"><h2>近七天学习情况<small>已打卡 / 任务数</small></h2><div class="bars">${days
    .map((d) => {
      const p = progress(d);
      return `<button data-action="date" data-day="${d}"><b>${p.count}/${p.total}</b><div style="height:${(150 * p.total) / max}px"><i style="height:${p.percent}%"></i></div>${shortDate(d)}</button>`;
    })
    .join(
      '',
    )}</div><p class="hint">每天完成任意一项任务即计为打卡一天，点击柱形可查看当天记录。</p></section>
  <section class="card by-subject"><h2>累计科目分布</h2>
  ${
    Array.from(totals)
      .sort((a, b) => b[1] - a[1])
      .map(
        ([subject, n]) =>
          `<div class="subject c${color({ subject })}">${esc(subject)}<span>${n} 次</span><div><i style="width:${(n / all.length) * 100}%"></i></div></div>`,
      )
      .join('') || empty('暂无打卡记录')
  }</section></div>`;
}
function render() {
  if(!state.username) return;
  document.body.classList.remove('locked');
  $('nav .active')?.classList.remove('active');
  $(`nav a[href="#${page()}"]`).classList.add('active');
  $('#profile span').textContent = state.name;
  $('#inbox').classList.toggle('dot', nextAlarms().length > 0);
  $('#main').innerHTML = { tasks: home, calendar, stats }[page()]();
}
window.addEventListener('hashchange', () => {
  closeMenu();
  render();
  window.scrollTo(0, 0);
});

function dialog(title, content, onSubmit) {
  modal.innerHTML = `<form><h2 id="modal-title">${title}<button type="button" data-action="close" class="iconbtn" aria-label="关闭">${icon('close')}</button></h2>${content}<p class="error" role="alert"></p></form>`;
  modal.querySelector('form').onsubmit = (e) => {
    e.preventDefault();
    onSubmit?.(Object.fromEntries(new FormData(e.target)));
  };
  modal.showModal();
}
function footer(label, extra = '') {
  return `<footer>${extra}<button type="button" class="secondary" data-action="close">取消</button><button class="primary">${label}</button></footer>`;
}
function ask(title, detail, label, callback) {
  confirmBox.innerHTML = `<h2 id="question">${title}</h2><p>${detail}</p><footer><button class="secondary">取消</button><button class="danger primary">${label}</button></footer><div class="error"></div>`;
  confirmBox.querySelector('.secondary').onclick = () => confirmBox.close();
  confirmBox.querySelector('.danger').onclick = callback;
  confirmBox.showModal();
}
function edit(t) {
  const start = t?.start || (page() === 'calendar' ? selected : state.today);
  const kind = t?.kind || (page() === 'tasks' && tab === 'long' ? 'long' : 'once');
  const options = [...new Set([...subjects, ...state.tasks.map((x) => x.subject)])];
  dialog(
    t ? '编辑任务' : '新建任务',
    `
    <label>任务名称<input name="title" required maxlength="60" placeholder="例如：完成高数第 5 章习题" value="${esc(t?.title)}" autofocus></label>
    <div class="field">任务类型<div class="choices">${Object.entries(types)
      .map(
        ([k, v]) =>
          `<label><input type="radio" name="kind" value="${k}" ${k === kind ? 'checked' : ''}><span>${v}</span></label>`,
      )
      .join('')}</div></div>
    <div class="pair">
    <label><span id="start-label">开始日期</span><input type="date" name="start" min="1900-01-01" max="9999-12-31" value="${start}" required></label>
    <label id="end-field">截止日期<input type="date" name="end" value="${t?.kind === 'long' ? t.end : shift(start, 29)}" max="9999-12-31"></label>
    </div>
    <div class="hint" id="type-hint"></div>
    <div class="pair"><label>科目分类<input name="subject" list="subjects" maxlength="10" value="${esc(t?.subject || filter)}" placeholder="其他（可输入）"><datalist id="subjects">${options.map((s) => `<option value="${esc(s)}"></option>`).join('')}</datalist></label>
    <label>定时提醒 <small>选填</small><input type="time" name="reminder" value="${esc(t?.reminder)}"></label></div>
    <div class="field">优先级<div class="choices">${Object.entries(priorities).map(([k, v]) =>
      `<label><input type="radio" name="priority" value="${k}" ${k === (t?.priority || 'normal') ? 'checked' : ''}><span>${v}</span></label>`
    ).join('')}</div></div>
    <label>任务备注 <small>选填</small><textarea name="notes" maxlength="500" rows="3" placeholder="记录学习内容或目标…">${esc(t?.notes)}</textarea></label>
    ${footer(t ? '保存修改' : '创建任务', t ? `<button type="button" class="red" data-action="delete" data-id="${t.id}">删除任务</button>` : '')}`,
    (data) => {
      data.subject = data.subject.trim() || '其他';
      save(
        'tasks' + (t ? '/' + t.id : ''),
        t ? 'PUT' : 'POST',
        data,
        t ? '修改已保存' : '任务已创建',
        () => {
          filter = statusFilter = priorityFilter = keyword = '';
          if (page() === 'tasks')
            tab =
              data.kind === 'long' && tab === 'long'
                ? 'long'
                : data.start > state.today ||
                    (data.kind === 'once' && data.start < state.today) ||
                    (data.kind === 'long' && data.end < state.today)
                  ? 'all'
                  : 'today';
          if (page() === 'calendar' && !t) selected = data.start;
        },
      );
    },
  );
  const f = $('#modal form').elements;
  const sync = () => {
    const k = f.kind.value;
    $('#start-label').textContent = k === 'once' ? '任务日期' : '开始日期';
    $('#end-field').hidden = k !== 'long';
    f.end.disabled = k !== 'long';
    f.end.required = k === 'long';
    f.end.min = f.start.value;
    $('#type-hint').textContent = {
      once: '仅在所选日期安排一次。',
      daily: '从开始日期起每天打卡，可随时结束。',
      long: '从开始到截止日期每天打卡，可提前结束。',
    }[k];
  };
  f.start.onchange = () => {
    if (f.start.value && f.end.value < f.start.value) f.end.value = shift(f.start.value, 29);
    sync();
  };
  modal.querySelectorAll('[name=kind]').forEach((el) => (el.onchange = sync));
  sync();
}
function profile() {
  dialog(
    '个人设置',
    `<label>昵称<input name="name" required maxlength="12" value="${esc(state.name)}"></label>
    <p class="hint">当前账号　${esc(state.username)}　·　多设备同步已开启</p>
    <div class="accountLinks"><button type="button" data-action="password">修改密码</button><button type="button" data-action="logout">退出登录</button></div>
    ${state.tasks.some((t) => t.demo) ? '<button type="button" class="red reset" data-action="demo">清除示例任务与示例打卡</button>' : ''}
    ${footer('保存')}`,
    (data) => save('profile', 'PUT', data, '昵称已更新'),
  );
}
function csvCell(value) {
  // Keep user-provided fields as text when a spreadsheet opens the CSV.
  const text = String(value ?? '');
  const prefix = /^\s*[=+\-@＝＋－＠]/u.test(text) ? "'" : '';
  return '"' + prefix + text.replaceAll('"', '""') + '"';
}
function showExport() {
  const rows = state.tasks.flatMap((t) => t.checks.map((day) =>
    [day, t.title, t.subject, types[t.kind], priorities[t.priority], t.notes]
  )).sort((a, b) => b[0].localeCompare(a[0]));
  if (!rows.length) return toast('暂无打卡记录，完成一次打卡后再导出');
  const start = rows[rows.length - 1][0];
  const end = state.today;
  dialog('导出打卡记录',
    `<div class="pair"><label>开始日期<input required type="date" name="start" value="${start}" max="${end}"></label>
    <label>结束日期<input required type="date" name="end" value="${end}" max="${end}"></label></div>
    <p id="export-count" aria-live="polite"></p>
    <div class="hint">仅包含当前账号的打卡明细及任务备注，可用 Excel 打开。</div>${footer('下载 CSV')}`,
    ({ start, end }) => {
      const selectedRows = between(start, end);
      if (!selectedRows.length) return;
      const data = [['打卡日期', '任务名称', '科目', '任务类型', '优先级', '任务备注'], ...selectedRows];
      const csv = data.map((row) => row.map(csvCell).join(',')).join('\r\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['\ufeff', csv], {type: 'text/csv;charset=utf-8'}));
      a.download = `知叶打卡_${start}_${end}.csv`;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      modal.close();
    });
  const between = (from, to) => rows.filter(([day]) => day >= from && day <= to);
  const form = $('#modal form');
  form.oninput = () => {
    const {start, end} = form.elements;
    const count = between(start.value, end.value).length;
    $('#export-count').textContent = start.value > end.value ? '结束日期不能早于开始日期' : `所选日期内共有 ${count} 条打卡记录`;
    form.querySelector('.primary').disabled = !count;
  };
  form.oninput();
}
function showFilter() {
  const options = Array.from(new Set(state.tasks.map((t) => t.subject)));
  dialog(
    '搜索与筛选',
    `<label>关键词<input type="search" name="keyword" maxlength="60" placeholder="搜索任务名称、科目或备注" value="${esc(keyword)}" autofocus></label>
    <label>优先级<select name="priority"><option value="">全部优先级</option>${Object.entries(priorities).map(([k,v]) =>
      `<option value="${k}" ${priorityFilter === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
    <label>科目<select name="subject"><option value="">全部科目</option>${options.map((s) => `<option ${filter === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></label>
    <label>打卡状态<select name="status"><option value="">全部状态</option><option value="checked" ${statusFilter === 'checked' ? 'selected' : ''}>已打卡</option><option value="unchecked" ${statusFilter === 'unchecked' ? 'selected' : ''}>未打卡</option></select></label>
    ${footer('应用筛选', '<button type="button" data-action="clear" class="link">重置</button>')}`,
    (data) => {
      keyword = data.keyword.trim();
      priorityFilter = data.priority;
      filter = data.subject;
      statusFilter = data.status;
      modal.close();
      render();
    },
  );
}
function closeMenu() {
  $('.popup')?.remove();
  menuId = null;
}
function more(el, t) {
  const already = menuId === t.id;
  closeMenu();
  if (already) return;
  menuId = t.id;
  const rect = el.getBoundingClientRect();
  const popup = document.createElement('div');
  popup.className = 'popup';
  popup.innerHTML = [
    ...(!t.finished ? [['edit', 'edit', '编辑任务']] : []),
    ...(t.kind !== 'once' && t.start <= state.today && (t.finished || !t.end || t.end >= state.today)
      ? [['finish', 'flag', t.finished ? '恢复计划' : '结束计划']]
      : []),
    ['delete', 'trash', '删除任务'],
  ]
    .map(
      ([key, i, label]) =>
        `<button data-action="${key}" data-id="${t.id}">${icon(i, 16)}${label}</button>`,
    )
    .join('');
  document.body.append(popup);
  popup.style.left = rect.right - popup.offsetWidth + 'px';
  popup.style.top =
    (rect.bottom + popup.offsetHeight + 6 > innerHeight ? rect.top - popup.offsetHeight : rect.bottom) +
    'px';
  popup.querySelector('button').focus({ preventScroll: true });
}
window.addEventListener('scroll', closeMenu);
window.addEventListener('resize', closeMenu);
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeMenu();
});
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (el?.dataset.action !== 'more') closeMenu();
  if (!el) return;
  const { action, id, day } = el.dataset,
    t = findTask(id);
  switch (action) {
    case 'close':
      modal.close();
      break;
    case 'logout':
      request('/api/logout','POST',{}).then(()=>location.reload()).catch(e=>$('#modal .error').textContent=e.message);
      break;
    case 'password':
      changePassword();
      break;
    case 'profile':
      profile();
      break;
    case 'reminders':
      reminderCenter();
      break;
    case 'notify':
      notices();
      break;
    case 'stats':
      location.hash = 'stats';
      break;
    case 'add':
      edit();
      break;
    case 'edit':
      if (t?.finished) toast('请在更多操作中先恢复计划');
      else if (t) edit(t);
      break;
    case 'more':
      more(el, t);
      break;
    case 'export':
      showExport();
      break;
    case 'filter':
      showFilter();
      break;
    case 'tab':
      tab = el.dataset.tab;
      filter = statusFilter = priorityFilter = keyword = '';
      render();
      break;
    case 'clear':
      filter = statusFilter = priorityFilter = keyword = '';
      modal.close();
      render();
      break;
    case 'date':
    case 'today':
      selected = day || state.today;
      if (page() === 'calendar') render();
      else location.hash = 'calendar';
      break;
    case 'prev':
    case 'next': {
      const d = parse(selected);
      d.setDate(1);
      d.setMonth(d.getMonth() + (action === 'prev' ? -1 : 1));
      selected = iso(d);
      render();
      break;
    }
    case 'check': {
      const d = taskDay(t),
        checked = done(t, d);
      save(
        'tasks/' + id + '/check',
        'PUT',
        { day: d, done: !checked },
        checked ? '已撤销打卡' : d < state.today ? '补打卡成功' : '打卡成功，继续加油！',
      );
      break;
    }
    case 'delete':
      ask(
        '删除任务？',
        '「' + esc(t.title) + '」及其所有打卡记录都会被删除，无法恢复。',
        '确认删除',
        () => save('tasks/' + id, 'DELETE', {}, '任务已删除'),
      );
      break;
    case 'demo':
      ask(
        '清除示例数据？',
        '将清除未编辑过的示例任务及其全部打卡记录。你新建或编辑过的任务会保留。',
        '确认清除',
        () =>
          save('demo', 'DELETE', {}, '示例数据已清除', () => {
            filter = statusFilter = priorityFilter = keyword = '';
          }),
      );
      break;
    case 'finish': {
      const update = () =>
        save(
          'tasks/' + id + '/finish',
          'PUT',
          { finished: !t.finished },
          t.finished ? '计划已恢复' : '计划已结束',
        );
      if (t.finished) update();
      else
        ask(
          '结束这项计划？',
          '历史打卡会保留，不再生成后续任务和提醒。可在全部任务中恢复。',
          '结束计划',
          update,
        );
      break;
    }
  }
});

// 到点检查，使用“任务 + 日期 + 时刻”避免刷新后重复提示。
const canNotify = () => 'Notification' in window && window.isSecureContext;
const enabled = () =>
  canNotify() && Notification.permission === 'granted' && localStorage.getItem('desktop:'+state.username) === 'on';
const noticeLabel = () => (enabled() ? '已开启桌面通知' : '开启桌面通知');
function reminderCenter(info = '') {
  const list = getAlarms();
  dialog(
    '今日提醒',
    `<p class="hint">仅显示今日未打卡任务的提醒，点击可修改时间。请保持服务和网页打开，页面关闭后不会推送。</p>
    <div class="alarm-list">${list.map((t) => alarmRow(t, true)).join('') || empty('今日暂无提醒')}</div>
    <button type="button" class="notify" data-action="notify">${icon('bell')} ${enabled() ? '关闭桌面通知' : noticeLabel()}</button><p class="hint">${info}</p>`,
  );
}
async function notices() {
  let msg = '';
  if (enabled()) localStorage.setItem('desktop:'+state.username, 'off');
  else if (!canNotify()) msg = '浏览器暂不支持桌面通知，页面内提醒仍然有效。';
  else {
    try {
      const result = await Notification.requestPermission();
      if (result === 'granted') localStorage.setItem('desktop:'+state.username, 'on');
      else msg = '请在浏览器网站设置中允许通知。当前仍会在页面内提醒。';
    } catch {
      msg = '桌面通知不可用，已保留页面内提醒。';
    }
  }
  render();
  reminderCenter(msg);
}
function remind() {
  const d = state.today,
    time = nowTime();
  if (d !== iso(new Date())) return;
  const alarms = getAlarms();
  for (const alert of Array.from($('#alerts').children)) {
    if (
      !alarms.some(
        (t) => String(t.id) === alert.dataset.id && d + 'T' + t.reminder === alert.dataset.stamp,
      )
    )
      alert.remove();
  }
  for (const t of alarms) {
    const stamp = d + 'T' + t.reminder;
    const key = 'alarm-' + state.username + '-' + t.id;
    if (t.reminder > time || stamp < t.alarm_since || localStorage.getItem(key) === stamp) continue;
    localStorage.setItem(key, stamp);
    const el = document.createElement('div');
    el.dataset.id = t.id;
    el.dataset.stamp = stamp;
    el.innerHTML = `${icon('bell', 22)}<div><b>学习提醒 · ${t.reminder}</b><p>${esc(t.title)}</p></div><button aria-label="知道了">${icon('close')}</button>`;
    el.querySelector('button').onclick = () => el.remove();
    $('#alerts').append(el);
    if (enabled()) {
      try {
        new Notification('知叶 · 学习提醒', { body: t.title, icon: 'logo.svg', tag: key });
      } catch {}
    }
  }
}
let lastMinute = nowTime(),
  loading = false,
  initialized = false;
async function refresh() {
  if (loading || pending || $('#access')) return;
  loading = true;
  try {
    const old = state;
    const fresh = await request();
    if (state !== old || pending) return;
    const changed = JSON.stringify(state) !== JSON.stringify(fresh);
    if (selected === state.today && state.today !== fresh.today) selected = fresh.today;
    if(state.username && fresh.username!==state.username) return location.reload();
    state = fresh;
    if (changed || !initialized || $('#retry')) render();
    initialized = true;
    remind();
  } catch {
    if ($('#access')) return;
    if (!initialized)
      $('#main').innerHTML =
        '<div id="retry" class="empty">暂时无法连接云端服务，请稍后刷新。</div>';
    else toast('暂时无法同步，请检查云端服务');
  } finally {
    loading = false;
  }
}
refresh();
setInterval(()=>{if(!document.hidden && initialized)refresh()},10000);
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
setInterval(() => {
  if(!initialized) return;
  if (lastMinute !== nowTime()) {
    if (initialized && page() === 'tasks' && !menuId) {
      $('.reminders').outerHTML = alarmCard();
      $('#inbox').classList.toggle('dot', nextAlarms().length > 0);
      if (lastMinute.slice(0, 2) !== nowTime().slice(0, 2)) $('.hero').outerHTML = hero();
    }
    lastMinute = nowTime();
    refresh();
  }
  remind();
}, 3000);
window.addEventListener('focus', refresh);

function secretField(label,name,current=false){
  return `<label>${label}<input type="password" name="${name}" required maxlength="128" ${current?'':'minlength="12"'} autocomplete="${current?'current':'new'}-password" placeholder="${current?'请输入当前密码':'至少 12 个字符'}"></label>`;
}
function showAccess(signup){
  document.body.classList.add('locked');
  $('#main').innerHTML=`<section id="access" class="card">
    <div class="welcome"><img src="logo.svg" width="33" alt="">知叶学习清单</div>
    <form id="entry"><h1>${signup?'创建账号':'欢迎回来'}</h1>
    <p class="hint">${signup?'每个账号拥有独立的任务和打卡记录。':'登录后，在手机和电脑上继续学习。'}</p>
    <label>用户名<input name="username" autocomplete="username" required minlength="3" maxlength="24" placeholder="3–24 位字母、数字或下划线"></label>
    ${secretField('密码','password',!signup)}
    ${signup?secretField('确认密码','confirm'):''}
    <p role="alert" class="error"></p>
    <button class="primary">${signup?'注册并登录':'登录'}</button>
    <button class="swap" type="button">${signup?'已有账号？返回登录':'没有账号？注册新账号'}</button>
    </form></section>`;
  $('#entry .swap').onclick=()=>showAccess(!signup);
  $('#entry').onsubmit=async e=>{
    e.preventDefault();
    const f=e.currentTarget, {username,password,confirm}=Object.fromEntries(new FormData(f));
    if(signup && password!==confirm){ f.querySelector('.error').textContent='两次输入的密码不一致';return; }
    f.querySelectorAll('button').forEach(b=>b.disabled=true);
    try {
      await request(signup?'/api/register':'/api/login','POST',{username,password});
      history.replaceState(null,"",location.pathname);
      if(!location.hash)location.reload();
    } catch(err){
      f.querySelector('.error').textContent=err.message;
      f.querySelectorAll('button').forEach(b=>b.disabled=false);
    }
  };
}
function changePassword(){
  dialog('修改密码',secretField('当前密码','old',true)+secretField('新密码','password')+secretField('确认新密码','confirm')+
    '<p class="hint">保存后，其他设备需要用新密码重新登录。</p>'+footer('保存新密码'),({old,password,confirm})=>{
    if(password!==confirm){$('#modal .error').textContent='两次输入的密码不一致';return;}
    save('password','PUT',{old,password},'密码已修改，其他设备需重新登录');
  });
}

