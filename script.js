(() => {
  'use strict';

  const GRID_SIZE = 4;
  const MAX_LEADERBOARD_ENTRIES = 10;
  const MOVE_ANIMATION_MS = 150;
  const SWIPE_THRESHOLD = 28;
  const PROGRESS_MILESTONES = [2, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048];

  const STORAGE_KEYS = {
    STATE: 'game2048_state_v1',
    LEADERBOARD: 'game2048_leaderboard_v1',
    BEST_SCORE: 'game2048_best_v1',
    THEME: 'game2048_theme_v1',
    SOUND: 'game2048_sound_v1',
  };

  const TILE_FX_COLORS = {
    2: '#f4f1ea',
    4: '#e2dcd0',
    8: '#ff9f5a',
    16: '#ff5a1f',
    32: '#e63946',
    64: '#c11258',
    128: '#eab308',
    256: '#2bb673',
    512: '#0ea5e9',
    1024: '#3b5bfd',
    2048: '#fde047',
    4096: '#7c3aed',
    8192: '#84cc16',
  };

  // DOM Elements
  const chassisEl = document.getElementById('device-chassis');
  const gridBackgroundEl = document.getElementById('grid-background');
  const tileLayerEl = document.getElementById('tile-layer');
  const gameBoardEl = document.getElementById('game-board');
  const fxCanvas = document.getElementById('fx-canvas');
  const fxCtx = fxCanvas ? fxCanvas.getContext('2d') : null;

  const currentScoreEl = document.getElementById('current-score');
  const bestScoreEl = document.getElementById('best-score');
  const maxTileEl = document.getElementById('max-tile');
  const scoreDeltaEl = document.getElementById('score-delta');
  const telemetryEl = document.getElementById('telemetry-text');
  const progressPipsEl = document.getElementById('progress-pips');
  const statusLedEl = document.getElementById('status-led');
  const statusCodeEl = document.getElementById('status-code');
  const cascadeBadgeEl = document.getElementById('cascade-badge');

  const undoBtn = document.getElementById('undo-btn');
  const undoLedEl = document.getElementById('undo-led');
  const restartBtn = document.getElementById('restart-btn');
  const leaderboardBtn = document.getElementById('leaderboard-btn');
  const soundBtn = document.getElementById('sound-btn');
  const soundLedEl = document.getElementById('sound-led');
  const soundOnIcon = soundBtn.querySelector('.icon-sound-on');
  const soundOffIcon = soundBtn.querySelector('.icon-sound-off');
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
  let previousState = null; // 1-step Undo snapshot
  let isGameOver = false;
  let isScoreSaved = false;
  let isLeaderboardOpen = false;
  let isSoundEnabled = true;
  let nextTileId = 1;

  // DOM & Timers
  const tileElements = new Map();
  let cleanupTimerId = null;
  let scoreDeltaTimerId = null;
  let cascadeTimerId = null;
  let nudgeTimerId = null;

  // Touch State
  let touchStartX = 0;
  let touchStartY = 0;
  let isTouchTracking = false;

  // =========================================================
  // PROCEDURAL WEB AUDIO ENGINE (Mechanical Thock + Synth)
  // =========================================================
  let audioCtx = null;

  function ensureAudioContext() {
    if (!isSoundEnabled) return null;
    try {
      if (!audioCtx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        audioCtx = new AudioCtx();
      }
      if (audioCtx.state === 'suspended') {
        audioCtx.resume();
      }
      return audioCtx;
    } catch (_) {
      return null;
    }
  }

  function playMechanicalThock(pitchOffset = 0) {
    const ctx = ensureAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;

    // Tactile low-end body ("thock")
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(165 + pitchOffset, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.055);

    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.065);

    // Crisp switch stem click (short filtered noise burst)
    const bufferSize = Math.floor(ctx.sampleRate * 0.02);
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
    }

    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2100 + pitchOffset * 8, now);
    filter.Q.setValueAtTime(1.6, now);

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.075, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.02);

    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(ctx.destination);
    noise.start(now);
  }

  function playMergeChord(highestMergedValue, mergeCount) {
    const ctx = ensureAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    // Pentatonic frequencies for musical scaling by tile power
    const scale = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66];
    const powerIdx = Math.max(0, Math.min(scale.length - 1, Math.round(Math.log2(highestMergedValue)) - 2));
    const rootFreq = scale[powerIdx];

    const freqs = mergeCount > 1 ? [rootFreq, rootFreq * 1.25] : [rootFreq];
    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = idx === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.028);

      gain.gain.setValueAtTime(0.001, now + idx * 0.028);
      gain.gain.linearRampToValueAtTime(idx === 0 ? 0.09 : 0.055, now + idx * 0.028 + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.028 + 0.22);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.028);
      osc.stop(now + idx * 0.028 + 0.24);
    });
  }

  function playGameOverTone() {
    const ctx = ensureAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    [329.63, 261.63, 196.0].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + i * 0.095);

      gain.gain.setValueAtTime(0.08, now + i * 0.095);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.095 + 0.22);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.095);
      osc.stop(now + i * 0.095 + 0.24);
    });
  }

  // =========================================================
  // CANVAS PARTICLE & SHOCKWAVE ENGINE
  // =========================================================
  const particles = [];
  const rings = [];
  let fxRafId = null;

  function resizeFxCanvas() {
    if (!fxCanvas || !fxCtx) return;
    const rect = gameBoardEl.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    fxCanvas.width = Math.max(1, Math.round(rect.width * dpr));
    fxCanvas.height = Math.max(1, Math.round(rect.height * dpr));
    fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function getCellCenterPixels(row, col) {
    const boardStyle = getComputedStyle(gameBoardEl);
    const pad = parseFloat(boardStyle.paddingLeft) || 12;
    const gap = parseFloat(getComputedStyle(gridBackgroundEl).gap) || 11;
    const innerWidth = gameBoardEl.clientWidth - pad * 2;
    const cellSize = (innerWidth - gap * (GRID_SIZE - 1)) / GRID_SIZE;
    return {
      x: pad + col * (cellSize + gap) + cellSize / 2,
      y: pad + row * (cellSize + gap) + cellSize / 2,
      cellSize,
    };
  }

  function spawnMergeBurst(row, col, value, isCascade) {
    if (!fxCtx) return;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const { x, y, cellSize } = getCellCenterPixels(row, col);
    const color = TILE_FX_COLORS[value] || '#ff5a1f';
    const count = isCascade ? 16 : 9;

    rings.push({
      x,
      y,
      radius: cellSize * 0.26,
      maxRadius: cellSize * (isCascade ? 0.95 : 0.72),
      alpha: isCascade ? 0.75 : 0.5,
      color,
    });

    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const speed = 1.6 + Math.random() * (isCascade ? 3.8 : 2.6);
      particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: 3 + Math.random() * 3.5,
        alpha: 1,
        decay: 0.032 + Math.random() * 0.02,
        color,
      });
    }

    if (fxRafId === null) {
      fxRafId = requestAnimationFrame(stepFxLoop);
    }
  }

  function stepFxLoop() {
    if (!fxCtx) {
      fxRafId = null;
      return;
    }

    fxCtx.clearRect(0, 0, gameBoardEl.clientWidth, gameBoardEl.clientHeight);

    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i];
      r.radius += (r.maxRadius - r.radius) * 0.22;
      r.alpha -= 0.045;
      if (r.alpha <= 0.02) {
        rings.splice(i, 1);
        continue;
      }
      fxCtx.save();
      fxCtx.globalAlpha = r.alpha;
      fxCtx.strokeStyle = r.color;
      fxCtx.lineWidth = 2.5;
      fxCtx.beginPath();
      fxCtx.roundRect(r.x - r.radius, r.y - r.radius, r.radius * 2, r.radius * 2, 10);
      fxCtx.stroke();
      fxCtx.restore();
    }

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vx *= 0.93;
      p.vy *= 0.93;
      p.alpha -= p.decay;
      if (p.alpha <= 0.02) {
        particles.splice(i, 1);
        continue;
      }
      fxCtx.save();
      fxCtx.globalAlpha = p.alpha;
      fxCtx.fillStyle = p.color;
      fxCtx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      fxCtx.restore();
    }

    if (particles.length > 0 || rings.length > 0) {
      fxRafId = requestAnimationFrame(stepFxLoop);
    } else {
      fxRafId = null;
    }
  }

  // =========================================================
  // GRID & TILE HELPERS
  // =========================================================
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

  function getHighestTileValue() {
    let maxVal = 0;
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        if (grid[r][c] && grid[r][c].value > maxVal) {
          maxVal = grid[r][c].value;
        }
      }
    }
    return maxVal;
  }

  function getTileClass(value) {
    if (value <= 8192) {
      return `tile-value-${value}`;
    }
    return 'tile-value-super';
  }

  function getKeycapIndexLabel(value) {
    const power = Math.max(1, Math.round(Math.log2(value)));
    return String(power).padStart(2, '0');
  }

  // Dynamic 4x4 Grid Generation (Requirement from TZ)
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

  function buildProgressPips() {
    progressPipsEl.innerHTML = '';
    const fragment = document.createDocumentFragment();
    PROGRESS_MILESTONES.forEach((milestone) => {
      const pip = document.createElement('span');
      pip.className = 'progress-pip';
      pip.dataset.milestone = String(milestone);
      pip.title = String(milestone);
      fragment.appendChild(pip);
    });
    progressPipsEl.appendChild(fragment);
  }

  function updateProgressPips(maxVal) {
    const pips = progressPipsEl.querySelectorAll('.progress-pip');
    pips.forEach((pip) => {
      const milestone = Number(pip.dataset.milestone);
      const isActive = maxVal >= milestone;
      pip.classList.toggle('active', isActive);
      pip.classList.toggle('is-high', isActive && milestone >= 256 && milestone < 2048);
      pip.classList.toggle('is-2048', isActive && milestone >= 2048);
    });
  }

  // =========================================================
  // TILE DOM RENDERING & ANIMATIONS
  // =========================================================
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

    const sub = document.createElement('span');
    sub.className = 'tile-sub';
    sub.textContent = getKeycapIndexLabel(tile.value);

    const pip = document.createElement('span');
    pip.className = 'tile-pip';
    pip.setAttribute('aria-hidden', 'true');

    const valEl = document.createElement('span');
    valEl.className = 'tile-value';
    valEl.textContent = String(tile.value);

    inner.appendChild(sub);
    inner.appendChild(pip);
    inner.appendChild(valEl);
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

  // =========================================================
  // SPAWNING & CASCADE MERGE LOGIC (STRICTLY PER TZ)
  // =========================================================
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
    // Каскадное слияние по ТЗ:
    // [4, 4, 4, 4] -> [16, 0, 0, 0] (+32: +8, +8, +16)
    // [16, 16, 2, 2] -> [32, 4, 0, 0] (+36: +32, +4)
    // [2, 2, 2, 2] -> [8, 0, 0, 0] (+16: +4, +4, +8)
    let items = lineTiles.map((tile) => ({
      value: tile.value,
      sources: [tile],
      merged: false,
      mergeSteps: 0,
    }));

    let scoreGained = 0;
    let totalMerges = 0;
    let mergedInPass = true;

    while (mergedInPass) {
      mergedInPass = false;
      const nextItems = [];
      let i = 0;

      while (i < items.length) {
        if (i + 1 < items.length && items[i].value === items[i + 1].value) {
          const combinedValue = items[i].value * 2;
          scoreGained += combinedValue;
          totalMerges += 1;
          nextItems.push({
            value: combinedValue,
            sources: [...items[i].sources, ...items[i + 1].sources],
            merged: true,
            mergeSteps: items[i].mergeSteps + items[i + 1].mergeSteps + 1,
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

    return { items, scoreGained, totalMerges };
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

  function triggerBoardNudge(direction) {
    gameBoardEl.classList.remove('nudge-left', 'nudge-right', 'nudge-up', 'nudge-down');
    void gameBoardEl.offsetWidth;
    gameBoardEl.classList.add(`nudge-${direction}`);
    if (nudgeTimerId !== null) clearTimeout(nudgeTimerId);
    nudgeTimerId = setTimeout(() => {
      gameBoardEl.classList.remove('nudge-left', 'nudge-right', 'nudge-up', 'nudge-down');
      nudgeTimerId = null;
    }, 95);
  }

  function setTelemetry(text, isHighlight = false) {
    telemetryEl.textContent = text;
    telemetryEl.classList.toggle('is-highlight', isHighlight);
  }

  function flashCascadeBadge(mergeCount, points) {
    cascadeBadgeEl.textContent = `CASCADE ×${mergeCount} · +${points}`;
    cascadeBadgeEl.classList.add('visible');
    statusLedEl.classList.add('status-led--cascade');

    if (cascadeTimerId !== null) clearTimeout(cascadeTimerId);
    cascadeTimerId = setTimeout(() => {
      cascadeBadgeEl.classList.remove('visible');
      statusLedEl.classList.remove('status-led--cascade');
      cascadeTimerId = null;
    }, 1150);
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
    const mergeBursts = [];
    let totalScoreGained = 0;
    let totalMergeCount = 0;
    let highestMergedVal = 0;
    let hasChainCascade = false;
    let boardChanged = false;

    for (let lineIdx = 0; lineIdx < GRID_SIZE; lineIdx++) {
      const coords = getLineCoords(direction, lineIdx);
      const lineTiles = [];

      for (const { row, col } of coords) {
        if (grid[row][col]) {
          lineTiles.push(grid[row][col]);
        }
      }

      const { items, scoreGained, totalMerges } = processLineCascade(lineTiles);
      totalScoreGained += scoreGained;
      totalMergeCount += totalMerges;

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

          if (item.value > highestMergedVal) highestMergedVal = item.value;
          if (item.mergeSteps >= 2) hasChainCascade = true;

          mergeBursts.push({
            row: targetRow,
            col: targetCol,
            value: item.value,
            isCascade: item.mergeSteps >= 2,
          });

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

    if (!boardChanged) {
      playMechanicalThock(-35);
      return;
    }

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

    // Render animations + physical feedback
    animateMoveRender(consumedTiles, mergedIds, spawnedTiles);
    triggerBoardNudge(direction);
    playMechanicalThock(totalMergeCount > 0 ? 18 : 0);

    if (totalScoreGained > 0) {
      showScoreDelta(totalScoreGained);
      playMergeChord(highestMergedVal, totalMergeCount);
      mergeBursts.forEach((b) => spawnMergeBurst(b.row, b.col, b.value, b.isCascade));
    }

    const dirLabel = direction.toUpperCase();
    if (hasChainCascade || totalMergeCount >= 2) {
      flashCascadeBadge(totalMergeCount, totalScoreGained);
      setTelemetry(`CASCADE ×${totalMergeCount} · +${totalScoreGained} PTS`, true);
    } else if (totalScoreGained > 0) {
      setTelemetry(`MERGE ${highestMergedVal} · +${totalScoreGained} PTS`, false);
    } else {
      setTelemetry(`SHIFT ${dirLabel} · +${spawnedTiles.length} KEY`, false);
    }

    // Check game over after spawning new tiles
    if (!checkHasAvailableMoves()) {
      isGameOver = true;
      isScoreSaved = false;
      setTelemetry('SYSTEM HALT · NO MOVES AVAILABLE', true);
      playGameOverTone();
    }

    updateUI();
    saveGameState();
  }

  // Undo (1 step back; disabled when game is over)
  function undoMove() {
    if (!previousState || isGameOver || isLeaderboardOpen) return;

    grid = hydrateGridFromValues(previousState.values);
    score = previousState.score;
    previousState = null;

    playMechanicalThock(-15);
    setTelemetry('UNDO · PREVIOUS STATE RESTORED', false);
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
    cascadeBadgeEl.classList.remove('visible');
    statusLedEl.classList.remove('status-led--cascade');

    playMechanicalThock(25);
    setTelemetry(`NEW SESSION · ${spawned.length} KEYS INITIALIZED`, false);
    renderAllTilesFromScratch(spawnIds);
    updateUI();
    saveGameState();
  }

  // =========================================================
  // UI UPDATES
  // =========================================================
  function showScoreDelta(amount) {
    scoreDeltaEl.textContent = `+${amount}`;
    scoreDeltaEl.classList.remove('animate');
    void scoreDeltaEl.offsetWidth;
    scoreDeltaEl.classList.add('animate');

    if (scoreDeltaTimerId !== null) {
      clearTimeout(scoreDeltaTimerId);
    }
    scoreDeltaTimerId = setTimeout(() => {
      scoreDeltaEl.classList.remove('animate');
      scoreDeltaTimerId = null;
    }, 720);
  }

  function updateMobileControlsVisibility() {
    // Виртуальные кнопки скрыты на время просмотра рекордов и при окончании игры/сабмите рекорда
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
    const highestTile = getHighestTileValue();
    currentScoreEl.textContent = String(score);
    bestScoreEl.textContent = String(bestScore);
    maxTileEl.textContent = String(highestTile || 0);
    updateProgressPips(highestTile);

    // В случае завершения игры отменить ход нельзя
    const canUndo = Boolean(previousState) && !isGameOver;
    undoBtn.disabled = !canUndo;
    undoLedEl.classList.toggle('key-led--on', canUndo);

    // Hardware status LED
    statusLedEl.classList.toggle('status-led--danger', isGameOver);
    statusCodeEl.textContent = isGameOver ? 'HALT' : highestTile >= 2048 ? '2048+' : 'READY';

    updateGameOverUI();
    updateMobileControlsVisibility();
  }

  // =========================================================
  // PERSISTENCE (localStorage)
  // =========================================================
  function saveBestScore() {
    try {
      localStorage.setItem(STORAGE_KEYS.BEST_SCORE, String(bestScore));
    } catch (_) {
      // Ignore storage errors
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

  // =========================================================
  // LEADERBOARD (TOP-10)
  // =========================================================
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
    playMechanicalThock(10);
    isLeaderboardOpen = true;
    renderLeaderboard();
    leaderboardModalEl.classList.remove('hidden');
    updateMobileControlsVisibility();
    closeLeaderboardBtn.focus();
  }

  function closeLeaderboard() {
    playMechanicalThock(-10);
    isLeaderboardOpen = false;
    leaderboardModalEl.classList.add('hidden');
    updateMobileControlsVisibility();
  }

  // =========================================================
  // THEME, SOUND & SUBTLE 3D CHASSIS TILT
  // =========================================================
  function initTheme() {
    let theme = 'light';
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.THEME);
      if (saved === 'dark' || saved === 'light') {
        theme = saved;
      }
    } catch (_) {
      // Fallback to silver aluminum
    }
    document.documentElement.setAttribute('data-theme', theme);
  }

  function toggleTheme() {
    playMechanicalThock(15);
    const current = document.documentElement.getAttribute('data-theme') || 'light';
    const next = current === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    setTelemetry(next === 'dark' ? 'FINISH: STEALTH GRAPHITE' : 'FINISH: SILVER ALUMINUM', false);
    try {
      localStorage.setItem(STORAGE_KEYS.THEME, next);
    } catch (_) {
      // Ignore storage errors
    }
  }

  function initSoundSetting() {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.SOUND);
      isSoundEnabled = saved === null ? true : saved === '1';
    } catch (_) {
      isSoundEnabled = true;
    }
    syncSoundUI();
  }

  function syncSoundUI() {
    soundBtn.setAttribute('aria-pressed', String(isSoundEnabled));
    soundLedEl.classList.toggle('key-led--on', isSoundEnabled);
    soundOnIcon.classList.toggle('hidden', !isSoundEnabled);
    soundOffIcon.classList.toggle('hidden', isSoundEnabled);
  }

  function toggleSound() {
    isSoundEnabled = !isSoundEnabled;
    syncSoundUI();
    if (isSoundEnabled) {
      playMechanicalThock(22);
      setTelemetry('AUDIO SYNTH: ENABLED', false);
    } else {
      setTelemetry('AUDIO SYNTH: MUTED', false);
    }
    try {
      localStorage.setItem(STORAGE_KEYS.SOUND, isSoundEnabled ? '1' : '0');
    } catch (_) {
      // Ignore storage errors
    }
  }

  function bindSubtleChassisTilt() {
    if (!window.matchMedia || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
      return;
    }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    document.addEventListener('pointermove', (event) => {
      if (isLeaderboardOpen) return;
      const rect = chassisEl.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const nx = Math.max(-1, Math.min(1, (event.clientX - cx) / (rect.width * 0.9)));
      const ny = Math.max(-1, Math.min(1, (event.clientY - cy) / (rect.height * 0.9)));
      chassisEl.style.setProperty('--tilt-x', `${(-ny * 2.2).toFixed(2)}deg`);
      chassisEl.style.setProperty('--tilt-y', `${(nx * 2.2).toFixed(2)}deg`);
    });

    document.addEventListener('pointerleave', () => {
      chassisEl.style.setProperty('--tilt-x', '0deg');
      chassisEl.style.setProperty('--tilt-y', '0deg');
    });
  }

  // =========================================================
  // INPUT HANDLERS
  // =========================================================
  function handleKeyDown(event) {
    if (event.key === 'Escape' && isLeaderboardOpen) {
      closeLeaderboard();
      return;
    }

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
      playMechanicalThock(-30);
      return;
    }

    nameErrorEl.classList.add('hidden');
    addLeaderboardEntry(playerName, score);
    isScoreSaved = true;

    playMergeChord(512, 2);
    setTelemetry(`RECORD SAVED · ${playerName.toUpperCase()}`, true);
    updateUI();
    saveGameState();
  }

  function bindEvents() {
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', resizeFxCanvas);

    undoBtn.addEventListener('click', undoMove);
    restartBtn.addEventListener('click', startNewGame);
    overlayRestartBtn.addEventListener('click', startNewGame);
    leaderboardBtn.addEventListener('click', openLeaderboard);
    soundBtn.addEventListener('click', toggleSound);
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

    // Мобильный кластер кнопок управления
    mobileControlsEl.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-dir]');
      if (!btn) return;
      move(btn.dataset.dir);
    });

    // Свайпы по игровому полю
    gameBoardEl.addEventListener('touchstart', handleTouchStart, { passive: true });
    gameBoardEl.addEventListener('touchend', handleTouchEnd, { passive: true });

    bindSubtleChassisTilt();
  }

  // =========================================================
  // INITIALIZATION
  // =========================================================
  function init() {
    initTheme();
    initSoundSetting();
    buildGridBackground();
    buildProgressPips();
    bestScore = loadBestScore();

    const restored = loadGameState();
    if (restored) {
      setTelemetry(
        isGameOver ? 'SYSTEM HALT · SESSION RESTORED' : 'SESSION RESTORED FROM LOCAL MEMORY',
        isGameOver
      );
      renderAllTilesFromScratch();
      updateUI();
    } else {
      startNewGame();
    }

    resizeFxCanvas();
    bindEvents();
  }

  init();
})();
