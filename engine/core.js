/*
 * ZERO TOLERANCE // EUROPA-1 — engine/core.js
 * Core namespace, shared constants, utilities and the data-driven level compiler.
 *
 * Nothing in this file knows about any specific level. Levels live in /levels
 * and are plain data objects registered with ZT.Levels.register().
 */
(function () {
  'use strict';

  const ZT = (window.ZT = window.ZT || {});
  ZT.VERSION = '1.0.0';

  /* ------------------------------------------------------------------ */
  /*  Global tuning                                                      */
  /* ------------------------------------------------------------------ */
  ZT.CONFIG = {
    // The render buffer is always 16:9. Quality presets pick the internal width.
    QUALITY: {
      low: { width: 480, height: 270, label: '480p' },
      medium: { width: 640, height: 360, label: '640p' },
      high: { width: 800, height: 450, label: '800p' }
    },
    BASE_FOV_PLANE: 0.82,       // camera plane length -> ~79 degree horizontal FOV
    SHADE_LEVELS: 20,           // pre-baked light levels per texture
    PICKUP_RADIUS: 0.68,
    PLAYER_RADIUS: 0.24,
    INTERACT_RANGE: 1.7,
    LOCK_COLORS: { red: '#ff4d3d', blue: '#4d9bff', gold: '#ffd04d' },
    ENEMY_KINDS: ['skitter', 'trooper', 'spitter', 'brute', 'warden'],
    ITEM_KINDS: [
      'medkit', 'armor', 'key_red', 'key_blue', 'key_gold',
      'ammo_rifle', 'ammo_shells', 'ammo_rail', 'ammo_cells',
      'weapon_rifle', 'weapon_shotgun', 'weapon_rail', 'weapon_plasma'
    ],
    KEY_ITEMS: { key_red: 'red', key_blue: 'blue', key_gold: 'gold' },
    MUSIC_MOODS: ['title', 'europa', 'cryo', 'reactor', 'command']
  };

  /* ------------------------------------------------------------------ */
  /*  Small utilities                                                    */
  /* ------------------------------------------------------------------ */
  const U = (ZT.Util = {
    clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; },
    lerp(a, b, t) { return a + (b - a) * t; },
    // Frame-rate independent exponential smoothing.
    damp(a, b, lambda, dt) { return a + (b - a) * (1 - Math.exp(-lambda * dt)); },
    TAU: Math.PI * 2,
    deg2rad(d) { return (d * Math.PI) / 180; },
    normAngle(a) {
      a = a % U.TAU;
      if (a > Math.PI) a -= U.TAU;
      if (a < -Math.PI) a += U.TAU;
      return a;
    },
    angleDelta(a, b) { return U.normAngle(b - a); },
    dist(ax, ay, bx, by) { return Math.hypot(bx - ax, by - ay); },
    dist2(ax, ay, bx, by) { const dx = bx - ax, dy = by - ay; return dx * dx + dy * dy; },
    formatTime(sec) {
      sec = Math.max(0, Math.floor(sec));
      const m = Math.floor(sec / 60), s = sec % 60;
      return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
    },
    pad2(n) { return String(n).padStart(2, '0'); },
    deepClone(o) { return JSON.parse(JSON.stringify(o)); },
    // Deterministic PRNG (mulberry32) for repeatable procedural art.
    rng(seed) {
      let a = seed >>> 0;
      return function () {
        a |= 0; a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    },
    gauss() {
      // Approximate normal distribution in [-1, 1].
      return (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
    },
    slug(str) {
      return String(str || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'level';
    },
    esc(str) {
      return String(str == null ? '' : str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    },
    // Pack an (r,g,b,a) colour into the little-endian Uint32 layout used by ImageData.
    rgba(r, g, b, a) {
      return (((a === undefined ? 255 : a) & 255) << 24) | ((b & 255) << 16) | ((g & 255) << 8) | (r & 255);
    },
    hexToRgb(hex) {
      if (Array.isArray(hex)) return hex;
      let h = String(hex || '#ffffff').replace('#', '');
      if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
      const n = parseInt(h, 16);
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    },
    hexToPacked(hex, a) {
      const c = U.hexToRgb(hex);
      return U.rgba(c[0], c[1], c[2], a === undefined ? 255 : a);
    },
    mixHex(h1, h2, t) {
      const a = U.hexToRgb(h1), b = U.hexToRgb(h2);
      const m = (i) => Math.round(a[i] + (b[i] - a[i]) * t);
      return '#' + [m(0), m(1), m(2)].map((v) => v.toString(16).padStart(2, '0')).join('');
    }
  });

  /* ------------------------------------------------------------------ */
  /*  Tile presets                                                       */
  /*  A level's `tiles` map can reference these by name or override     */
  /*  individual fields with an object.                                  */
  /* ------------------------------------------------------------------ */
  ZT.TILE_PRESETS = {
    plain: {},
    hull: { wall: 'hull' },
    hull_light: { wall: 'hull_light' },
    hull_dark: { wall: 'hull_dark' },
    hazard_wall: { wall: 'hazard_wall' },
    emblem: { wall: 'emblem' },
    lab: { wall: 'lab' },
    cryo: { wall: 'cryo' },
    reactor: { wall: 'reactor' },
    tech: { wall: 'tech' },
    hive: { wall: 'hive' },
    door: { wall: 'door', door: true },
    door_red: { wall: 'door_red', door: true, locked: 'red' },
    door_blue: { wall: 'door_blue', door: true, locked: 'blue' },
    door_gold: { wall: 'door_gold', door: true, locked: 'gold' },
    exit: { exit: true, floor: 'floor_exit' },
    grate: { floor: 'floor_grate' },
    hazard_floor: { floor: 'floor_hazard', hazard: 8 },
    acid: { floor: 'floor_acid', hazard: 14 }
  };

  ZT.DEFAULT_ENVIRONMENT = {
    floor: 'floor_metal',
    ceiling: 'ceil_metal',
    ambient: 0.82,
    fogColor: [8, 14, 22],
    fogDensity: 0.075,
    fogStrength: 0.62
  };

  /* ------------------------------------------------------------------ */
  /*  Level validation + compilation                                     */
  /* ------------------------------------------------------------------ */
  function isFiniteNum(v) { return typeof v === 'number' && isFinite(v); }

  function resolveTileSpec(char, value, env, errors) {
    let base = {};
    if (typeof value === 'string') {
      if (!ZT.TILE_PRESETS[value]) {
        errors.push(`Tile '${char}': unknown preset '${value}'.`);
        return null;
      }
      base = Object.assign({}, ZT.TILE_PRESETS[value]);
    } else if (value && typeof value === 'object') {
      if (value.preset) {
        if (!ZT.TILE_PRESETS[value.preset]) {
          errors.push(`Tile '${char}': unknown preset '${value.preset}'.`);
          return null;
        }
        base = Object.assign({}, ZT.TILE_PRESETS[value.preset]);
      }
      base = Object.assign(base, value);
      delete base.preset;
    } else if (value === null || value === undefined) {
      base = {};
    } else {
      errors.push(`Tile '${char}': definition must be a preset name or an object.`);
      return null;
    }

    const spec = {
      char,
      wall: base.wall || null,
      floor: base.floor || env.floor,
      ceiling: base.ceiling || env.ceiling,
      door: !!base.door,
      locked: null,
      exit: !!base.exit,
      hazard: Math.max(0, Number(base.hazard) || 0)
    };

    if (base.locked) {
      if (!ZT.CONFIG.LOCK_COLORS[base.locked]) {
        errors.push(`Tile '${char}': locked must be 'red', 'blue' or 'gold'.`);
      } else {
        spec.locked = base.locked;
        if (!spec.wall) spec.wall = 'door_' + spec.locked;
        spec.door = true;
      }
    }
    if (spec.wall && spec.wall.startsWith('door')) spec.door = true;
    if (spec.exit) spec.door = false;

    const art = ZT.Art;
    if (art) {
      if (spec.wall && !art.hasTexture(spec.wall)) errors.push(`Tile '${char}': unknown wall texture '${spec.wall}'.`);
      if (!art.hasTexture(spec.floor)) errors.push(`Tile '${char}': unknown floor texture '${spec.floor}'.`);
      if (!art.hasTexture(spec.ceiling)) errors.push(`Tile '${char}': unknown ceiling texture '${spec.ceiling}'.`);
    }
    return spec;
  }

  function compileLevel(raw) {
    const errors = [];
    const warnings = [];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { errors: ['Level must be a JSON object.'], warnings };
    }
    if (raw.schema !== undefined && raw.schema !== 1) warnings.push('Unknown schema version; expected 1. Trying anyway.');
    if (typeof raw.id !== 'string' || !raw.id.trim()) errors.push("Missing 'id' (a short unique string).");
    if (typeof raw.name !== 'string' || !raw.name.trim()) errors.push("Missing 'name' (display title).");

    const rowsIn = raw.rows;
    if (!Array.isArray(rowsIn) || rowsIn.length < 3) {
      errors.push("'rows' must be an array of map strings (at least 3 rows).");
    }
    if (errors.length) return { errors, warnings };

    const H = rowsIn.length;
    const W = typeof rowsIn[0] === 'string' ? rowsIn[0].length : 0;
    if (W < 3) errors.push('Map is too narrow.');
    if (W > 64 || H > 64) errors.push('Map is too large (maximum 64 x 64 tiles).');
    for (let y = 0; y < H; y++) {
      if (typeof rowsIn[y] !== 'string') { errors.push(`Row ${y} is not a string.`); continue; }
      if (rowsIn[y].length !== W) errors.push(`Row ${y} has length ${rowsIn[y].length}; expected ${W}. All rows must be the same length.`);
    }
    if (errors.length) return { errors, warnings };

    // Environment
    const envSrc = Object.assign({}, ZT.DEFAULT_ENVIRONMENT, raw.environment || {});
    const env = {
      floor: envSrc.floor,
      ceiling: envSrc.ceiling,
      ambient: U.clamp(Number(envSrc.ambient), 0.3, 1.2) || 0.82,
      fogColor: Array.isArray(envSrc.fogColor) && envSrc.fogColor.length >= 3
        ? [U.clamp(+envSrc.fogColor[0] | 0, 0, 255), U.clamp(+envSrc.fogColor[1] | 0, 0, 255), U.clamp(+envSrc.fogColor[2] | 0, 0, 255)]
        : ZT.DEFAULT_ENVIRONMENT.fogColor.slice(),
      fogDensity: U.clamp(isFiniteNum(envSrc.fogDensity) ? envSrc.fogDensity : 0.075, 0.01, 0.35),
      fogStrength: U.clamp(isFiniteNum(envSrc.fogStrength) ? envSrc.fogStrength : 0.62, 0, 1)
    };
    if (ZT.Art) {
      if (!ZT.Art.hasTexture(env.floor)) errors.push(`Environment floor texture '${env.floor}' does not exist.`);
      if (!ZT.Art.hasTexture(env.ceiling)) errors.push(`Environment ceiling texture '${env.ceiling}' does not exist.`);
    }

    // Tiles: '.' is always available as plain floor unless overridden.
    const tileSource = Object.assign({ '.': 'plain' }, raw.tiles || {});
    const tileSpecs = [];
    const charToTile = {};
    for (const ch of Object.keys(tileSource)) {
      if (ch.length !== 1) { errors.push(`Tile key '${ch}' must be a single character.`); continue; }
      const spec = resolveTileSpec(ch, tileSource[ch], env, errors);
      if (spec) {
        spec.id = tileSpecs.length;
        spec.wallIndex = spec.wall ? ZT.Art.indexOf(spec.wall) : -1;
        spec.floorIndex = ZT.Art.indexOf(spec.floor);
        spec.ceilIndex = ZT.Art.indexOf(spec.ceiling);
        charToTile[ch] = spec.id;
        tileSpecs.push(spec);
      }
    }

    // Cells
    const cells = new Uint8Array(W * H);
    const badChars = {};
    for (let y = 0; y < H; y++) {
      const row = rowsIn[y];
      for (let x = 0; x < W; x++) {
        const ch = row[x];
        if (charToTile[ch] === undefined) {
          if (!badChars[ch]) badChars[ch] = { x, y };
          cells[y * W + x] = 0;
        } else {
          cells[y * W + x] = charToTile[ch];
        }
      }
    }
    for (const ch of Object.keys(badChars)) {
      errors.push(`Unknown tile character '${ch}' at column ${badChars[ch].x}, row ${badChars[ch].y}. Add it to 'tiles'.`);
    }

    // Start
    const startIn = raw.start || {};
    const start = {
      x: Number(startIn.x), y: Number(startIn.y),
      angle: isFiniteNum(Number(startIn.angle)) ? Number(startIn.angle) : 0
    };
    if (!isFiniteNum(start.x) || !isFiniteNum(start.y)) {
      errors.push("Missing 'start' position, e.g. { \"x\": 2.5, \"y\": 2.5, \"angle\": 0 }.");
    } else if (start.x < 0 || start.y < 0 || start.x >= W || start.y >= H) {
      errors.push('Start position is outside the map.');
    } else {
      const sp = tileSpecs[cells[Math.floor(start.y) * W + Math.floor(start.x)]];
      if (!sp || sp.wall || sp.door) errors.push('Start position must be on a walkable floor tile.');
      if (sp && sp.hazard) warnings.push('Start position is on a hazard tile.');
    }

    // Entities
    const enemies = [];
    const items = [];
    if (raw.enemies !== undefined && !Array.isArray(raw.enemies)) errors.push("'enemies' must be an array.");
    if (raw.items !== undefined && !Array.isArray(raw.items)) errors.push("'items' must be an array.");
    (Array.isArray(raw.enemies) ? raw.enemies : []).forEach((e, i) => {
      if (!e || typeof e !== 'object') { errors.push(`Enemy #${i} is not an object.`); return; }
      if (!ZT.CONFIG.ENEMY_KINDS.includes(e.kind)) { errors.push(`Enemy #${i}: unknown kind '${e.kind}'. Use one of: ${ZT.CONFIG.ENEMY_KINDS.join(', ')}.`); return; }
      if (!isFiniteNum(Number(e.x)) || !isFiniteNum(Number(e.y))) { errors.push(`Enemy #${i} (${e.kind}) needs numeric x and y.`); return; }
      if (e.drop && !ZT.CONFIG.ITEM_KINDS.includes(e.drop)) { errors.push(`Enemy #${i}: unknown drop item '${e.drop}'.`); return; }
      enemies.push({
        kind: e.kind, x: Number(e.x), y: Number(e.y),
        angle: isFiniteNum(Number(e.angle)) ? Number(e.angle) : null,
        drop: e.drop || null
      });
    });
    (Array.isArray(raw.items) ? raw.items : []).forEach((it, i) => {
      if (!it || typeof it !== 'object') { errors.push(`Item #${i} is not an object.`); return; }
      if (!ZT.CONFIG.ITEM_KINDS.includes(it.kind)) { errors.push(`Item #${i}: unknown kind '${it.kind}'. Use one of: ${ZT.CONFIG.ITEM_KINDS.join(', ')}.`); return; }
      if (!isFiniteNum(Number(it.x)) || !isFiniteNum(Number(it.y))) { errors.push(`Item #${i} (${it.kind}) needs numeric x and y.`); return; }
      items.push({ kind: it.kind, x: Number(it.x), y: Number(it.y), amount: isFiniteNum(Number(it.amount)) ? Number(it.amount) : null });
    });
    if (enemies.length > 80) warnings.push('More than 80 enemies: performance or difficulty may suffer.');

    // Music + metadata
    const music = raw.music || 'europa';
    if (!ZT.CONFIG.MUSIC_MOODS.includes(music)) warnings.push(`Unknown music mood '${music}'; falling back to 'europa'.`);
    let briefing = raw.briefing || [];
    if (typeof briefing === 'string') briefing = [briefing];
    if (!Array.isArray(briefing)) briefing = [];

    if (errors.length) return { errors, warnings };

    // Build per-cell arrays
    const N = W * H;
    const wallIndex = new Int16Array(N).fill(-1);
    const floorIndex = new Uint8Array(N);
    const ceilIndex = new Uint8Array(N);
    const hazard = new Float32Array(N);
    const isDoor = new Uint8Array(N);
    const isExit = new Uint8Array(N);
    const isWall = new Uint8Array(N);
    const doors = new Map();
    const exitTiles = [];

    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const idx = y * W + x;
        const sp = tileSpecs[cells[idx]];
        floorIndex[idx] = sp.floorIndex;
        ceilIndex[idx] = sp.ceilIndex;
        hazard[idx] = sp.hazard || 0;
        if (sp.wall) {
          wallIndex[idx] = sp.wallIndex;
          isWall[idx] = 1;
          if (sp.door) {
            isDoor[idx] = 1;
            doors.set(idx, { idx, x, y, open: 0, target: 0, locked: sp.locked, tex: sp.wallIndex, unlockT: 0 });
          }
        }
        if (sp.exit) { isExit[idx] = 1; exitTiles.push({ x, y }); }
      }
    }

    if (!exitTiles.length) errors.push("Map needs at least one exit pad tile (e.g. 'X': 'exit').");
    const startIdx = Math.floor(start.y) * W + Math.floor(start.x);
    if (hazard[startIdx] > 0) { /* warning already emitted */ }

    // Entities must stand on walkable, non-hazard cells.
    const checkCell = (label, x, y) => {
      if (x < 0 || y < 0 || x >= W || y >= H) { errors.push(`${label} is outside the map at (${x}, ${y}).`); return; }
      const idx = Math.floor(y) * W + Math.floor(x);
      const sp = tileSpecs[cells[idx]];
      if (sp.wall || sp.door) errors.push(`${label} at (${x}, ${y}) is inside a wall or door.`);
      else if (sp.hazard > 0) warnings.push(`${label} at (${x}, ${y}) is standing on a hazard tile.`);
    };
    enemies.forEach((e, i) => checkCell(`Enemy #${i} (${e.kind})`, e.x, e.y));
    items.forEach((it, i) => checkCell(`Item #${i} (${it.kind})`, it.x, it.y));

    if (errors.length) return { errors, warnings };

    // Progressive reachability with keycards.
    const passable = (idx, keys) => {
      const sp = tileSpecs[cells[idx]];
      if (sp.wall && !sp.door) return false;
      if (sp.door && sp.locked && !keys.has(sp.locked)) return false;
      return true;
    };
    const startWalkable = passable(startIdx, new Set());
    if (!startWalkable) { errors.push('Start position is blocked.'); return { errors, warnings }; }

    const bfs = (keys) => {
      const seen = new Uint8Array(N);
      const queue = new Int32Array(N);
      let head = 0, tail = 0;
      seen[startIdx] = 1; queue[tail++] = startIdx;
      while (head < tail) {
        const cur = queue[head++];
        const cx = cur % W, cy = (cur / W) | 0;
        if (cx > 0) { const ni = cur - 1; if (!seen[ni] && passable(ni, keys)) { seen[ni] = 1; queue[tail++] = ni; } }
        if (cx < W - 1) { const ni = cur + 1; if (!seen[ni] && passable(ni, keys)) { seen[ni] = 1; queue[tail++] = ni; } }
        if (cy > 0) { const ni = cur - W; if (!seen[ni] && passable(ni, keys)) { seen[ni] = 1; queue[tail++] = ni; } }
        if (cy < H - 1) { const ni = cur + W; if (!seen[ni] && passable(ni, keys)) { seen[ni] = 1; queue[tail++] = ni; } }
      }
      return seen;
    };

    const keys = new Set();
    let seen = bfs(keys);
    for (let round = 0; round < 8; round++) {
      let added = false;
      for (const it of items) {
        const col = ZT.CONFIG.KEY_ITEMS[it.kind];
        if (col && !keys.has(col)) {
          const idx = Math.floor(it.y) * W + Math.floor(it.x);
          if (seen[idx]) { keys.add(col); added = true; }
        }
      }
      if (!added) break;
      seen = bfs(keys);
    }

    // Door/key consistency
    const doorColors = new Set();
    for (const d of doors.values()) if (d.locked) doorColors.add(d.locked);
    for (const col of doorColors) {
      if (!keys.has(col)) {
        if (items.some((it) => ZT.CONFIG.KEY_ITEMS[it.kind] === col)) {
          errors.push(`The ${col} keycard is placed somewhere that cannot be reached before opening a ${col} door.`);
        } else {
          errors.push(`Map has a ${col} locked door but no matching 'key_${col}' pickup.`);
        }
      }
    }
    for (const col of keys) {
      const hasDoor = Array.from(doors.values()).some((d) => d.locked === col);
      if (!hasDoor) warnings.push(`A ${col} keycard is provided but no ${col} door exists on this map.`);
    }

    const exitReachable = exitTiles.some((p) => seen[p.y * W + p.x]);
    if (!exitReachable) errors.push('The exit pad cannot be reached, even after collecting every reachable keycard.');

    enemies.forEach((e, i) => {
      if (!seen[Math.floor(e.y) * W + Math.floor(e.x)]) errors.push(`Enemy #${i} (${e.kind}) at (${e.x}, ${e.y}) is in an unreachable area.`);
    });
    items.forEach((it, i) => {
      if (!seen[Math.floor(it.y) * W + Math.floor(it.x)]) errors.push(`Item #${i} (${it.kind}) at (${it.x}, ${it.y}) is in an unreachable area.`);
    });

    if (errors.length) return { errors, warnings };

    // Entity keys -> make sure every key pickup maps to a door already handled above.
    const level = {
      raw,
      id: raw.id,
      name: raw.name,
      sector: raw.sector || 'EUROPA-1',
      codename: raw.codename || '',
      briefing,
      parTime: isFiniteNum(Number(raw.parTime)) && Number(raw.parTime) > 0 ? Number(raw.parTime) : 180,
      threat: U.clamp(isFiniteNum(Number(raw.threat)) ? Math.round(Number(raw.threat)) : 3, 1, 5),
      music: ZT.CONFIG.MUSIC_MOODS.includes(music) ? music : 'europa',
      env,
      w: W, h: H,
      cells, tileSpecs, charToTile,
      wallIndex, floorIndex, ceilIndex, hazard,
      isWall, isDoor, isExit, doors, exitTiles,
      start, enemies, items,
      enemyCount: enemies.length,
      explored: new Uint8Array(N),
      // Runtime, reset every mission load:
      runtime: null
    };
    level.tileAt = (x, y) => {
      if (x < 0 || y < 0 || x >= W || y >= H) return null;
      return tileSpecs[cells[y * W + x]];
    };
    level.exitChar = (() => {
      for (const ch of Object.keys(charToTile)) {
        const sp = tileSpecs[charToTile[ch]];
        if (sp.exit) return ch;
      }
      return 'X';
    })();
    return { errors, warnings, level };
  }

  /* ------------------------------------------------------------------ */
  /*  Level registry                                                     */
  /* ------------------------------------------------------------------ */
  const registry = [];
  const Levels = (ZT.Levels = {
    register(raw, opts) {
      opts = opts || {};
      const res = compileLevel(raw);
      const id = raw && typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : 'unregistered-' + registry.length;
      if (registry.some((e) => e.id === id)) {
        return { ok: false, id, errors: [`A level with id '${id}' is already registered.`], warnings: [], raw };
      }
      const entry = {
        id,
        raw,
        level: res.level || null,
        errors: res.errors || [],
        warnings: res.warnings || [],
        ok: !res.errors.length,
        custom: !!opts.custom,
        order: registry.length
      };
      if (entry.ok) {
        entry.level.id = id;
        entry.level.raw.id = id;
        entry.level.entry = entry;
      }
      registry.push(entry);
      return entry;
    },
    addCustom(raw) {
      let copy;
      try { copy = U.deepClone(raw); } catch (e) { return { ok: false, errors: ['Could not read level data.'], warnings: [] }; }
      if (!copy || typeof copy !== 'object') return { ok: false, errors: ['Level JSON must be an object.'], warnings: [] };
      let baseId = U.slug(copy.id || copy.name);
      copy.id = baseId;
      // Validate before assigning a new id so errors reference what the author wrote.
      const probe = compileLevel(copy);
      if (!probe.errors.length) {
        let id = baseId, n = 2;
        while (registry.some((e) => e.id === id)) { id = baseId + '-' + n; n++; }
        copy.id = id;
        const entry = Levels.register(copy, { custom: true });
        if (entry.ok) entry.level.id = copy.id;
        return entry;
      }
      // Retry validation with a guaranteed-unique id so structural errors are still shown
      // even if the id collided with a campaign level.
      const res = compileLevel(copy);
      return { ok: false, id: copy.id, errors: res.errors, warnings: res.warnings, raw: copy };
    },
    compile: compileLevel,
    all() { return registry.slice(); },
    valid() { return registry.filter((e) => e.ok); },
    campaign() { return registry.filter((e) => e.ok && !e.custom); },
    get(id) {
      const e = registry.find((x) => x.id === id);
      return e && e.ok ? e.level : null;
    },
    getEntry(id) { return registry.find((x) => x.id === id) || null; },
    removeCustom(id) {
      const i = registry.findIndex((e) => e.id === id && e.custom);
      if (i >= 0) { registry.splice(i, 1); return true; }
      return false;
    },
    validate(raw) {
      const res = compileLevel(raw);
      return { ok: !res.errors.length, errors: res.errors, warnings: res.warnings, level: res.level || null };
    }
  });
})();
