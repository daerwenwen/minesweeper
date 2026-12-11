/* 扫雷 · Minesweeper
 * 纯前端实现：首击必安全、空白区域连锁展开、右键/长按插旗、点数字快速展开、最佳成绩本地保存。
 */
(() => {
  'use strict';

  const LEVELS = {
    beginner:     { rows: 9,  cols: 9,  mines: 10 },
    intermediate: { rows: 16, cols: 16, mines: 40 },
    expert:       { rows: 16, cols: 30, mines: 99 }
  };
  const LEVEL_NAMES = { beginner: '初级', intermediate: '中级', expert: '高级' };
  const BEST_KEY = 'minesweeper.best.v1';
  const LONG_PRESS_MS = 380;
  const MAX_CELL = 40;
  const MIN_CELL = 10;

  const $ = (id) => document.getElementById(id);
  const appEl = document.querySelector('.app');
  const boardEl = $('board');
  const mineCountEl = $('mineCount');
  const timerEl = $('timer');
  const resetEl = $('reset');
  const levelsEl = $('levels');
  const bestEl = $('best');
  const flagModeEl = $('flagMode');
  const toastEl = $('toast');
  const customPanel = $('customPanel');
  const customBtn = $('customBtn');
  const inCols = $('inCols');
  const inRows = $('inRows');
  const inMines = $('inMines');

  let levelKey = 'beginner';
  let rows = 9;
  let cols = 9;
  let mineTotal = 10;

  let cells = [];
  let started = false;
  let over = false;
  let won = false;
  let flags = 0;
  let opened = 0;
  let elapsed = 0;
  let tickId = null;

  let flagMode = false;
  let suppressClick = false;
  let longPressId = null;
  let resizeTimer = null;
  let toastTimer = null;

  /* ---------------- 基础工具 ---------------- */

  const idx = (r, c) => r * cols + c;

  function neighbors(i) {
    const r = Math.floor(i / cols);
    const c = i % cols;
    const out = [];
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        const nr = r + dr;
        const nc = c + dc;
        if (nr < 0 || nc < 0 || nr >= rows || nc >= cols) continue;
        out.push(nr * cols + nc);
      }
    }
    return out;
  }

  function pad3(n) {
    const capped = Math.min(999, Math.abs(n));
    const s = String(capped).padStart(3, '0');
    return n < 0 ? '-' + s.slice(-2) : s;
  }

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2600);
  }

  function hideToast() {
    clearTimeout(toastTimer);
    toastEl.classList.remove('show');
  }

  /* ---------------- 成绩 ---------------- */

  function loadBest() {
    try {
      const raw = JSON.parse(localStorage.getItem(BEST_KEY) || '{}');
      return raw && typeof raw === 'object' ? raw : {};
    } catch (e) {
      return {};
    }
  }

  function saveBest(key, seconds) {
    const best = loadBest();
    const prev = best[key];
    if (prev === undefined || seconds < prev) {
      best[key] = seconds;
      try {
        localStorage.setItem(BEST_KEY, JSON.stringify(best));
      } catch (e) { /* 隐私模式下忽略 */ }
      return true;
    }
    return false;
  }

  function renderBest() {
    const best = loadBest();
    bestEl.innerHTML = ['beginner', 'intermediate', 'expert']
      .map((k) => {
        const v = best[k];
        const has = typeof v === 'number' && isFinite(v);
        return `<span><i>${LEVEL_NAMES[k]}</i>${has ? `<b>${v}</b>″` : '—'}</span>`;
      })
      .join('');
  }

  /* ---------------- 计时 ---------------- */

  function setTimerText(sec) {
    timerEl.textContent = pad3(sec);
  }

  function startTimer() {
    stopTimer();
    tickId = setInterval(() => {
      elapsed = Math.min(999, elapsed + 1);
      setTimerText(elapsed);
    }, 1000);
  }

  function stopTimer() {
    if (tickId) {
      clearInterval(tickId);
      tickId = null;
    }
  }

  /* ---------------- 计价板 ---------------- */

  function setFace(face) {
    resetEl.textContent = face;
  }

  function updateHud() {
    mineCountEl.textContent = pad3(mineTotal - flags);
  }

  /* ---------------- 尺寸 ---------------- */

  function layout() {
    const narrow = window.innerWidth < 600;
    const bodyPad = narrow ? 10 : 30;
    const chrome = 28; // 面板内边距 + 边框
    const maxBoardW = window.innerWidth - bodyPad * 2 - chrome;
    const maxBoardH = Math.max(190, window.innerHeight - (narrow ? 330 : 310));

    let size = Math.min(maxBoardW / cols, maxBoardH / rows, MAX_CELL);
    if (!isFinite(size) || size <= 0) size = MAX_CELL;
    size = Math.max(MIN_CELL, Math.floor(size));

    boardEl.style.setProperty('--cell', size + 'px');

    const boardW = size * cols + chrome;
    const appW = narrow ? boardW : Math.max(420, boardW);
    appEl.style.width = Math.min(window.innerWidth - bodyPad * 2, appW) + 'px';
  }

  /* ---------------- 新局 ---------------- */

  function newGame() {
    stopTimer();
    started = false;
    over = false;
    won = false;
    flags = 0;
    opened = 0;
    elapsed = 0;
    suppressClick = false;
    clearTimeout(longPressId);

    cells = new Array(rows * cols);
    for (let i = 0; i < cells.length; i++) {
      cells[i] = { mine: false, adj: 0, open: false, flag: false, el: null };
    }

    boardEl.classList.remove('shake', 'win');
    boardEl.innerHTML = '';
    boardEl.style.gridTemplateColumns = `repeat(${cols}, var(--cell))`;

    const frag = document.createDocumentFragment();
    for (let i = 0; i < cells.length; i++) {
      const el = document.createElement('div');
      el.className = 'cell';
      el.setAttribute('role', 'gridcell');
      el.dataset.i = String(i);
      cells[i].el = el;
      bindCell(el, i);
      frag.appendChild(el);
    }
    boardEl.appendChild(frag);

    layout();
    setFace('🙂');
    setTimerText(0);
    updateHud();
    hideToast();
  }

  /* ---------------- 布雷 ---------------- */

  function placeMines(safeIndex) {
    const safe = new Set([safeIndex]);
    if (rows * cols - mineTotal >= 9) {
      for (const n of neighbors(safeIndex)) safe.add(n);
    }

    let pool = [];
    for (let i = 0; i < cells.length; i++) {
      if (!safe.has(i)) pool.push(i);
    }
    if (pool.length < mineTotal) {
      pool = [];
      for (let i = 0; i < cells.length; i++) {
        if (i !== safeIndex) pool.push(i);
      }
    }

    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = pool[i];
      pool[i] = pool[j];
      pool[j] = t;
    }
    for (let k = 0; k < mineTotal; k++) cells[pool[k]].mine = true;

    for (let i = 0; i < cells.length; i++) {
      if (cells[i].mine) continue;
      let count = 0;
      for (const n of neighbors(i)) {
        if (cells[n].mine) count++;
      }
      cells[i].adj = count;
    }
  }

  /* ---------------- 渲染 ---------------- */

  function paintOpen(i, delay) {
    const cell = cells[i];
    const el = cell.el;
    el.className = 'cell open';
    el.textContent = cell.adj ? String(cell.adj) : '';
    if (cell.adj) {
      el.dataset.n = String(cell.adj);
    } else {
      delete el.dataset.n;
    }
    el.style.animationDelay = (delay || 0) + 'ms';
  }

  function paintCovered(i) {
    const cell = cells[i];
    const el = cell.el;
    el.className = cell.flag ? 'cell flag' : 'cell';
    el.textContent = '';
    el.style.animationDelay = '';
  }

  /* ---------------- 展开 ---------------- */

  function flood(start) {
    const dist = new Map([[start, 0]]);
    const stack = [start];
    const painted = [];

    while (stack.length) {
      const i = stack.pop();
      const cell = cells[i];
      if (cell.open || cell.flag) continue;

      cell.open = true;
      opened++;
      painted.push([i, dist.get(i) || 0]);

      if (cell.adj === 0) {
        for (const n of neighbors(i)) {
          const nc = cells[n];
          if (nc.open || nc.flag || dist.has(n)) continue;
          dist.set(n, (dist.get(i) || 0) + 1);
          stack.push(n);
        }
      }
    }

    for (const [i, d] of painted) {
      paintOpen(i, Math.min(d * 14, 260));
    }
  }

  function start(index) {
    placeMines(index);
    started = true;
    startTimer();
  }

  /* ---------------- 输赢 ---------------- */

  function boom(hitIndex) {
    over = true;
    stopTimer();
    setFace('😵');

    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      if (cell.mine && !cell.flag) {
        cell.open = true;
        cell.el.className = 'cell open mine';
        cell.el.textContent = '💣';
        cell.el.style.animationDelay = '';
      } else if (!cell.mine && cell.flag) {
        cell.el.className = 'cell open wrong';
        cell.el.textContent = '❌';
        cell.el.style.animationDelay = '';
      }
    }

    if (hitIndex != null) {
      const hit = cells[hitIndex].el;
      hit.className = 'cell open boom';
      hit.textContent = '💣';
    }

    boardEl.classList.add('shake');
    setTimeout(() => boardEl.classList.remove('shake'), 420);
    showToast('💥 踩到雷了，再来一局');
  }

  function checkWin() {
    if (over) return;
    if (opened !== rows * cols - mineTotal) return;

    over = true;
    won = true;
    stopTimer();
    setFace('😎');

    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      if (cell.mine && !cell.flag) {
        cell.flag = true;
        flags++;
        paintCovered(i);
      }
    }
    updateHud();

    let record = false;
    if (LEVELS[levelKey]) record = saveBest(levelKey, elapsed);
    renderBest();

    boardEl.classList.add('win');
    showToast(`🎉 通关！用时 ${elapsed} 秒${record ? ' · 新纪录' : ''}`);
  }

  /* ---------------- 操作 ---------------- */

  function toggleFlag(i) {
    if (over) return;
    const cell = cells[i];
    if (cell.open) return;
    cell.flag = !cell.flag;
    flags += cell.flag ? 1 : -1;
    paintCovered(i);
    updateHud();
  }

  function chord(i) {
    const cell = cells[i];
    if (!cell.open || !cell.adj) return;

    const nb = neighbors(i);
    let flagged = 0;
    for (const n of nb) if (cells[n].flag) flagged++;
    if (flagged !== cell.adj) return;

    for (const n of nb) {
      const nc = cells[n];
      if (!nc.flag && !nc.open && nc.mine) {
        boom(n);
        return;
      }
    }
    for (const n of nb) {
      const nc = cells[n];
      if (!nc.flag && !nc.open) flood(n);
    }
    checkWin();
  }

  function leftAction(i) {
    if (over) return;
    const cell = cells[i];

    if (cell.open) {
      chord(i);
      return;
    }
    if (flagMode) {
      toggleFlag(i);
      return;
    }
    if (cell.flag) return;

    if (!started) start(i);
    if (cells[i].mine) {
      boom(i);
      return;
    }
    flood(i);
    checkWin();
  }

  function bindCell(el, i) {
    el.addEventListener('pointerdown', (e) => {
      if (over) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      if (e.pointerType !== 'mouse') {
        clearTimeout(longPressId);
        longPressId = setTimeout(() => {
          longPressId = null;
          suppressClick = true;
          toggleFlag(i);
          if (navigator.vibrate) navigator.vibrate(10);
        }, LONG_PRESS_MS);
      } else if (!cells[i].open) {
        setFace('😮');
        el.classList.add('press');
      }
    });

    const release = () => {
      clearTimeout(longPressId);
      longPressId = null;
      el.classList.remove('press');
      if (!over && !won) setFace('🙂');
    };
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
    el.addEventListener('pointerleave', () => {
      clearTimeout(longPressId);
      longPressId = null;
      el.classList.remove('press');
    });

    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      toggleFlag(i);
    });

    el.addEventListener('click', () => {
      if (suppressClick) {
        suppressClick = false;
        return;
      }
      leftAction(i);
    });
  }

  /* ---------------- 界面事件 ---------------- */

  levelsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('.lv');
    if (!btn) return;
    const key = btn.dataset.level;

    if (key === 'custom') {
      customPanel.hidden = false;
      inCols.focus();
      return;
    }
    if (!LEVELS[key]) return;

    levelKey = key;
    rows = LEVELS[key].rows;
    cols = LEVELS[key].cols;
    mineTotal = LEVELS[key].mines;

    [...levelsEl.querySelectorAll('.lv')].forEach((b) => {
      b.classList.toggle('is-active', b === btn);
    });
    customPanel.hidden = true;
    newGame();
  });

  $('customGo').addEventListener('click', () => {
    const c = Math.max(5, Math.min(30, parseInt(inCols.value, 10) || 12));
    const r = Math.max(5, Math.min(24, parseInt(inRows.value, 10) || 12));
    const maxMines = Math.max(1, r * c - 9);
    const m = Math.max(1, Math.min(maxMines, parseInt(inMines.value, 10) || 20));

    inCols.value = c;
    inRows.value = r;
    inMines.value = m;

    levelKey = 'custom';
    rows = r;
    cols = c;
    mineTotal = m;

    [...levelsEl.querySelectorAll('.lv')].forEach((b) => {
      b.classList.toggle('is-active', b === customBtn);
    });
    customPanel.hidden = true;
    newGame();
  });

  resetEl.addEventListener('click', () => newGame());

  flagModeEl.addEventListener('click', () => {
    flagMode = !flagMode;
    flagModeEl.setAttribute('aria-pressed', String(flagMode));
    showToast(flagMode ? '标记模式：点格子即插旗' : '标记模式已关闭');
  });

  document.addEventListener('contextmenu', (e) => {
    if (e.target.closest('.board')) e.preventDefault();
  });

  document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea') return;

    if (e.key === 'r' || e.key === 'R') {
      newGame();
    } else if (e.key === 'f' || e.key === 'F') {
      flagModeEl.click();
    }
  });

  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(layout, 120);
  });

  /* ---------------- 启动 ---------------- */

  renderBest();
  newGame();

})();
