(() => {
  'use strict';

  const GRID_SIZE = 4;
  const MAX_LEADERBOARD_ENTRIES = 10;
  const MOVE_ANIMATION_MS = 150;
  const SWIPE_THRESHOLD = 28;

  const STORAGE_KEYS = {
    STATE: 'mc2048_state_v1',
    LEADERBOARD: 'mc2048_leaderboard_v1',
    BEST_SCORE: 'mc2048_best_v1',
    THEME: 'mc2048_theme_v1',
    SOUND: 'mc2048_sound_v1',
  };

  const BLOCK_META = {
    2:     { name: 'Земля',      particle: '#6f9e3a' },
    4:     { name: 'Дуб',        particle: '#c29457' },
    8:     { name: 'Булыжник',   particle: '#8c8c8c' },
    16:    { name: 'Уголь',      particle: '#363636' },
    32:    { name: 'Железо',     particle: '#d8b496' },
    64:    { name: 'Золото',     particle: '#facc15' },
    128:   { name: 'Редстоун',   particle: '#ef4444' },
    256:   { name: 'Лазурит',    particle: '#3b82f6' },
    512:   { name: 'Изумруд',    particle: '#22c55e' },
    1024:  { name: 'Алмаз',      particle: '#38f2f2' },
    2048:  { name: 'Незерит',    particle: '#c084fc' },
    4096:  { name: 'Обсидиан',   particle: '#9333ea' },
    8192:  { name: 'Энд',        particle: '#2dd4bf' },
    super: { name: 'Ком. блок',  particle: '#fb923c' },
  };

  const SPLASH_TEXTS = [
    'КАСКАД!',
    '2048 БЛОКОВ!',
    'НА ЧИСТОМ JS!',
    'КРАФТЬ РУДУ!',
    'ЖИВОЙ МИР!',
    'АЛМАЗЫ БЛИЗКО!',
    'ПОГЛАДЬ СВИНКУ!',
  ];

  // DOM Elements
  const worldCanvas = document.getElementById('world-canvas');
  const worldCtx = worldCanvas ? worldCanvas.getContext('2d') : null;

  const gridBackgroundEl = document.getElementById('grid-background');
  const tileLayerEl = document.getElementById('tile-layer');
  const gameBoardEl = document.getElementById('game-board');
  const fxCanvas = document.getElementById('fx-canvas');
  const fxCtx = fxCanvas ? fxCanvas.getContext('2d') : null;

  const currentScoreEl = document.getElementById('current-score');
  const bestScoreEl = document.getElementById('best-score');
  const scoreDeltaEl = document.getElementById('score-delta');
  const splashBadgeEl = document.getElementById('splash-badge');
  const biomeSubtitleEl = document.getElementById('biome-subtitle');
  const statusLogEl = document.getElementById('status-log');
  const maxBlockLabelEl = document.getElementById('max-block-label');
  const xpLevelEl = document.getElementById('xp-level');
  const xpBarFillEl = document.getElementById('xp-bar-fill');
  const xpProgressbarEl = document.getElementById('xp-progressbar');
  const cascadeBannerEl = document.getElementById('cascade-banner');

  const undoBtn = document.getElementById('undo-btn');
  const restartBtn = document.getElementById('restart-btn');
  const leaderboardBtn = document.getElementById('leaderboard-btn');
  const soundBtn = document.getElementById('sound-btn');
  const soundOnIcon = soundBtn.querySelector('.icon-sound-on');
  const soundOffIcon = soundBtn.querySelector('.icon-sound-off');
  const themeBtn = document.getElementById('theme-btn');
  const overworldIcon = themeBtn.querySelector('.icon-overworld');
  const netherIcon = themeBtn.querySelector('.icon-nether');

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
  let previousState = null; // 1-step undo snapshot
  let isGameOver = false;
  let isScoreSaved = false;
  let isLeaderboardOpen = false;
  let isSoundEnabled = true;
  let currentTheme = 'overworld';
  let nextTileId = 1;

  // DOM tracking & timers
  const tileElements = new Map();
  let cleanupTimerId = null;
  let scoreDeltaTimerId = null;
  let cascadeTimerId = null;
  let shakeTimerId = null;

  // Touch state
  let touchStartX = 0;
  let touchStartY = 0;
  let isTouchTracking = false;

  // =========================================================
  // LIVING PIXEL-ART MINECRAFT WORLD BACKGROUND ENGINE
  // =========================================================
  const world = {
    w: 320,
    h: 180,
    scale: 4,
    groundY: 152,
    clouds: [],
    props: [],
    waterPatches: [],
    groundNoise: [],
    mobs: [],
    ambient: [],
    hearts: [],
    time: 0,
    lastFrame: 0,
    rafId: null,
  };

  function worldRand(min, max) {
    return min + Math.random() * (max - min);
  }

  function worldPick(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
  }

  function resizeWorldCanvas() {
    if (!worldCanvas || !worldCtx) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    world.scale = vw < 600 ? 3 : 4;
    world.w = Math.max(120, Math.ceil(vw / world.scale));
    world.h = Math.max(120, Math.ceil(vh / world.scale));
    world.groundY = world.h - (vw < 600 ? 24 : 28);

    worldCanvas.width = world.w;
    worldCanvas.height = world.h;
    worldCtx.imageSmoothingEnabled = false;

    rebuildWorldScene();
  }

  function rebuildWorldScene() {
    const { w, h, groundY } = world;
    const isNether = currentTheme === 'nether';

    // Clouds (Overworld) or Ash/Glow banks (Nether)
    world.clouds = [];
    const cloudCount = Math.max(4, Math.floor(w / 70));
    for (let i = 0; i < cloudCount; i++) {
      world.clouds.push({
        x: Math.random() * (w + 60) - 30,
        y: Math.floor(worldRand(10, Math.max(26, h * 0.34))),
        w: Math.floor(worldRand(24, 50)),
        h: Math.floor(worldRand(6, 11)),
        speed: worldRand(2.2, 6.5),
        layer: i % 2,
      });
    }

    // Ground pixel texture variation & water/lava pools
    world.groundNoise = [];
    for (let x = 0; x < w; x += 4) {
      world.groundNoise.push({
        x,
        grassDrop: 2 + Math.floor(Math.random() * 4),
        stoneY: 11 + Math.floor(Math.random() * 5),
        speckle: Math.random(),
      });
    }

    world.waterPatches = [];
    if (w > 180) {
      world.waterPatches.push({ x: Math.floor(w * 0.14), w: Math.floor(worldRand(18, 28)) });
      world.waterPatches.push({ x: Math.floor(w * 0.8), w: Math.floor(worldRand(18, 28)) });
    } else {
      world.waterPatches.push({ x: Math.floor(w * 0.68), w: 18 });
    }

    // Scenic Props: trees, fungi, flowers, fences, torches, basalt pillars
    world.props = [];
    const step = w < 200 ? 22 : 26;
    for (let x = 8; x < w - 12; x += step) {
      const jitterX = x + Math.floor(worldRand(-6, 6));
      const overPool = world.waterPatches.some((p) => jitterX > p.x - 6 && jitterX < p.x + p.w + 6);
      if (overPool) continue;

      const roll = Math.random();
      if (!isNether) {
        if (roll < 0.32) {
          world.props.push({ type: 'oak', x: jitterX, h: Math.floor(worldRand(18, 28)) });
        } else if (roll < 0.54) {
          world.props.push({ type: 'birch', x: jitterX, h: Math.floor(worldRand(20, 29)) });
        } else if (roll < 0.68) {
          world.props.push({ type: 'spruce', x: jitterX, h: Math.floor(worldRand(24, 34)) });
        } else if (roll < 0.8) {
          world.props.push({ type: 'fence_torch', x: jitterX });
        } else {
          world.props.push({
            type: 'flower_patch',
            x: jitterX,
            color: worldPick(['#ef4444', '#facc15', '#38bdf8', '#f472b6', '#ffffff']),
          });
        }
      } else {
        if (roll < 0.34) {
          world.props.push({ type: 'crimson_fungus', x: jitterX, h: Math.floor(worldRand(19, 29)) });
        } else if (roll < 0.62) {
          world.props.push({ type: 'warped_fungus', x: jitterX, h: Math.floor(worldRand(19, 28)) });
        } else if (roll < 0.8) {
          world.props.push({ type: 'basalt_pillar', x: jitterX, h: Math.floor(worldRand(14, 28)) });
        } else {
          world.props.push({ type: 'soul_lantern', x: jitterX });
        }
      }
    }

    // Extra flowers / grass tufts across the entire meadow
    for (let x = 6; x < w - 6; x += 14) {
      const overPool = world.waterPatches.some((p) => x > p.x - 2 && x < p.x + p.w + 2);
      if (overPool) continue;
      if (Math.random() < 0.65) {
        world.props.push({
          type: isNether ? 'nether_sprout' : 'flower',
          x: x + Math.floor(worldRand(-3, 3)),
          color: isNether
            ? worldPick(['#2dd4bf', '#ef4444', '#fb923c'])
            : worldPick(['#ef4444', '#facc15', '#60a5fa', '#fb7185']),
        });
      }
    }

    // Ambient floating particles (pollen/fireflies or embers/warped spores)
    world.ambient = [];
    const ambCount = Math.min(34, Math.max(16, Math.floor(w / 11)));
    for (let i = 0; i < ambCount; i++) {
      world.ambient.push({
        x: Math.random() * w,
        y: Math.random() * groundY,
        vx: worldRand(-4, 4),
        vy: isNether ? worldRand(-14, -5) : worldRand(-3, 3),
        phase: Math.random() * Math.PI * 2,
        color: isNether
          ? worldPick(['#ff7b00', '#facc15', '#2dd4bf', '#ef4444'])
          : worldPick(['#fef08a', '#ffffff', '#bbf7d0']),
      });
    }

    // Spawn lively Minecraft animals & creatures!
    world.mobs = [];
    const spawnMob = (kind, opts = {}) => {
      const flying = kind === 'bee' || kind === 'parrot' || kind === 'ghast' || kind === 'blaze';
      const baseY = flying
        ? worldRand(Math.max(20, h * 0.14), Math.max(46, groundY - 34))
        : groundY;

      return {
        kind,
        x: opts.x !== undefined ? opts.x : worldRand(14, w - 14),
        y: baseY,
        baseY,
        dir: Math.random() < 0.5 ? 1 : -1,
        speed: opts.speed || worldRand(8, 16),
        state: 'walk', // walk | idle | graze
        stateTimer: worldRand(1.2, 4.5),
        animPhase: Math.random() * Math.PI * 2,
        hopY: 0,
        hopVy: 0,
        variant: opts.variant || null,
        flying,
      };
    };

    const isWide = w >= 240;

    if (!isNether) {
      // Diverse Overworld fauna distributed on both left and right sides
      world.mobs.push(spawnMob('pig',     { x: w * 0.12, speed: 10 }));
      world.mobs.push(spawnMob('sheep',   { x: w * 0.24, speed: 9, variant: '#f5f5f4' }));
      world.mobs.push(spawnMob('cow',     { x: w * 0.84, speed: 8.5 }));
      world.mobs.push(spawnMob('chicken', { x: w * 0.72, speed: 14 }));
      world.mobs.push(spawnMob('fox',     { x: w * 0.06, speed: 17 }));
      world.mobs.push(spawnMob('wolf',    { x: w * 0.91, speed: 13 }));
      world.mobs.push(spawnMob('bee',     { x: w * 0.18, speed: 16 }));
      world.mobs.push(spawnMob('bee',     { x: w * 0.82, speed: 14 }));
      world.mobs.push(spawnMob('parrot',  { x: w * 0.2,  speed: 22, variant: 'red' }));

      if (isWide) {
        world.mobs.push(spawnMob('sheep',   { x: w * 0.78, speed: 8.5, variant: '#f9a8d4' })); // Pink sheep!
        world.mobs.push(spawnMob('pig',     { x: w * 0.64, speed: 11 }));
        world.mobs.push(spawnMob('chicken', { x: w * 0.32, speed: 15 }));
        world.mobs.push(spawnMob('creeper', { x: w * 0.09, speed: 7.5 }));
        world.mobs.push(spawnMob('parrot',  { x: w * 0.76, speed: 20, variant: 'blue' }));
      }
    } else {
      // Diverse Nether creatures
      world.mobs.push(spawnMob('ghast',      { x: w * 0.16, speed: 7 }));
      world.mobs.push(spawnMob('strider',    { x: w * 0.2,  speed: 11 }));
      world.mobs.push(spawnMob('magma_cube', { x: w * 0.8,  speed: 12 }));
      world.mobs.push(spawnMob('hoglin',     { x: w * 0.12, speed: 10 }));
      world.mobs.push(spawnMob('blaze',      { x: w * 0.84, speed: 13 }));

      if (isWide) {
        world.mobs.push(spawnMob('ghast',      { x: w * 0.82, speed: 6 }));
        world.mobs.push(spawnMob('strider',    { x: w * 0.72, speed: 10 }));
        world.mobs.push(spawnMob('magma_cube', { x: w * 0.28, speed: 13 }));
        world.mobs.push(spawnMob('blaze',      { x: w * 0.15, speed: 12 }));
      }
    }
  }

  function spawnWorldHeart(x, y, color = '#ff3b5c') {
    world.hearts.push({
      x: x + worldRand(-3, 3),
      y: y - 4,
      vy: -14,
      life: 1.15,
      color,
    });
  }

  function celebrateMobsOnMerge(count = 2) {
    if (world.mobs.length === 0) return;
    const picked = new Set();
    const limit = Math.min(count, world.mobs.length);
    for (let i = 0; i < limit; i++) {
      const idx = Math.floor(Math.random() * world.mobs.length);
      if (picked.has(idx)) continue;
      picked.add(idx);
      const mob = world.mobs[idx];
      if (!mob.flying && mob.hopY === 0) {
        mob.hopVy = -38;
      }
      spawnWorldHeart(mob.x, mob.y - 12, currentTheme === 'nether' ? '#facc15' : '#ff3b5c');
    }
  }

  function interactWithWorldAt(clientX, clientY) {
    if (!worldCanvas) return;
    const wx = clientX / world.scale;
    const wy = clientY / world.scale;

    let closestMob = null;
    let closestDist = 42;
    for (const mob of world.mobs) {
      const dx = mob.x - wx;
      const dy = (mob.y - 6) - wy;
      const dist = Math.hypot(dx, dy);
      if (dist < closestDist) {
        closestDist = dist;
        closestMob = mob;
      }
    }

    if (closestMob) {
      if (!closestMob.flying) {
        closestMob.hopVy = -44;
      }
      closestMob.dir = closestMob.x < wx ? 1 : -1;
      closestMob.state = 'walk';
      closestMob.stateTimer = 2.5;
      spawnWorldHeart(closestMob.x, closestMob.y - 14);
      spawnWorldHeart(closestMob.x + 5, closestMob.y - 18);
      playXpOrbSound(64, 1);
    } else {
      spawnWorldHeart(wx, wy, currentTheme === 'nether' ? '#ff7b00' : '#80ff20');
    }
  }

  function updateWorld(dt) {
    const { w, h, groundY } = world;
    const isNether = currentTheme === 'nether';
    world.time += dt;

    // Update clouds
    for (const c of world.clouds) {
      c.x += c.speed * dt;
      if (c.x - 10 > w) {
        c.x = -c.w - 12;
        c.y = Math.floor(worldRand(8, Math.max(24, h * 0.34)));
      }
    }

    // Update ambient particles
    for (const p of world.ambient) {
      p.phase += dt * 2.2;
      p.x += (p.vx + Math.sin(p.phase) * 3) * dt;
      p.y += p.vy * dt;

      if (isNether) {
        if (p.y < -4) {
          p.y = groundY + 4;
          p.x = Math.random() * w;
        }
      } else {
        if (p.y < 6) p.y = groundY - 6;
        if (p.y > groundY - 2) p.y = 10;
      }
      if (p.x < -4) p.x = w + 4;
      if (p.x > w + 4) p.x = -4;
    }

    // Update mobs
    for (const mob of world.mobs) {
      mob.animPhase += dt * (mob.state === 'walk' || mob.flying ? 7.5 : 2.2);

      if (mob.flying) {
        mob.x += mob.dir * mob.speed * dt;
        const bobAmp = mob.kind === 'ghast' ? 3.5 : mob.kind === 'bee' ? 5.5 : 4;
        const bobFreq = mob.kind === 'ghast' ? 0.45 : mob.kind === 'bee' ? 1.3 : 0.85;
        mob.y = mob.baseY + Math.sin(mob.animPhase * bobFreq) * bobAmp;

        if (mob.x > w + 18) {
          mob.x = w + 16;
          mob.dir = -1;
        } else if (mob.x < -18) {
          mob.x = -16;
          mob.dir = 1;
        }
        if (Math.random() < dt * 0.14) {
          mob.dir *= -1;
        }
      } else {
        mob.stateTimer -= dt;
        if (mob.stateTimer <= 0) {
          const r = Math.random();
          if (r < 0.62) {
            mob.state = 'walk';
            mob.stateTimer = worldRand(2.0, 5.2);
            if (Math.random() < 0.45) mob.dir *= -1;
          } else if (r < 0.84 && (mob.kind === 'sheep' || mob.kind === 'cow' || mob.kind === 'pig')) {
            mob.state = 'graze';
            mob.stateTimer = worldRand(1.4, 2.8);
          } else {
            mob.state = 'idle';
            mob.stateTimer = worldRand(1.0, 2.4);
          }
        }

        if (mob.state === 'walk') {
          mob.x += mob.dir * mob.speed * dt;
          // Playful random hop for chickens, foxes, magma cubes
          if (mob.hopY === 0) {
            const hopChance =
              mob.kind === 'magma_cube' ? 0.95 :
              mob.kind === 'chicken' ? 0.35 :
              mob.kind === 'fox' ? 0.25 : 0.08;
            if (Math.random() < dt * hopChance) {
              mob.hopVy = mob.kind === 'magma_cube' ? -52 : -32;
            }
          }
        }

        // Hop physics
        if (mob.hopY < 0 || mob.hopVy !== 0) {
          mob.hopY += mob.hopVy * dt;
          mob.hopVy += 155 * dt;
          if (mob.hopY >= 0) {
            mob.hopY = 0;
            mob.hopVy = 0;
          }
        }

        if (mob.x < 10) {
          mob.x = 10;
          mob.dir = 1;
        } else if (mob.x > w - 10) {
          mob.x = w - 10;
          mob.dir = -1;
        }
        mob.y = groundY;
      }
    }

    // Update hearts
    for (let i = world.hearts.length - 1; i >= 0; i--) {
      const ht = world.hearts[i];
      ht.y += ht.vy * dt;
      ht.life -= dt;
      if (ht.life <= 0) {
        world.hearts.splice(i, 1);
      }
    }
  }

  // Pixel drawing helpers
  function px(x, y, w, h, color) {
    worldCtx.fillStyle = color;
    worldCtx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }

  function drawSkyAndMountains() {
    const { w, h, groundY, time } = world;
    const isNether = currentTheme === 'nether';

    // Stepped sky bands
    const bands = isNether
      ? ['#14050a', '#210811', '#310c16', '#441119', '#5a1818']
      : ['#4a94ff', '#62a9ff', '#80bdff', '#a3d3ff', '#c6e6ff'];
    const bandH = Math.ceil(groundY / bands.length);
    bands.forEach((col, idx) => {
      px(0, idx * bandH, w, bandH + 1, col);
    });

    // Blocky Sun or Nether Magma Orb
    const sunX = Math.floor(w * 0.84);
    const sunY = Math.floor(Math.min(26, h * 0.14));
    if (!isNether) {
      px(sunX - 3, sunY - 3, 20, 20, 'rgba(255, 245, 157, 0.22)');
      px(sunX, sunY, 14, 14, '#fff59d');
      px(sunX + 2, sunY + 2, 10, 10, '#fffde7');
    } else {
      px(sunX - 4, sunY - 4, 22, 22, 'rgba(255, 106, 0, 0.2)');
      px(sunX, sunY, 14, 14, '#ff5e1a');
      px(sunX + 3, sunY + 3, 8, 8, '#ffbe3b');
    }

    // Distant blocky mountains
    const farColor = isNether ? '#2b0d14' : '#73b3a8';
    const midColor = isNether ? '#3c1219' : '#579c63';
    for (let x = 0; x < w; x += 8) {
      const m1 = Math.floor(14 + Math.sin(x * 0.032) * 10 + Math.cos(x * 0.075) * 6);
      px(x, groundY - m1 - 12, 8, m1 + 12, farColor);
      if (!isNether && m1 > 22) {
        px(x, groundY - m1 - 12, 8, 3, '#eef6ff'); // Snow cap
      }

      const m2 = Math.floor(7 + Math.sin(x * 0.055 + 2.1) * 6 + Math.cos(x * 0.11) * 3);
      px(x, groundY - m2, 8, m2, midColor);
    }

    // Clouds / Ash banks
    for (const c of world.clouds) {
      if (!isNether) {
        const body = c.layer === 0 ? 'rgba(255,255,255,0.88)' : 'rgba(235,245,255,0.68)';
        const shade = c.layer === 0 ? 'rgba(186,214,242,0.75)' : 'rgba(170,200,235,0.5)';
        px(c.x, c.y, c.w, c.h, body);
        px(c.x + 5, c.y - 3, c.w - 10, 3, body);
        px(c.x, c.y + c.h - 2, c.w, 2, shade);
      } else {
        const ash = c.layer === 0 ? 'rgba(120, 34, 34, 0.45)' : 'rgba(84, 24, 34, 0.38)';
        px(c.x, c.y, c.w, c.h - 2, ash);
      }
    }

    // Scenic Props behind mobs
    for (const prop of world.props) {
      const x = prop.x;
      if (prop.type === 'oak') {
        const trunkH = Math.floor(prop.h * 0.55);
        px(x - 2, groundY - trunkH, 5, trunkH, '#6b472a');
        px(x - 1, groundY - trunkH, 2, trunkH, '#7d5534');
        // Leaf canopy
        const topY = groundY - prop.h;
        px(x - 8, topY + 4, 17, 9, '#3e8022');
        px(x - 6, topY, 13, 12, '#4ea32a');
        px(x - 4, topY + 2, 7, 5, '#62ba38');
      } else if (prop.type === 'birch') {
        const trunkH = Math.floor(prop.h * 0.58);
        px(x - 2, groundY - trunkH, 4, trunkH, '#e5e5e0');
        px(x - 2, groundY - trunkH + 3, 2, 2, '#2d2d2d');
        px(x, groundY - trunkH + 7, 2, 2, '#2d2d2d');
        px(x - 1, groundY - 4, 2, 2, '#2d2d2d');
        const topY = groundY - prop.h;
        px(x - 7, topY + 4, 14, 8, '#55a630');
        px(x - 5, topY, 10, 11, '#70c244');
        px(x - 3, topY + 2, 5, 4, '#8ad65c');
      } else if (prop.type === 'spruce') {
        const trunkH = Math.floor(prop.h * 0.35);
        px(x - 2, groundY - trunkH, 4, trunkH, '#4a311e');
        const topY = groundY - prop.h;
        px(x - 8, groundY - trunkH - 6, 16, 7, '#1f5235');
        px(x - 6, groundY - trunkH - 12, 12, 7, '#276642');
        px(x - 4, topY + 3, 8, 7, '#2f7a50');
        px(x - 2, topY, 4, 4, '#3a9160');
      } else if (prop.type === 'fence_torch') {
        // Oak fence + flickering Minecraft torch
        px(x - 6, groundY - 9, 2, 9, '#9c7140');
        px(x + 4, groundY - 9, 2, 9, '#9c7140');
        px(x - 7, groundY - 7, 14, 2, '#b5874f');
        px(x - 7, groundY - 4, 14, 2, '#8a6133');
        // Torch on right post
        px(x + 4, groundY - 13, 2, 4, '#754c24');
        const flicker = Math.sin(time * 14 + x) > 0;
        px(x + 3, groundY - 16, 4, 3, flicker ? '#ff9f1c' : '#ff6b00');
        px(x + 4, groundY - 15, 2, 2, '#fff275');
      } else if (prop.type === 'flower_patch' || prop.type === 'flower') {
        px(x, groundY - 4, 1, 4, '#3c8527');
        px(x - 1, groundY - 6, 3, 2, prop.color);
        if (prop.type === 'flower_patch') {
          px(x + 4, groundY - 3, 1, 3, '#3c8527');
          px(x + 3, groundY - 5, 3, 2, '#facc15');
          px(x - 4, groundY - 3, 1, 3, '#4ea32a');
        }
      } else if (prop.type === 'crimson_fungus') {
        const trunkH = Math.floor(prop.h * 0.56);
        px(x - 2, groundY - trunkH, 5, trunkH, '#6b203a');
        px(x - 1, groundY - trunkH, 2, trunkH, '#8c2d4d');
        const topY = groundY - prop.h;
        px(x - 8, topY + 4, 17, 8, '#7a1222');
        px(x - 6, topY, 13, 10, '#a61c2e');
        px(x - 4, topY + 6, 3, 3, '#fbbf24'); // Shroomlight
        px(x + 3, topY + 5, 2, 2, '#fde047');
      } else if (prop.type === 'warped_fungus') {
        const trunkH = Math.floor(prop.h * 0.56);
        px(x - 2, groundY - trunkH, 5, trunkH, '#1b5c58');
        px(x - 1, groundY - trunkH, 2, trunkH, '#257d77');
        const topY = groundY - prop.h;
        px(x - 8, topY + 4, 17, 8, '#116466');
        px(x - 6, topY, 13, 10, '#14918c');
        px(x - 3, topY + 3, 4, 3, '#2dd4bf');
        px(x + 3, topY + 6, 3, 2, '#fbbf24'); // Shroomlight
      } else if (prop.type === 'basalt_pillar') {
        px(x - 3, groundY - prop.h, 6, prop.h, '#37343d');
        px(x - 1, groundY - prop.h, 2, prop.h, '#4c4854');
      } else if (prop.type === 'soul_lantern') {
        px(x, groundY - 12, 2, 12, '#3d3845');
        px(x - 1, groundY - 16, 4, 4, '#22d3ee');
        px(x, groundY - 15, 2, 2, '#cffafe');
      } else if (prop.type === 'nether_sprout') {
        px(x, groundY - 4, 2, 4, prop.color);
        px(x - 1, groundY - 5, 1, 2, prop.color);
      }
    }
  }

  function drawGround() {
    const { w, h, groundY, time } = world;
    const isNether = currentTheme === 'nether';
    const groundH = h - groundY;

    if (!isNether) {
      px(0, groundY, w, groundH, '#785233');
      px(0, groundY + 13, w, Math.max(0, groundH - 13), '#6e6e6e');
      for (const n of world.groundNoise) {
        px(n.x, groundY, 4, n.grassDrop, n.speckle > 0.45 ? '#58a832' : '#4a9128');
        px(n.x, groundY, 4, 2, '#6cc43f');
        if (n.speckle > 0.55) {
          px(n.x + 1, groundY + 6, 2, 2, '#5c3c24');
        }
        px(n.x, groundY + n.stoneY, 4, 3, n.speckle > 0.5 ? '#5c5c5c' : '#7d7d7d');
      }
      // Shimmering water ponds
      for (const pool of world.waterPatches) {
        px(pool.x, groundY + 1, pool.w, 6, '#2563eb');
        px(pool.x + 1, groundY + 1, pool.w - 2, 3, '#3b82f6');
        const shimmerX = pool.x + 2 + Math.floor((Math.sin(time * 3 + pool.x) + 1) * 0.5 * (pool.w - 8));
        px(shimmerX, groundY + 2, 4, 1, '#93c5fd');
      }
    } else {
      px(0, groundY, w, groundH, '#4f1b1d');
      px(0, groundY + 13, w, Math.max(0, groundH - 13), '#241c24');
      for (const n of world.groundNoise) {
        px(n.x, groundY, 4, n.grassDrop, n.speckle > 0.5 ? '#8f2429' : '#6e1920');
        px(n.x, groundY, 4, 2, '#ab2b30');
        if (n.speckle > 0.65) {
          px(n.x + 1, groundY + 6, 2, 2, '#2e0e12');
        }
      }
      // Bubbling Lava Pools
      for (const pool of world.waterPatches) {
        px(pool.x, groundY + 1, pool.w, 6, '#ea580c');
        px(pool.x + 1, groundY + 1, pool.w - 2, 3, '#f97316');
        const bubbleX = pool.x + 2 + Math.floor((Math.sin(time * 4 + pool.x) + 1) * 0.5 * (pool.w - 6));
        px(bubbleX, groundY + 1, 3, 2, '#fde047');
      }
    }
  }

  function drawMob(mob) {
    const ctx = worldCtx;
    const legSwing = mob.state === 'walk' ? Math.round(Math.sin(mob.animPhase) * 2) : 0;
    const grazeDip = mob.state === 'graze' ? 2 : 0;
    const drawX = Math.round(mob.x);
    const drawY = Math.round(mob.y + mob.hopY);

    ctx.save();
    ctx.translate(drawX, drawY);
    if (mob.dir < 0) {
      ctx.scale(-1, 1);
    }

    if (mob.kind === 'pig') {
      // Legs
      px(-6 + legSwing, -4, 3, 4, '#d98a93');
      px(3 - legSwing, -4, 3, 4, '#d98a93');
      // Body
      px(-7, -11, 13, 7, '#f4a3ad');
      px(-7, -11, 13, 2, '#f9bcc4');
      // Tail
      px(-8, -9, 1, 2, '#d98a93');
      // Head
      px(4, -13 + grazeDip, 7, 7, '#f4a3ad');
      // Snout
      px(9, -9 + grazeDip, 3, 3, '#e07a87');
      px(10, -8 + grazeDip, 1, 1, '#5e2b32');
      // Eyes
      px(7, -11 + grazeDip, 2, 2, '#ffffff');
      px(8, -11 + grazeDip, 1, 2, '#1c1917');
    } else if (mob.kind === 'sheep') {
      const wool = mob.variant || '#f5f5f4';
      const woolShade = mob.variant === '#f9a8d4' ? '#f472b6' : '#d6d3d1';
      // Legs
      px(-6 + legSwing, -4, 2, 4, '#bfa38a');
      px(3 - legSwing, -4, 2, 4, '#bfa38a');
      // Fluffy Wool Body
      px(-8, -13, 14, 9, wool);
      px(-8, -6, 14, 2, woolShade);
      // Head
      px(4, -13 + grazeDip, 6, 6, '#d6bba2');
      px(4, -14 + grazeDip, 6, 2, wool);
      // Eye
      px(8, -11 + grazeDip, 2, 1, '#1c1917');
      if (mob.state === 'graze' && Math.sin(mob.animPhase * 4) > 0) {
        px(9, -3, 2, 2, '#58a832'); // Grass crumb
      }
    } else if (mob.kind === 'cow') {
      // Legs
      px(-7 + legSwing, -5, 3, 5, '#4a3525');
      px(3 - legSwing, -5, 3, 5, '#4a3525');
      // Body + white spots
      px(-8, -14, 15, 9, '#5c402c');
      px(-5, -13, 5, 4, '#e7e5e4');
      px(1, -9, 4, 3, '#e7e5e4');
      // Head + horns
      px(5, -16 + grazeDip, 7, 7, '#5c402c');
      px(6, -18 + grazeDip, 2, 2, '#a8a29e');
      px(10, -11 + grazeDip, 2, 2, '#d6d3d1'); // Muzzle
      px(9, -14 + grazeDip, 2, 2, '#ffffff');
      px(10, -14 + grazeDip, 1, 2, '#111111');
    } else if (mob.kind === 'chicken') {
      // Feet
      px(-2 + legSwing, -3, 2, 3, '#eab308');
      px(1 - legSwing, -3, 2, 3, '#eab308');
      // Body
      px(-4, -8, 8, 5, '#ffffff');
      const flap = mob.hopY < 0 ? -2 : 0;
      px(-2, -7 + flap, 4, 3, '#e5e7eb'); // Wing
      // Head
      px(2, -12, 4, 5, '#ffffff');
      px(6, -10, 2, 2, '#facc15'); // Beak
      px(5, -8, 2, 2, '#ef4444'); // Red wattle
      px(4, -11, 1, 1, '#111111'); // Eye
    } else if (mob.kind === 'fox') {
      // Paws
      px(-5 + legSwing, -3, 2, 3, '#292524');
      px(3 - legSwing, -3, 2, 3, '#292524');
      // Fluffy tail
      px(-11, -7, 6, 3, '#ea580c');
      px(-12, -7, 3, 3, '#ffffff');
      // Body
      px(-6, -8, 11, 5, '#f97316');
      px(1, -5, 4, 2, '#fff7ed');
      // Head + ears
      px(3, -11, 6, 5, '#f97316');
      px(4, -13, 2, 2, '#292524');
      px(8, -8, 3, 2, '#fff7ed');
      px(10, -8, 1, 1, '#1c1917');
      px(7, -10, 1, 1, '#1c1917');
    } else if (mob.kind === 'wolf') {
      // Legs
      px(-6 + legSwing, -4, 2, 4, '#a1a1aa');
      px(3 - legSwing, -4, 2, 4, '#a1a1aa');
      // Tail
      px(-10, -10, 4, 2, '#d4d4d8');
      // Body + mane
      px(-6, -10, 11, 6, '#d4d4d8');
      px(2, -11, 4, 7, '#e4e4e7');
      // Red tamed collar!
      px(4, -10, 2, 5, '#ef4444');
      // Head
      px(5, -13, 6, 5, '#d4d4d8');
      px(6, -15, 2, 2, '#a1a1aa');
      px(10, -10, 2, 2, '#52525b');
      px(8, -12, 1, 1, '#18181b');
    } else if (mob.kind === 'creeper') {
      // Classic green blocky Creeper strolling peacefully
      px(-3 + legSwing, -5, 3, 5, '#2d7a22');
      px(1 - legSwing, -5, 3, 5, '#3b9c2d');
      px(-3, -14, 7, 9, '#49b837');
      px(-4, -21, 9, 7, '#58cc43');
      // Iconic face
      px(-1, -19, 2, 2, '#142610');
      px(2, -19, 2, 2, '#142610');
      px(0, -17, 3, 2, '#142610');
      px(-1, -16, 1, 2, '#142610');
      px(3, -16, 1, 2, '#142610');
    } else if (mob.kind === 'bee') {
      // Chubby blocky Minecraft bee!
      const wingY = Math.sin(mob.animPhase * 4.5) > 0 ? -9 : -7;
      px(-3, wingY, 6, 3, 'rgba(224, 242, 254, 0.85)'); // Buzzing wings
      px(-5, -6, 10, 6, '#facc15');
      px(-3, -6, 2, 6, '#27272a'); // Stripes
      px(1, -6, 2, 6, '#27272a');
      px(4, -5, 2, 2, '#38bdf8'); // Cute blue eye
      px(5, -7, 2, 1, '#27272a'); // Antenna
    } else if (mob.kind === 'parrot') {
      const isBlue = mob.variant === 'blue';
      const bodyCol = isBlue ? '#2563eb' : '#ef4444';
      const wingCol = isBlue ? '#facc15' : '#3b82f6';
      const wingFlap = Math.round(Math.sin(mob.animPhase * 2.5) * 3);
      px(-6, -4, 4, 2, wingCol); // Tail
      px(-3, -6, 7, 4, bodyCol); // Body
      px(-1, -8 + wingFlap, 4, 4, wingCol); // Flapping wing
      px(3, -9, 4, 4, bodyCol); // Head
      px(7, -7, 2, 2, '#facc15'); // Beak
      px(5, -8, 1, 1, '#111111');
    } else if (mob.kind === 'ghast') {
      // Giant floating Nether Ghast
      px(-9, -18, 18, 16, '#f4f4f5');
      px(-9, -5, 18, 3, '#d4d4d8');
      // Tear streaks & eyes
      px(-5, -13, 3, 2, '#3f3f46');
      px(2, -13, 3, 2, '#3f3f46');
      px(-4, -11, 2, 4, '#a1a1aa');
      px(3, -11, 2, 4, '#a1a1aa');
      // Mouth (occasional fire-charge flash)
      const angry = Math.sin(mob.animPhase * 0.25) > 0.88;
      px(-2, -9, 4, angry ? 4 : 2, angry ? '#ef4444' : '#52525b');
      // Waving tentacles
      for (let t = -7; t <= 7; t += 4) {
        const len = 5 + Math.round(Math.sin(mob.animPhase + t) * 2);
        px(t, -2, 2, len, '#e4e4e7');
      }
    } else if (mob.kind === 'strider') {
      // Cute Nether Strider
      px(-4 + legSwing, -5, 3, 5, '#4c3a4d');
      px(2 - legSwing, -5, 3, 5, '#4c3a4d');
      px(-6, -14, 12, 9, '#b83b4a');
      px(-6, -14, 12, 2, '#d45060');
      // Shivering side hairs
      px(-8, -12, 2, 2, '#d4d4d8');
      px(-8, -9, 2, 2, '#d4d4d8');
      // Eyes
      px(3, -11, 2, 2, '#18181b');
      px(3, -12, 2, 1, '#f4f4f5');
    } else if (mob.kind === 'magma_cube') {
      const stretch = mob.hopY < -2 ? 2 : 0;
      px(-5, -11 - stretch * 2, 10, 3, '#3b1515');
      px(-5, -8 - stretch, 10, 2 + stretch, '#ff6b00'); // Glowing core!
      px(-5, -6, 10, 3, '#4a1919');
      px(-5, -3, 10, 3, '#2b0f0f');
      // Glowing eyes
      px(1, -10 - stretch * 2, 2, 2, '#fde047');
    } else if (mob.kind === 'blaze') {
      // Floating Blaze with spinning golden rods
      px(-4, -12, 8, 8, '#f59e0b');
      px(-3, -11, 6, 6, '#fbbf24');
      px(0, -9, 2, 2, '#fef08a');
      px(3, -9, 1, 2, '#fef08a');
      for (let r = 0; r < 4; r++) {
        const ang = mob.animPhase * 0.9 + (r * Math.PI) / 2;
        const rx = Math.round(Math.cos(ang) * 7);
        const ry = Math.round(Math.sin(ang) * 3) - 3;
        px(rx - 1, ry, 2, 6, '#fde047');
      }
    } else if (mob.kind === 'hoglin') {
      px(-7 + legSwing, -5, 3, 5, '#8c4b3e');
      px(3 - legSwing, -5, 3, 5, '#8c4b3e');
      px(-8, -14, 15, 9, '#b56352');
      px(-6, -16, 10, 2, '#f4f4f5'); // Mohawk
      px(4, -14, 7, 8, '#a35546');
      px(10, -11, 3, 2, '#fef3c7'); // Tusk
      px(8, -12, 2, 2, '#ffffff');
      px(9, -12, 1, 2, '#1c1917');
    }

    ctx.restore();
  }

  function drawPixelHeart(x, y, color, alpha) {
    worldCtx.save();
    worldCtx.globalAlpha = Math.max(0, Math.min(1, alpha));
    const cx = Math.round(x);
    const cy = Math.round(y);
    px(cx - 3, cy - 2, 2, 2, color);
    px(cx + 1, cy - 2, 2, 2, color);
    px(cx - 3, cy, 6, 2, color);
    px(cx - 2, cy + 2, 4, 1, color);
    px(cx - 1, cy + 3, 2, 1, color);
    worldCtx.restore();
  }

  function renderWorldFrame() {
    if (!worldCtx) return;
    worldCtx.clearRect(0, 0, world.w, world.h);

    drawSkyAndMountains();
    drawGround();

    // Draw mobs sorted slightly by y
    for (const mob of world.mobs) {
      drawMob(mob);
    }

    // Draw ambient particles
    for (const p of world.ambient) {
      worldCtx.save();
      worldCtx.globalAlpha = 0.72;
      px(p.x, p.y, 1, 1, p.color);
      worldCtx.restore();
    }

    // Draw floating hearts
    for (const ht of world.hearts) {
      drawPixelHeart(ht.x, ht.y, ht.color, ht.life);
    }
  }

  function startWorldLoop() {
    if (!worldCtx) return;
    const reducedMotion =
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      renderWorldFrame();
      return;
    }

    world.lastFrame = performance.now();
    const loop = (now) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - world.lastFrame) / 1000));
      world.lastFrame = now;
      updateWorld(dt);
      renderWorldFrame();
      world.rafId = requestAnimationFrame(loop);
    };
    world.rafId = requestAnimationFrame(loop);
  }

  // =========================================================
  // PROCEDURAL 16x16 MINECRAFT BLOCK TEXTURE GENERATOR
  // =========================================================
  const blockTextureUrls = new Map();

  function seededRandom(seed) {
    let s = seed % 2147483647;
    if (s <= 0) s += 2147483646;
    return () => {
      s = (s * 16807) % 2147483647;
      return (s - 1) / 2147483646;
    };
  }

  function generateBlockTexture(key) {
    const size = 16;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';

    const rand = seededRandom(typeof key === 'number' ? key * 97 + 13 : 99991);

    function fillNoise(palette) {
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          ctx.fillStyle = palette[Math.floor(rand() * palette.length)];
          ctx.fillRect(x, y, 1, 1);
        }
      }
    }

    function sprinkleOre(orePalette, clusters) {
      for (let c = 0; c < clusters; c++) {
        const cx = 2 + Math.floor(rand() * 11);
        const cy = 2 + Math.floor(rand() * 11);
        const pixels = [
          [0, 0], [1, 0], [0, 1], [1, 1],
          [rand() < 0.5 ? -1 : 2, rand() < 0.5 ? 0 : 1],
        ];
        pixels.forEach(([dx, dy]) => {
          const pxPos = cx + dx;
          const pyPos = cy + dy;
          if (pxPos >= 1 && pxPos < size - 1 && pyPos >= 1 && pyPos < size - 1) {
            ctx.fillStyle = orePalette[Math.floor(rand() * orePalette.length)];
            ctx.fillRect(pxPos, pyPos, 1, 1);
          }
        });
      }
    }

    if (key === 2) {
      fillNoise(['#79553a', '#6d4c33', '#876042', '#5f422b', '#8f6948']);
      const greens = ['#5ea832', '#6ec03b', '#4d8f28', '#78cc43'];
      for (let x = 0; x < size; x++) {
        const depth = 4 + Math.floor(rand() * 3);
        for (let y = 0; y < depth; y++) {
          ctx.fillStyle = greens[Math.floor(rand() * greens.length)];
          ctx.fillRect(x, y, 1, 1);
        }
      }
    } else if (key === 4) {
      fillNoise(['#bc9156', '#b0844b', '#c79c60', '#a37740']);
      ctx.fillStyle = '#7c572b';
      for (let y = 0; y < size; y += 4) ctx.fillRect(0, y, size, 1);
      ctx.fillRect(7, 0, 1, 4);
      ctx.fillRect(13, 4, 1, 4);
      ctx.fillRect(4, 8, 1, 4);
      ctx.fillRect(11, 12, 1, 4);
    } else if (key === 8) {
      fillNoise(['#828282', '#757575', '#919191', '#696969', '#9b9b9b']);
      ctx.fillStyle = '#4e4e4e';
      ctx.fillRect(0, 5, size, 1);
      ctx.fillRect(0, 11, size, 1);
      ctx.fillRect(5, 0, 1, 6);
      ctx.fillRect(11, 5, 1, 6);
      ctx.fillRect(7, 11, 1, 5);
    } else if (key === 16) {
      fillNoise(['#7d7d7d', '#737373', '#878787', '#6c6c6c']);
      sprinkleOre(['#1f1f1f', '#2b2b2b', '#141414', '#383838'], 7);
    } else if (key === 32) {
      fillNoise(['#808080', '#767676', '#8a8a8a', '#6e6e6e']);
      sprinkleOre(['#d8af93', '#e8c4aa', '#b68c72', '#f0d5c1'], 7);
    } else if (key === 64) {
      fillNoise(['#7e7e7e', '#747474', '#898989', '#6c6c6c']);
      sprinkleOre(['#fcee4b', '#e5b822', '#fff799', '#c48f0f'], 8);
    } else if (key === 128) {
      fillNoise(['#777777', '#6d6d6d', '#828282', '#646464']);
      sprinkleOre(['#ff1e1e', '#d41313', '#ff6363', '#a80c0c'], 9);
    } else if (key === 256) {
      fillNoise(['#1c44b8', '#2452d6', '#16389c', '#3466e8', '#143085']);
      sprinkleOre(['#5a8cff', '#0f266e'], 5);
    } else if (key === 512) {
      fillNoise(['#19b859', '#22cc66', '#149e4b']);
      ctx.fillStyle = '#63f59d';
      ctx.fillRect(2, 2, 12, 2);
      ctx.fillRect(2, 2, 2, 12);
      ctx.fillStyle = '#0f7a39';
      ctx.fillRect(2, 12, 12, 2);
      ctx.fillRect(12, 2, 2, 12);
      ctx.fillStyle = '#48e686';
      ctx.fillRect(5, 5, 6, 6);
    } else if (key === 1024) {
      fillNoise(['#39d6d6', '#4be3e3', '#2cc2c2', '#6ef0f0']);
      ctx.fillStyle = '#a8ffff';
      ctx.fillRect(2, 2, 10, 2);
      ctx.fillRect(2, 2, 2, 10);
      ctx.fillStyle = '#189a9e';
      ctx.fillRect(3, 13, 11, 2);
      ctx.fillRect(13, 3, 2, 11);
    } else if (key === 2048) {
      fillNoise(['#423747', '#352b3a', '#4f4254', '#2b2230']);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(1, 1, 14, 1);
      ctx.fillRect(1, 14, 14, 1);
      ctx.fillRect(1, 1, 1, 14);
      ctx.fillRect(14, 1, 1, 14);
      sprinkleOre(['#c084fc', '#e879f9', '#fde047'], 5);
    } else if (key === 4096) {
      fillNoise(['#1d0d2e', '#28133d', '#150821', '#32194d']);
      sprinkleOre(['#a855f7', '#d946ef', '#7e22ce'], 7);
    } else if (key === 8192) {
      fillNoise(['#0b3d3b', '#0f5451', '#072a29', '#146965']);
      sprinkleOre(['#2dd4bf', '#99f6e4', '#c084fc'], 8);
    } else {
      fillNoise(['#c97336', '#b8642a', '#d98245']);
      ctx.fillStyle = '#4d4d4d';
      ctx.fillRect(3, 3, 10, 10);
      ctx.fillStyle = '#2dd4bf';
      ctx.fillRect(5, 5, 2, 2);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(9, 5, 2, 2);
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(7, 9, 2, 2);
    }

    return canvas.toDataURL();
  }

  function initBlockTextures() {
    const keys = [2, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048, 4096, 8192, 'super'];
    keys.forEach((key) => {
      blockTextureUrls.set(key, generateBlockTexture(key));
    });
  }

  function getBlockMeta(value) {
    return BLOCK_META[value] || BLOCK_META.super;
  }

  function getBlockTextureUrl(value) {
    return blockTextureUrls.get(value) || blockTextureUrls.get('super') || '';
  }

  // =========================================================
  // MINECRAFT PROCEDURAL SOUND ENGINE (Web Audio API)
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

  function playBlockPlaceSound(pitchDelta = 0) {
    const ctx = ensureAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(140 + pitchDelta, now);
    osc.frequency.exponentialRampToValueAtTime(62, now + 0.055);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(700, now);

    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  function playXpOrbSound(highestVal, mergeCount) {
    const ctx = ensureAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const xpScale = [587.33, 659.25, 783.99, 880.0, 987.77, 1174.66, 1318.51, 1567.98, 1760.0, 1975.53];
    const idx = Math.max(0, Math.min(xpScale.length - 1, Math.round(Math.log2(highestVal)) - 2));
    const baseFreq = xpScale[idx];

    const notes = mergeCount >= 2 ? [baseFreq, baseFreq * 1.25, baseFreq * 1.5] : [baseFreq, baseFreq * 1.12];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      const start = now + i * 0.045;
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.085, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.22);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.24);
    });
  }

  function playGameOverSound() {
    const ctx = ensureAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    [220, 174.61, 130.81].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      const start = now + i * 0.1;
      osc.frequency.setValueAtTime(freq, start);

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(600, start);

      gain.gain.setValueAtTime(0.075, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.2);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.22);
    });
  }

  // =========================================================
  // BOARD BLOCK-DEBRIS & XP ORB PARTICLES (CANVAS)
  // =========================================================
  const particles = [];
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
    const pad = parseFloat(boardStyle.paddingLeft) || 10;
    const gap = parseFloat(getComputedStyle(gridBackgroundEl).gap) || 8;
    const innerWidth = gameBoardEl.clientWidth - pad * 2;
    const cellSize = (innerWidth - gap * (GRID_SIZE - 1)) / GRID_SIZE;
    return {
      x: pad + col * (cellSize + gap) + cellSize / 2,
      y: pad + row * (cellSize + gap) + cellSize / 2,
    };
  }

  function spawnBlockParticles(row, col, value, isCascade) {
    if (!fxCtx) return;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const { x, y } = getCellCenterPixels(row, col);
    const meta = getBlockMeta(value);
    const debrisCount = isCascade ? 14 : 8;

    for (let i = 0; i < debrisCount; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 1.4 + Math.random() * (isCascade ? 3.5 : 2.3);
      particles.push({
        x: x + (Math.random() - 0.5) * 18,
        y: y + (Math.random() - 0.5) * 18,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 1.6,
        gravity: 0.16,
        size: 5 + Math.floor(Math.random() * 4),
        alpha: 1,
        decay: 0.028 + Math.random() * 0.015,
        color: meta.particle,
      });
    }

    const orbCount = isCascade ? 6 : 3;
    for (let i = 0; i < orbCount; i++) {
      particles.push({
        x: x + (Math.random() - 0.5) * 20,
        y: y + (Math.random() - 0.5) * 12,
        vx: (Math.random() - 0.5) * 1.4,
        vy: -1.4 - Math.random() * 1.6,
        gravity: -0.02,
        size: 6,
        alpha: 1,
        decay: 0.024,
        color: i % 2 === 0 ? '#80ff20' : '#facc15',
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

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vy += p.gravity;
      p.alpha -= p.decay;

      if (p.alpha <= 0.02) {
        particles.splice(i, 1);
        continue;
      }

      fxCtx.save();
      fxCtx.globalAlpha = p.alpha;
      const pxPos = Math.round(p.x - p.size / 2);
      const pyPos = Math.round(p.y - p.size / 2);

      fxCtx.fillStyle = '#141414';
      fxCtx.fillRect(pxPos - 1, pyPos - 1, p.size + 2, p.size + 2);
      fxCtx.fillStyle = p.color;
      fxCtx.fillRect(pxPos, pyPos, p.size, p.size);
      fxCtx.restore();
    }

    if (particles.length > 0) {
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

  // Dynamic 4x4 Grid Generation (TZ Criterion)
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

  // =========================================================
  // TILE RENDERING & SMOOTH ANIMATIONS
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
    const texUrl = getBlockTextureUrl(tile.value);
    if (texUrl) {
      inner.style.setProperty('--tile-tex', `url("${texUrl}")`);
    }

    const valEl = document.createElement('span');
    valEl.className = 'tile-value';
    valEl.textContent = String(tile.value);

    const nameEl = document.createElement('span');
    nameEl.className = 'tile-name';
    nameEl.textContent = getBlockMeta(tile.value).name;

    inner.appendChild(valEl);
    inner.appendChild(nameEl);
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
  // SPAWNING & CASCADE MERGING (STRICTLY PER TZ)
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
    const roll = Math.random();
    if (roll < 0.15) return 1;
    if (roll < 0.7) return 2;
    return 3;
  }

  function getRandomMoveSpawnCount() {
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

  function triggerBoardShake(direction) {
    gameBoardEl.classList.remove('shake-left', 'shake-right', 'shake-up', 'shake-down');
    void gameBoardEl.offsetWidth;
    gameBoardEl.classList.add(`shake-${direction}`);
    if (shakeTimerId !== null) clearTimeout(shakeTimerId);
    shakeTimerId = setTimeout(() => {
      gameBoardEl.classList.remove('shake-left', 'shake-right', 'shake-up', 'shake-down');
      shakeTimerId = null;
    }, 90);
  }

  function flashCascadeBanner(mergeCount, points) {
    cascadeBannerEl.textContent = `КАСКАД ×${mergeCount} · +${points} XP`;
    cascadeBannerEl.classList.add('visible');
    if (cascadeTimerId !== null) clearTimeout(cascadeTimerId);
    cascadeTimerId = setTimeout(() => {
      cascadeBannerEl.classList.remove('visible');
      cascadeTimerId = null;
    }, 1250);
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
      playBlockPlaceSound(-30);
      return;
    }

    previousState = snapshotBeforeMove;
    grid = nextGrid;
    score += totalScoreGained;

    if (score > bestScore) {
      bestScore = score;
      saveBestScore();
    }

    const spawnedTiles = spawnTiles(getRandomMoveSpawnCount());

    animateMoveRender(consumedTiles, mergedIds, spawnedTiles);
    triggerBoardShake(direction);
    playBlockPlaceSound(totalMergeCount > 0 ? 16 : 0);

    if (totalScoreGained > 0) {
      showScoreDelta(totalScoreGained);
      playXpOrbSound(highestMergedVal, totalMergeCount);
      mergeBursts.forEach((b) => spawnBlockParticles(b.row, b.col, b.value, b.isCascade));

      // Background animals react with joyful jumps & hearts on nice merges!
      if (hasChainCascade || highestMergedVal >= 32) {
        celebrateMobsOnMerge(hasChainCascade ? 4 : 2);
      } else if (highestMergedVal >= 16) {
        celebrateMobsOnMerge(1);
      }
    }

    if (hasChainCascade || totalMergeCount >= 2) {
      flashCascadeBanner(totalMergeCount, totalScoreGained);
      statusLogEl.textContent = `Цепной крафт ×${totalMergeCount}! Получено +${totalScoreGained} XP`;
    } else if (totalScoreGained > 0) {
      const craftedName = getBlockMeta(highestMergedVal).name;
      statusLogEl.textContent = `Скрафчен блок: ${craftedName} (${highestMergedVal})`;
    } else {
      statusLogEl.textContent = `Блоки сдвинуты · Появилось новых: ${spawnedTiles.length}`;
    }

    if (!checkHasAvailableMoves()) {
      isGameOver = true;
      isScoreSaved = false;
      statusLogEl.textContent = 'Ходов больше нет! Сохраните свой рекорд.';
      playGameOverSound();
    }

    updateUI();
    saveGameState();
  }

  function undoMove() {
    if (!previousState || isGameOver || isLeaderboardOpen) return;

    grid = hydrateGridFromValues(previousState.values);
    score = previousState.score;
    previousState = null;

    playBlockPlaceSound(-12);
    statusLogEl.textContent = 'Последний ход отменён!';
    renderAllTilesFromScratch();
    updateUI();
    saveGameState();
  }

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
    cascadeBannerEl.classList.remove('visible');
    splashBadgeEl.textContent = SPLASH_TEXTS[Math.floor(Math.random() * SPLASH_TEXTS.length)];

    playBlockPlaceSound(20);
    statusLogEl.textContent = `Новый мир создан! Стартовых блоков: ${spawned.length}`;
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
    }, 740);
  }

  function updateMobileControlsVisibility() {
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

  function updateXpProgress(highestTile) {
    const power = highestTile >= 2 ? Math.round(Math.log2(highestTile)) : 0;
    const clampedPower = Math.min(11, power);
    const percent = Math.round((clampedPower / 11) * 100);
    const meta = getBlockMeta(highestTile || 2);

    xpLevelEl.textContent = String(power);
    xpBarFillEl.style.width = `${percent}%`;
    xpProgressbarEl.setAttribute('aria-valuenow', String(clampedPower));
    maxBlockLabelEl.textContent = highestTile
      ? `БЛОК: ${meta.name.toUpperCase()} (${highestTile})`
      : 'БЛОК: —';
  }

  function updateUI() {
    const highestTile = getHighestTileValue();
    currentScoreEl.textContent = String(score);
    bestScoreEl.textContent = String(bestScore);
    updateXpProgress(highestTile);

    undoBtn.disabled = !previousState || isGameOver;

    updateGameOverUI();
    updateMobileControlsVisibility();
  }

  // =========================================================
  // PERSISTENCE (localStorage)
  // =========================================================
  function saveBestScore() {
    try {
      localStorage.setItem(STORAGE_KEYS.BEST_SCORE, String(bestScore));
    } catch (_) {}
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
    } catch (_) {}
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
    } catch (_) {}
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
    playBlockPlaceSound(10);
    isLeaderboardOpen = true;
    renderLeaderboard();
    leaderboardModalEl.classList.remove('hidden');
    updateMobileControlsVisibility();
    closeLeaderboardBtn.focus();
  }

  function closeLeaderboard() {
    playBlockPlaceSound(-10);
    isLeaderboardOpen = false;
    leaderboardModalEl.classList.add('hidden');
    updateMobileControlsVisibility();
  }

  // =========================================================
  // BIOME THEME & SOUND TOGGLE
  // =========================================================
  function applyThemeUI(theme) {
    currentTheme = theme;
    document.documentElement.setAttribute('data-theme', theme);
    const isNether = theme === 'nether';
    overworldIcon.classList.toggle('hidden', isNether);
    netherIcon.classList.toggle('hidden', !isNether);
    biomeSubtitleEl.textContent = isNether
      ? 'Биом: Незер · Гасты, лавомерки и ифриты'
      : 'Биом: Верхний мир · Живой пиксельный луг';
  }

  function initTheme() {
    let theme = 'overworld';
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.THEME);
      if (saved === 'nether' || saved === 'overworld') {
        theme = saved;
      }
    } catch (_) {}
    applyThemeUI(theme);
  }

  function toggleTheme() {
    playBlockPlaceSound(18);
    const next = currentTheme === 'nether' ? 'overworld' : 'nether';
    applyThemeUI(next);
    rebuildWorldScene();
    renderWorldFrame();
    statusLogEl.textContent = next === 'nether' ? 'Портал открыт: Незер!' : 'Возвращение в Верхний мир!';
    try {
      localStorage.setItem(STORAGE_KEYS.THEME, next);
    } catch (_) {}
  }

  function syncSoundUI() {
    soundBtn.setAttribute('aria-pressed', String(isSoundEnabled));
    soundOnIcon.classList.toggle('hidden', !isSoundEnabled);
    soundOffIcon.classList.toggle('hidden', isSoundEnabled);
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

  function toggleSound() {
    isSoundEnabled = !isSoundEnabled;
    syncSoundUI();
    if (isSoundEnabled) {
      playXpOrbSound(64, 1);
      statusLogEl.textContent = 'Звуки нотного блока включены';
    } else {
      statusLogEl.textContent = 'Звуки выключены';
    }
    try {
      localStorage.setItem(STORAGE_KEYS.SOUND, isSoundEnabled ? '1' : '0');
    } catch (_) {}
  }

  // =========================================================
  // EVENT HANDLERS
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
      playBlockPlaceSound(-30);
      return;
    }

    nameErrorEl.classList.add('hidden');
    addLeaderboardEntry(playerName, score);
    isScoreSaved = true;

    playXpOrbSound(1024, 3);
    celebrateMobsOnMerge(5);
    statusLogEl.textContent = `Рекорд игрока ${playerName} записан в книгу!`;
    updateUI();
    saveGameState();
  }

  function bindEvents() {
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', () => {
      resizeFxCanvas();
      resizeWorldCanvas();
    });

    // Click/tap open background to pet animals & spawn pixel hearts
    document.addEventListener('pointerdown', (event) => {
      if (isLeaderboardOpen) return;
      if (event.target.closest('.mc-window, .mc-modal')) return;
      interactWithWorldAt(event.clientX, event.clientY);
    });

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

    mobileControlsEl.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-dir]');
      if (!btn) return;
      move(btn.dataset.dir);
    });

    gameBoardEl.addEventListener('touchstart', handleTouchStart, { passive: true });
    gameBoardEl.addEventListener('touchend', handleTouchEnd, { passive: true });
  }

  // =========================================================
  // INITIALIZATION
  // =========================================================
  function init() {
    initBlockTextures();
    initTheme();
    initSoundSetting();
    buildGridBackground();
    bestScore = loadBestScore();

    const restored = loadGameState();
    if (restored) {
      statusLogEl.textContent = isGameOver
        ? 'Игра завершена. Сохраните рекорд или начните заново.'
        : 'Сохранённый мир загружен!';
      renderAllTilesFromScratch();
      updateUI();
    } else {
      startNewGame();
    }

    resizeFxCanvas();
    resizeWorldCanvas();
    startWorldLoop();
    bindEvents();
  }

  init();
})();
