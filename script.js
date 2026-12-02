(() => {
  'use strict';

  const GRID_SIZE = 4;
  const MAX_LEADERBOARD_ENTRIES = 10;
  const MOVE_ANIMATION_MS = 155;
  const SWIPE_THRESHOLD = 30;

  const STORAGE_KEYS = {
    STATE: 'game2048_state_v1',
    LEADERBOARD: 'game2048_leaderboard_v1',
    BEST_SCORE: 'game2048_best_v1',
    THEME: 'game2048_theme_v1',
  };

  // DOM Elements
  const gridBackgroundEl = document.getElementById('grid-background');
  const tileLayerEl = document.getElementById('tile-layer');
  const gameBoardEl = document.getElementById('game-board');
  const currentScoreEl = document.getElementById('current-score');
  const bestScoreEl = document.getElementById('best-score');
  const scoreDeltaEl = document.getElementById('score-delta');

  const undoBtn = document.getElementById('undo-btn');
  const restartBtn = document.getElementById('restart-btn');
  const leaderboardBtn = document.getElementById('leaderboard-btn');
  const themeBtn = document.getElementById('theme-btn');

  const gameOverOverlayEl = document.getElementById('game-over-overlay');
  const gameOverMessageEl = document.getElementById('game-over-message');
  const saveScoreForm = document.getElementById('save-score-form');
  const playerNameInput = document.getElementById('player-name-input');
  const nameErrorEl = document.getElementById('name-error');
  const overlayRestartBtn = document.getElementById('overlay-restart-btn');

  const mobileControlsEl = document.getElementById('mobile-controls');

  const leaderboardModalEl = document.getElementById('leaderboard-modal');
  const leaderboardBodyEl = document.getElementById('leaderboard-body');
  const leaderboardEmptyEl = document.getElementById('leaderboard-empty');
  const leaderboardTableWrapEl = document.getElementById('leaderboard-table-wrap');
  const closeLeaderboardBtn = document.getElementById('close-leaderboard-btn');
  const closeLeaderboardFooterBtn = document.getElementById('close-leaderboard-footer-btn');

  // Game State
  let grid = createEmptyGrid();
  let score = 0;
  let bestScore = 0;
  let previousState = null; // Состояние для отмены на 1 шаг назад
  let isGameOver = false;
  let isScoreSaved = false;
  let isLeaderboardOpen = false;
  let nextTileId = 1;

  // DOM tracking for smooth animations
  const tileElements = new Map();
  let cleanupTimerId = null;
  let scoreDeltaTimerId = null;

  // Touch state
  let touchStartX = 0;
  let touchStartY = 0;
  let isTouchTracking = false;

  // Helpers
  function createEmptyGrid() {
    return Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill(null));
  }

  function cloneGridValues(sourceGrid) {
    return sourceGrid.map((row) => row.map((tile) => (tile ? tile.value : 0)));
  }

  function hydrateGridFromValues(valuesMatrix) {
    const newGrid = createEmptyGrid();
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        const val = valuesMatrix[r] && Number(valuesMatrix[r][c]);
        if (val > 0) {
          newGrid[r][c] = {
            id: nextTileId++,
            value: val,
            row: r,
            col: c,
          };
        }
      }
    }
    return newGrid;
  }

  function getEmptyCells() {
    const cells = [];
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        if (!grid[r][c]) {
          cells.push({ row: r, col: c });
        }
      }
    }
    return cells;
  }

  function getTileClass(value) {
    if (value <= 8192) {
      return `tile-value-${value}`;
    }
    return 'tile-value-super';
  }

  // Dynamic 4x4 Grid Generation
  function buildGridBackground() {
    gridBackgroundEl.innerHTML = '';
    const fragment = document.createDocumentFragment();
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        const cell = document.createElement('div');
        cell.className = 'grid-cell';
        cell.dataset.row = String(r);
        cell.dataset.col = String(c);
        fragment.appendChild(cell);
      }
    }
    gridBackgroundEl.appendChild(fragment);
  }

  // Tile DOM Rendering & Animations
  function flushPendingCleanup() {
    if (cleanupTimerId !== null) {
      clearTimeout(cleanupTimerId);
      cleanupTimerId = null;
    }
    const staleTiles = tileLayerEl.querySelectorAll('.tile-merging');
    staleTiles.forEach((el) => el.remove());
  }

  function createTileElement(tile, animationClass = '') {
    const wrapper = document.createElement('div');
    wrapper.className = 'tile';
    wrapper.style.setProperty('--row', String(tile.row));
    wrapper.style.setProperty('--col', String(tile.col));

    const inner = document.createElement('div');
    inner.className = `tile-inner ${getTileClass(tile.value)}${animationClass ? ' ' + animationClass : ''}`;
    inner.textContent = String(tile.value);

    wrapper.appendChild(inner);
    tileLayerEl.appendChild(wrapper);
    tileElements.set(tile.id, wrapper);
    return wrapper;
  }

  function renderAllTilesFromScratch(spawnIds = new Set()) {
    flushPendingCleanup();
    tileLayerEl.innerHTML = '';
    tileElements.clear();

    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        const tile = grid[r][c];
        if (tile) {
          createTileElement(tile, spawnIds.has(tile.id) ? 'tile-new' : '');
        }
      }
    }
  }

  function animateMoveRender(consumedTiles, mergedIds, spawnedTiles) {
    const activeIds = new Set();

    // Move surviving tiles to their new coordinates
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        const tile = grid[r][c];
        if (!tile) continue;
        activeIds.add(tile.id);

        const existingEl = tileElements.get(tile.id);
        if (existingEl) {
          existingEl.style.setProperty('--row', String(tile.row));
          existingEl.style.setProperty('--col', String(tile.col));
        } else {
          const animClass = mergedIds.has(tile.id)
            ? 'tile-merged'
            : spawnedTiles.some((t) => t.id === tile.id)
              ? 'tile-new'
              : '';
          createTileElement(tile, animClass);
        }
      }
    }

    // Slide consumed tiles into their merge destination, then remove them
    const toRemoveAfterAnimation = [];
    for (const item of consumedTiles) {
      const el = tileElements.get(item.tile.id);
      if (el) {
        el.classList.add('tile-merging');
        el.style.setProperty('--row', String(item.targetRow));
        el.style.setProperty('--col', String(item.targetCol));
        tileElements.delete(item.tile.id);
        toRemoveAfterAnimation.push(el);
      }
    }

    // Remove any orphaned elements not in activeIds
    for (const [id, el] of tileElements.entries()) {
      if (!activeIds.has(id)) {
        el.remove();
        tileElements.delete(id);
      }
    }

    if (toRemoveAfterAnimation.length > 0) {
      cleanupTimerId = setTimeout(() => {
        toRemoveAfterAnimation.forEach((el) => el.remove());
        cleanupTimerId = null;
      }, MOVE_ANIMATION_MS);
    }
  }

  // Spawning Logic
  function spawnTiles(count) {
    const spawned = [];
    for (let i = 0; i < count; i++) {
      const emptyCells = getEmptyCells();
      if (emptyCells.length === 0) break;

      const randomIndex = Math.floor(Math.random() * emptyCells.length);
      const { row, col } = emptyCells[randomIndex];
      const value = Math.random() < 0.85 ? 2 : 4;

      const tile = {
        id: nextTileId++,
        value,
        row,
        col,
      };
      grid[row][col] = tile;
      spawned.push(tile);
    }
    return spawned;
  }

  function getRandomInitialTileCount() {
    // 1-3 случайных тайла в начале игры
    const roll = Math.random();
    if (roll < 0.15) return 1;
    if (roll < 0.7) return 2;
    return 3;
  }

  function getRandomMoveSpawnCount() {
    // 1-2 новых тайла после каждого хода
    return Math.random() < 0.65 ? 1 : 2;
  }

  // Movement & Cascade Merging Logic (по ТЗ)
  function getLineCoords(direction, lineIndex) {
    const coords = [];
    for (let i = 0; i < GRID_SIZE; i++) {
      if (direction === 'left') {
        coords.push({ row: lineIndex, col: i });
      } else if (direction === 'right') {
        coords.push({ row: lineIndex, col: GRID_SIZE - 1 - i });
      } else if (direction === 'up') {
        coords.push({ row: i, col: lineIndex });
      } else if (direction === 'down') {
        coords.push({ row: GRID_SIZE - 1 - i, col: lineIndex });
      }
    }
    return coords;
  }

  function processLineCascade(lineTiles) {
    // Каскадное слияние одинаковых плиток в линии:
    // [4, 4, 4, 4] -> [16, 0, 0, 0] (+8, +8, +16 = +32)
    // [16, 16, 2, 2] -> [32, 4, 0, 0] (+32, +4 = +36)
    // [2, 2, 2, 2] -> [8, 0, 0, 0] (+4, +4, +8 = +16)
    let items = lineTiles.map((tile) => ({
      value: tile.value,
      sources: [tile],
      merged: false,
    }));

    let scoreGained = 0;
    let mergedInPass = true;

    while (mergedInPass) {
      mergedInPass = false;
      const nextItems = [];
      let i = 0;

      while (i < items.length) {
        if (i + 1 < items.length && items[i].value === items[i + 1].value) {
          const combinedValue = items[i].value * 2;
          scoreGained += combinedValue;
          nextItems.push({
            value: combinedValue,
            sources: [...items[i].sources, ...items[i + 1].sources],
            merged: true,
          });
          mergedInPass = true;
          i += 2;
        } else {
          nextItems.push(items[i]);
          i += 1;
        }
      }

      items = nextItems;
    }

    return { items, scoreGained };
  }

  function checkHasAvailableMoves() {
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        const current = grid[r][c];
        if (!current) return true;

        if (c + 1 < GRID_SIZE && grid[r][c + 1] && grid[r][c + 1].value === current.value) {
          return true;
        }
        if (r + 1 < GRID_SIZE && grid[r + 1][c] && grid[r + 1][c].value === current.value) {
          return true;
        }
      }
    }
    return false;
  }

  function move(direction) {
    if (isGameOver || isLeaderboardOpen) return;

    flushPendingCleanup();

    const snapshotBeforeMove = {
      values: cloneGridValues(grid),
      score,
    };

    const nextGrid = createEmptyGrid();
    const consumedTiles = [];
    const mergedIds = new Set();
    let totalScoreGained = 0;
    let boardChanged = false;

    for (let lineIdx = 0; lineIdx < GRID_SIZE; lineIdx++) {
      const coords = getLineCoords(direction, lineIdx);
      const lineTiles = [];

      for (const { row, col } of coords) {
        if (grid[row][col]) {
          lineTiles.push(grid[row][col]);
        }
      }

      const { items, scoreGained } = processLineCascade(lineTiles);
      totalScoreGained += scoreGained;

      items.forEach((item, targetIndex) => {
        const { row: targetRow, col: targetCol } = coords[targetIndex];

        if (item.merged) {
          boardChanged = true;
          const mergedTile = {
            id: nextTileId++,
            value: item.value,
            row: targetRow,
            col: targetCol,
          };
          nextGrid[targetRow][targetCol] = mergedTile;
          mergedIds.add(mergedTile.id);

          item.sources.forEach((srcTile) => {
            consumedTiles.push({
              tile: srcTile,
              targetRow,
              targetCol,
            });
          });
        } else {
          const singleTile = item.sources[0];
          if (singleTile.row !== targetRow || singleTile.col !== targetCol) {
            boardChanged = true;
          }
          singleTile.row = targetRow;
          singleTile.col = targetCol;
          nextGrid[targetRow][targetCol] = singleTile;
        }
      });
    }

    if (!boardChanged) return;

    // Commit state
    previousState = snapshotBeforeMove;
    grid = nextGrid;
    score += totalScoreGained;

    if (score > bestScore) {
      bestScore = score;
      saveBestScore();
    }

    // Spawn 1-2 new tiles in random free cells
    const spawnedTiles = spawnTiles(getRandomMoveSpawnCount());

    // Render with smooth slide + merge + spawn animations
    animateMoveRender(consumedTiles, mergedIds, spawnedTiles);

    if (totalScoreGained > 0) {
      showScoreDelta(totalScoreGained);
    }

    // Check game over after new tiles spawn
    if (!checkHasAvailableMoves()) {
      isGameOver = true;
      isScoreSaved = false;
    }

    updateUI();
    saveGameState();
  }

  // Undo (1 step back; disabled on game over)
  function undoMove() {
    if (!previousState || isGameOver || isLeaderboardOpen) return;

    grid = hydrateGridFromValues(previousState.values);
    score = previousState.score;
    previousState = null;

    renderAllTilesFromScratch();
    updateUI();
    saveGameState();
  }

  // Restart without page reload
  function startNewGame() {
    flushPendingCleanup();

    grid = createEmptyGrid();
    score = 0;
    previousState = null;
    isGameOver = false;
    isScoreSaved = false;

    const spawned = spawnTiles(getRandomInitialTileCount());
    const spawnIds = new Set(spawned.map((t) => t.id));

    playerNameInput.value = '';
    nameErrorEl.classList.add('hidden');

    renderAllTilesFromScratch(spawnIds);
    updateUI();
    saveGameState();
  }

  // UI Updates
  function showScoreDelta(amount) {
    scoreDeltaEl.textContent = `+${amount}`;
    scoreDeltaEl.classList.remove('animate');
    void scoreDeltaEl.offsetWidth; // Reflow to restart animation
    scoreDeltaEl.classList.add('animate');

    if (scoreDeltaTimerId !== null) {
      clearTimeout(scoreDeltaTimerId);
    }
    scoreDeltaTimerId = setTimeout(() => {
      scoreDeltaEl.classList.remove('animate');
      scoreDeltaTimerId = null;
    }, 680);
  }

  function updateMobileControlsVisibility() {
    // Виртуальные кнопки скрыты во время просмотра рекордов и экрана окончания игры
    const shouldHide = isGameOver || isLeaderboardOpen;
    mobileControlsEl.classList.toggle('hidden', shouldHide);
  }

  function updateGameOverUI() {
    if (!isGameOver) {
      gameOverOverlayEl.classList.add('hidden');
      return;
    }

    gameOverOverlayEl.classList.remove('hidden');

    if (isScoreSaved) {
      saveScoreForm.classList.add('hidden');
      gameOverMessageEl.textContent = 'Ваш рекорд сохранен';
      gameOverMessageEl.classList.add('saved');
    } else {
      saveScoreForm.classList.remove('hidden');
      gameOverMessageEl.classList.remove('saved');
      gameOverMessageEl.textContent = '';

      const prefix = document.createTextNode('Нет доступных ходов. Ваш счёт: ');
      const strong = document.createElement('strong');
      strong.textContent = String(score);
      gameOverMessageEl.appendChild(prefix);
      gameOverMessageEl.appendChild(strong);
    }
  }

  function updateUI() {
    currentScoreEl.textContent = String(score);
    bestScoreEl.textContent = String(bestScore);

    // В случае завершения игры отменить ход нельзя
    undoBtn.disabled = !previousState || isGameOver;

    updateGameOverUI();
    updateMobileControlsVisibility();
  }

  // Persistence (localStorage)
  function saveBestScore() {
    try {
      localStorage.setItem(STORAGE_KEYS.BEST_SCORE, String(bestScore));
    } catch (_) {
      // Ignore storage quota errors
    }
  }

  function loadBestScore() {
    try {
      const stored = Number(localStorage.getItem(STORAGE_KEYS.BEST_SCORE));
      return Number.isFinite(stored) && stored > 0 ? stored : 0;
    } catch (_) {
      return 0;
    }
  }

  function saveGameState() {
    const payload = {
      values: cloneGridValues(grid),
      score,
      previousState,
      isGameOver,
      isScoreSaved,
    };
    try {
      localStorage.setItem(STORAGE_KEYS.STATE, JSON.stringify(payload));
    } catch (_) {
      // Ignore storage errors
    }
  }

  function loadGameState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.STATE);
      if (!raw) return false;

      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.values) || parsed.values.length !== GRID_SIZE) {
        return false;
      }

      const loadedGrid = hydrateGridFromValues(parsed.values);
      let hasAnyTile = false;
      for (let r = 0; r < GRID_SIZE; r++) {
        for (let c = 0; c < GRID_SIZE; c++) {
          if (loadedGrid[r][c]) hasAnyTile = true;
        }
      }
      if (!hasAnyTile) return false;

      grid = loadedGrid;
      score = Number.isFinite(Number(parsed.score)) ? Number(parsed.score) : 0;
      previousState =
        parsed.previousState &&
        Array.isArray(parsed.previousState.values) &&
        parsed.previousState.values.length === GRID_SIZE
          ? {
              values: parsed.previousState.values,
              score: Number(parsed.previousState.score) || 0,
            }
          : null;
      isGameOver = Boolean(parsed.isGameOver) || !checkHasAvailableMoves();
      isScoreSaved = Boolean(parsed.isScoreSaved);

      if (score > bestScore) {
        bestScore = score;
        saveBestScore();
      }

      return true;
    } catch (_) {
      return false;
    }
  }

  // Leaderboard
  function loadLeaderboard() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.LEADERBOARD);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function saveLeaderboard(entries) {
    try {
      localStorage.setItem(STORAGE_KEYS.LEADERBOARD, JSON.stringify(entries));
    } catch (_) {
      // Ignore storage errors
    }
  }

  function addLeaderboardEntry(name, points) {
    const entries = loadLeaderboard();
    entries.push({
      name,
      score: points,
      date: new Date().toISOString(),
    });

    entries.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return new Date(b.date).getTime() - new Date(a.date).getTime();
    });

    const topTen = entries.slice(0, MAX_LEADERBOARD_ENTRIES);
    saveLeaderboard(topTen);
    return topTen;
  }

  function formatRecordDate(isoString) {
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return '—';
    return date.toLocaleString('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function renderLeaderboard() {
    const entries = loadLeaderboard();
    leaderboardBodyEl.innerHTML = '';

    if (entries.length === 0) {
      leaderboardEmptyEl.classList.remove('hidden');
      leaderboardTableWrapEl.classList.add('hidden');
      return;
    }

    leaderboardEmptyEl.classList.add('hidden');
    leaderboardTableWrapEl.classList.remove('hidden');

    const fragment = document.createDocumentFragment();
    entries.forEach((entry, index) => {
      const tr = document.createElement('tr');

      const rankTd = document.createElement('td');
      if (index < 3) {
        const badge = document.createElement('span');
        badge.className = `rank-badge rank-${index + 1}`;
        badge.textContent = String(index + 1);
        rankTd.appendChild(badge);
      } else {
        rankTd.textContent = String(index + 1);
      }

      const nameTd = document.createElement('td');
      nameTd.textContent = entry.name;

      const scoreTd = document.createElement('td');
      scoreTd.textContent = String(entry.score);

      const dateTd = document.createElement('td');
      dateTd.textContent = formatRecordDate(entry.date);

      tr.appendChild(rankTd);
      tr.appendChild(nameTd);
      tr.appendChild(scoreTd);
      tr.appendChild(dateTd);
      fragment.appendChild(tr);
    });

    leaderboardBodyEl.appendChild(fragment);
  }

  function openLeaderboard() {
    isLeaderboardOpen = true;
    renderLeaderboard();
    leaderboardModalEl.classList.remove('hidden');
    updateMobileControlsVisibility();
    closeLeaderboardBtn.focus();
  }

  function closeLeaderboard() {
    isLeaderboardOpen = false;
    leaderboardModalEl.classList.add('hidden');
    updateMobileControlsVisibility();
  }

  // Theme
  function initTheme() {
    let theme = 'light';
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.THEME);
      if (saved === 'dark' || saved === 'light') {
        theme = saved;
      } else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
        theme = 'dark';
      }
    } catch (_) {
      // Fallback to light
    }
    document.documentElement.setAttribute('data-theme', theme);
  }

  function toggleTheme() {
    const current = document.documentElement.getAttribute('data-theme') || 'light';
    const next = current === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try {
      localStorage.setItem(STORAGE_KEYS.THEME, next);
    } catch (_) {
      // Ignore storage errors
    }
  }

  // Event Listeners
  function handleKeyDown(event) {
    if (event.key === 'Escape' && isLeaderboardOpen) {
      closeLeaderboard();
      return;
    }

    // Не перехватывать клавиатуру при вводе имени
    const activeTag = document.activeElement && document.activeElement.tagName;
    if (activeTag === 'INPUT' || activeTag === 'TEXTAREA') {
      return;
    }

    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      undoMove();
      return;
    }

    const keyDirectionMap = {
      ArrowUp: 'up',
      ArrowDown: 'down',
      ArrowLeft: 'left',
      ArrowRight: 'right',
      w: 'up',
      W: 'up',
      ц: 'up',
      Ц: 'up',
      s: 'down',
      S: 'down',
      ы: 'down',
      Ы: 'down',
      a: 'left',
      A: 'left',
      ф: 'left',
      Ф: 'left',
      d: 'right',
      D: 'right',
      в: 'right',
      В: 'right',
    };

    const direction = keyDirectionMap[event.key];
    if (direction) {
      event.preventDefault();
      move(direction);
    }
  }

  function handleTouchStart(event) {
    if (isGameOver || isLeaderboardOpen || event.touches.length !== 1) return;
    const touch = event.touches[0];
    touchStartX = touch.clientX;
    touchStartY = touch.clientY;
    isTouchTracking = true;
  }

  function handleTouchEnd(event) {
    if (!isTouchTracking || event.changedTouches.length === 0) return;
    isTouchTracking = false;

    const touch = event.changedTouches[0];
    const dx = touch.clientX - touchStartX;
    const dy = touch.clientY - touchStartY;

    if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_THRESHOLD) return;

    if (Math.abs(dx) > Math.abs(dy)) {
      move(dx > 0 ? 'right' : 'left');
    } else {
      move(dy > 0 ? 'down' : 'up');
    }
  }

  function handleSaveScoreSubmit(event) {
    event.preventDefault();
    if (!isGameOver || isScoreSaved) return;

    const playerName = playerNameInput.value.trim();
    if (!playerName) {
      nameErrorEl.classList.remove('hidden');
      playerNameInput.focus();
      return;
    }

    nameErrorEl.classList.add('hidden');
    addLeaderboardEntry(playerName, score);
    isScoreSaved = true;

    updateUI();
    saveGameState();
  }

  function bindEvents() {
    document.addEventListener('keydown', handleKeyDown);

    undoBtn.addEventListener('click', undoMove);
    restartBtn.addEventListener('click', startNewGame);
    overlayRestartBtn.addEventListener('click', startNewGame);
    leaderboardBtn.addEventListener('click', openLeaderboard);
    themeBtn.addEventListener('click', toggleTheme);

    closeLeaderboardBtn.addEventListener('click', closeLeaderboard);
    closeLeaderboardFooterBtn.addEventListener('click', closeLeaderboard);
    leaderboardModalEl.addEventListener('click', (event) => {
      if (event.target === leaderboardModalEl) {
        closeLeaderboard();
      }
    });

    saveScoreForm.addEventListener('submit', handleSaveScoreSubmit);
    playerNameInput.addEventListener('input', () => {
      if (playerNameInput.value.trim()) {
        nameErrorEl.classList.add('hidden');
      }
    });

    // Мобильные кнопки управления
    mobileControlsEl.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-dir]');
      if (!btn) return;
      move(btn.dataset.dir);
    });

    // Свайпы по игровому полю
    gameBoardEl.addEventListener('touchstart', handleTouchStart, { passive: true });
    gameBoardEl.addEventListener('touchend', handleTouchEnd, { passive: true });
  }

  // Initialization
  function init() {
    initTheme();
    buildGridBackground();
    bestScore = loadBestScore();

    const restored = loadGameState();
    if (restored) {
      renderAllTilesFromScratch();
      updateUI();
    } else {
      startNewGame();
    }

    bindEvents();
  }

  init();
})();
