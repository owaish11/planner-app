/* 2027 — a quiet planner. Everything lives in localStorage on this device. */
(() => {
  'use strict';

  const KEY = 'planner.v1';
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const MON_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const DOW_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
  const WD_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const CATS = ['Food', 'Travel', 'Shopping', 'Bills', 'Health', 'Fun', 'Other'];
  const MOODS = ['Low', 'Meh', 'Okay', 'Good', 'Great'];
  const SPINE_COLORS = ['#8FA98A', '#B58A63', '#7E9CAE', '#A87E7E', '#9480AC', '#BBA76B', '#6E948C', '#A98B77'];
  const MAX_GOALS = 10;

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const pad = (n) => String(n).padStart(2, '0');
  const isoOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseISO = (s) => { const p = String(s).split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]); };
  const todayISO = () => isoOf(new Date());
  const uid = () => Math.random().toString(36).slice(2, 9);
  const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtMoney = (n) => '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN');

  /* ---------------- state ---------------- */

  const defaults = () => ({ version: 1, theme: 'dark', days: {}, goals: [], expenses: [], books: [], logs: {} });

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return defaults();
      const parsed = JSON.parse(raw);
      const s = Object.assign(defaults(), parsed);
      if (!s.days || typeof s.days !== 'object') s.days = {};
      if (!Array.isArray(s.goals)) s.goals = [];
      if (!Array.isArray(s.expenses)) s.expenses = [];
      if (!Array.isArray(s.books)) s.books = [];
      if (!s.logs || typeof s.logs !== 'object') s.logs = {};
      return s;
    } catch (e) { return defaults(); }
  }

  let state = load();
  let route = 'today';
  let viewDate = todayISO();
  let calYear = new Date().getFullYear();
  let calMonth = new Date().getMonth();
  let calSel = todayISO();
  let deferredPrompt = null;
  let closeSheetFn = null;

  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { toast('Storage is full'); } };
  const getItems = (date) => (Array.isArray(state.days[date]) ? state.days[date] : []);
  const ensureDay = (date) => { if (!Array.isArray(state.days[date])) state.days[date] = []; return state.days[date]; };
  const logOf = (date) => state.logs[date] || {};

  function applyTheme() {
    document.documentElement.dataset.theme = state.theme === 'light' ? 'light' : 'dark';
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', state.theme === 'light' ? '#F1EDE4' : '#0B0D0C');
  }

  /* ---------------- toast ---------------- */

  let toastTimer = null;
  function toast(msg) {
    const el = $('#toast');
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    requestAnimationFrame(() => el.classList.add('is-open'));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.remove('is-open');
      setTimeout(() => { el.hidden = true; }, 260);
    }, 2200);
  }

  /* ---------------- sheet ---------------- */

  function openSheet(opts) {
    if (closeSheetFn) closeSheetFn(true);
    const root = $('#sheetRoot');
    root.innerHTML = `
      <div class="scrim" data-close></div>
      <form class="sheet" novalidate>
        <div class="sheet-grip"></div>
        <h3 class="sheet-title">${esc(opts.title)}</h3>
        <div class="sheet-body">${opts.body || ''}</div>
        <div class="sheet-actions">
          ${opts.danger ? `<button type="button" class="btn danger" data-danger>${esc(opts.danger)}</button>` : ''}
          <button type="submit" class="btn primary">${esc(opts.submit || 'Save')}</button>
        </div>
      </form>`;
    const scrim = root.querySelector('.scrim');
    const form = root.querySelector('.sheet');
    requestAnimationFrame(() => { scrim.classList.add('is-open'); form.classList.add('is-open'); });

    const close = (instant) => {
      scrim.classList.remove('is-open');
      form.classList.remove('is-open');
      document.removeEventListener('keydown', onKey);
      closeSheetFn = null;
      if (instant) { root.innerHTML = ''; return; }
      setTimeout(() => { if (root.contains(form)) root.innerHTML = ''; }, 340);
    };
    closeSheetFn = close;
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    scrim.addEventListener('click', () => close());

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const data = {};
      new FormData(form).forEach((v, k) => { data[k] = v; });
      const keep = opts.onSubmit && opts.onSubmit(data);
      if (keep === false) return;
      close();
    });

    const dangerBtn = form.querySelector('[data-danger]');
    if (dangerBtn) {
      dangerBtn.addEventListener('click', () => {
        if (opts.onDanger) opts.onDanger();
        close();
      });
    }

    const first = form.querySelector('input:not([type="hidden"]), select, textarea');
    if (first && !('ontouchstart' in window)) setTimeout(() => first.focus(), 260);
    return form;
  }

  /* ---------------- today ---------------- */

  function renderToday() {
    const d = parseISO(viewDate);
    const isToday = viewDate === todayISO();
    const items = getItems(viewDate);
    const done = items.filter((i) => i.done).length;
    const pct = items.length ? Math.round((done / items.length) * 100) : 0;
    const log = logOf(viewDate);

    return `
    <section class="screen">
      <div class="datebar">
        <button class="icon-btn" data-act="prevDay" aria-label="Previous day">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 5.5 8 12l6.5 6.5"/></svg>
        </button>
        <button class="dateblock" data-act="openCalendar" aria-label="Open calendar">
          <span class="date-sub">${WD_LONG[d.getDay()]}${isToday ? ' · today' : ''}</span>
          <span class="date-main">${d.getDate()} ${MONTHS[d.getMonth()]}</span>
          <span class="date-year">${d.getFullYear()}</span>
        </button>
        <button class="icon-btn" data-act="nextDay" aria-label="Next day">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9.5 5.5 16 12l-6.5 6.5"/></svg>
        </button>
      </div>
      ${isToday ? '' : '<button class="pill-ghost" data-act="goToday">Back to today</button>'}

      <div class="progress-card">
        <div class="progress-head">
          <span class="progress-count"><b>${done}</b> of ${items.length} done</span>
          <span class="progress-pct">${pct}%</span>
        </div>
        <div class="bar"><i style="width:${pct}%"></i></div>
      </div>

      <div class="chips">
        <button class="chip" data-act="log" data-kind="water">
          <span class="chip-label">Water</span>
          <span class="chip-value">${log.water ? log.water + ' glasses' : '—'}</span>
        </button>
        <button class="chip" data-act="log" data-kind="sleep">
          <span class="chip-label">Sleep</span>
          <span class="chip-value">${log.sleep ? log.sleep + ' h' : '—'}</span>
        </button>
        <button class="chip" data-act="log" data-kind="mood">
          <span class="chip-label">Mood</span>
          <span class="chip-value">${log.mood ? esc(log.mood) : '—'}</span>
        </button>
      </div>

      ${items.length ? `<ul class="items">${items.map((i) => itemRow(i, viewDate)).join('')}</ul>` : '<p class="empty">Nothing on this day yet.<br>Add the first thing below.</p>'}

      <button class="add-row" data-act="addItem">+ Add an item</button>
    </section>`;
  }

  function itemRow(i, date) {
    return `<li class="item ${i.done ? 'is-done' : ''}" data-id="${i.id}" data-date="${date}">
      <button class="tick" data-act="toggle" aria-pressed="${i.done}" aria-label="${i.done ? 'Mark not done' : 'Mark done'}">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>
      </button>
      <button class="item-main" data-act="editItem">
        <span class="item-title">${esc(i.title)}</span>
        ${i.target ? `<span class="item-meta">${i.count || 0} / ${i.target}</span>` : ''}
      </button>
      ${i.target ? `<button class="step" data-act="inc" aria-label="Add one" ${(i.count || 0) >= i.target ? 'disabled' : ''}>+</button>` : ''}
    </li>`;
  }

  function syncItemDom(li, item) {
    li.classList.toggle('is-done', !!item.done);
    const meta = li.querySelector('.item-meta');
    if (meta && item.target) meta.textContent = `${item.count || 0} / ${item.target}`;
    const step = li.querySelector('.step');
    if (step && item.target) step.disabled = (item.count || 0) >= item.target;
    const tick = li.querySelector('.tick');
    if (tick) {
      tick.setAttribute('aria-pressed', String(!!item.done));
      tick.setAttribute('aria-label', item.done ? 'Mark not done' : 'Mark done');
    }
  }

  function syncProgress(date) {
    const items = getItems(date);
    const done = items.filter((i) => i.done).length;
    const pct = items.length ? Math.round((done / items.length) * 100) : 0;
    const card = $('.progress-card');
    if (card) {
      const count = card.querySelector('.progress-count');
      if (count) count.innerHTML = `<b>${done}</b> of ${items.length} done`;
      const p = card.querySelector('.progress-pct');
      if (p) p.textContent = pct + '%';
      const bar = card.querySelector('.bar > i');
      if (bar) bar.style.width = pct + '%';
    }
    const note = $('.daypanel-note');
    if (note) note.textContent = `${done}/${items.length} done`;
  }

  /* ---------------- calendar ---------------- */

  function renderCalendar() {
    const first = new Date(calYear, calMonth, 1);
    const startDow = first.getDay();
    const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
    const tIso = todayISO();
    let cells = '';
    for (let i = 0; i < startDow; i++) cells += '<span class="day is-blank"></span>';
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${calYear}-${pad(calMonth + 1)}-${pad(d)}`;
      const items = getItems(iso);
      const done = items.filter((x) => x.done).length;
      const dow = new Date(calYear, calMonth, d).getDay();
      const cls = ['day'];
      if (dow === 0 || dow === 6) cls.push('is-weekend');
      if (iso === tIso) cls.push('is-today');
      if (iso === calSel) cls.push('is-sel');
      if (items.length) cls.push('has-items');
      if (items.length && done === items.length) cls.push('all-done');
      cells += `<button class="${cls.join(' ')}" data-act="pickDay" data-date="${iso}" aria-label="${d} ${MONTHS[calMonth]}">${d}<span class="dot ${items.length ? '' : 'is-empty'}"></span></button>`;
    }

    const sel = parseISO(calSel);
    const selItems = getItems(calSel);
    const selDone = selItems.filter((x) => x.done).length;

    return `
    <section class="screen">
      <div class="monthbar">
        <button class="icon-btn" data-act="prevMonth" aria-label="Previous month">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 5.5 8 12l6.5 6.5"/></svg>
        </button>
        <h2>${MONTHS[calMonth]} ${calYear}</h2>
        <button class="icon-btn" data-act="nextMonth" aria-label="Next month">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9.5 5.5 16 12l-6.5 6.5"/></svg>
        </button>
      </div>
      <div class="dowrow">${DOW_LETTERS.map((l) => `<span>${l}</span>`).join('')}</div>
      <div class="grid">${cells}</div>

      <div class="daypanel">
        <div class="daypanel-head">
          <span class="daypanel-title">${WD_LONG[sel.getDay()].slice(0, 3)}, ${sel.getDate()} ${MON_SHORT[sel.getMonth()]}</span>
          <span class="daypanel-note">${selDone}/${selItems.length} done</span>
        </div>
        ${selItems.length
          ? `<ul class="items" style="margin-top:12px">${selItems.map((i) => itemRow(i, calSel)).join('')}</ul>`
          : '<p class="empty" style="margin-top:12px">Nothing on this day.</p>'}
        <button class="add-row" data-act="addItem" data-date="${calSel}">+ Add an item</button>
      </div>
    </section>`;
  }

  /* ---------------- goals ---------------- */

  const goalPct = (g) => {
    if (g.target > 0) return clamp(Math.round(((Number(g.progress) || 0) / g.target) * 100), 0, 100);
    return clamp(Math.round(Number(g.progress) || 0), 0, 100);
  };

  function renderGoals() {
    const goals = state.goals;
    return `
    <section class="screen">
      <div class="section-head">
        <h2 class="section-title">2027 goals</h2>
        <span class="section-note">${goals.length} of ${MAX_GOALS}</span>
      </div>
      ${goals.length ? goals.map((g) => {
        const pct = goalPct(g);
        const num = g.target > 0 ? `${Number(g.progress) || 0} / ${g.target}` : `${pct}%`;
        return `<div class="goal" data-id="${g.id}">
          <div class="goal-top">
            <span class="goal-title">${esc(g.title)}</span>
            <span class="goal-num">${num}</span>
          </div>
          <div class="bar"><i style="width:${pct}%"></i></div>
          <div class="goal-foot">
            <span class="goal-pct">${pct}% there</span>
            <span class="goal-actions">
              <button class="mini-btn" data-act="editGoal">Edit</button>
              <button class="mini-btn accent" data-act="bumpGoal">+1</button>
            </span>
          </div>
        </div>`;
      }).join('') : '<p class="empty">Three to ten things you want from 2027.<br>Name the first one below.</p>'}
      ${goals.length < MAX_GOALS ? '<button class="add-row" data-act="addGoal">+ Add a goal</button>' : '<p class="foot-note">Ten is the limit. Remove one to add another.</p>'}
    </section>`;
  }

  /* ---------------- money ---------------- */

  function moneyStats() {
    const t = todayISO();
    const y = new Date().getFullYear();
    const monthly = new Array(12).fill(0);
    let day = 0, month = 0, year = 0;
    for (const e of state.expenses) {
      const amount = Number(e.amount) || 0;
      const d = parseISO(e.date);
      if (e.date === t) day += amount;
      if (d.getFullYear() === y) {
        year += amount;
        monthly[d.getMonth()] += amount;
        if (d.getMonth() === new Date().getMonth()) month += amount;
      }
    }
    return { day, month, year, monthly, yearNum: y, nowMonth: new Date().getMonth() };
  }

  function renderMoney() {
    const s = moneyStats();
    const max = Math.max(1, ...s.monthly);
    const recent = state.expenses.slice().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)).slice(0, 8);

    return `
    <section class="screen">
      <div class="section-head">
        <h2 class="section-title">Money</h2>
        <span class="section-note">${s.yearNum}</span>
      </div>

      <div class="stats">
        <div class="stat"><div class="stat-label">Today</div><div class="stat-value">${fmtMoney(s.day)}</div></div>
        <div class="stat"><div class="stat-label">This month</div><div class="stat-value">${fmtMoney(s.month)}</div></div>
        <div class="stat"><div class="stat-label">This year</div><div class="stat-value">${fmtMoney(s.year)}</div></div>
      </div>

      <div class="chart-card">
        <div class="chart-head">
          <span class="chart-title">Monthly spending</span>
          <span class="chart-year">${s.yearNum}</span>
        </div>
        <div class="chart">
          ${s.monthly.map((v, i) => `
            <div class="chart-col">
              <div class="chart-bar ${i === s.nowMonth ? 'is-now' : ''} ${v > 0 ? 'is-filled' : ''}" style="height:${v > 0 ? Math.max(4, Math.round((v / max) * 84)) : 3}px" title="${MON_SHORT[i]}: ${fmtMoney(v)}"></div>
              <span class="chart-label">${MON_SHORT[i][0]}</span>
            </div>`).join('')}
        </div>
      </div>

      <button class="add-row" data-act="addExpense" style="margin-top:14px">+ Log an expense</button>

      ${recent.length ? `<div class="expenses">${recent.map((e) => `
        <div class="expense" data-id="${e.id}">
          <div class="expense-main">
            <span class="expense-cat">${esc(e.category || 'Other')}</span>
            <span class="expense-date">${e.date === todayISO() ? 'Today' : parseISO(e.date).getDate() + ' ' + MON_SHORT[parseISO(e.date).getMonth()]}${e.note ? ' · ' + esc(e.note) : ''}</span>
          </div>
          <span class="expense-amt">${fmtMoney(e.amount)}</span>
          <button class="expense-del" data-act="delExpense" aria-label="Delete expense">×</button>
        </div>`).join('')}</div>` : '<p class="empty">No expenses logged yet.</p>'}
    </section>`;
  }

  /* ---------------- books ---------------- */

  const spineColor = (title) => {
    let h = 0;
    for (let i = 0; i < String(title).length; i++) h = (h * 31 + String(title).charCodeAt(i)) % 9973;
    return SPINE_COLORS[h % SPINE_COLORS.length];
  };

  function renderBooks() {
    const reading = state.books.filter((b) => b.status === 'reading');
    const finished = state.books.filter((b) => b.status === 'finished');

    return `
    <section class="screen">
      <div class="section-head">
        <h2 class="section-title">Bookshelf</h2>
        <span class="section-note">${finished.length} finished</span>
      </div>

      ${reading.length ? reading.map((b) => {
        const pages = Number(b.pages) || 0;
        const page = clamp(Number(b.page) || 0, 0, pages || 9999);
        const pct = pages ? Math.round((page / pages) * 100) : 0;
        return `<div class="reading-card" data-id="${b.id}">
          <div class="reading-kicker">Currently reading</div>
          <div class="reading-title">${esc(b.title)}</div>
          <div class="reading-author">${esc(b.author || 'Unknown author')}</div>
          <div class="reading-meta">Page <span data-page-num>${page}</span> of ${pages || '—'} · <span data-page-pct>${pct}</span>%</div>
          <input type="range" min="0" max="${pages || 1}" value="${page}" style="--fill:${pct}%" data-act="pageSlider" aria-label="Page progress">
          <div class="goal-foot" style="margin-top:8px">
            <button class="mini-btn" data-act="editBook">Details</button>
            <button class="mini-btn accent" data-act="finishBook">Mark finished</button>
          </div>
        </div>`;
      }).join('') : '<p class="empty">No book in progress.<br>Add what you are reading below.</p>'}

      <div class="shelf">
        <div class="shelf-books">
          ${finished.length ? finished.map((b) => {
            const h = 132 + (String(b.title).length * 5) % 34;
            const label = String(b.title).length > 15 ? String(b.title).slice(0, 15).trim() + '…' : b.title;
            return `<button class="spine" data-act="openBook" data-id="${b.id}" style="background:${spineColor(b.title)};height:${h}px" title="${esc(b.title)}" aria-label="${esc(b.title)}">${esc(label)}</button>`;
          }).join('') : '<div class="shelf-empty" style="flex:1">Finished books will line up here.</div>'}
        </div>
        <div class="shelf-line"></div>
      </div>

      <button class="add-row" data-act="addBook" style="margin-top:16px">+ Add a book</button>
    </section>`;
  }

  /* ---------------- settings ---------------- */

  function renderSettings() {
    return `
    <section class="screen">
      <div class="section-head">
        <h2 class="section-title">Settings</h2>
        <span class="section-note">v1.0</span>
      </div>

      <div class="card">
        <div class="row">
          <div>
            <div class="row-label">Theme</div>
            <div class="row-sub">Dark is the default</div>
          </div>
          <div class="seg">
            <button data-act="theme" data-theme-set="dark" class="${state.theme !== 'light' ? 'is-on' : ''}">Dark</button>
            <button data-act="theme" data-theme-set="light" class="${state.theme === 'light' ? 'is-on' : ''}">Light</button>
          </div>
        </div>
        <button class="row" data-act="install">
          <div>
            <div class="row-label">Install app</div>
            <div class="row-sub">Add it to your home screen</div>
          </div>
          <span class="row-value">${deferredPrompt ? 'Install' : 'How'}</span>
        </button>
      </div>

      <div class="card">
        <button class="row" data-act="export">
          <div>
            <div class="row-label">Export data</div>
            <div class="row-sub">Download a JSON backup</div>
          </div>
          <span class="row-value">↓</span>
        </button>
        <button class="row" data-act="import">
          <div>
            <div class="row-label">Import data</div>
            <div class="row-sub">Restore from a backup file</div>
          </div>
          <span class="row-value">↑</span>
        </button>
        <button class="row" data-act="reset">
          <div>
            <div class="row-label" style="color:var(--danger)">Reset everything</div>
            <div class="row-sub">Delete all items, goals, money and books</div>
          </div>
        </button>
      </div>

      <p class="foot-note">Everything you write here stays on this device.<br>No account, no sync, no server.</p>
      <input type="file" id="importFile" accept="application/json,.json" hidden>
    </section>`;
  }

  /* ---------------- render ---------------- */

  function render() {
    const view = $('#view');
    const views = { today: renderToday, calendar: renderCalendar, goals: renderGoals, money: renderMoney, books: renderBooks, settings: renderSettings };
    view.innerHTML = (views[route] || renderToday)();
    $$('#tabbar .tab').forEach((t) => t.classList.toggle('is-active', t.dataset.tab === route));
    document.title = route === 'today' ? '2027 — Planner' : `${route[0].toUpperCase() + route.slice(1)} · 2027`;
  }

  function go(next) {
    route = next;
    if (location.hash.slice(1) !== next) {
      try { history.replaceState(null, '', '#' + next); } catch (e) { location.hash = next; }
    }
    render();
    window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
  }

  /* ---------------- sheets: items, logs, goals, money, books ---------------- */

  function itemSheet(date, id) {
    const items = ensureDay(date);
    const item = id ? items.find((i) => i.id === id) : null;
    openSheet({
      title: item ? 'Edit item' : 'New item',
      submit: item ? 'Save' : 'Add',
      danger: item ? 'Delete' : null,
      body: `
        <label class="field"><span class="field-label">What</span>
          <input class="input" name="title" value="${item ? esc(item.title) : ''}" placeholder="Read 20 pages" autocomplete="off" enterkeyhint="done">
        </label>
        <label class="field"><span class="field-label">Target count (optional)</span>
          <input class="input" name="target" type="number" inputmode="numeric" min="1" max="999" value="${item && item.target ? item.target : ''}" placeholder="8 glasses, 20 minutes…">
        </label>`,
      onSubmit(data) {
        const title = String(data.title || '').trim();
        if (!title) { toast('Give it a name'); return false; }
        const target = clamp(parseInt(data.target, 10) || 0, 0, 999);
        if (item) {
          item.title = title;
          item.target = target;
          if (target && (item.count || 0) > target) item.count = target;
          if (target && item.done) item.count = target;
          if (!target) { item.count = 0; }
        } else {
          items.push({ id: uid(), title, target, count: 0, done: false });
        }
        save(); render();
        toast(item ? 'Saved' : 'Added');
      },
      onDanger() {
        const idx = items.findIndex((i) => i.id === id);
        if (idx > -1) items.splice(idx, 1);
        if (!items.length) delete state.days[date];
        save(); render();
        toast('Deleted');
      },
    });
  }

  function logSheet(kind) {
    const date = viewDate;
    const log = Object.assign({}, logOf(date));
    let value;
    let body = '';

    if (kind === 'water') {
      value = Number(log.water) || 0;
      body = `<div class="stepper"><button type="button" data-step="-1">−</button><div class="value"><span data-val>${value}</span><small>glasses</small></div><button type="button" data-step="1">+</button></div>`;
    } else if (kind === 'sleep') {
      value = Number(log.sleep) || 0;
      body = `<div class="stepper"><button type="button" data-step="-0.5">−</button><div class="value"><span data-val>${value}</span><small>hours</small></div><button type="button" data-step="0.5">+</button></div>`;
    } else {
      value = log.mood || '';
      body = `<div class="picks">${MOODS.map((m) => `<button type="button" class="pick ${value === m ? 'is-on' : ''}" data-pick="${m}">${m}</button>`).join('')}</div>`;
    }

    const form = openSheet({
      title: kind === 'water' ? 'Water' : kind === 'sleep' ? 'Sleep' : 'Mood',
      submit: 'Save',
      body,
      onSubmit() {
        if (kind === 'mood') {
          if (value) log.mood = value; else delete log.mood;
        } else if (value > 0) {
          log[kind] = value;
        } else {
          delete log[kind];
        }
        if (Object.keys(log).length) state.logs[date] = log; else delete state.logs[date];
        save(); render();
        toast('Logged');
      },
    });

    const valEl = form.querySelector('[data-val]');
    form.querySelectorAll('[data-step]').forEach((b) => {
      b.addEventListener('click', () => {
        const step = Number(b.dataset.step);
        if (kind === 'water') value = clamp(Math.round(value + step), 0, 30);
        else value = clamp(Math.round((value + step) * 2) / 2, 0, 16);
        if (valEl) valEl.textContent = value;
      });
    });
    form.querySelectorAll('[data-pick]').forEach((b) => {
      b.addEventListener('click', () => {
        value = b.dataset.pick;
        form.querySelectorAll('[data-pick]').forEach((x) => x.classList.toggle('is-on', x === b));
      });
    });
  }

  function goalSheet(id) {
    const goal = id ? state.goals.find((g) => g.id === id) : null;
    openSheet({
      title: goal ? 'Edit goal' : 'New goal',
      submit: goal ? 'Save' : 'Add',
      danger: goal ? 'Delete' : null,
      body: `
        <label class="field"><span class="field-label">Goal</span>
          <input class="input" name="title" value="${goal ? esc(goal.title) : ''}" placeholder="Finish 12 books" autocomplete="off">
        </label>
        <label class="field"><span class="field-label">Target (optional)</span>
          <input class="input" name="target" type="number" inputmode="numeric" min="0" max="99999" value="${goal && goal.target ? goal.target : ''}" placeholder="12">
        </label>
        <label class="field"><span class="field-label">Progress</span>
          <input class="input" name="progress" type="number" inputmode="numeric" min="0" max="99999" value="${goal ? Number(goal.progress) || 0 : 0}">
        </label>`,
      onSubmit(data) {
        const title = String(data.title || '').trim();
        if (!title) { toast('Give it a name'); return false; }
        const target = clamp(parseInt(data.target, 10) || 0, 0, 99999);
        const progress = clamp(parseFloat(data.progress) || 0, 0, 99999);
        if (goal) { goal.title = title; goal.target = target; goal.progress = progress; }
        else state.goals.push({ id: uid(), title, target, progress });
        save(); render();
        toast(goal ? 'Saved' : 'Added');
      },
      onDanger() {
        state.goals = state.goals.filter((g) => g.id !== id);
        save(); render();
        toast('Deleted');
      },
    });
  }

  function expenseSheet() {
    let cat = 'Food';
    const form = openSheet({
      title: 'Log an expense',
      submit: 'Add',
      body: `
        <label class="field"><span class="field-label">Amount</span>
          <input class="input" name="amount" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0" autocomplete="off">
        </label>
        <div class="field"><span class="field-label">Category</span>
          <div class="picks">${CATS.map((c) => `<button type="button" class="pick ${c === cat ? 'is-on' : ''}" data-cat="${c}">${c}</button>`).join('')}</div>
        </div>
        <label class="field"><span class="field-label">Note (optional)</span>
          <input class="input" name="note" placeholder="Chai with friends" autocomplete="off">
        </label>
        <input type="hidden" name="date" value="${todayISO()}">`,
      onSubmit(data) {
        const amount = Math.abs(parseFloat(data.amount));
        if (!amount || Number.isNaN(amount)) { toast('Enter an amount'); return false; }
        state.expenses.push({ id: uid(), amount, category: cat, note: String(data.note || '').trim(), date: data.date || todayISO() });
        save(); render();
        toast('Logged ' + fmtMoney(amount));
      },
    });
    form.querySelectorAll('[data-cat]').forEach((b) => {
      b.addEventListener('click', () => {
        cat = b.dataset.cat;
        form.querySelectorAll('[data-cat]').forEach((x) => x.classList.toggle('is-on', x === b));
      });
    });
    setTimeout(() => { const a = form.querySelector('input[name="amount"]'); if (a) a.focus(); }, 280);
  }

  function bookSheet(id) {
    const book = id ? state.books.find((b) => b.id === id) : null;
    let status = book ? book.status : 'reading';
    openSheet({
      title: book ? 'Book' : 'Add a book',
      submit: book ? 'Save' : 'Add',
      danger: book ? 'Delete' : null,
      body: `
        <label class="field"><span class="field-label">Title</span>
          <input class="input" name="title" value="${book ? esc(book.title) : ''}" placeholder="The Almanack of Naval Ravikant" autocomplete="off">
        </label>
        <label class="field"><span class="field-label">Author</span>
          <input class="input" name="author" value="${book ? esc(book.author || '') : ''}" placeholder="Eric Jorgenson" autocomplete="off">
        </label>
        <label class="field"><span class="field-label">Pages</span>
          <input class="input" name="pages" type="number" inputmode="numeric" min="1" max="9999" value="${book && book.pages ? book.pages : ''}" placeholder="240">
        </label>
        <div class="field"><span class="field-label">Status</span>
          <div class="picks">
            <button type="button" class="pick ${!book || book.status === 'reading' ? 'is-on' : ''}" data-status="reading">Reading</button>
            <button type="button" class="pick ${book && book.status === 'finished' ? 'is-on' : ''}" data-status="finished">Finished</button>
          </div>
        </div>`,
      onSubmit(data) {
        const title = String(data.title || '').trim();
        if (!title) { toast('Give it a title'); return false; }
        const pages = clamp(parseInt(data.pages, 10) || 0, 0, 9999);
        const chosen = status || (book ? book.status : 'reading');
        if (book) {
          book.title = title;
          book.author = String(data.author || '').trim();
          book.pages = pages;
          if (chosen !== book.status) {
            book.status = chosen;
            if (chosen === 'finished') { book.page = pages; book.finishedOn = todayISO(); }
          }
        } else {
          state.books.push({
            id: uid(), title, author: String(data.author || '').trim(), pages,
            status: chosen, page: chosen === 'finished' ? pages : 0,
            finishedOn: chosen === 'finished' ? todayISO() : null,
          });
        }
        save(); render();
        toast(book ? 'Saved' : 'Added');
      },
      onDanger() {
        state.books = state.books.filter((b) => b.id !== id);
        save(); render();
        toast('Deleted');
      },
    });

    const formEl = $('#sheetRoot .sheet');
    if (formEl) {
      formEl.querySelectorAll('[data-status]').forEach((b) => {
        b.addEventListener('click', () => {
          status = b.dataset.status;
          formEl.querySelectorAll('[data-status]').forEach((x) => x.classList.toggle('is-on', x === b));
        });
      });
    }
  }

  function resetSheet() {
    let armed = false;
    const form = openSheet({
      title: 'Reset everything?',
      submit: 'Keep my data',
      body: `<p style="color:var(--muted);font-size:13.5px;line-height:1.6;margin-bottom:6px">This deletes every item, goal, expense and book on this device. There is no undo.</p>
        <button type="button" class="btn danger" data-arm style="width:100%;margin-top:6px">Tap to erase everything</button>`,
      onSubmit() { /* keep */ },
    });
    const arm = form.querySelector('[data-arm]');
    arm.addEventListener('click', () => {
      if (!armed) {
        armed = true;
        arm.textContent = 'Tap again to erase';
        arm.style.borderColor = 'var(--danger)';
        arm.style.color = 'var(--danger)';
        return;
      }
      state = defaults();
      save(); applyTheme(); render();
      if (closeSheetFn) closeSheetFn();
      toast('Everything cleared');
    });
  }

  /* ---------------- data ---------------- */

  function exportData() {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `planner-2027-${todayISO()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast('Backup downloaded');
  }

  function importData(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(String(reader.result));
        if (!data || typeof data !== 'object' || !('days' in data || 'goals' in data)) throw new Error('bad');
        state = Object.assign(defaults(), data);
        if (!Array.isArray(state.goals)) state.goals = [];
        if (!Array.isArray(state.expenses)) state.expenses = [];
        if (!Array.isArray(state.books)) state.books = [];
        if (!state.days || typeof state.days !== 'object') state.days = {};
        if (!state.logs || typeof state.logs !== 'object') state.logs = {};
        save(); applyTheme(); render();
        toast('Backup restored');
      } catch (e) {
        toast('That file is not a planner backup');
      }
    };
    reader.readAsText(file);
  }

  /* ---------------- install ---------------- */

  function install() {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      deferredPrompt.userChoice.then(() => { deferredPrompt = null; $('#installBtn').hidden = true; }).catch(() => {});
      return;
    }
    const ua = navigator.userAgent;
    if (/iPhone|iPad|iPod/i.test(ua)) toast('Share → Add to Home Screen');
    else toast('Browser menu → Install app');
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    const btn = $('#installBtn');
    if (btn) btn.hidden = false;
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    const btn = $('#installBtn');
    if (btn) btn.hidden = true;
    toast('Installed');
  });

  /* ---------------- events ---------------- */

  document.addEventListener('click', (e) => {
    const tab = e.target.closest('.tab');
    if (tab) { go(tab.dataset.tab); return; }

    const el = e.target.closest('[data-act]');
    if (!el) return;
    const act = el.dataset.act;
    const li = el.closest('.item');
    const date = li ? li.dataset.date : (el.dataset.date || viewDate);
    const id = li ? li.dataset.id : el.dataset.id;

    switch (act) {
      case 'prevDay': viewDate = isoOf(new Date(parseISO(viewDate).getTime() - 864e5)); render(); break;
      case 'nextDay': viewDate = isoOf(new Date(parseISO(viewDate).getTime() + 864e5)); render(); break;
      case 'goToday': viewDate = todayISO(); render(); break;
      case 'openCalendar': {
        const d = parseISO(viewDate);
        calYear = d.getFullYear(); calMonth = d.getMonth(); calSel = viewDate;
        go('calendar');
        break;
      }
      case 'prevMonth': {
        const d = new Date(calYear, calMonth - 1, 1);
        calYear = d.getFullYear(); calMonth = d.getMonth(); render();
        break;
      }
      case 'nextMonth': {
        const d = new Date(calYear, calMonth + 1, 1);
        calYear = d.getFullYear(); calMonth = d.getMonth(); render();
        break;
      }
      case 'pickDay': calSel = el.dataset.date; render(); break;
      case 'addItem': itemSheet(date); break;
      case 'editItem': itemSheet(date, id); break;
      case 'toggle': {
        const item = getItems(date).find((x) => x.id === id);
        if (!item) break;
        item.done = !item.done;
        if (item.done && item.target) item.count = item.target;
        if (!item.done && item.target && (item.count || 0) >= item.target) item.count = Math.max(0, item.target - 1);
        save();
        syncItemDom(li, item);
        syncProgress(date);
        if (navigator.vibrate) navigator.vibrate(8);
        break;
      }
      case 'inc': {
        const item = getItems(date).find((x) => x.id === id);
        if (!item || !item.target) break;
        item.count = clamp((item.count || 0) + 1, 0, item.target);
        if (item.count >= item.target) item.done = true;
        save();
        syncItemDom(li, item);
        syncProgress(date);
        if (navigator.vibrate) navigator.vibrate(6);
        break;
      }
      case 'log': logSheet(el.dataset.kind); break;
      case 'addGoal': goalSheet(); break;
      case 'editGoal': goalSheet(el.closest('.goal').dataset.id); break;
      case 'bumpGoal': {
        const g = state.goals.find((x) => x.id === el.closest('.goal').dataset.id);
        if (!g) break;
        g.progress = (Number(g.progress) || 0) + 1;
        save(); render();
        if (navigator.vibrate) navigator.vibrate(8);
        break;
      }
      case 'addExpense': expenseSheet(); break;
      case 'delExpense': {
        state.expenses = state.expenses.filter((x) => x.id !== el.closest('.expense').dataset.id);
        save(); render(); toast('Removed');
        break;
      }
      case 'addBook': bookSheet(); break;
      case 'editBook': bookSheet(el.closest('.reading-card').dataset.id); break;
      case 'openBook': bookSheet(el.dataset.id); break;
      case 'finishBook': {
        const b = state.books.find((x) => x.id === el.closest('.reading-card').dataset.id);
        if (!b) break;
        b.status = 'finished';
        b.page = Number(b.pages) || b.page || 0;
        b.finishedOn = todayISO();
        save(); render(); toast('One more on the shelf');
        break;
      }
      case 'theme': {
        state.theme = el.dataset.themeSet;
        save(); applyTheme(); render();
        break;
      }
      case 'install': install(); break;
      case 'export': exportData(); break;
      case 'import': {
        const input = $('#importFile');
        if (input) input.click();
        break;
      }
      case 'reset': resetSheet(); break;
      default: break;
    }
  });

  document.addEventListener('input', (e) => {
    const slider = e.target.closest('[data-act="pageSlider"]');
    if (!slider) return;
    const card = slider.closest('.reading-card');
    const b = state.books.find((x) => x.id === card.dataset.id);
    if (!b) return;
    const pages = Number(b.pages) || 0;
    const page = clamp(Number(slider.value) || 0, 0, pages || 9999);
    const pct = pages ? Math.round((page / pages) * 100) : 0;
    b.page = page;
    slider.style.setProperty('--fill', pct + '%');
    const num = card.querySelector('[data-page-num]');
    const pctEl = card.querySelector('[data-page-pct]');
    if (num) num.textContent = page;
    if (pctEl) pctEl.textContent = pct;
  });

  document.addEventListener('change', (e) => {
    const slider = e.target.closest('[data-act="pageSlider"]');
    if (slider) {
      save();
      const b = state.books.find((x) => x.id === slider.closest('.reading-card').dataset.id);
      if (b && b.pages && Number(slider.value) >= Number(b.pages)) toast('Last page. Mark it finished?');
      return;
    }
    if (e.target.id === 'importFile') {
      const file = e.target.files && e.target.files[0];
      importData(file);
      e.target.value = '';
    }
  });

  window.addEventListener('hashchange', () => {
    const h = location.hash.slice(1);
    if (h && h !== route && ['today', 'calendar', 'goals', 'money', 'books', 'settings'].includes(h)) {
      route = h;
      render();
    }
  });

  /* ---------------- boot ---------------- */

  const installBtn = $('#installBtn');
  if (installBtn) installBtn.addEventListener('click', install);

  applyTheme();
  const startRoute = location.hash.slice(1);
  if (['today', 'calendar', 'goals', 'money', 'books', 'settings'].includes(startRoute)) route = startRoute;
  render();

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }
})();
