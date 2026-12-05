// ================================
// Daily App —— 主程序
// 分成几块：小工具 / 页面切换 / 待办 / 记账 / 运动
// ================================

// ---------- 小工具 ----------
const $ = id => document.getElementById(id);

// 新建一个页面元素，例：el('div', 'item', '你好')
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

// 给每条记录一个独一无二的编号
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// 本地存储：数据只存在你自己的手机里
const store = {
  get(key, fallback) {
    try {
      const raw = localStorage.getItem('daily.' + key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem('daily.' + key, JSON.stringify(value)); }
    catch (e) { alert('保存失败：手机存储空间可能满了'); }
  }
};

// 日期工具（都用"本地时间"，避免时区把日期算错一天）
const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];
function dateStr(d) {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function parseDate(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}
function addDays(s, n) {
  const d = parseDate(s);
  d.setDate(d.getDate() + n);
  return dateStr(d);
}
const todayStr = () => dateStr(new Date());
function dayLabel(s) {
  const d = parseDate(s);
  const base = `${d.getMonth() + 1}月${d.getDate()}日 周${WEEKDAYS[d.getDay()]}`;
  if (s === todayStr()) return '今天 · ' + base;
  if (s === addDays(todayStr(), -1)) return '昨天 · ' + base;
  return base;
}
const shortDay = s => { const d = parseDate(s); return `${d.getMonth() + 1}月${d.getDate()}日`; };

// 把用户输入的数字读出来（"4,50" 和 "4.50" 都可以）
function toNumber(v) {
  const n = parseFloat(String(v).replace(',', '.').trim());
  return isFinite(n) ? n : NaN;
}
const round2 = n => Math.round(n * 100) / 100;
const euro = n => '€' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// 弹出层：打开 / 关闭
function openSheet(id) { $(id).classList.add('open'); }
function closeSheet(id) { $(id).classList.remove('open'); }
document.querySelectorAll('.sheet-bg').forEach(bg => {
  bg.addEventListener('click', e => {
    if (e.target === bg || e.target.closest('[data-close]')) closeSheet(bg.id);
  });
});


// ================================
// 1. 页面切换
// ================================
const PAGES = ['briefing', 'todo', 'fitness', 'budget'];

function showPage() {
  let name = location.hash.replace('#', '');
  if (!PAGES.includes(name)) name = 'briefing'; // 默认打开早报

  document.querySelectorAll('.page').forEach(p => p.classList.toggle('active', p.id === 'page-' + name));
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.page === name));

  const page = $('page-' + name);
  $('page-title').textContent = page.dataset.title;
  $('top-mascot').src = page.dataset.mascot;
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', showPage);

$('today').textContent = (() => {
  const d = new Date();
  return `${d.getMonth() + 1}月${d.getDate()}日 · 星期${WEEKDAYS[d.getDay()]}`;
})();


// ================================
// 2. 待办猫猫
// ================================
// 一整个列表（不再分「工作 / 生活」），排版参考 iPhone「提醒事项」

let todos = store.get('todos', []);
// 一次性整理：以前新的排在最前面，现在改成按加入时间排，最新的在最后
if (!store.get('todosOrderV2', false)) {
  todos.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  store.set('todos', todos);
  store.set('todosOrderV2', true);
}
// 「已完成」是显示还是隐藏（默认隐藏，和提醒事项一样）
let showDone = store.get('todoShowDone', false);

function saveTodos() { store.set('todos', todos); renderTodos(); }

// 做一行待办
function todoRow(t) {
  const row = el('div', 'item todo' + (t.done ? ' done' : ''));
  row.dataset.id = t.id;
  enableDrag(row);

  const check = el('button', 'check', t.done ? '✓' : '');
  check.setAttribute('aria-label', t.done ? '标为未完成' : '标为完成');
  check.onclick = () => { t.done = !t.done; saveTodos(); };

  const text = el('button', 'todo-text');
  text.appendChild(el('div', 'item-title', t.text));
  text.onclick = () => editTodo(row, t); // 点文字 = 原地改字；打勾请点左边圆圈

  const del = el('button', 'del-x', '✕');
  del.setAttribute('aria-label', '删除');
  del.onclick = () => deleteTodo(t);

  row.append(check, text, del);
  return row;
}

// 底部弹出「撤销」小条，5 秒内点一下就能恢复（待办、运动记录共用）
let undoTimer = 0;
function showUndo(text, restore) {
  let bar = $('undo-bar');
  if (!bar) {
    bar = el('div', 'undo-bar');
    bar.id = 'undo-bar';
    document.body.appendChild(bar);
  }
  bar.innerHTML = '';
  const msg = el('span', 'undo-msg', text);
  const btn = el('button', 'undo-btn', '撤销');
  btn.onclick = () => { restore(); bar.classList.remove('show'); };
  bar.append(msg, btn);
  bar.classList.add('show');
  clearTimeout(undoTimer);
  undoTimer = setTimeout(() => bar.classList.remove('show'), 5000);
}

// 删除待办：先删掉，5 秒内可以撤销，恢复到原来的位置
function deleteTodo(t) {
  const at = todos.findIndex(x => x.id === t.id);
  if (at < 0) return;
  todos.splice(at, 1);
  saveTodos();
  showUndo('已删除「' + t.text + '」', () => {
    if (!todos.some(x => x.id === t.id)) {
      todos.splice(Math.min(at, todos.length), 0, t);
      saveTodos();
    }
  });
}

// 打字的地方：用会自动变高的多行框，长待办能整条看到（回车不换行，而是保存）
function makeTodoInput(hint) {
  const input = document.createElement('textarea');
  input.className = 'todo-new-input';
  input.rows = 1;
  input.maxLength = 200;
  input.autocomplete = 'off';
  input.enterKeyHint = hint;
  const grow = () => { input.style.height = 'auto'; input.style.height = input.scrollHeight + 'px'; };
  input.addEventListener('input', grow);
  input.grow = grow;
  return input;
}
const cleanText = v => v.replace(/\s*\n\s*/g, ' ').trim();

function renderTodos() {
  const list = $('t-list');
  list.innerHTML = '';

  const undone = todos.filter(t => !t.done);
  const done = todos.filter(t => t.done);

  // 没做完的
  const items = el('div', 't-items');
  items.dataset.kind = 'undone';
  items.appendChild(el('div', 't-empty-hint', '没有待办 🎉 点右上角 ＋ 添加'));
  undone.forEach(t => items.appendChild(todoRow(t)));
  list.appendChild(items);

  // 做完的：点右上角「显示」才出现，排在最下面
  if (done.length) {
    const dl = el('div', 't-items t-done-list');
    dl.dataset.kind = 'done';
    dl.hidden = !showDone;
    done.forEach(t => dl.appendChild(todoRow(t)));
    list.appendChild(dl);
  }

  // 列表下面的空白处：点一下 = 新加一条（和提醒事项一样）
  const tail = el('button', 't-tail');
  tail.setAttribute('aria-label', '新待办');
  tail.onclick = () => startNewTodo();
  list.appendChild(tail);

  updateTodoMeta();
}

// 只更新数字和提示文字（不重画列表）
function updateTodoMeta() {
  const left = todos.filter(t => !t.done).length;
  const doneCount = todos.length - left;
  $('t-left').textContent = doneCount ? `${doneCount} 项已完成` : `还有 ${left} 件没做`;
  $('t-clear').style.display = doneCount ? '' : 'none';
  $('t-show').style.display = doneCount ? '' : 'none';
  $('t-show').textContent = showDone ? '隐藏' : '显示';
}

// 点「＋ 新待办」或列表下面的空白：最下面直接出现一行空白待办，光标就在里面
// 回车 = 保存并自动开下一行；点别处 = 保存（空的就不要了）
// afterId：新的一行要紧跟在哪条待办后面（不给 = 放在最下面）
function startNewTodo(afterId) {
  const old = document.querySelector('.todo-new');
  if (old) {
    if (!afterId) { old.querySelector('.todo-new-input').focus(); return; }
    old.querySelector('.todo-new-input').blur(); // 正在写的那行先保存
  }
  const items = document.querySelector('.t-items[data-kind="undone"]');
  if (!items) return;

  const row = el('div', 'item todo todo-new');
  const check = el('span', 'check');
  const input = makeTodoInput('next');
  input.placeholder = '要做什么？';
  row.append(check, input);

  const afterRow = afterId && items.querySelector(`:scope > .todo[data-id="${afterId}"]`);
  if (afterRow) afterRow.after(row); else items.appendChild(row);
  input.focus(); // 必须在点击里立刻 focus，iPhone 才会弹出键盘
  row.scrollIntoView({ block: 'nearest' });

  let finished = false;
  const finish = (again) => {
    if (finished) return;
    finished = true;
    const text = cleanText(input.value);
    let t = null;
    if (text) {
      t = { id: uid(), text, done: false, createdAt: Date.now() };
      // 在数据里也放在“前一条”的后面，这样顺序和屏幕上一样
      const at = afterRow ? todos.findIndex(x => x.id === afterId) : -1;
      if (at >= 0) todos.splice(at + 1, 0, t); else todos.push(t);
      store.set('todos', todos);
      row.replaceWith(todoRow(t)); // 只换掉这一行，不重画整个列表（这样点别的按钮不会“点空”）
      updateTodoMeta();
    } else {
      row.remove();
    }
    if (again && t) startNewTodo(t.id); // 紧跟在刚写好的这条下面再开一行
  };

  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); finish(true); }
    if (e.key === 'Escape') { input.value = ''; input.blur(); }
  });
  input.addEventListener('blur', () => finish(false));
}

// 点一条待办的文字：文字变成可以打字的样子，光标在最后
// 回车 = 保存，并在这条下面马上开一行新的；点别处 = 只保存；改成空的 = 保留原来的字（删除请点 ✕）
function editTodo(row, t) {
  if (row.classList.contains('editing')) return;
  row.classList.add('editing');
  const text = row.querySelector('.todo-text');
  const input = makeTodoInput(t.done ? 'done' : 'next');
  input.value = t.text;
  text.replaceWith(input);
  input.grow();
  input.focus(); // 必须在点击里立刻 focus，iPhone 才会弹出键盘
  const end = input.value.length;
  input.setSelectionRange(end, end);

  let finished = false;
  const finish = (keep) => {
    if (finished) return;
    finished = true;
    const v = cleanText(input.value);
    if (keep && v && v !== t.text) { t.text = v; store.set('todos', todos); }
    if (row.isConnected) row.replaceWith(todoRow(t)); // 只换这一行
  };
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      finish(true);
      if (!t.done) startNewTodo(t.id); // 没做完的：在这条下面紧接着开一行新的
    }
    if (e.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
}

// ---- 长按拖动排序 ----
// 手指按住一行不动约 0.2 秒 → 这行“浮起来”，拖到想要的位置再松手。
// 没做完的和已完成的各自在自己的范围里换位置。
let drag = null;          // 正在拖的那一行的信息
let suppressClick = false; // 刚拖完，别把松手当成“打勾”

function enableDrag(row) {
  row.addEventListener('touchstart', e => {
    if (e.touches.length !== 1 || e.target.closest('.del-x, .todo-new-input')) return;
    pressStart(row, e.touches[0].clientY);
  }, { passive: true });
  row.addEventListener('mousedown', e => {
    if (e.button !== 0 || e.target.closest('.del-x, .todo-new-input')) return;
    pressStart(row, e.clientY);
  });
}

function pressStart(row, y) {
  cancelPress();
  if (row.classList.contains('editing') || row.classList.contains('todo-new')) return;
  drag = { row, startY: y, y, active: false };
  row.classList.add('pressing');           // 一按下就有反馈，不用干等
  drag.timer = setTimeout(() => beginDrag(), 220);
}

function cancelPress() {
  if (drag && !drag.active) {
    clearTimeout(drag.timer);
    drag.row.classList.remove('pressing');
    drag = null;
  }
}

function beginDrag() {
  const { row } = drag;
  if (!row.isConnected) { drag = null; return; }
  drag.active = true;
  row.classList.remove('pressing');

  const r = row.getBoundingClientRect();
  drag.kind = row.classList.contains('done') ? 'done' : 'undone';
  drag.h = r.height;
  drag.grab = drag.startY - r.top;   // 手指按在这一行的哪个高度
  drag.top = r.top;

  // 原位置放一个“空位”，这一行浮起来跟着手指走
  const ph = el('div', 'todo-placeholder');
  ph.style.height = r.height + 'px';
  row.before(ph);
  drag.ph = ph;
  Object.assign(row.style, { position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', margin: '0' });
  row.classList.add('dragging');
  $('t-list').classList.add('sorting');
  if (navigator.vibrate) navigator.vibrate(15);
}

// 其它行顺滑地让位（先记下原来的位置，挪完再从原位置滑过去）
function slideAround(mutate) {
  const els = [...$('t-list').querySelectorAll('.todo:not(.dragging), .t-empty-hint')];
  const before = els.map(e => e.getBoundingClientRect().top);
  mutate();
  els.forEach(e => { e.style.transition = 'none'; e.style.transform = ''; });
  const after = els.map(e => e.getBoundingClientRect().top);
  els.forEach((e, i) => {
    const d = before[i] - after[i];
    if (Math.abs(d) > 0.5) e.style.transform = `translate3d(0,${d}px,0)`;
  });
  void $('t-list').offsetHeight; // 让浏览器先“记住”起点
  els.forEach(e => {
    if (e.style.transform) { e.style.transition = 'transform .16s ease-out'; e.style.transform = ''; }
  });
}

// 根据浮起来那一行的中心，决定空位应该在哪个分区、哪一行前面
function placeHolder() {
  const list = $('t-list');
  const center = drag.y - drag.grab + drag.h / 2 - list.getBoundingClientRect().top;
  const conts = [...list.querySelectorAll(`.t-items[data-kind="${drag.kind}"]:not([hidden])`)];
  let box = null, best = Infinity;
  conts.forEach(c => {
    const top = c.offsetTop, bottom = top + c.offsetHeight;
    const d = center < top ? top - center : center > bottom ? center - bottom : 0;
    if (d < best) { best = d; box = c; }
  });
  if (!box) return;

  const rows = [...box.querySelectorAll(':scope > .todo:not(.dragging):not(.todo-new)')];
  const before = rows.find(r => center < r.offsetTop + r.offsetHeight / 2)
    || box.querySelector(':scope > .todo-new')
    || null;
  if (drag.box === box && drag.before === before) return; // 位置没变
  drag.box = box;
  drag.before = before;
  slideAround(() => box.insertBefore(drag.ph, before));
}

function moveDrag(y) {
  drag.y = y;
  drag.row.style.transform = `translate3d(0,${y - drag.startY}px,0) scale(1.03)`;
  placeHolder();
}

// 拖到屏幕上下边缘时，页面自己慢慢滚
function autoScroll() {
  if (!drag || !drag.active) return;
  const edge = 90, h = window.innerHeight;
  let v = 0;
  if (drag.y < edge) v = -Math.ceil((edge - drag.y) / 8);
  else if (drag.y > h - edge - 80) v = Math.ceil((drag.y - (h - edge - 80)) / 8);
  if (v) { window.scrollBy(0, v); moveDrag(drag.y); }
  requestAnimationFrame(autoScroll);
}

function onMove(y, e) {
  if (!drag) return;
  if (!drag.active) {
    if (Math.abs(y - drag.startY) > 8) cancelPress(); // 手指动了 = 想滚动页面，不是长按
    return;
  }
  if (e.cancelable) e.preventDefault(); // 拖动时别让页面跟着滚
  if (!drag.scrolling) { drag.scrolling = true; requestAnimationFrame(autoScroll); }
  // 每一帧只画一次（手指事件可能比屏幕刷新还快）
  drag.y = y;
  if (!drag.frame) drag.frame = requestAnimationFrame(() => { if (drag && drag.active) { drag.frame = 0; moveDrag(drag.y); } });
}

function endDrag(e) {
  if (!drag) return;
  if (!drag.active) { cancelPress(); return; }
  if (e && e.cancelable) e.preventDefault();
  moveDrag(drag.y);
  const { row, ph, top } = drag;
  drag = null;
  suppressClick = true;
  setTimeout(() => { suppressClick = false; }, 400);

  // 松手：这一行顺滑地落进空位，然后再保存顺序
  row.classList.remove('dragging');
  row.classList.add('dropping');
  row.style.transform = `translate3d(0,${ph.getBoundingClientRect().top - top}px,0)`;
  setTimeout(() => finishDrop(row, ph), 130);
}

function finishDrop(row, ph) {
  $('t-list').classList.remove('sorting');
  ph.replaceWith(row);

  const byId = Object.fromEntries(todos.map(t => [t.id, t]));

  // 按现在屏幕上的顺序重新排（收起来的“已完成”也在里面，只是看不见）
  const ordered = [];
  $('t-list').querySelectorAll('.todo:not(.todo-new)').forEach(r => {
    const t = byId[r.dataset.id];
    if (t && !ordered.includes(t)) ordered.push(t);
  });
  todos.forEach(t => { if (!ordered.includes(t)) ordered.push(t); });
  todos = ordered;
  saveTodos();
}

document.addEventListener('touchmove', e => onMove(e.touches[0].clientY, e), { passive: false });
document.addEventListener('mousemove', e => onMove(e.clientY, e));
document.addEventListener('touchend', endDrag, { passive: false });
document.addEventListener('touchcancel', endDrag);
document.addEventListener('mouseup', endDrag);
document.addEventListener('contextmenu', e => { if (drag && e.target.closest('.todo')) e.preventDefault(); });
$('t-list').addEventListener('click', e => {
  if (suppressClick) { e.stopPropagation(); e.preventDefault(); }
}, true);

$('t-clear').onclick = () => { todos = todos.filter(t => !t.done); saveTodos(); };
$('t-show').onclick = () => { showDone = !showDone; store.set('todoShowDone', showDone); renderTodos(); };
$('t-new').onclick = () => startNewTodo();


// ================================
// 3. 记账小猪
// ================================
const CATEGORIES = [
  { id: 'food',      name: '餐饮', emoji: '🍜' },
  { id: 'market',    name: '超市', emoji: '🛒' },
  { id: 'shopping',  name: '购物', emoji: '🛍️' },
  { id: 'transport', name: '交通', emoji: '🚇' },
  { id: 'home',      name: '住房', emoji: '🏠' },
  { id: 'daily',     name: '日用', emoji: '🧻' },
  { id: 'fun',       name: '娱乐', emoji: '🎮' },
  { id: 'health',    name: '健康', emoji: '💊' },
  { id: 'travel',    name: '旅行', emoji: '✈️' },
  { id: 'gift',      name: '人情', emoji: '🧧' },
  { id: 'other',     name: '其他', emoji: '📦' }
];
const catOf = id => CATEGORIES.find(c => c.id === id) || CATEGORIES[CATEGORIES.length - 1];

// 可选货币（汇率来自欧洲央行，通过 frankfurter 免费获取）
const CURRENCIES = [
  ['EUR', '€ 欧元'], ['CNY', '¥ 人民币'], ['USD', '$ 美元'], ['GBP', '£ 英镑'],
  ['CHF', 'CHF 瑞郎'], ['JPY', '円 日元'], ['HKD', 'HK$ 港币'], ['KRW', '₩ 韩元'],
  ['SGD', 'S$ 新元'], ['THB', '฿ 泰铢'], ['DKK', 'kr 丹麦'], ['SEK', 'kr 瑞典'],
  ['NOK', 'kr 挪威'], ['PLN', 'zł 波兰'], ['CZK', 'Kč 捷克'], ['HUF', 'Ft 匈牙利']
];

let expenses = store.get('expenses', []);
// "买菜"分类已去掉：以前记成买菜的，自动并入"超市"
if (expenses.some(x => x.cat === 'grocery')) {
  expenses.forEach(x => { if (x.cat === 'grocery') x.cat = 'market'; });
  store.set('expenses', expenses);
}
let rates = store.get('rates', null);     // { date, fetchedOn, rates: { CNY: 7.8, ... } }  意思是 1€ = 7.8¥
let bMonth = todayStr().slice(0, 7);      // 正在看的月份，例 "2026-11"
let bEditing = null;                      // 正在修改的那一笔（新建时为空）
let bCat = 'food';

// 联网拿最新汇率（每天最多拿一次；只发送"要欧元汇率"这个请求，不发送任何账目）
async function fetchRates(force) {
  if (!force && rates && rates.fetchedOn === todayStr()) return rates;
  const urls = [
    'https://api.frankfurter.dev/v1/latest?base=EUR',
    'https://api.frankfurter.app/latest?from=EUR'
  ];
  for (const url of urls) {
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) continue;
      const data = await res.json();
      if (data && data.rates) {
        rates = { date: data.date, fetchedOn: todayStr(), rates: data.rates };
        store.set('rates', rates);
        return rates;
      }
    } catch (e) { /* 没网，试下一个 */ }
  }
  return rates; // 拿不到就用上次存的
}

function saveExpenses() {
  expenses.sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt));
  store.set('expenses', expenses);
  renderBudget();
}

function renderBudget() {
  const [y, m] = bMonth.split('-').map(Number);
  $('b-month').textContent = `${y}年${m}月`;
  $('b-next').style.visibility = bMonth >= todayStr().slice(0, 7) ? 'hidden' : 'visible';

  const monthItems = expenses.filter(x => x.date.startsWith(bMonth));
  const total = monthItems.reduce((s, x) => s + x.eur, 0);
  $('b-total').textContent = euro(total);

  // 分类汇总条
  const byCat = {};
  monthItems.forEach(x => { byCat[x.cat] = (byCat[x.cat] || 0) + x.eur; });
  const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
  const max = cats.length ? cats[0][1] : 1;
  const bars = $('b-cats');
  bars.innerHTML = '';
  cats.forEach(([id, sum]) => {
    const c = catOf(id);
    const row = el('div', 'cat-bar');
    row.appendChild(el('span', '', `${c.emoji} ${c.name}`));
    const track = el('div', 'track');
    const fill = el('div', 'fill');
    fill.style.width = Math.max(4, sum / max * 100) + '%';
    track.appendChild(fill);
    row.appendChild(track);
    row.appendChild(el('span', 'amt', euro(sum)));
    bars.appendChild(row);
  });

  // 按天分组的明细
  const list = $('b-list');
  list.innerHTML = '';
  let lastDay = null;
  monthItems.forEach(x => {
    if (x.date !== lastDay) {
      lastDay = x.date;
      const dayTotal = monthItems.filter(i => i.date === x.date).reduce((s, i) => s + i.eur, 0);
      const label = el('div', 'day-label');
      label.append(el('span', '', dayLabel(x.date)), el('span', '', euro(dayTotal)));
      list.appendChild(label);
    }
    const c = catOf(x.cat);
    const item = el('button', 'item');
    item.appendChild(el('div', 'item-emoji', c.emoji));
    const main = el('div', 'item-main');
    main.appendChild(el('div', 'item-title', x.note || c.name));
    main.appendChild(el('div', 'item-sub', c.name));
    item.appendChild(main);
    const right = el('div', 'item-right', euro(x.eur));
    if (x.currency !== 'EUR') {
      right.appendChild(el('small', '', `${x.amount} ${x.currency}`));
    }
    item.appendChild(right);
    item.onclick = () => openExpense(x);
    list.appendChild(item);
  });

  $('b-empty').style.display = monthItems.length ? 'none' : '';
}

// 填好"货币"下拉框和"分类"按钮
CURRENCIES.forEach(([code, label]) => {
  const o = el('option', '', label);
  o.value = code;
  $('b-cur').appendChild(o);
});
function renderChips() {
  const box = $('b-chips');
  box.innerHTML = '';
  CATEGORIES.forEach(c => {
    const chip = el('button', 'chip' + (c.id === bCat ? ' on' : ''), `${c.emoji} ${c.name}`);
    chip.type = 'button';
    chip.onclick = () => { bCat = c.id; renderChips(); };
    box.appendChild(chip);
  });
}

// 根据输入实时显示"约等于多少欧元"
function updateRateHint() {
  const cur = $('b-cur').value;
  const amt = toNumber($('b-amount').value);
  const hint = $('b-rate');
  if (cur === 'EUR') { hint.textContent = ''; return; }

  let r = null, when = '';
  if (bEditing && bEditing.currency === cur) { r = bEditing.rate; when = '记账时的汇率'; }
  else if (rates && rates.rates[cur]) { r = rates.rates[cur]; when = `欧洲央行 ${rates.date}`; }

  if (!r) { hint.textContent = '正在获取汇率…（需要联网）'; return; }
  const eur = isFinite(amt) ? ` → 约 ${euro(amt / r)}` : '';
  hint.textContent = `1€ = ${r} ${cur}（${when}）${eur}`;
}
$('b-cur').addEventListener('change', () => {
  updateRateHint();
  if ($('b-cur').value !== 'EUR') fetchRates().then(updateRateHint);
});
$('b-amount').addEventListener('input', updateRateHint);

function openExpense(x) {
  bEditing = x || null;
  $('b-sheet-title').textContent = x ? '修改这一笔' : '记一笔';
  $('b-cur').value = x ? x.currency : store.get('lastCurrency', 'EUR');
  $('b-amount').value = x ? x.amount : '';
  $('b-note').value = x ? x.note : '';
  $('b-date').value = x ? x.date : todayStr();
  bCat = x ? x.cat : 'food';
  $('b-error').textContent = '';
  $('b-delete').classList.toggle('show', !!x);
  renderChips();
  updateRateHint();
  openSheet('b-sheet');
  if ($('b-cur').value !== 'EUR') fetchRates().then(updateRateHint);
  if (!x) setTimeout(() => $('b-amount').focus(), 300);
}

$('b-add').onclick = () => openExpense(null);

$('b-form').addEventListener('submit', e => {
  e.preventDefault();
  const amount = toNumber($('b-amount').value);
  const currency = $('b-cur').value;
  const date = $('b-date').value || todayStr();
  if (!isFinite(amount) || amount <= 0) { $('b-error').textContent = '请填一个大于 0 的金额'; return; }

  let rate = 1;
  if (currency !== 'EUR') {
    if (bEditing && bEditing.currency === currency) rate = bEditing.rate;
    else if (rates && rates.rates[currency]) rate = rates.rates[currency];
    else { $('b-error').textContent = '还没拿到汇率：请联网后再保存，或者先用欧元记'; return; }
  }

  const data = {
    amount: round2(amount),
    currency,
    rate,
    eur: round2(amount / rate),
    cat: bCat,
    note: $('b-note').value.trim(),
    date
  };
  if (bEditing) Object.assign(bEditing, data);
  else expenses.push({ id: uid(), createdAt: String(Date.now()), ...data });

  store.set('lastCurrency', currency);
  bMonth = date.slice(0, 7);
  saveExpenses();
  closeSheet('b-sheet');
});

$('b-delete').onclick = () => {
  if (!bEditing) return;
  if (!confirm('确定删除这一笔吗？')) return;
  expenses = expenses.filter(x => x.id !== bEditing.id);
  saveExpenses();
  closeSheet('b-sheet');
};

$('b-prev').onclick = () => {
  const d = parseDate(bMonth + '-01'); d.setMonth(d.getMonth() - 1);
  bMonth = dateStr(d).slice(0, 7); renderBudget();
};
$('b-next').onclick = () => {
  const d = parseDate(bMonth + '-01'); d.setMonth(d.getMonth() + 1);
  bMonth = dateStr(d).slice(0, 7); renderBudget();
};


// ================================
// 4. 运动柴柴（力量训练 + 有氧）
// ================================

// 部位分组（想加新部位，在这里加一行）
const PARTS = ['腿臀', '背', '胸', '肩', '手臂', '核心', '有氧', '其他'];

// 三种记录方式
const TYPES = {
  reps:   { label: '重量×次数', unit: '次数' },
  time:   { label: '重量×秒数', unit: '秒数' },
  cardio: { label: '有氧·分钟', unit: '分钟' },
  session:{ label: '打卡·次', unit: '次' }
};

// 第一次打开时的默认动作库（之后可在"管理我的动作库"里随便改）
const DEFAULT_EXERCISES = [
  ['深蹲', '腿臀'], ['弓步', '腿臀'], ['臀推', '腿臀'], ['腿举', '腿臀'], ['罗马尼亚硬拉', '腿臀'], ['硬拉', '腿臀'],
  ['高位下拉', '背'], ['山羊挺身', '背'], ['划船', '背'], ['引体向上', '背'],
  ['卧推', '胸'], ['哑铃飞鸟', '胸'],
  ['肩推', '肩'], ['哑铃肩外旋', '肩'], ['仰卧哑铃支撑', '肩', 'time'], ['侧平举', '肩'],
  ['哑铃颈后臂屈伸', '手臂'], ['二头弯举', '手臂'], ['三头下压', '手臂'],
  ['俄罗斯转体', '核心'], ['平板支撑', '核心', 'time'],
  ['椭圆机', '有氧', 'cardio'], ['骑车', '有氧', 'cardio'], ['跑步机', '有氧', 'cardio'], ['动感单车', '有氧', 'cardio'],
  ['网球', '其他', 'session'], ['瑜伽', '其他', 'session'], ['普拉提', '其他', 'session']
].map(([name, part, type]) => ({ id: uid(), name, part, type: type || 'reps' }));

let lifts = store.get('lifts', []);   // 训练记录：{ id, date, name, type, sets:[{w,r}], minutes, createdAt }
let exercises = store.get('exercises', null);
if (!exercises) {
  exercises = DEFAULT_EXERCISES;
  // 以前练过、但不在默认库里的动作，也放进来
  lifts.forEach(l => {
    if (!exercises.some(e => sameName(e.name, l.name))) {
      exercises.push({ id: uid(), name: l.name, part: '其他', type: l.type || 'reps' });
    }
  });
  store.set('exercises', exercises);
}

// 一次性改名：手机里已经存的旧名字，自动换成新名字（以前的训练记录也一起改）
// 以后想再改名，在下面加一行：[旧名字, 新名字, 新部位]
const RENAMES = [
  ['理疗师手臂伸展', '仰卧哑铃支撑', '肩'],
  ['核心左右绕球', '俄罗斯转体', '核心'],
  ['下背上拉', '山羊挺身', '背']
];
const doneRenames = store.get('mig.renames', store.get('mig.supineHold', false) ? ['理疗师手臂伸展'] : []);
RENAMES.forEach(([oldName, newName, part]) => {
  if (doneRenames.includes(oldName)) return;
  const ex = exercises.find(e => e.name === oldName);
  if (ex && !exercises.some(e => e.name === newName)) Object.assign(ex, { name: newName, part });
  lifts.forEach(l => { if (l.name === oldName) l.name = newName; });
  doneRenames.push(oldName);
});
// 一次性新增：已经在用的手机，也把新加的默认动作补进动作库
const ADDITIONS = [['骑车', '有氧', 'cardio'], ['网球', '其他', 'session'], ['瑜伽', '其他', 'session'], ['普拉提', '其他', 'session']];
const doneAdds = store.get('mig.adds', []);
ADDITIONS.forEach(([name, part, type]) => {
  if (doneAdds.includes(name)) return;
  if (!exercises.some(e => sameName(e.name, name))) exercises.push({ id: uid(), name, part, type });
  doneAdds.push(name);
});
store.set('mig.adds', doneAdds);
store.set('exercises', exercises);
store.set('lifts', lifts);
store.set('mig.renames', doneRenames);

let fDay = todayStr();     // 正在看的那一天
let fEditing = null;       // 正在修改的训练记录
let fType = 'reps';        // 当前记录方式
let fPart = null;          // 当前选中的部位
let libEditing = null;     // 动作库里正在修改的动作

function sameName(a, b) { return a.trim().toLowerCase() === b.trim().toLowerCase(); }
const findExercise = name => exercises.find(e => sameName(e.name, name));
// 某条记录练的部位（从动作库里查；查不到算"其他"）
const partOf = l => { const e = findExercise(l.name); return e ? e.part : '其他'; };
// 一组记录练了哪些部位，按 PARTS 的顺序排好
const partsOf = items => PARTS.filter(p => items.some(l => partOf(l) === p));
const typeOf = l => l.type || 'reps';
const fmtKg = n => (Math.round(n * 10) / 10).toString();
// 只有"重量×次数"算进总训练量
const volumeOf = l => typeOf(l) === 'reps' ? l.sets.reduce((s, x) => s + x.w * x.r, 0) : 0;
const maxWeight = l => l.sets && l.sets.length ? Math.max(0, ...l.sets.map(x => x.w)) : 0;
function setText(x, type) {
  const w = x.w > 0 ? `${fmtKg(x.w)}kg` : '自重';
  return type === 'time' ? `${w}×${x.r}秒` : `${w}×${x.r}`;
}
function liftSummary(l) {
  if (typeOf(l) === 'session') return ['打卡 1次'];
  return typeOf(l) === 'cardio' ? [`${l.minutes}分钟`] : l.sets.map(s => setText(s, typeOf(l)));
}
const order = x => x.date + '|' + x.createdAt;

function saveLifts() {
  lifts.sort((a, b) => order(a).localeCompare(order(b)));
  store.set('lifts', lifts);
  renderFitness();
  if ($('f-all-sheet').classList.contains('open')) renderAllLifts();
}
function saveExercises() { store.set('exercises', exercises); }

// 这个动作在 x 之前的最大重量（判断新纪录，只看"重量×次数"）
function previousBest(x) {
  const before = lifts.filter(l => l.id !== x.id && sameName(l.name, x.name) && typeOf(l) === 'reps' && order(l) < order(x));
  return before.length ? Math.max(...before.map(maxWeight)) : null;
}

// ---- 本周计划 ----
// 每周一自己设：有氧几次、力量几次。打卡后自动算进去。
// 怎么算 1 次：同一天同一类只算 1 次（一天做了跑步机 + 椭圆机 = 有氧 1 次）
// 归类：网球 → 有氧；瑜伽、普拉提 → 力量；有氧类动作 → 有氧；其余动作 → 力量
const PLAN_KINDS = [
  { key: 'cardio',   name: '有氧', icon: '🏃‍♀️' },
  { key: 'strength', name: '力量', icon: '🏋️‍♀️' },
];
let fitPlans = store.get('fitPlans', {});   // { '2026-11-30'(周一): { cardio: 3, strength: 2 } }
let planEditing = false;
let planDraft = null;

function planKindOf(l) {
  const name = l.name.trim();
  if (sameName(name, '网球')) return 'cardio';
  if (sameName(name, '瑜伽') || sameName(name, '普拉提')) return 'strength';
  if (typeOf(l) === 'cardio' || partOf(l) === '有氧') return 'cardio';
  return 'strength';
}
const mondayOf = day => addDays(day, -((parseDate(day).getDay() + 6) % 7));

function renderPlan() {
  const box = $('f-plan');
  box.innerHTML = '';
  const monday = mondayOf(fDay);
  const sunday = addDays(monday, 6);
  const isThisWeek = monday === mondayOf(todayStr());
  const plan = fitPlans[monday];

  // 这一周每一类打了几次卡（按天数算）
  const weekLifts = lifts.filter(l => l.date >= monday && l.date <= sunday);
  const doneOf = k => new Set(weekLifts.filter(l => planKindOf(l) === k).map(l => l.date)).size;

  const head = el('div', 'plan-head');
  head.appendChild(el('span', 'plan-title', isThisWeek ? '本周计划' : `${monday.slice(5).replace('-', '/')} 那周的计划`));

  // 修改模式：每一类一个「− 数字 ＋」
  if (planEditing) {
    box.appendChild(head);
    PLAN_KINDS.forEach(k => {
      const row = el('div', 'plan-row');
      row.appendChild(el('span', 'plan-name', k.icon + ' ' + k.name));
      const step = el('div', 'stepper');
      const minus = el('button', '', '−');
      const num = el('span', 'stepper-num', `${planDraft[k.key]} 次`);
      const plus = el('button', '', '＋');
      minus.onclick = () => { planDraft[k.key] = Math.max(0, planDraft[k.key] - 1); renderPlan(); };
      plus.onclick = () => { planDraft[k.key] = Math.min(14, planDraft[k.key] + 1); renderPlan(); };
      step.append(minus, num, plus);
      row.appendChild(step);
      box.appendChild(row);
    });
    const actions = el('div', 'plan-actions');
    const cancel = el('button', 'plan-cancel', '取消');
    cancel.onclick = () => { planEditing = false; renderPlan(); };
    const save = el('button', 'plan-save peach-btn', '保存');
    save.onclick = () => {
      fitPlans[monday] = { ...planDraft };
      store.set('fitPlans', fitPlans);
      planEditing = false;
      renderPlan();
    };
    actions.append(cancel, save);
    box.appendChild(actions);
    return;
  }

  const startEdit = () => {
    // 默认填上次设过的数字，改一改就行
    const last = Object.keys(fitPlans).filter(m => m < monday).sort().pop();
    planDraft = { ...(plan || (last && fitPlans[last]) || { cardio: 3, strength: 2 }) };
    planEditing = true;
    renderPlan();
  };

  if (!plan) {
    box.appendChild(head);
    const done = PLAN_KINDS.map(k => `${k.name} ${doneOf(k.key)} 次`).join(' · ');
    box.appendChild(el('div', 'plan-empty', isThisWeek ? '这周还没定计划' : '那周没有定计划'));
    box.appendChild(el('div', 'plan-sub', '已打卡：' + done));
    if (isThisWeek) {
      const set = el('button', 'plan-set peach-btn', '＋ 设定本周计划');
      set.onclick = startEdit;
      box.appendChild(set);
    }
    return;
  }

  const edit = el('button', 'link-btn plan-edit', '修改');
  edit.onclick = startEdit;
  head.appendChild(edit);
  box.appendChild(head);

  let allDone = true, anyGoal = false;
  PLAN_KINDS.forEach(k => {
    const goal = plan[k.key] || 0, n = doneOf(k.key);
    if (!goal && !n) return;
    if (goal) { anyGoal = true; if (n < goal) allDone = false; }
    const row = el('div', 'plan-row');
    row.appendChild(el('span', 'plan-name', k.icon + ' ' + k.name));
    // 一个圆点 = 1 次；做到了就填满
    const dots = el('div', 'plan-dots');
    for (let i = 0; i < Math.max(goal, n); i++) {
      dots.appendChild(el('span', 'plan-dot' + (i < n ? ' on' : '') + (i >= goal ? ' extra' : '')));
    }
    row.appendChild(dots);
    row.appendChild(el('span', 'plan-num' + (goal && n >= goal ? ' ok' : ''), goal ? `${n}/${goal}` : `${n}`));
    box.appendChild(row);
  });
  if (anyGoal && allDone) box.appendChild(el('div', 'plan-cheer', '🎉 本周计划完成啦！'));
}

function renderFitness() {
  if (mondayOf(fDay) !== (renderFitness.week || '')) { planEditing = false; renderFitness.week = mondayOf(fDay); }
  renderCalendar();
  renderPlan();
  $('f-day').textContent = dayLabel(fDay);

  const dayItems = lifts.filter(l => l.date === fDay);
  $('f-count').textContent = dayItems.length;
  $('f-volume').textContent = Math.round(dayItems.reduce((s, l) => s + volumeOf(l), 0)).toLocaleString('en-US');

  const parts = partsOf(dayItems);
  const partsBox = $('f-parts-today');
  partsBox.innerHTML = '';
  parts.forEach(p => partsBox.appendChild(el('span', 'part-pill', p)));
  partsBox.style.display = parts.length ? '' : 'none';

  const list = $('f-list');
  list.innerHTML = '';
  dayItems.forEach(l => {
    const type = typeOf(l);
    const item = el('div', 'item f-rec');
    const icon = el('div', 'item-emoji', type === 'cardio' ? '🚴‍♀️' : type === 'time' ? '⏱️' : type === 'session' ? '🧘‍♀️' : '🏋️‍♀️');
    icon.style.background = 'var(--peach)';
    item.appendChild(icon);
    const main = el('div', 'item-main');
    const title = el('div', 'item-title', l.name);
    title.appendChild(el('span', 'part-tag', partOf(l)));
    if (type === 'reps') {
      const best = previousBest(l);
      if (best !== null && maxWeight(l) > best) title.appendChild(el('span', 'pr-badge', '🏆 新纪录'));
    }
    main.appendChild(title);
    const mini = el('div', 'sets-mini');
    liftSummary(l).forEach(t => mini.appendChild(el('span', '', t)));
    main.appendChild(mini);
    item.appendChild(main);
    if (type === 'session') {
      item.appendChild(el('div', 'item-right', '✓'));
    } else if (type === 'cardio') {
      item.appendChild(el('div', 'item-right', `${l.minutes}′`));
    } else {
      const right = el('div', 'item-right', `${l.sets.length}组`);
      if (type === 'reps') right.appendChild(el('small', '', `${Math.round(volumeOf(l))}kg`));
      item.appendChild(right);
    }
    item.onclick = () => openLift(l);
    // 右上角的 ✏️：直接进入修改（删除在修改页最下面）
    const editB = el('button', 'rec-edit', '✏️');
    editB.type = 'button';
    editB.setAttribute('aria-label', '修改');
    editB.onclick = e => { e.stopPropagation(); openLift(l); };
    item.appendChild(editB);
    list.appendChild(item);
  });
  $('f-empty').style.display = dayItems.length ? 'none' : '';

}

// ---- 打卡日历 ----
// 平时：显示一周（默认本周）+ 这一周的小结；点这一块空白处 → 展开整月日历 + 月概览
// 展开后点某一天 → 看那天的记录，日历自动收起
// 有打卡的日子 = 粉色实心圆；选中的日子 = 深色圈；今天 = 下面一个小点
let calOpen = false;
let calMonth = todayStr().slice(0, 7);   // 展开时正在看的月份 'YYYY-MM'

function pickDay(day) {
  if (day > todayStr()) return;          // 未来的日子不能选
  fDay = day;
  calOpen = false;
  renderFitness();
}

function dayCell(day, trained) {
  const b = el('button', 'cal-day');
  b.type = 'button';
  b.textContent = parseDate(day).getDate();
  if (trained.has(day)) b.classList.add('trained');
  if (day === fDay) b.classList.add('sel');
  if (day === todayStr()) b.classList.add('today');
  if (day > todayStr()) b.classList.add('future');
  b.onclick = e => { e.stopPropagation(); pickDay(day); };
  return b;
}

// 一段时间里：训练天数、有氧次数、力量次数（同一天同一类算 1 次）
function rangeStats(from, to) {
  const items = lifts.filter(l => l.date >= from && l.date <= to);
  const kind = k => new Set(items.filter(l => planKindOf(l) === k).map(l => l.date)).size;
  return { items, days: new Set(items.map(l => l.date)).size, cardio: kind('cardio'), strength: kind('strength') };
}

function renderCalendar() {
  const box = $('f-cal');
  box.innerHTML = '';
  box.classList.toggle('open', calOpen);
  const trained = new Set(lifts.map(l => l.date));

  // 右上角：全部记录
  const allBtn = el('button', 'cal-all', '📋 全部记录');
  allBtn.type = 'button';
  allBtn.onclick = e => { e.stopPropagation(); openAllLifts(); };

  const wk = () => {
    const w = el('div', 'cal-grid cal-wk');
    ['一', '二', '三', '四', '五', '六', '日'].forEach(x => w.appendChild(el('span', '', x)));
    return w;
  };

  if (!calOpen) {
    // ---- 收起：一周 ----
    const monday = mondayOf(fDay);
    const isThisWeek = monday === mondayOf(todayStr());
    const head = el('div', 'cal-head');
    const md = parseDate(monday), su = parseDate(addDays(monday, 6));
    head.appendChild(el('span', 'cal-title', isThisWeek ? '本周' : `${md.getMonth() + 1}/${md.getDate()} – ${su.getMonth() + 1}/${su.getDate()}`));
    head.appendChild(allBtn);
    box.appendChild(head);
    box.appendChild(wk());
    const grid = el('div', 'cal-grid');
    for (let i = 0; i < 7; i++) grid.appendChild(dayCell(addDays(monday, i), trained));
    box.appendChild(grid);
    const st = rangeStats(monday, addDays(monday, 6));
    box.appendChild(el('div', 'cal-week-sum', `训练 ${st.days} 天 · 有氧 ${st.cardio} 次 · 力量 ${st.strength} 次`));
    const hint = el('div', 'cal-hint', isThisWeek ? '点这里打开日历 ▾' : '点这里打开日历 ▾ · 回到本周');
    if (!isThisWeek) {
      const back = el('button', 'cal-back', '回到本周');
      back.type = 'button';
      back.onclick = e => { e.stopPropagation(); fDay = todayStr(); renderFitness(); };
      hint.textContent = '点这里打开日历 ▾';
      hint.appendChild(back);
    }
    box.appendChild(hint);
    box.onclick = () => { calOpen = true; calMonth = fDay.slice(0, 7); renderCalendar(); };
    return;
  }

  // ---- 展开：整月 + 月概览 ----
  box.onclick = null;
  const [y, m] = calMonth.split('-').map(Number);
  const head = el('div', 'cal-head');
  const prev = el('button', 'cal-arrow', '‹'); prev.type = 'button';
  const next = el('button', 'cal-arrow', '›'); next.type = 'button';
  prev.onclick = e => { e.stopPropagation(); calMonth = dateStr(new Date(y, m - 2, 1)).slice(0, 7); renderCalendar(); };
  next.onclick = e => { e.stopPropagation(); calMonth = dateStr(new Date(y, m, 1)).slice(0, 7); renderCalendar(); };
  if (calMonth >= todayStr().slice(0, 7)) next.classList.add('hide');
  head.append(prev, el('span', 'cal-title', `${y}年${m}月`), next, allBtn);
  box.appendChild(head);
  box.appendChild(wk());

  const grid = el('div', 'cal-grid');
  const first = dateStr(new Date(y, m - 1, 1));
  const daysIn = new Date(y, m, 0).getDate();
  const lead = (parseDate(first).getDay() + 6) % 7;
  for (let i = 0; i < lead; i++) grid.appendChild(el('span', 'cal-blank'));
  for (let d = 0; d < daysIn; d++) grid.appendChild(dayCell(addDays(first, d), trained));
  box.appendChild(grid);
  box.appendChild(el('div', 'cal-tip', '点任意一天，看那天的记录'));

  // 月概览
  const st = rangeStats(first, addDays(first, daysIn - 1));
  const span = calMonth === todayStr().slice(0, 7) ? parseDate(todayStr()).getDate() : daysIn;  // 这个月已经过了几天
  const ov = el('div', 'cal-overview');
  ov.appendChild(el('div', 'ov-title', `${m}月概览`));
  const stats = el('div', 'ov-stats');
  const stat = (num, unit, label) => {
    const d = el('div', 'ov-stat');
    const n = el('div', 'ov-num', String(num)); n.appendChild(el('small', '', unit));
    d.append(n, el('div', 'ov-label', label));
    return d;
  };
  stats.append(
    stat(st.days, '天', '训练'),
    stat(st.cardio, '次', '有氧'),
    stat(st.strength, '次', '力量'),
    stat(st.days ? (Math.round(span / st.days * 10) / 10).toString().replace('.', ',') : '–', '天/次', '平均'),
  );
  ov.appendChild(stats);
  if (st.items.length) {
    const byName = {};
    st.items.forEach(l => {
      const k = l.name.trim();
      (byName[k] = byName[k] || { name: k, days: new Set(), part: partOf(l) }).days.add(l.date);
    });
    const list = el('div', 'ov-list');
    Object.values(byName).sort((a, b) => b.days.size - a.days.size).forEach(r => {
      const row = el('div', 'ov-row');
      row.append(el('span', 'ov-name', r.name), el('span', 'part-tag', r.part), el('span', 'ov-cnt', `${r.days.size} 天`));
      list.appendChild(row);
    });
    ov.appendChild(list);
  } else {
    ov.appendChild(el('div', 'ov-empty', '这个月还没有打卡'));
  }
  box.appendChild(ov);

  const close = el('button', 'cal-close', '收起 ▴'); close.type = 'button';
  close.onclick = e => { e.stopPropagation(); calOpen = false; renderCalendar(); };
  box.appendChild(close);
}

// ---- 全部记录（右上角 📋）：按年份，最新的在最上面 ----
let allYear = todayStr().slice(0, 4);
function openAllLifts() {
  allYear = (lifts.length ? lifts[lifts.length - 1].date : todayStr()).slice(0, 4);
  renderAllLifts();
  openSheet('f-all-sheet');
}
function renderAllLifts() {
  const years = [...new Set(lifts.map(l => l.date.slice(0, 4)).concat(todayStr().slice(0, 4)))].sort();
  if (!years.includes(allYear)) allYear = years[years.length - 1];
  const i = years.indexOf(allYear);
  $('f-all-year').textContent = allYear + '年';
  $('f-all-prev').style.visibility = i > 0 ? 'visible' : 'hidden';
  $('f-all-next').style.visibility = i < years.length - 1 ? 'visible' : 'hidden';
  $('f-all-prev').onclick = () => { allYear = years[i - 1]; renderAllLifts(); };
  $('f-all-next').onclick = () => { allYear = years[i + 1]; renderAllLifts(); };

  const items = lifts.filter(l => l.date.startsWith(allYear)).slice().reverse();
  const days = new Set(items.map(l => l.date)).size;
  $('f-all-sum').textContent = `${allYear}年：${items.length} 条记录 · 训练 ${days} 天`;
  const list = $('f-all-list');
  list.innerHTML = '';
  if (!items.length) { list.appendChild(el('div', 'ov-empty', '这一年还没有记录')); return; }
  let lastDate = '';
  items.forEach(l => {
    if (l.date !== lastDate) {
      lastDate = l.date;
      const d = parseDate(l.date);
      list.appendChild(el('div', 'all-date', `${d.getMonth() + 1}月${d.getDate()}日 周${WEEKDAYS[d.getDay()]}`));
    }
    const row = el('div', 'all-row');
    const top = el('div', 'all-top');
    top.append(el('span', 'all-name', l.name), el('span', 'part-tag', partOf(l)));
    const t = Number(l.createdAt);
    if (t > 1e12) {
      const c = new Date(t);
      if (dateStr(c) === l.date) top.appendChild(el('span', 'all-time', `${String(c.getHours()).padStart(2, '0')}:${String(c.getMinutes()).padStart(2, '0')}`));
    }
    row.appendChild(top);
    row.appendChild(el('div', 'all-sets', liftSummary(l).join(' · ')));
    const ed = el('button', 'rec-edit', '✏️'); ed.type = 'button';
    ed.onclick = e => { e.stopPropagation(); openLift(l); };
    row.appendChild(ed);
    row.onclick = () => openLift(l);
    list.appendChild(row);
  });
}

// ---- 加动作的弹出层 ----
function setType(type) {
  fType = type;
  document.querySelectorAll('#f-type button').forEach(b => b.classList.toggle('on', b.dataset.type === type));
  $('f-form').classList.toggle('is-cardio', type === 'cardio');
  $('f-form').classList.toggle('is-session', type === 'session');
  $('f-col2').textContent = TYPES[type].unit;
}
document.querySelectorAll('#f-type button').forEach(b => { b.onclick = () => setType(b.dataset.type); });

function addSetRow(w = '', r = '') {
  const box = $('f-sets');
  const row = el('div', 'set-row');
  row.appendChild(el('span', 'no', box.children.length + 1));
  const wIn = el('input'); wIn.type = 'text'; wIn.inputMode = 'decimal'; wIn.placeholder = '0'; wIn.value = w;
  const rIn = el('input'); rIn.type = 'text'; rIn.inputMode = 'numeric'; rIn.placeholder = '0'; rIn.value = r;
  const del = el('button', 'del-x', '✕'); del.type = 'button';
  del.onclick = () => {
    if (box.children.length <= 1) { wIn.value = ''; rIn.value = ''; return; }
    row.remove();
    [...box.children].forEach((rw, i) => { rw.firstChild.textContent = i + 1; });
  };
  row.append(wIn, rIn, del);
  box.appendChild(row);
}
function readSets() {
  return [...$('f-sets').children].map(row => {
    const [w, r] = row.querySelectorAll('input');
    return { w: toNumber(w.value), r: toNumber(r.value), empty: !w.value.trim() && !r.value.trim() };
  });
}
const setsUntouched = () => readSets().every(s => s.empty) && !$('f-min').value.trim();

// 选中/输入动作后：自动切换记录方式，并显示"上次做了多少"
function onNameChosen(fillIfEmpty) {
  const name = $('f-name').value.trim();
  const ex = name ? findExercise(name) : null;
  if (ex) {
    if (!fEditing) setType(ex.type);
    if (fPart !== ex.part) { fPart = ex.part; renderParts(); }
  }
  document.querySelectorAll('#f-quick .chip').forEach(c => c.classList.toggle('on', !!name && sameName(c.textContent, name)));

  const box = $('f-last');
  const others = lifts.filter(l => sameName(l.name, name) && (!fEditing || l.id !== fEditing.id));
  if (!name || !others.length) { box.classList.remove('show'); return; }

  const last = others[others.length - 1];
  box.innerHTML = '';
  box.appendChild(el('div', '', `🐕 上次（${shortDay(last.date)}）：${liftSummary(last).join(' · ')}`));
  if (typeOf(last) === 'reps' || typeOf(last) === 'time') {
    const best = Math.max(...others.filter(l => typeOf(l) === 'reps' || typeOf(l) === 'time').map(maxWeight));
    box.appendChild(el('div', '', `🏆 最大重量：${fmtKg(best)}kg`));
  }
  box.classList.add('show');

  // 新加动作、还没填数字时：照上次填好，你只要改数字
  if (fillIfEmpty && !fEditing && setsUntouched() && typeOf(last) === fType) {
    if (fType === 'cardio') $('f-min').value = last.minutes;
    else if (fType === 'session') { /* 打卡不用填 */ }
    else { $('f-sets').innerHTML = ''; last.sets.forEach(s => addSetRow(fmtKg(s.w), s.r)); }
  }
}
$('f-name').addEventListener('input', () => onNameChosen(false));
$('f-name').addEventListener('change', () => onNameChosen(true));

function renderParts() {
  const box = $('f-parts');
  box.innerHTML = '';
  PARTS.filter(p => exercises.some(e => e.part === p)).forEach(p => {
    const b = el('button', p === fPart ? 'on' : '', p); b.type = 'button';
    b.onclick = () => { fPart = p; renderParts(); };
    box.appendChild(b);
  });
  // 选中的部位如果在屏幕外，自动滑过去
  const on = box.querySelector('.on');
  if (on) box.scrollLeft = Math.max(0, on.offsetLeft - box.offsetLeft - 20);
  renderQuick();
}
function renderQuick() {
  const box = $('f-quick');
  box.innerHTML = '';
  const name = $('f-name').value.trim();
  exercises.filter(e => e.part === fPart).forEach(e => {
    const chip = el('button', 'chip' + (name && sameName(e.name, name) ? ' on' : ''), e.name); chip.type = 'button';
    chip.onclick = () => { $('f-name').value = e.name; onNameChosen(true); };
    box.appendChild(chip);
  });
}

function openLift(l) {
  fEditing = l || null;
  $('f-sheet-title').textContent = l ? '修改动作' : '加一个动作';
  $('f-name').value = l ? l.name : '';
  $('f-sets').innerHTML = '';
  $('f-min').value = l && typeOf(l) === 'cardio' ? l.minutes : '';
  if (l && l.sets && l.sets.length) l.sets.forEach(s => addSetRow(fmtKg(s.w), s.r));
  else addSetRow();
  setType(l ? typeOf(l) : 'reps');
  // 默认显示：正在改的动作所在部位 / 最近练过的部位 / 第一个部位
  const ref = l ? findExercise(l.name) : (lifts.length ? findExercise(lifts[lifts.length - 1].name) : null);
  fPart = ref ? ref.part : (exercises[0] ? exercises[0].part : PARTS[0]);
  $('f-error').textContent = '';
  $('f-delete').classList.toggle('show', !!l);
  renderParts();
  onNameChosen(false);
  openSheet('f-sheet');
}

$('f-add').onclick = () => openLift(null);

$('f-addset').onclick = () => {
  const sets = readSets();
  const last = sets[sets.length - 1];
  addSetRow(last && isFinite(last.w) ? fmtKg(last.w) : '', last && isFinite(last.r) ? last.r : '');
};

$('f-form').addEventListener('submit', e => {
  e.preventDefault();
  const name = $('f-name').value.trim();
  if (!name) { $('f-error').textContent = '请选择或填写一个动作'; return; }

  const data = { name, type: fType };
  if (fType === 'session') {
    data.sets = [];
    delete data.minutes;
  } else if (fType === 'cardio') {
    const min = toNumber($('f-min').value);
    if (!isFinite(min) || min <= 0) { $('f-error').textContent = '请填写分钟数，比如 45'; return; }
    data.minutes = Math.round(min);
    data.sets = [];
  } else {
    const raw = readSets().filter(s => !s.empty);
    if (!raw.length) { $('f-error').textContent = '至少填一组'; return; }
    if (raw.some(s => !isFinite(s.r) || s.r <= 0 || !Number.isInteger(s.r))) {
      $('f-error').textContent = `每组的${TYPES[fType].unit}要填一个整数，比如 ${fType === 'time' ? 30 : 10}`; return;
    }
    // 重量不填 = 自重
    data.sets = raw.map(s => ({ w: isFinite(s.w) && s.w > 0 ? Math.round(s.w * 10) / 10 : 0, r: s.r }));
    delete data.minutes;
  }

  // 新名字自动加进动作库（放在当前选中的部位）
  if (!findExercise(name)) {
    exercises.push({ id: uid(), name, part: fType === 'cardio' ? '有氧' : fType === 'session' ? '其他' : (fPart || '其他'), type: fType });
    saveExercises();
  }

  if (fEditing) { Object.assign(fEditing, data); if (fType !== 'cardio') delete fEditing.minutes; }
  else lifts.push({ id: uid(), date: fDay, createdAt: String(Date.now()), ...data });
  saveLifts();
  closeSheet('f-sheet');
});

// 删除运动记录：先删掉，5 秒内可以撤销
function deleteLift(l) {
  if (!lifts.some(x => x.id === l.id)) return;
  lifts = lifts.filter(x => x.id !== l.id);
  saveLifts();
  showUndo('已删除「' + l.name + '」', () => {
    if (!lifts.some(x => x.id === l.id)) { lifts.push(l); saveLifts(); }
  });
}
$('f-delete').onclick = () => {
  if (!fEditing) return;
  const l = fEditing;
  closeSheet('f-sheet');
  deleteLift(l);
};


// ---- 我的动作库 ----
PARTS.forEach(p => { const o = el('option', '', '部位：' + p); o.value = p; $('lib-part').appendChild(o); });

function resetLibForm() {
  libEditing = null;
  $('lib-edit-title').textContent = '➕ 添加新动作';
  $('lib-save').textContent = '添加';
  $('lib-name').value = '';
  $('lib-part').value = fPart || PARTS[0];
  $('lib-type').value = 'reps';
  $('lib-error').textContent = '';
  $('lib-cancel').classList.remove('show');
}

function renderLibrary() {
  const box = $('lib-list');
  box.innerHTML = '';
  PARTS.forEach(p => {
    const items = exercises.filter(e => e.part === p);
    if (!items.length) return;
    box.appendChild(el('div', 'lib-group', `${p}（${items.length}）`));
    items.forEach(e => {
      const row = el('div', 'lib-item');
      const nameBtn = el('button', 'lib-name', e.name); nameBtn.type = 'button';
      nameBtn.appendChild(el('span', 'lib-type', TYPES[e.type].label));
      nameBtn.onclick = () => {
        libEditing = e;
        $('lib-edit-title').textContent = `✏️ 修改「${e.name}」`;
        $('lib-save').textContent = '保存修改';
        $('lib-name').value = e.name;
        $('lib-part').value = e.part;
        $('lib-type').value = e.type;
        $('lib-error').textContent = '';
        $('lib-cancel').classList.add('show');
        $('lib-sheet').querySelector('.sheet').scrollTo({ top: 0, behavior: 'smooth' });
      };
      const del = el('button', 'del-x', '✕'); del.type = 'button';
      del.onclick = () => {
        if (!confirm(`从动作库删除「${e.name}」？\n以前的训练记录会保留。`)) return;
        exercises = exercises.filter(x => x.id !== e.id);
        saveExercises();
        if (libEditing === e) resetLibForm();
        renderLibrary();
      };
      row.append(nameBtn, del);
      box.appendChild(row);
    });
  });
}

$('f-manage').onclick = () => { resetLibForm(); renderLibrary(); openSheet('lib-sheet'); };
$('lib-cancel').onclick = resetLibForm;

$('lib-form').addEventListener('submit', e => {
  e.preventDefault();
  const name = $('lib-name').value.trim();
  const part = $('lib-part').value;
  const type = $('lib-type').value;
  if (!name) { $('lib-error').textContent = '请填写动作名称'; return; }
  const dup = findExercise(name);
  if (dup && dup !== libEditing) { $('lib-error').textContent = '动作库里已经有这个名字了'; return; }

  if (libEditing) {
    const oldName = libEditing.name;
    Object.assign(libEditing, { name, part, type });
    // 改了名字：以前的训练记录也跟着改，这样"上次成绩"还能对上
    if (!sameName(oldName, name)) {
      lifts.forEach(l => { if (sameName(l.name, oldName)) l.name = name; });
      store.set('lifts', lifts);
    }
  } else {
    exercises.push({ id: uid(), name, part, type });
  }
  saveExercises();
  resetLibForm();
  renderLibrary();
  renderFitness();
});

// 关掉动作库时，刷新加动作页面里的按钮
$('lib-sheet').addEventListener('click', e => {
  if (e.target.id === 'lib-sheet' || e.target.closest('[data-close]')) {
    if (!PARTS.includes(fPart) || !exercises.some(x => x.part === fPart)) fPart = exercises[0] ? exercises[0].part : PARTS[0];
    renderParts();
    onNameChosen(false);
  }
});


// ================================
// 5. 风电早报（由 Claude 每个工作日早上写好，放在 briefing/ 文件夹）
// ================================
let nIndex = [];          // 所有期数的日期列表（新的在前）
let nPos = 0;             // 正在看第几期
let nRegion = '全部';
let nData = null;
const REGIONS = ['全部', '德国', '土耳其', '欧洲', '美国', '中国'];
const REGION_CLASS = { '德国': 'de', '土耳其': 'tr', '欧洲': 'eu', '美国': 'us', '中国': 'cn' };
const REGION_EN = { '德国': 'Germany', '土耳其': 'Türkiye', '欧洲': 'Other Europe', '美国': 'US', '中国': 'China' };

async function loadJSON(path) {
  const res = await fetch(path, { cache: 'no-cache' });
  if (!res.ok) throw new Error(res.status);
  return res.json();
}

async function loadBriefing(pos) {
  try {
    if (!nIndex.length) {
      const idx = await loadJSON('briefing/index.json');
      nIndex = (idx.dates || []).slice().sort().reverse();
    }
    if (!nIndex.length) throw new Error('empty');
    nPos = Math.max(0, Math.min(pos, nIndex.length - 1));
    nData = await loadJSON(`briefing/${nIndex[nPos]}.json`);
  } catch (e) {
    nData = null;
  }
  if (nMode === 'wind') renderBriefing();
}

function renderBriefing() {
  $('n-prev').style.visibility = nPos < nIndex.length - 1 ? 'visible' : 'hidden';
  $('n-next').style.visibility = nPos > 0 ? 'visible' : 'hidden';
  $('n-date').textContent = nData ? dayLabel(nData.date) : '风电早报';

  const filter = $('n-filter');
  filter.innerHTML = '';
  REGIONS.forEach(r => {
    const count = nData ? (r === '全部' ? nData.items.length : nData.items.filter(i => i.region === r).length) : 0;
    if (r !== '全部' && nData && count === 0 && r !== nRegion) return; // 这期没有的地区不显示
    const b = el('button', r === nRegion ? 'on' : '', `${r === '欧洲' ? '欧洲其他' : r} ${count}`);
    b.onclick = () => { nRegion = r; renderBriefing(); };
    filter.appendChild(b);
  });

  const list = $('n-list');
  list.innerHTML = '';
  const items = nData ? nData.items.filter(i => nRegion === '全部' || i.region === nRegion) : [];
  items.forEach((it, i) => { const c = newsCard(it); c.dataset.i = i; list.appendChild(c); });

  $('n-empty').style.display = items.length ? 'none' : '';
  $('n-empty-text').innerHTML = nData ? '这个地区今天没有大新闻' : '早报还没到～<br>工作日早上 6 点前更新';
}

// 一条新闻卡片（风电新闻和电价新闻共用）
function newsCard(it, en) {
    const card = el('article', 'news');
    const head = el('div', 'news-head');
    const regionName = en ? (REGION_EN[it.region] || it.region) : (it.region === '欧洲' ? '欧洲其他' : it.region);
    head.appendChild(el('span', 'region-tag region-' + (REGION_CLASS[it.region] || 'x'), regionName));
    if (it.country) head.appendChild(el('span', 'news-country', it.country));
    card.appendChild(head);

    // 标题：英文一行、中文一行
    card.appendChild(el('h3', 'news-title-en', it.title.en));
    card.appendChild(el('div', 'news-title-zh', it.title.zh));

    // 摘要：逐句对照（一句英文，紧跟一句中文）
    const body = el('div', 'news-body');
    it.sentences.forEach(p => {
      const pair = el('div', 'pair');
      pair.appendChild(el('p', 'en', p.en));
      pair.appendChild(el('p', 'zh', p.zh));
      body.appendChild(pair);
    });
    card.appendChild(body);

    // 三个小框：行业解读 / 整机商视角 / 业务注意
    const takeBox = (data, cls, label, bullets) => {
      if (!data) return;
      const list = (Array.isArray(data) ? data : [data]).filter(p => p && (p.en || p.zh));
      if (!list.length) return;
      const box = el('div', 'insight ' + cls);
      box.appendChild(el('div', 'insight-label', label));
      list.forEach(p => {
        const pair = el('div', bullets ? 'pair bullet' : 'pair');
        pair.appendChild(el('p', 'en', p.en || ''));
        pair.appendChild(el('p', 'zh', p.zh || ''));
        box.appendChild(pair);
      });
      card.appendChild(box);
    };
    takeBox(it.insight, 'take-industry', '💡 行业解读 Industry take', false);
    takeBox(it.oem, 'take-oem', '🏭 整机商视角 OEM view', false);
    takeBox(it.watch, 'take-watch', '⚠️ 业务注意 Business watch-outs', true);

    // 来源链接
    if (it.url) {
      const a = el('a', 'news-src', `🔗 ${it.source || (en ? 'Source' : '原文')}${it.published ? ' · ' + it.published : ''}`);
      a.href = it.url; a.target = '_blank'; a.rel = 'noopener';
      card.appendChild(a);
    }

    // 问 Claude：打字 → 点发送 → 打开 Claude，新闻内容已自动带上
    card.appendChild(askClaudeBox(it, en));
    return card;
}

// 把一条新闻 + 你的问题拼成一段话，交给 Claude
function claudePrompt(it, question) {
  const lines = [
    '我在看早报里的一条新闻：',
    '',
    `标题：${it.title.en}（${it.title.zh}）`,
    ...it.sentences.map(p => p.en),
  ];
  if (it.url) lines.push(`来源：${it.url}`);
  lines.push('', question ? `我的问题：${question}` : '我的问题：', '', '请用中文回答，专业名词附上英文。');
  return lines.join('\n');
}

// 打开 Claude：
// iPhone 上先用 claude:// 直接跳进 Claude app（不会留下白色小浏览器）；
// 如果 1.5 秒后还在本页（比如没装 Claude app），就改用网页版打开。
function openClaude(text) {
  const q = encodeURIComponent(text);
  const web = 'https://claude.ai/new?q=' + q;
  const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (!isIOS) { window.open(web, '_blank', 'noopener'); return; }

  let left = false;
  const onHide = () => { if (document.hidden) left = true; };
  document.addEventListener('visibilitychange', onHide);
  window.location.href = 'claude://claude.ai/new?q=' + q;
  setTimeout(() => {
    document.removeEventListener('visibilitychange', onHide);
    if (!left && !document.hidden) window.open(web, '_blank', 'noopener');
  }, 1500);
}

function askClaudeBox(it, en) {
  const box = el('div', 'ask-claude');
  const input = el('textarea', 'ask-input');
  input.rows = 1;
  input.placeholder = en ? 'Any questions? Type here…' : '有疑问？在这里打字…';
  input.oninput = () => { input.style.height = 'auto'; input.style.height = input.scrollHeight + 'px'; };
  const btn = el('button', 'ask-btn', en ? 'Ask Claude' : '问 Claude');
  const tip = el('div', 'ask-tip', '');
  btn.onclick = () => {
    saveBriefPos(); // 先记住看到哪条了，回来时接着看
    const text = claudePrompt(it, input.value.trim());
    // 同时复制一份：万一 Claude 没自动填好，长按输入框“粘贴”即可
    try { navigator.clipboard && navigator.clipboard.writeText(text).catch(() => {}); } catch (e) {}
    openClaude(text);
    tip.textContent = en ? 'Claude opened (text also copied: if it isn\'t filled in, long-press to paste)' : '已打开 Claude（内容也已复制，没自动填好就长按粘贴）';
    input.value = ''; input.style.height = 'auto';
  };
  const row = el('div', 'ask-row');
  row.appendChild(input);
  row.appendChild(btn);
  box.appendChild(row);
  box.appendChild(tip);
  return box;
}

// 早报里的两个模式：风电新闻 / 电价（左右箭头在两个模式下分别翻对应的期数）
let nMode = 'wind';
$('n-prev').onclick = () => nMode === 'price' ? loadPrices(pPos + 1) : loadBriefing(nPos + 1);
$('n-next').onclick = () => nMode === 'price' ? loadPrices(pPos - 1) : loadBriefing(nPos - 1);
document.querySelectorAll('#n-mode button').forEach(b => {
  b.onclick = () => setBriefMode(b.dataset.mode);
});

function setBriefMode(mode) {
  nMode = mode;
  document.querySelectorAll('#n-mode button').forEach(b => b.classList.toggle('on', b.dataset.mode === mode));
  const isPrice = mode === 'price';
  $('n-filter').style.display = isPrice ? 'none' : '';
  $('n-list').style.display = isPrice ? 'none' : '';
  $('p-wrap').style.display = isPrice ? '' : 'none';
  $('p-lang').style.display = isPrice ? '' : 'none';
  $('n-sub').textContent = isPrice ? pT('⚡ 电价周报 Power prices · 每周一更新', '⚡ Weekly power prices · updated every Monday') : '🌬️ 陆上风电 Onshore Wind · 欧洲 · 美国 · 中国';
  if (isPrice) {
    $('n-empty').style.display = 'none';
    if (pData) renderPrices(); else loadPrices(0);
  } else {
    renderBriefing();
  }
}


// ================================
// 6. 电价板块（Claude 每周一更新，放在 prices/ 文件夹）
// ================================
let pIndex = [];
let pPos = 0;
let pData = null;
let pLessons = null;
let pType = 'household';
let pUnit = 'ct';
let pCountry = 'DE';
let pOpen = '';           // 展开说明的那一行
let pLang = 'zh';         // 电价页语言：zh 中文 / en 英文
try {
  pLang = localStorage.getItem('p-lang') === 'en' ? 'en' : 'zh';
  pType = localStorage.getItem('p-type') || pType;
  pUnit = localStorage.getItem('p-unit') || pUnit;
  pCountry = localStorage.getItem('p-country') || pCountry;
} catch (e) {}
const P_TYPES = ['wholesale', 'household', 'industrial', 'auction'];
const P_COLOR = { wholesale: 'w', household: 'h', industrial: 'i', auction: 'a' };
// 按钮上用的英文短名（数据里的 en 名字比较长）
const P_TYPE_EN = { wholesale: 'Wholesale', household: 'Household', industrial: 'Industrial', auction: 'Wind auction / PPA' };
const COUNTRY_SHORT_EN = { US: 'USA' };
const pCountryName = c => pEn() ? (COUNTRY_SHORT_EN[c.code] || c.en || c.zh) : c.zh;
const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// 中英切换：pT('中文', 'English') 按当前语言选一个；英文缺了就退回中文
const pEn = () => pLang === 'en';
function pT(zh, en) { return pEn() && en ? en : zh; }
function pDayLabel(s) {
  if (!pEn()) return dayLabel(s);
  const d = parseDate(s);
  return `${WEEKDAYS_EN[d.getDay()]}, ${d.getDate()} ${MONTHS_EN[d.getMonth()]}`;
}

// 语言开关
document.querySelectorAll('#p-lang button').forEach(b => {
  b.onclick = () => {
    pLang = b.dataset.lang;
    pSave('p-lang', pLang);
    setBriefMode('price');
  };
});

async function loadPrices(pos) {
  try {
    if (!pIndex.length) {
      const idx = await loadJSON('prices/index.json');
      pIndex = (idx.dates || []).slice().sort().reverse();
    }
    if (!pIndex.length) throw new Error('empty');
    pPos = Math.max(0, Math.min(pos, pIndex.length - 1));
    pData = await loadJSON(`prices/${pIndex[pPos]}.json`);
  } catch (e) {
    pData = null;
  }
  if (!pLessons) {
    try { pLessons = (await loadJSON('prices/lessons.json')).lessons || []; } catch (e) { pLessons = []; }
  }
  if (nMode === 'price') renderPrices();
}

function pSave(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

// 数字显示：数据统一按 €/MWh 存，显示时按开关换算
function pFmt(v) {
  if (pUnit === 'ct') return (v / 10).toFixed(1);
  return v >= 100 ? String(Math.round(v)) : v.toFixed(1);
}
function pUnitLabel() { return pUnit === 'ct' ? 'ct/kWh' : '€/MWh'; }
function pYuan(v) {
  const r = pData && pData.fx && pData.fx.CNY;
  if (!r) return '';
  const y = (v / 1000 * r).toFixed(2);
  return pEn() ? `≈ CNY ${y}/kWh` : `≈${y}元/度`;
}
function pTop(it) { return it.value != null ? it.value : (it.high != null ? it.high : -1); }

// 画一行横条：国家（或电价类型）· 条 · 数字；点一下展开来源说明
function pRow(label, it, max, color, key) {
  const row = el('div', 'p-row');
  const main = el('div', 'p-row-main');
  main.appendChild(el('div', 'p-label', label));
  const track = el('div', 'p-track');
  const valBox = el('div', 'p-val');
  if (it && it.value != null) {
    const fill = el('div', 'p-fill c-' + color);
    fill.style.width = Math.max(2, it.value / max * 100) + '%';
    track.appendChild(fill);
    valBox.appendChild(el('div', 'p-num', pFmt(it.value)));
    valBox.appendChild(el('div', 'p-cny', pYuan(it.value)));
  } else if (it && it.low != null) {
    const fill = el('div', 'p-fill range c-' + color);
    fill.style.marginLeft = (it.low / max * 100) + '%';
    fill.style.width = Math.max(2, (it.high - it.low) / max * 100) + '%';
    track.appendChild(fill);
    valBox.appendChild(el('div', 'p-num', `${pFmt(it.low)}–${pFmt(it.high)}`));
    valBox.appendChild(el('div', 'p-cny', pT('各地不同', 'varies by region')));
  } else {
    track.classList.add('p-empty');
    track.appendChild(el('span', 'p-none', pT('暂无可比数据', 'No comparable data')));
    valBox.appendChild(el('div', 'p-num muted', '—'));
  }
  main.appendChild(track);
  main.appendChild(valBox);
  row.appendChild(main);

  if (it) {
    const det = el('div', 'p-detail');
    const bits = [];
    if (it.period && it.period !== '—') bits.push(pT(it.period, it.period_en));
    if (it.orig) bits.push(pT('原始数据 ', 'Original: ') + it.orig);
    if (bits.length) det.appendChild(el('div', '', bits.join(' · ')));
    if (it.note) det.appendChild(el('div', '', pT(it.note, it.note_en)));
    if (it.url) {
      const a = el('a', 'news-src', '🔗 ' + (pT(it.source, it.source_en) || pT('来源', 'Source')));
      a.href = it.url; a.target = '_blank'; a.rel = 'noopener';
      det.appendChild(a);
    }
    det.style.display = pOpen === key ? '' : 'none';
    row.appendChild(det);
    main.onclick = () => { pOpen = pOpen === key ? '' : key; renderPrices(); };
  }
  return row;
}

function renderPrices() {
  $('n-prev').style.visibility = pPos < pIndex.length - 1 ? 'visible' : 'hidden';
  $('n-next').style.visibility = pPos > 0 ? 'visible' : 'hidden';
  // 语言开关 + 页面上固定的文字
  document.querySelectorAll('#p-lang button').forEach(b => b.classList.toggle('on', b.dataset.lang === pLang));
  document.querySelectorAll('#p-wrap [data-zh]').forEach(e => { e.textContent = pT(e.dataset.zh, e.dataset.en); });
  const title = pT('电价周报', 'Power prices');
  $('n-date').textContent = pData ? title + ' · ' + pDayLabel(pData.date) : title;
  if (!pData) {
    $('p-wrap').style.display = 'none';
    $('n-empty').style.display = '';
    $('n-empty-text').innerHTML = pT('电价周报还没到～<br>每周一早上更新', 'This week\'s prices aren\'t here yet～<br>Updated every Monday morning');
    return;
  }
  $('p-wrap').style.display = '';
  $('n-empty').style.display = 'none';
  const S = pData.series;
  const C = {};
  pData.countries.forEach(c => C[c.code] = c);
  if (!S[pType]) pType = 'household';
  if (!C[pCountry]) pCountry = pData.countries[0].code;

  // 单位开关
  document.querySelectorAll('#p-unit button').forEach(b => {
    b.classList.toggle('on', b.dataset.unit === pUnit);
    b.onclick = () => { pUnit = b.dataset.unit; pSave('p-unit', pUnit); renderPrices(); };
  });

  // 电价类型
  const types = $('p-types');
  types.innerHTML = '';
  P_TYPES.forEach(t => {
    if (!S[t]) return;
    const b = el('button', (t === pType ? 'on ' : '') + 'c-' + P_COLOR[t], pT(S[t].zh, P_TYPE_EN[t]));
    b.onclick = () => { pType = t; pOpen = ''; pSave('p-type', t); renderPrices(); };
    types.appendChild(b);
  });
  const s = S[pType];
  $('p-what').textContent = pEn()
    ? `${s.en}: ${s.what_en || s.what} (unit: ${pUnitLabel()})`
    : `${s.en}｜${s.what}（单位 ${pUnitLabel()}）`;

  // 各国对比
  const bars = $('p-bars');
  bars.innerHTML = '';
  const items = s.items.slice().sort((a, b) => pTop(b) - pTop(a));
  const max = Math.max(...items.map(pTop), 1);
  items.forEach(it => {
    const c = C[it.code] || { flag: '', zh: it.code, code: it.code };
    bars.appendChild(pRow(`${c.flag} ${pCountryName(c)}`, it, max, P_COLOR[pType], 'c-' + it.code));
  });

  // 一个国家的四种电价
  const cs = $('p-countries');
  cs.innerHTML = '';
  pData.countries.forEach(c => {
    const b = el('button', c.code === pCountry ? 'on' : '', `${c.flag} ${pCountryName(c)}`);
    b.onclick = () => { pCountry = c.code; pOpen = ''; pSave('p-country', c.code); renderPrices(); };
    cs.appendChild(b);
  });
  const stack = $('p-stack');
  stack.innerHTML = '';
  const rows = P_TYPES.filter(t => S[t]).map(t => [t, S[t].items.find(i => i.code === pCountry)]);
  const smax = Math.max(...rows.map(r => r[1] ? pTop(r[1]) : 0), 1);
  ['auction', 'wholesale', 'industrial', 'household'].forEach(t => {
    const r = rows.find(x => x[0] === t);
    if (r) stack.appendChild(pRow(t === 'auction' ? pT('风电中标', 'Wind auction') : pT(S[t].zh, P_TYPE_EN[t]), r[1], smax, P_COLOR[t], 's-' + t));
  });

  // 小课堂
  const ls = $('p-lessons');
  ls.innerHTML = '';
  (pLessons || []).forEach(l => {
    const d = document.createElement('details');
    d.className = 'p-lesson';
    const sum = document.createElement('summary');
    sum.appendChild(el('span', 'p-l-icon', l.icon || '📘'));
    // 英文模式：英文副标题当主标题，不再重复
    const t = el('span', 'p-l-title', pEn() && (l.title_en || l.en) ? (l.title_en || l.en) : l.title);
    if (!pEn()) t.appendChild(el('span', 'p-l-en', l.en || ''));
    sum.appendChild(t);
    d.appendChild(sum);
    const ul = el('ul', 'p-l-points');
    const pts = pEn() && l.points_en ? l.points_en : (l.points || []);
    pts.forEach(p => ul.appendChild(el('li', '', p)));
    d.appendChild(ul);
    const ex = pT(l.example, l.example_en);
    if (ex) d.appendChild(el('div', 'p-l-example', pT('🌰 举个例子：', '🌰 Example: ') + ex));
    ls.appendChild(d);
  });

  // 电价新闻
  const nl = $('p-news');
  nl.innerHTML = '';
  // 新闻本身一直是中英对照
  (pData.news || []).forEach(it => nl.appendChild(newsCard(it, pEn())));
  if (!(pData.news || []).length) nl.appendChild(el('div', 'p-what', pT('这周没有大的电价新闻', 'No major power price news this week')));

  const fx = pData.fx;
  $('p-foot').textContent = !fx ? '' : pEn()
    ? `Exchange rates: €1 = $${fx.USD} = CNY ${fx.CNY} = TRY ${fx.TRY} (${fx.date}, ${fx.source})`
    : `汇率：1 欧元 = ${fx.USD} 美元 = ${fx.CNY} 元 = ${fx.TRY} 里拉（${fx.date}，${fx.source}）`;
}


// ================================
// 记住早报看到哪里了
// iPhone 从别的 app（比如 Claude）切回来时，有时会把整个 app 重新打开，
// 以前就会跳回第一条新闻。现在离开前记下位置，重新打开后自动回到原处。
// ================================
const BRIEF_POS_KEY = 'daily.briefPos';
const BRIEF_POS_TTL = 3 * 60 * 60 * 1000; // 3 小时内回来才恢复；隔天打开还是从第一条开始

function briefingVisible() {
  return $('page-briefing').classList.contains('active');
}

function saveBriefPos() {
  if (!briefingVisible()) return;
  // 找到屏幕最上方正在看的那条新闻，记下它是第几条、往下滚了多少
  let anchor = -1, offset = 0;
  if (nMode === 'wind') {
    const cards = $('n-list').querySelectorAll('.news');
    for (const c of cards) {
      const r = c.getBoundingClientRect();
      if (r.bottom > 80) { anchor = +c.dataset.i; offset = Math.round(-r.top); break; }
    }
  }
  const state = {
    t: Date.now(), mode: nMode, region: nRegion,
    date: nIndex[nPos] || null, anchor, offset, y: Math.round(window.scrollY)
  };
  try { localStorage.setItem(BRIEF_POS_KEY, JSON.stringify(state)); } catch (e) {}
}

function readBriefPos() {
  try {
    const s = JSON.parse(localStorage.getItem(BRIEF_POS_KEY) || 'null');
    if (s && Date.now() - s.t < BRIEF_POS_TTL) return s;
  } catch (e) {}
  return null;
}

// 离开 app（切去 Claude、回主屏幕）时记一下；滚动时也顺手记（不会卡）
document.addEventListener('visibilitychange', () => { if (document.hidden) saveBriefPos(); });
window.addEventListener('pagehide', saveBriefPos);
let briefSaveTimer = null;
window.addEventListener('scroll', () => {
  clearTimeout(briefSaveTimer);
  briefSaveTimer = setTimeout(saveBriefPos, 400);
}, { passive: true });

// 重新打开时：回到同一期、同一个地区、同一条新闻
async function restoreBriefPos() {
  const s = readBriefPos();
  if (!s || !briefingVisible()) { await loadBriefing(0); return; }
  if (s.region && REGIONS.includes(s.region)) nRegion = s.region;
  // 先拿到期数列表，找到上次看的那一期
  let pos = 0;
  try {
    if (!nIndex.length) {
      const idx = await loadJSON('briefing/index.json');
      nIndex = (idx.dates || []).slice().sort().reverse();
    }
    const i = nIndex.indexOf(s.date);
    if (i >= 0) pos = i;
  } catch (e) {}
  await loadBriefing(pos);
  if (s.mode === 'price') {
    setBriefMode('price');
    requestAnimationFrame(() => window.scrollTo(0, s.y || 0));
    return;
  }
  requestAnimationFrame(() => {
    const card = s.anchor >= 0 && $('n-list').querySelector(`.news[data-i="${s.anchor}"]`);
    if (card) window.scrollTo(0, card.getBoundingClientRect().top + window.scrollY + (s.offset || 0));
    else window.scrollTo(0, s.y || 0);
  });
}


const APP_VERSION = 'v43';

// ================================
// 启动
// ================================
showPage();
$('app-version').textContent = 'Daily ' + APP_VERSION;
renderTodos();
renderBudget();
renderFitness();
restoreBriefPos(); // 以前是 loadBriefing(0)：总是从第一条开始
fetchRates(); // 顺手更新一次汇率（没网也没关系）

// 离线可用
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
  // 有新版本接管时，自动刷新一次，马上用上新版
  let reloaded = false;
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloaded) return;
    reloaded = true;
    location.reload();
  });
}
