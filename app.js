/*
 * ZERO TOLERANCE // EUROPA-1 — app.js
 * The shell around the engine: title backdrop, campaign/roster state, briefing,
 * HUD updates, mission select, level forge, aftermath screens and persistence.
 * It talks to the engine only through ZT.Game, ZT.Levels, ZT.OPERATIVES, ...
 */
(function () {
  'use strict';
  const ZT = window.ZT;
  const U = ZT.Util;
  const TAU = Math.PI * 2;
  const $ = (id) => document.getElementById(id);
  const STORAGE_KEY = 'zt_europa_save_v2';
  const MENU_VIEWS = ['title', 'roster', 'briefing', 'missions', 'forge'];
  const HUD_SLOT_CODES = { pistol: 'P9', rifle: 'AR', shotgun: 'SG', rail: 'RG', plasma: 'PC' };
  const PIP_CODES = { voss: 'VOSS', kestrel: 'KEST', brick: 'BRICK', morrow: 'MORR', talon: 'TALON' };
  const WALL_COLORS = {
    hull: '#2a4b5c', hull_light: '#4d7f8d', hull_dark: '#1a2d37', hazard_wall: '#b3842a', emblem: '#3c6272',
    lab: '#7fa2a5', cryo: '#3f7c99', reactor: '#9a5a2c', tech: '#2c5966', hive: '#7440a0',
    door: '#d39d42', door_red: '#ff5747', door_blue: '#4d9bff', door_gold: '#ffd04d'
  };
  const LOCK_HEX = { red: '#ff5747', blue: '#4d9bff', gold: '#ffd04d' };

  /* ================================================================== */
  /*  SAVE DATA                                                          */
  /* ================================================================== */
  function defaultCampaign() {
    return {
      missionIndex: 0, completed: [], deceased: [], activeOperative: null, operativeState: null, complete: false,
      totals: { kills: 0, shots: 0, hits: 0, time: 0, damageTaken: 0, deaths: 0, score: 0 }
    };
  }
  function defaultSave() {
    return {
      v: 2,
      campaign: defaultCampaign(),
      settings: { sensitivity: 1.0, volume: 0.7, quality: 'medium', muted: false },
      best: {}
    };
  }
  let storageOk = true;
  function loadSave() {
    const base = defaultSave();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return base;
      const data = JSON.parse(raw);
      if (!data || typeof data !== 'object') return base;
      const out = base;
      if (data.settings) {
        out.settings.sensitivity = U.clamp(Number(data.settings.sensitivity) || 1, 0.4, 2.6);
        out.settings.volume = U.clamp(Number(data.settings.volume), 0, 1);
        if (data.settings.volume === undefined || data.settings.volume === null) out.settings.volume = 0.7;
        out.settings.quality = ['low', 'medium', 'high'].includes(data.settings.quality) ? data.settings.quality : 'medium';
        out.settings.muted = !!data.settings.muted;
      }
      if (data.campaign && typeof data.campaign === 'object') {
        const c = data.campaign;
        out.campaign.missionIndex = Math.max(0, Number(c.missionIndex) | 0);
        out.campaign.completed = Array.isArray(c.completed) ? c.completed.filter((x) => typeof x === 'string') : [];
        out.campaign.deceased = Array.isArray(c.deceased) ? c.deceased.filter((x) => typeof x === 'string') : [];
        out.campaign.activeOperative = typeof c.activeOperative === 'string' ? c.activeOperative : null;
        out.campaign.operativeState = c.operativeState && typeof c.operativeState === 'object' ? c.operativeState : null;
        out.campaign.complete = !!c.complete;
        if (c.totals && typeof c.totals === 'object') Object.assign(out.campaign.totals, c.totals);
      }
      if (data.best && typeof data.best === 'object') out.best = data.best;
      return out;
    } catch (e) { return base; }
  }
  function persist() {
    if (!storageOk) return;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(save)); }
    catch (e) { storageOk = false; }
  }
  let save = loadSave();

  /* ================================================================== */
  /*  RUNTIME CONTEXT                                                    */
  /* ================================================================== */
  const ctx = {
    view: 'title',
    game: null,
    audio: new ZT.AudioSys(),
    titleBgRunning: false,
    rosterMode: 'campaign', rosterLevelId: null, rosterBack: 'title', selectedOpId: null, rosterHint: '',
    activeMode: 'campaign', activeEntry: null, activeOpState: null, missionStartState: null,
    briefingBack: 'missions',
    missionSelectId: null,
    forgeEntry: null,
    lastResult: null, pendingNext: null,
    kiaMode: 'campaign', kiaReset: false,
    hudCache: {}, lastHud: null,
    toastQueue: [], toastCur: null, toastT: 0, toastGap: 0,
    captureTimer: 0, hintTimer: 0,
    uiTime: 0, uiLast: 0,
    breachSeconds: 5 * 3600 + 42 * 60 + 19,
    globalToastTimer: 0
  };

  /* ================================================================== */
  /*  TINY HELPERS                                                       */
  /* ================================================================== */
  function esc(s) { return U.esc(s); }
  function campaignLevels() { return ZT.Levels.campaign(); }
  function allLevels() { return ZT.Levels.valid(); }
  function opById(id) { return ZT.findOperative(id); }
  function miniChips(activeId) {
    const dead = save.campaign.deceased;
    return ZT.OPERATIVES.map((o) => {
      const isDead = dead.includes(o.id);
      return '<span class="squad-mini ' + (o.id === activeId ? 'active ' : '') + (isDead ? 'dead' : '') + '"><img src="' + ZT.Art.portrait(o) + '" alt="">' + esc(o.callsign) + (isDead ? ' ✝' : '') + '</span>';
    }).join('');
  }
  function gtoast(text, type, dur) {
    const el = $('global-toast');
    el.textContent = text;
    el.className = 'global-toast show ' + (type || '');
    clearTimeout(ctx.globalToastTimer);
    ctx.globalToastTimer = setTimeout(() => { el.className = 'global-toast ' + (type || ''); }, dur || 2800);
  }
  function uiSound(name) { if (ctx.audio && ctx.audio.ctx) ctx.audio.play(name || 'ui_click'); }
  function parseWeaponStateForDisplay(opState, op) { return ZT.normalizeOperativeState(opState, op); }

  /* ================================================================== */
  /*  TITLE BACKGROUND (procedural starfield, ice moon, orbit ring)      */
  /* ================================================================== */
  const TitleBG = {
    cv: null, ctx: null, dpr: 1, w: 0, h: 0, stars: [], running: false, raf: 0, last: 0, t: 0, shoot: null, nextShoot: 5,
    init() {
      this.cv = $('title-bg'); this.ctx = this.cv.getContext('2d');
      this.resize();
      window.addEventListener('resize', () => this.resize());
    },
    resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      this.dpr = dpr; this.w = window.innerWidth; this.h = window.innerHeight;
      this.cv.width = Math.round(this.w * dpr); this.cv.height = Math.round(this.h * dpr);
      this.cv.style.width = this.w + 'px'; this.cv.style.height = this.h + 'px';
      if (!this.stars.length) {
        const rng = U.rng(1994);
        for (let i = 0; i < 250; i++) this.stars.push({ x: rng(), y: rng(), z: 0.25 + rng() * 0.75, s: 0.4 + rng() * 1.5, tw: rng() * TAU, sp: 0.35 + rng() * 1.3, warm: rng() < 0.1 });
      }
    },
    start() {
      if (this.running) return;
      this.running = true; this.last = 0;
      const loop = (ts) => {
        if (!this.running) return;
        if (!this.last) this.last = ts;
        const dt = Math.min(0.05, (ts - this.last) / 1000 || 0.016); this.last = ts;
        this.t += dt; this.draw(dt);
        this.raf = requestAnimationFrame(loop);
      };
      this.raf = requestAnimationFrame(loop);
    },
    stop() { this.running = false; cancelAnimationFrame(this.raf); },
    draw(dt) {
      const g = this.ctx, w = this.w, h = this.h, t = this.t;
      g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      const bg = g.createRadialGradient(w * 0.72, h * 0.45, h * 0.04, w * 0.62, h * 0.48, Math.max(w, h) * 0.86);
      bg.addColorStop(0, '#0f2634'); bg.addColorStop(0.38, '#07141e'); bg.addColorStop(1, '#020509');
      g.fillStyle = bg; g.fillRect(0, 0, w, h);
      // faint nebula wash
      const neb = g.createRadialGradient(w * 0.8, h * 0.25, 0, w * 0.8, h * 0.25, w * 0.45);
      neb.addColorStop(0, 'rgba(45,120,150,0.10)'); neb.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = neb; g.fillRect(0, 0, w, h);
      // stars
      for (const s of this.stars) {
        const tw = 0.6 + 0.4 * Math.sin(t * s.sp + s.tw);
        const alpha = (0.22 + 0.68 * s.z) * tw;
        const size = s.s * (0.65 + 0.45 * s.z);
        g.fillStyle = s.warm ? 'rgba(255,214,160,' + alpha.toFixed(3) + ')' : 'rgba(205,232,245,' + alpha.toFixed(3) + ')';
        g.fillRect(s.x * w, s.y * h, size, size);
      }
      // shooting star
      if (!this.shoot && t > this.nextShoot) {
        this.shoot = { x: w * (0.36 + Math.random() * 0.34), y: h * (0.06 + Math.random() * 0.24), vx: -w * 0.42, vy: h * 0.24, life: 0, max: 0.8 };
        this.nextShoot = t + 8 + Math.random() * 9;
      }
      if (this.shoot) {
        const sh = this.shoot; sh.life += dt; const k = sh.life / sh.max;
        if (k >= 1) this.shoot = null;
        else {
          const x = sh.x + sh.vx * sh.life, y = sh.y + sh.vy * sh.life;
          const tailX = x - sh.vx * 0.16, tailY = y - sh.vy * 0.16;
          const sg = g.createLinearGradient(x, y, tailX, tailY);
          sg.addColorStop(0, 'rgba(235,250,255,' + (0.9 * (1 - k)).toFixed(3) + ')'); sg.addColorStop(1, 'rgba(235,250,255,0)');
          g.strokeStyle = sg; g.lineWidth = 1.6; g.beginPath(); g.moveTo(x, y); g.lineTo(tailX, tailY); g.stroke();
        }
      }
      // planet
      const small = w < 1020;
      const cx = w * (small ? 0.82 : 0.755), cy = h * (small ? 0.3 : 0.49), R = Math.min(w, h) * (small ? 0.25 : 0.295);
      drawTitlePlanet(g, cx, cy, R, t);
      // legibility shading over far edges
      const vg = g.createLinearGradient(0, 0, w, 0);
      vg.addColorStop(0, 'rgba(2,6,10,0.5)'); vg.addColorStop(0.4, 'rgba(2,6,10,0)'); vg.addColorStop(1, 'rgba(2,6,10,0.22)');
      g.fillStyle = vg; g.fillRect(0, 0, w, h);
    }
  };

  function drawTitlePlanet(g, cx, cy, R, t) {
    g.save();
    // atmosphere glow
    let glow = g.createRadialGradient(cx, cy, R * 0.86, cx, cy, R * 1.42);
    glow.addColorStop(0, 'rgba(96,188,228,0.22)'); glow.addColorStop(0.4, 'rgba(60,132,172,0.10)'); glow.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = glow; g.beginPath(); g.arc(cx, cy, R * 1.42, 0, TAU); g.fill();

    // back half of orbit ring
    g.save(); g.translate(cx, cy); g.rotate(-0.34);
    let rg = g.createLinearGradient(-R * 1.7, 0, R * 1.7, 0);
    rg.addColorStop(0, 'rgba(120,205,240,0)'); rg.addColorStop(0.22, 'rgba(120,205,240,0.28)'); rg.addColorStop(0.5, 'rgba(255,220,170,0.42)'); rg.addColorStop(0.78, 'rgba(120,205,240,0.28)'); rg.addColorStop(1, 'rgba(120,205,240,0)');
    g.strokeStyle = rg; g.lineWidth = Math.max(1, R * 0.011);
    g.beginPath(); g.ellipse(0, 0, R * 1.64, R * 0.43, 0, Math.PI, TAU); g.stroke();
    g.restore();

    // planet disc clipped
    g.save(); g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.clip();
    const pg = g.createRadialGradient(cx - R * 0.44, cy - R * 0.42, R * 0.04, cx + R * 0.04, cy + R * 0.08, R * 1.18);
    pg.addColorStop(0, '#f0fbff'); pg.addColorStop(0.15, '#c9ebf7'); pg.addColorStop(0.37, '#8db9cf'); pg.addColorStop(0.61, '#507c97'); pg.addColorStop(0.83, '#213f59'); pg.addColorStop(1, '#0a1a2a');
    g.fillStyle = pg; g.fillRect(cx - R, cy - R, R * 2, R * 2);
    // ice bands
    g.save(); g.translate(cx, cy); g.rotate(-0.26 + Math.sin(t * 0.05) * 0.015);
    g.lineCap = 'round';
    for (let i = -5; i <= 5; i++) {
      const yy = i * R * 0.17 + Math.sin(i * 2.1) * R * 0.02;
      g.strokeStyle = i % 2 ? 'rgba(233,248,255,0.18)' : 'rgba(233,248,255,0.26)';
      g.lineWidth = R * (i % 2 ? 0.018 : 0.036);
      g.beginPath(); g.moveTo(-R * 1.2, yy); g.bezierCurveTo(-R * 0.4, yy - R * 0.09, R * 0.3, yy + R * 0.1, R * 1.2, yy - R * 0.02); g.stroke();
    }
    for (let i = 0; i < 6; i++) {
      const y0 = -R * 0.8 + i * R * 0.3;
      g.strokeStyle = 'rgba(37,82,112,0.34)'; g.lineWidth = R * 0.012;
      g.beginPath(); g.moveTo(-R, y0 + Math.sin(i) * R * 0.1); g.quadraticCurveTo(0, y0 - Math.sin(i * 1.7) * R * 0.25, R, y0 + Math.cos(i) * R * 0.08); g.stroke();
    }
    g.restore();
    // fine fractures
    const rng = U.rng(77);
    g.strokeStyle = 'rgba(235,250,255,0.12)'; g.lineWidth = Math.max(0.7, R * 0.004);
    for (let i = 0; i < 13; i++) {
      let x = cx - R + rng() * 2 * R, y = cy - R + rng() * 2 * R;
      g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 4; k++) { x += (rng() - 0.35) * R * 0.3; y += (rng() - 0.5) * R * 0.22; g.lineTo(x, y); }
      g.stroke();
    }
    // night side
    const tg = g.createLinearGradient(cx - R * 0.45, cy - R * 0.35, cx + R * 0.95, cy + R * 0.8);
    tg.addColorStop(0, 'rgba(2,7,12,0)'); tg.addColorStop(0.46, 'rgba(2,7,12,0.2)'); tg.addColorStop(0.78, 'rgba(2,7,12,0.74)'); tg.addColorStop(1, 'rgba(1,4,8,0.94)');
    g.fillStyle = tg; g.fillRect(cx - R, cy - R, R * 2, R * 2);
    const lg = g.createRadialGradient(cx - R * 0.15, cy - R * 0.15, R * 0.6, cx, cy, R);
    lg.addColorStop(0, 'rgba(0,0,0,0)'); lg.addColorStop(1, 'rgba(1,6,12,0.55)');
    g.fillStyle = lg; g.fillRect(cx - R, cy - R, R * 2, R * 2);
    g.restore();

    // rim light
    g.save(); g.lineWidth = Math.max(1.5, R * 0.017); g.strokeStyle = 'rgba(208,244,255,0.78)';
    g.beginPath(); g.arc(cx, cy, R - g.lineWidth * 0.5, Math.PI * 1.02, Math.PI * 1.66); g.stroke();
    g.strokeStyle = 'rgba(100,190,230,0.24)'; g.lineWidth = Math.max(1, R * 0.008);
    g.beginPath(); g.arc(cx, cy, R * 1.02, Math.PI * 0.82, Math.PI * 1.95); g.stroke(); g.restore();

    // front half of ring + station lights
    g.save(); g.translate(cx, cy); g.rotate(-0.34);
    let rg2 = g.createLinearGradient(-R * 1.7, 0, R * 1.7, 0);
    rg2.addColorStop(0, 'rgba(120,205,240,0)'); rg2.addColorStop(0.22, 'rgba(120,205,240,0.34)'); rg2.addColorStop(0.5, 'rgba(255,220,170,0.55)'); rg2.addColorStop(0.78, 'rgba(120,205,240,0.34)'); rg2.addColorStop(1, 'rgba(120,205,240,0)');
    g.strokeStyle = rg2; g.lineWidth = Math.max(1.2, R * 0.014);
    g.beginPath(); g.ellipse(0, 0, R * 1.64, R * 0.43, 0, 0, Math.PI); g.stroke();
    g.strokeStyle = 'rgba(235,250,255,0.2)'; g.lineWidth = 1;
    g.beginPath(); g.ellipse(0, 0, R * 1.68, R * 0.45, 0, 0, Math.PI); g.stroke();
    for (const f of [0.18, 0.33, 0.52, 0.71, 0.86]) {
      const a = Math.PI * f, x = Math.cos(a) * R * 1.64, y = Math.sin(a) * R * 0.43;
      const pul = 0.6 + 0.4 * Math.sin(t * 2 + f * 22);
      g.fillStyle = 'rgba(255,204,130,' + (0.5 + 0.4 * pul).toFixed(3) + ')';
      g.fillRect(x - 1.6, y - 1.6, 3.2, 3.2);
      if (f === 0.33 || f === 0.71) { g.fillStyle = 'rgba(255,190,100,' + (0.25 * pul).toFixed(3) + ')'; g.beginPath(); g.arc(x, y, 5.5, 0, TAU); g.fill(); }
    }
    g.restore();
    g.restore();
  }

  /* ================================================================== */
  /*  MAP RENDERING (blueprint preview, minimap, tactical scan)          */
  /* ================================================================== */
  function wallColor(key) { return WALL_COLORS[key] || '#31586a'; }
  function itemMapColor(kind) {
    if (kind === 'key_red') return '#ff6a5c'; if (kind === 'key_blue') return '#6aaeff'; if (kind === 'key_gold') return '#ffd866';
    if (kind === 'medkit') return '#7dffb2'; if (kind === 'armor') return '#6ad0ff'; if (kind.startsWith('weapon_')) return '#9ff7ee';
    return '#ffb347';
  }

  function drawBlueprint(canvas, level) {
    const g = canvas.getContext('2d'), W = canvas.width, H = canvas.height;
    const cols = level.w, rows = level.h;
    const bg = g.createRadialGradient(W * 0.5, H * 0.5, 20, W * 0.5, H * 0.5, W * 0.72);
    bg.addColorStop(0, '#0b1d28'); bg.addColorStop(1, '#040a0f');
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    // faint engineering grid
    g.strokeStyle = 'rgba(95,150,170,0.065)'; g.lineWidth = 1;
    for (let x = 0; x <= W; x += 40) { g.beginPath(); g.moveTo(x + 0.5, 0); g.lineTo(x + 0.5, H); g.stroke(); }
    for (let y = 0; y <= H; y += 40) { g.beginPath(); g.moveTo(0, y + 0.5); g.lineTo(W, y + 0.5); g.stroke(); }
    const padX = 44, padTop = 38, padBot = 34;
    const s = Math.min((W - padX * 2) / cols, (H - padTop - padBot) / rows);
    const ox = Math.round((W - cols * s) / 2), oy = Math.round((H - rows * s) / 2 + 2);
    // cells
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const idx = y * cols + x, ti = level.wallIndex[idx], px = ox + x * s, py = oy + y * s;
      if (ti >= 0) {
        const isDoor = level.isDoor[idx];
        if (isDoor) {
          const d = level.doors.get(idx);
          const col = d && d.locked ? LOCK_HEX[d.locked] : '#e0a43e';
          g.fillStyle = 'rgba(4,10,14,0.6)'; g.fillRect(px + 1, py + 1, s - 2, s - 2);
          g.fillStyle = col; g.fillRect(px + s * 0.18, py + s * 0.2, s * 0.64, s * 0.6);
          g.fillStyle = 'rgba(4,10,14,0.55)'; g.fillRect(px + s * 0.47, py + s * 0.2, Math.max(1, s * 0.06), s * 0.6);
        } else {
          const key = ZT.Art.textureKeys[ti] || 'hull';
          g.fillStyle = wallColor(key); g.globalAlpha = 0.94;
          g.fillRect(px + 0.5, py + 0.5, Math.max(1, s - 1), Math.max(1, s - 1));
          g.globalAlpha = 0.22; g.fillStyle = '#e2f4fa'; g.fillRect(px + 1, py + 1, Math.max(1, s - 2), Math.max(1, s * 0.13));
          g.globalAlpha = 1;
        }
      } else {
        const key = ZT.Art.textureKeys[level.floorIndex[idx]] || '';
        if (level.isExit[idx]) { g.fillStyle = 'rgba(125,255,178,0.8)'; g.fillRect(px, py, s + 0.5, s + 0.5); }
        else if (key === 'floor_acid') { g.fillStyle = 'rgba(70,210,120,0.30)'; g.fillRect(px, py, s + 0.5, s + 0.5); }
        else if (level.hazard[idx] > 0) { g.fillStyle = 'rgba(230,160,60,0.25)'; g.fillRect(px, py, s + 0.5, s + 0.5); }
        else {
          g.fillStyle = key === 'floor_lab' ? 'rgba(130,190,200,0.17)' : key === 'floor_cryo' ? 'rgba(80,160,210,0.18)' : key === 'floor_reactor' ? 'rgba(210,120,60,0.17)' : key === 'floor_hive' ? 'rgba(150,80,190,0.18)' : 'rgba(70,135,155,0.14)';
          g.fillRect(px, py, s + 0.5, s + 0.5);
        }
      }
    }
    // subtle grid across map
    g.strokeStyle = 'rgba(4,10,14,0.32)'; g.lineWidth = 1;
    for (let x = 0; x <= cols; x++) { g.beginPath(); g.moveTo(ox + x * s + 0.5, oy); g.lineTo(ox + x * s + 0.5, oy + rows * s); g.stroke(); }
    for (let y = 0; y <= rows; y++) { g.beginPath(); g.moveTo(ox, oy + y * s + 0.5); g.lineTo(ox + cols * s, oy + y * s + 0.5); g.stroke(); }
    // items
    for (const it of level.items) {
      const px = ox + it.x * s, py = oy + it.y * s;
      const isKey = it.kind.startsWith('key_'); const r = Math.max(2.4, s * (isKey ? 0.2 : 0.13));
      g.save(); g.translate(px, py); g.rotate(Math.PI / 4);
      g.fillStyle = itemMapColor(it.kind); g.fillRect(-r, -r, r * 2, r * 2);
      if (isKey) { g.strokeStyle = 'rgba(255,255,255,0.75)'; g.lineWidth = 1; g.strokeRect(-r - 2, -r - 2, r * 2 + 4, r * 2 + 4); }
      g.restore();
    }
    // hostiles
    for (const e of level.enemies) {
      const px = ox + e.x * s, py = oy + e.y * s;
      const boss = e.kind === 'warden'; const r = Math.max(2.8, s * (boss ? 0.34 : 0.18));
      g.fillStyle = boss ? '#ff6ccb' : '#ff5747'; g.beginPath(); g.arc(px, py, r, 0, TAU); g.fill();
      g.strokeStyle = boss ? 'rgba(255,180,235,0.75)' : 'rgba(40,8,8,0.7)'; g.lineWidth = 1; g.stroke();
      if (boss) { g.strokeStyle = 'rgba(255,108,203,0.5)'; g.beginPath(); g.arc(px, py, r + 3.5, 0, TAU); g.stroke(); }
    }
    // start marker
    const spx = ox + level.start.x * s, spy = oy + level.start.y * s, sang = U.deg2rad(level.start.angle);
    g.save(); g.translate(spx, spy);
    g.strokeStyle = 'rgba(255,179,71,0.45)'; g.lineWidth = 1.5; g.beginPath(); g.arc(0, 0, Math.max(8, s * 0.62), 0, TAU); g.stroke();
    g.rotate(sang + Math.PI / 2);
    g.fillStyle = '#ffb347'; g.beginPath(); g.moveTo(0, -Math.max(6, s * 0.45)); g.lineTo(Math.max(4.5, s * 0.33), Math.max(5, s * 0.36)); g.lineTo(0, Math.max(2.5, s * 0.18)); g.lineTo(-Math.max(4.5, s * 0.33), Math.max(5, s * 0.36)); g.closePath(); g.fill();
    g.restore();
    // frame + labels
    const c = 16; g.strokeStyle = 'rgba(150,195,212,0.42)'; g.lineWidth = 1.5;
    const corners = [[12, 12, 1, 1], [W - 12, 12, -1, 1], [12, H - 12, 1, -1], [W - 12, H - 12, -1, -1]];
    for (const [x, y, dx, dy] of corners) { g.beginPath(); g.moveTo(x + dx * c, y); g.lineTo(x, y); g.lineTo(x, y + dy * c); g.stroke(); }
    g.font = '600 10px ' + getComputedStyle(document.body).getPropertyValue('--font-mono');
    g.fillStyle = 'rgba(255,179,71,0.9)'; g.textAlign = 'left'; g.fillText('TACTICAL OVERVIEW // DECLASSIFIED', 22, 26);
    g.fillStyle = 'rgba(130,160,173,0.9)'; g.textAlign = 'right'; g.fillText(cols + ' × ' + rows + ' TILES  //  NORTH ↑', W - 22, H - 18);
  }

  function drawMapToCanvas(canvas, game, big) {
    const g = canvas.getContext('2d'), W = canvas.width, H = canvas.height, lvl = game.level, p = game.player;
    g.clearRect(0, 0, W, H);
    if (big) {
      const bg = g.createRadialGradient(W / 2, H / 2, 20, W / 2, H / 2, W * 0.72);
      bg.addColorStop(0, '#0a1b25'); bg.addColorStop(1, '#040a0f'); g.fillStyle = bg; g.fillRect(0, 0, W, H);
      g.strokeStyle = 'rgba(95,150,170,0.07)'; g.lineWidth = 1;
      for (let x = 0; x <= W; x += 36) { g.beginPath(); g.moveTo(x + 0.5, 0); g.lineTo(x + 0.5, H); g.stroke(); }
      for (let y = 0; y <= H; y += 36) { g.beginPath(); g.moveTo(0, y + 0.5); g.lineTo(W, y + 0.5); g.stroke(); }
    }
    const cols = lvl.w, rows = lvl.h, pad = big ? 28 : 14;
    const s = Math.min((W - pad * 2) / cols, (H - pad * 2) / rows);
    const ox = (W - cols * s) / 2, oy = (H - rows * s) / 2;
    const time = performance.now();
    // geometry
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const idx = y * cols + x;
      const explored = big || lvl.explored[idx];
      const px = ox + x * s, py = oy + y * s;
      const ti = lvl.wallIndex[idx];
      if (ti >= 0) {
        if (!explored) continue;
        if (lvl.isDoor[idx]) {
          const d = lvl.doors.get(idx);
          let col = '#d39d42';
          if (d && d.locked) col = LOCK_HEX[d.locked] || '#ff5747';
          else if (d && d.open >= 0.6) col = '#3d948c';
          g.globalAlpha = 0.95; g.fillStyle = col; g.fillRect(px + s * 0.14, py + s * 0.08, s * 0.72, s * 0.84);
          g.globalAlpha = 0.55; g.fillStyle = '#04090d'; g.fillRect(px + s * 0.47, py + s * 0.08, Math.max(1, s * 0.06), s * 0.84);
        } else {
          const key = ZT.Art.textureKeys[ti] || 'hull';
          g.globalAlpha = 0.92; g.fillStyle = wallColor(key);
          g.fillRect(px + 0.4, py + 0.4, Math.max(1, s - 0.8), Math.max(1, s - 0.8));
          if (big) { g.globalAlpha = 0.2; g.fillStyle = '#d8f0f7'; g.fillRect(px + 1, py + 1, Math.max(1, s - 2), Math.max(1, s * 0.12)); }
        }
      } else {
        if (!explored) continue;
        if (lvl.isExit[idx]) {
          const pulse = 0.55 + 0.35 * Math.sin(time / 260);
          g.globalAlpha = 1; g.fillStyle = 'rgba(125,255,178,' + pulse.toFixed(3) + ')'; g.fillRect(px + 1, py + 1, s - 2, s - 2);
          g.strokeStyle = 'rgba(225,255,238,0.9)'; g.lineWidth = 1; g.strokeRect(px + 2.5, py + 2.5, Math.max(1, s - 5), Math.max(1, s - 5));
        } else {
          const hz = lvl.hazard[idx]; const key = ZT.Art.textureKeys[lvl.floorIndex[idx]] || '';
          if (key === 'floor_acid') g.fillStyle = 'rgba(70,210,120,0.24)';
          else if (hz > 0) g.fillStyle = 'rgba(230,160,60,0.20)';
          else if (key === 'floor_hive') g.fillStyle = 'rgba(150,80,190,0.17)';
          else if (key === 'floor_lab') g.fillStyle = 'rgba(130,190,200,0.15)';
          else if (key === 'floor_cryo') g.fillStyle = 'rgba(80,160,210,0.16)';
          else if (key === 'floor_reactor') g.fillStyle = 'rgba(210,120,60,0.15)';
          else g.fillStyle = 'rgba(70,135,155,0.13)';
          g.globalAlpha = 1; g.fillRect(px, py, s + 0.5, s + 0.5);
        }
      }
    }
    g.globalAlpha = 1;
    // items
    if (game.items) for (const it of game.items) {
      if (!it.active) continue;
      const idx = Math.floor(it.y) * cols + Math.floor(it.x);
      if (!big && !lvl.explored[idx]) continue;
      const px = ox + it.x * s, py = oy + it.y * s, isKey = it.kind.startsWith('key_');
      const r = big ? (isKey ? 5 : 3.4) : (isKey ? 2.8 : 1.9);
      g.save(); g.translate(px, py); g.rotate(Math.PI / 4); g.fillStyle = itemMapColor(it.kind); g.fillRect(-r, -r, r * 2, r * 2); g.restore();
      if (isKey) { g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = 1; g.beginPath(); g.arc(px, py, r + 3.5, 0, TAU); g.stroke(); }
    }
    // hostiles
    if (game.enemies) for (const e of game.enemies) {
      if (!e.alive) continue;
      const ex = Math.floor(e.x), ey = Math.floor(e.y);
      const idx = U.clamp(ey, 0, rows - 1) * cols + U.clamp(ex, 0, cols - 1);
      const d = Math.hypot(e.x - p.x, e.y - p.y);
      const reveal = big ? (e.alerted || e.def.boss ? e.alerted : false) || d < 10 : (e.alerted && (lvl.explored[idx] || d < 10)) || (e.def.boss && e.alerted);
      if (!reveal) continue;
      const px = ox + e.x * s, py = oy + e.y * s;
      const pulse = 0.72 + 0.28 * Math.sin(time / 180 + e.id);
      const r = big ? (e.def.boss ? 8 : 4.6) : (e.def.boss ? 5.5 : 3.1);
      g.fillStyle = e.def.boss ? 'rgba(255,108,203,' + pulse.toFixed(3) + ')' : 'rgba(255,87,71,' + pulse.toFixed(3) + ')';
      g.beginPath(); g.arc(px, py, r, 0, TAU); g.fill();
      if (e.def.boss) { g.strokeStyle = 'rgba(255,180,235,0.8)'; g.lineWidth = 1.5; g.beginPath(); g.arc(px, py, r + 4, 0, TAU); g.stroke(); }
    }
    // player + view cone
    const ppx = ox + p.x * s, ppy = oy + p.y * s;
    const wpnDef = game.weapon; const fovHalf = Math.atan((ZT.CONFIG.BASE_FOV_PLANE * 16 / 9) * 0.5); // ~48 deg
    const coneLen = big ? 8 * s : 5.2 * s;
    const cg = g.createRadialGradient(ppx, ppy, 2, ppx, ppy, coneLen);
    cg.addColorStop(0, 'rgba(255,179,71,0.28)'); cg.addColorStop(1, 'rgba(255,179,71,0)');
    g.fillStyle = cg; g.beginPath(); g.moveTo(ppx, ppy); g.arc(ppx, ppy, coneLen, p.angle - fovHalf, p.angle + fovHalf); g.closePath(); g.fill();
    g.save(); g.translate(ppx, ppy); g.rotate(p.angle + Math.PI / 2);
    const pr = big ? 9 : 6.4;
    g.fillStyle = '#ffb347'; g.strokeStyle = '#1a0f04'; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(0, -pr); g.lineTo(pr * 0.72, pr * 0.82); g.lineTo(0, pr * 0.4); g.lineTo(-pr * 0.72, pr * 0.82); g.closePath(); g.fill(); g.stroke();
    g.restore();
    // pulse ring around player
    const ringR = (big ? 18 : 11) + 3 * Math.sin(time / 300);
    g.strokeStyle = 'rgba(255,179,71,0.35)'; g.lineWidth = 1; g.beginPath(); g.arc(ppx, ppy, ringR, 0, TAU); g.stroke();
    if (big) {
      g.font = '600 11px ' + getComputedStyle(document.body).getPropertyValue('--font-mono');
      g.fillStyle = 'rgba(255,179,71,0.85)'; g.textAlign = 'left'; g.fillText('N ↑', W - 48, 26);
      g.fillStyle = 'rgba(130,160,173,0.8)'; g.fillText(lvl.w + ' × ' + lvl.h + ' TILES', 18, H - 14);
    }
  }

  /* ================================================================== */
  /*  COMPASS + HUD                                                      */
  /* ================================================================== */
  const COMPASS_LABELS = { 0: 'E', 45: 'SE', 90: 'S', 135: 'SW', 180: 'W', 225: 'NW', 270: 'N', 315: 'NE' };
  function buildCompass() {
    const strip = $('compass-strip');
    let html = '';
    for (let idx = 0; idx < 72; idx++) {
      const logical = idx - 24;
      const deg = ((logical * 15) % 360 + 360) % 360;
      const label = COMPASS_LABELS[deg];
      if (label) html += '<span class="comp-tick' + (deg % 90 === 0 ? ' major' : '') + '">' + label + '</span>';
      else html += '<span class="comp-tick">·</span>';
    }
    strip.innerHTML = html;
  }
  function updateCompass() {
    if (!ctx.game || !ctx.game.player) return;
    const frame = $('game-frame'); const u = frame.clientHeight / 720; const tickW = 29 * u;
    const win = $('compass-strip').parentElement;
    const center = win.clientWidth / 2;
    let heading = (ctx.game.player.angle * 180 / Math.PI) % 360; if (heading < 0) heading += 360;
    $('compass-strip').style.transform = 'translate3d(' + (center - 24.5 * tickW - (heading / 15) * tickW).toFixed(2) + 'px,0,0)';
  }
  function updateUnit() {
    const frame = $('game-frame');
    if (frame && frame.clientHeight) frame.style.setProperty('--u', (frame.clientHeight / 720).toFixed(4) + 'px');
  }

  const hud = {
    setText(id, val) {
      const c = ctx.hudCache, key = 't:' + id, el = $(id);
      if (c[key] === val || !el) return;
      c[key] = val; el.textContent = val;
    },
    toggleClass(id, cls, on) {
      const c = ctx.hudCache, key = 'c:' + id + ':' + cls, el = $(id);
      if (!el) return;
      if (c[key] === on) return;
      c[key] = on; el.classList.toggle(cls, !!on);
    }
  };

  function setupHudForMission(entry, op) {
    const lvl = entry.level;
    ctx.hudCache = {};
    ctx.lastHud = null;
    ctx.toastQueue = []; ctx.toastCur = null; ctx.toastT = 0; ctx.toastGap = 0;
    $('hud-toast').className = 'hud-toast';
    $('hud-toast').textContent = '';
    $('hud-sector').textContent = lvl.sector;
    $('hud-mission').textContent = lvl.name.toUpperCase();
    const deck = lvl.sector.includes('—') ? lvl.sector.split('—').pop().trim() : lvl.sector;
    $('hud-map-deck').textContent = deck;
    $('hud-op').textContent = op.callsign + ' // ' + op.role;
    $('hud-op-dot').style.background = op.accent;
    $('hud-op-dot').style.boxShadow = '0 0 8px ' + op.accent;
    $('hud').style.setProperty('--op-accent', op.accent);
    $('bigmap-title').textContent = lvl.sector + ' // ' + lvl.name.toUpperCase();
    $('bigmap-overlay').classList.remove('show');
    $('hud-boss').classList.remove('active');
    $('hud').classList.remove('boss-on');
    $('death-bars').classList.remove('on');
    buildCompass();
    updateUnit();
  }

  function updateHud(h) {
    if (!h || !ctx.game || !ctx.game.level) return;
    ctx.lastHud = h;
    const c = ctx.hudCache;
    // objective
    const objText = h.remaining > 0 ? 'HOSTILES REMAINING ' + U.pad2(h.remaining) : 'EXTRACTION LIFT ONLINE — REACH THE PAD';
    hud.setText('hud-objective-text', objText);
    hud.toggleClass('hud-objective-text', 'x', false);
    if (c.objClear !== (h.remaining === 0)) {
      c.objClear = (h.remaining === 0);
      $('hud-objective-text').parentElement.classList.toggle('clear', c.objClear);
    }
    // keys
    const keySig = h.keys.slice().sort().join(',');
    if (c.keySig !== keySig) {
      c.keySig = keySig;
      $('hud-keys').innerHTML = ['red', 'blue', 'gold'].filter((k) => h.keys.includes(k)).map((k) => '<span class="key-chip ' + k + '"><i></i>' + k.toUpperCase() + ' KEY</span>').join('');
    }
    // boss
    const bossActive = !!(h.boss && h.boss.active);
    hud.toggleClass('hud-boss', 'active', bossActive);
    hud.toggleClass('hud', 'boss-on', bossActive);
    if (bossActive) {
      hud.setText('boss-name', h.boss.name);
      const bw = (h.boss.hpFrac * 100).toFixed(1) + '%';
      if (c.bossW !== bw) { c.bossW = bw; $('boss-fill').style.width = bw; }
    }
    // crosshair / hit marker
    const scope = h.scopeK > 0.55;
    hud.toggleClass('crosshair', 'scope', scope);
    hud.toggleClass('crosshair', 'aiming', h.aiming && !scope);
    hud.toggleClass('crosshair', 'sprinting', h.sprinting);
    hud.toggleClass('hitmarker', 'show', h.hitMarker);
    // interact prompt
    const iSig = h.interact ? h.interact.text + '|' + h.interact.tone : '';
    if (c.iSig !== iSig) {
      c.iSig = iSig;
      const el = $('interact');
      if (h.interact) { el.textContent = h.interact.text; el.className = 'interact show ' + h.interact.tone; }
      else el.className = 'interact';
    }
    // vitals
    const hpPct = Math.round(U.clamp(h.hp / h.maxHp, 0, 1) * 1000) / 10;
    if (c.hpPct !== hpPct) {
      c.hpPct = hpPct; $('hp-fill').style.width = hpPct + '%';
      $('hp-fill').classList.toggle('low', hpPct < 30);
    }
    hud.setText('hp-num', String(h.hp));
    hud.toggleClass('hp-num', 'low', h.hp < 30);
    const arPct = Math.round(U.clamp(h.armor, 0, 100));
    if (c.arPct !== arPct) { c.arPct = arPct; $('armor-fill').style.width = arPct + '%'; }
    hud.setText('armor-num', String(Math.ceil(h.armor)).padStart(3, '0'));
    // weapon
    if (c.wId !== h.weapon.id) {
      c.wId = h.weapon.id;
      $('hud-weapon-kind').textContent = h.weapon.kind;
      $('hud-weapon-name').textContent = h.weapon.name;
      $('hud').style.setProperty('--wpn-accent', h.weapon.color);
      document.querySelector('.hud-bottomright').style.setProperty('--wpn-accent', h.weapon.color);
    }
    hud.setText('hud-timer', U.formatTime(h.time));
    hud.setText('hud-weapon-kind', h.weapon.kind);
    hud.setText('hud-weapon-name', h.weapon.name);
    hud.setText('hud-mag', String(h.weapon.mag));
    hud.toggleClass('hud-mag', 'low', h.weapon.mag <= Math.max(1, Math.floor(h.weapon.magSize * 0.25)));
    const resText = h.weapon.reserve === Infinity ? '∞' : String(h.weapon.reserve);
    hud.setText('hud-reserve', resText);
    const rw = h.weapon.reloading ? Math.round(h.weapon.reloadFrac * 100) + '%' : '0%';
    if (c.reloadW !== rw) { c.reloadW = rw; $('reload-fill').style.width = rw; }
    const slotSig = h.weapons.map((w) => (w.unlocked ? '1' : '0') + (w.active ? '1' : '0')).join('');
    if (c.slotSig !== slotSig) {
      c.slotSig = slotSig;
      $('hud-slots').innerHTML = h.weapons.map((w) => '<span class="wslot ' + (w.unlocked ? 'unlocked ' : '') + (w.active ? 'active' : '') + '"><span class="ws-n">' + w.slot + '</span>' + (w.unlocked ? HUD_SLOT_CODES[w.id] : '—') + '</span>').join('');
    }
    hud.toggleClass('hud-sprint', 'on', h.sprinting);
    // maps + compass
    if (ctx.game.level) {
      drawMapToCanvas($('minimap'), ctx.game, false);
      updateCompass();
    }
    const showBig = ctx.view === 'game' && ctx.game.state === 'playing' && ctx.game.input.down('Tab');
    if (c.showBig !== showBig) { c.showBig = showBig; $('bigmap-overlay').classList.toggle('show', showBig); }
    if (showBig) drawMapToCanvas($('bigmap-canvas'), ctx.game, true);
  }

  function pushHudToast(t) {
    ctx.toastQueue.push({ text: t.text, type: t.type || 'info', dur: t.dur || 2.0 });
    if (ctx.toastQueue.length > 5) ctx.toastQueue.splice(0, ctx.toastQueue.length - 5);
  }
  function updateToastDom(dt) {
    const el = $('hud-toast');
    if (ctx.view !== 'game') { if (el.classList.contains('show')) el.classList.remove('show'); return; }
    if (ctx.toastCur) {
      ctx.toastT -= dt;
      if (ctx.toastT <= 0) { ctx.toastCur = null; el.classList.remove('show'); ctx.toastGap = 0.2; }
    } else if (ctx.toastQueue.length) {
      ctx.toastGap -= dt;
      if (ctx.toastGap <= 0) {
        ctx.toastCur = ctx.toastQueue.shift(); ctx.toastT = ctx.toastCur.dur;
        el.textContent = ctx.toastCur.text; el.className = 'hud-toast show ' + ctx.toastCur.type;
      }
    }
  }

  function uiTick(ts) {
    if (!ctx.uiLast) ctx.uiLast = ts;
    const dt = Math.min(0.1, (ts - ctx.uiLast) / 1000 || 0.016); ctx.uiLast = ts; ctx.uiTime += dt;
    updateToastDom(dt);
    // breach clock flavour on the title screen
    if ((ctx.view === 'title') && ctx.uiTime - (ctx.lastClockUi || 0) > 1) {
      ctx.lastClockUi = ctx.uiTime;
      ctx.breachSeconds = Math.max(0, ctx.breachSeconds - 1);
      const hh = U.pad2(Math.floor(ctx.breachSeconds / 3600)), mm = U.pad2(Math.floor((ctx.breachSeconds % 3600) / 60)), ss = U.pad2(ctx.breachSeconds % 60);
      const el = $('breach-clock'); if (el) el.textContent = 'T− ' + hh + ':' + mm + ':' + ss;
    }
    requestAnimationFrame(uiTick);
  }

  /* ================================================================== */
  /*  AUDIO + SETTINGS                                                   */
  /* ================================================================== */
  function unlockAudio() {
    ctx.audio.init();
    ctx.audio.setVolume(save.settings.volume);
    ctx.audio.setMuted(!!save.settings.muted);
    if (MENU_VIEWS.includes(ctx.view)) ctx.audio.startMusic('title');
  }
  function applySettings() {
    ctx.audio.setVolume(save.settings.volume);
    ctx.audio.setMuted(!!save.settings.muted);
    if (ctx.game) ctx.game.setSettings({ sensitivity: save.settings.sensitivity, quality: save.settings.quality });
    // sync pause controls
    const sens = $('set-sensitivity'), vol = $('set-volume');
    if (sens) sens.value = save.settings.sensitivity;
    if (vol) vol.value = save.settings.volume;
    if ($('set-sensitivity-val')) $('set-sensitivity-val').textContent = Number(save.settings.sensitivity).toFixed(2);
    if ($('set-volume-val')) $('set-volume-val').textContent = Math.round(save.settings.volume * 100) + '%' + (save.settings.muted ? ' (MUTED)' : '');
    if ($('set-quality-val')) $('set-quality-val').textContent = ZT.CONFIG.QUALITY[save.settings.quality].label;
    document.querySelectorAll('#set-quality button').forEach((b) => b.classList.toggle('active', b.dataset.q === save.settings.quality));
  }
  function toggleMute() {
    save.settings.muted = !save.settings.muted;
    persist(); applySettings();
    gtoast(save.settings.muted ? 'AUDIO MUTED' : 'AUDIO ON', 'info', 1500);
  }

  /* ================================================================== */
  /*  VIEW SWITCHING                                                     */
  /* ================================================================== */
  function setView(view) {
    const prev = ctx.view;
    ctx.view = view;
    $('app').dataset.view = view;
    const menu = MENU_VIEWS.includes(view);
    if (menu) {
      TitleBG.start();
      ctx.audio.startMusic('title');
    } else {
      TitleBG.stop();
    }
    if (!['game', 'pause', 'kia'].includes(view)) hideCaptureHint();
    if (view !== 'game') {
      $('bigmap-overlay').classList.remove('show');
      if (ctx.hudCache) ctx.hudCache.showBig = false;
      $('hud-toast').classList.remove('show');
    }
    if (view === 'game') {
      updateUnit();
      ctx.toastQueue = []; ctx.toastCur = null; ctx.toastT = 0; ctx.toastGap = 0;
      $('hud-toast').classList.remove('show');
      $('bigmap-overlay').classList.remove('show');
      $('death-bars').classList.remove('on');
    }
    if (view !== 'kia') {
      // (manual is closed when leaving the title, handled by callers where relevant)
    }
    if (prev === view) return;
  }

  /* ================================================================== */
  /*  TITLE SCREEN                                                       */
  /* ================================================================== */
  function refreshTitle() {
    const levels = campaignLevels();
    const camp = save.campaign;
    const dead = camp.deceased;
    const aliveCount = ZT.OPERATIVES.filter((o) => !dead.includes(o.id)).length;
    const totalCamp = levels.length;
    const idx = U.clamp(camp.missionIndex, 0, Math.max(0, totalCamp - 1));
    const curLevel = levels[idx];
    const primary = $('btn-continue'), lab = $('continue-label'), sub = $('continue-sub');
    if (camp.complete) {
      lab.textContent = 'NEW CAMPAIGN'; sub.textContent = 'ALL DECKS CLEARED // START AGAIN';
    } else if (camp.completed.length > 0 || camp.missionIndex > 0 || camp.activeOperative) {
      lab.textContent = 'CONTINUE CAMPAIGN';
      sub.textContent = curLevel ? ('MISSION ' + U.pad2(idx + 1) + ' // ' + curLevel.level.name.toUpperCase() + ' // ' + aliveCount + ' OPERATIVE' + (aliveCount === 1 ? '' : 'S') + ' LEFT') : 'CONTINUE';
    } else {
      lab.textContent = 'DEPLOY'; sub.textContent = 'NEW CAMPAIGN // 5 SPECIALISTS READY';
    }
    primary.style.display = '';
    $('missions-sub').textContent = totalCamp + ' CAMPAIGN LEVEL' + (totalCamp === 1 ? '' : 'S') + ' + CUSTOM LEVELS';
    updatePlayableBg();
    // squad pips
    $('title-squad-pips').innerHTML = ZT.OPERATIVES.map((o) => {
      const kia = dead.includes(o.id);
      return '<div class="squad-pip ' + (kia ? 'dead' : '') + '" style="--pip:' + o.accent + '" title="' + esc(o.callsign) + ' // ' + esc(o.role) + '"><b>' + (PIP_CODES[o.id] || o.callsign) + '</b><small>' + (kia ? 'KIA' : o.role) + '</small></div>';
    }).join('');
    $('title-squad-count').textContent = aliveCount + ' / 5 ACTIVE';
    $('title-assignment').textContent = camp.complete ? 'EUROPA-1 SECURED' : curLevel ? (U.pad2(idx + 1) + ' // ' + curLevel.level.name.toUpperCase()) : '—';
    const bestScores = Object.values(save.best || {}).map((b) => b && b.score).filter((n) => typeof n === 'number');
    const best = bestScores.length ? Math.max.apply(null, bestScores) : (camp.totals.score || 0);
    $('title-best').textContent = best > 0 ? best.toLocaleString('en-US') + ' PTS' : '—';
    $('title-campaign-state').textContent = camp.complete ? 'COMPLETE' : (camp.completed.length === 0 && camp.missionIndex === 0 ? 'NOT STARTED' : 'MISSION ' + (idx + 1) + ' / ' + totalCamp);
    const hasProgress = camp.completed.length > 0 || camp.missionIndex > 0 || camp.complete || dead.length > 0 || camp.activeOperative;
    $('btn-reset').style.display = hasProgress ? '' : 'none';
  }
  function updatePlayableBg() {
    // small meta in title header: update archive tag (kept static otherwise)
  }

  function newCampaignData() {
    save.campaign = defaultCampaign();
    save.best = {};
    ctx.pendingNext = null;
    persist();
  }
  function resetCampaignData() { newCampaignData(); applySettings(); }

  function onContinue() {
    const levels = campaignLevels();
    const camp = save.campaign;
    if (!levels.length) { gtoast('No campaign levels registered.', 'error'); return; }
    if (camp.complete) { resetCampaignData(); openRoster('campaign'); return; }
    const alive = ZT.OPERATIVES.some((o) => !camp.deceased.includes(o.id));
    if (!alive) { resetCampaignData(); openRoster('campaign'); return; }
    const idx = U.clamp(camp.missionIndex, 0, levels.length - 1);
    if (camp.activeOperative && !camp.deceased.includes(camp.activeOperative) && camp.operativeState) {
      const op = opById(camp.activeOperative);
      const st = parseWeaponStateForDisplay(camp.operativeState, op);
      openBriefing('campaign', levels[idx].id, st);
    } else {
      openRoster('campaign');
    }
  }

  /* ================================================================== */
  /*  ROSTER                                                             */
  /* ================================================================== */
  function openRoster(mode, levelId, opts) {
    opts = opts || {};
    ctx.rosterMode = mode;
    ctx.rosterLevelId = levelId || null;
    ctx.rosterBack = opts.back || (mode === 'sandbox' ? 'missions' : 'title');
    ctx.selectedOpId = null; ctx.rosterHint = opts.hint || '';
    let entry = null;
    if (mode === 'campaign') {
      const levels = campaignLevels();
      const idx = U.clamp(save.campaign.missionIndex, 0, Math.max(0, levels.length - 1));
      entry = levels[idx] || null;
    } else entry = ZT.Levels.getEntry(levelId);
    if (!entry || !entry.ok) { gtoast('That level is not available.', 'error'); setView('title'); refreshTitle(); return; }
    ctx.rosterEntry = entry;
    const campaign = mode === 'campaign';
    $('roster-eyebrow').textContent = campaign ? 'STEP 01 / 03 — OPERATIVE SELECTION' : 'SANDBOX DEPLOYMENT — OPERATIVE SELECTION';
    $('roster-mode-tag').textContent = campaign ? 'CAMPAIGN' : 'SANDBOX // NO ROSTER PENALTIES';
    $('roster-mission-tag').textContent = (campaign ? ('MISSION ' + U.pad2(U.clamp(save.campaign.missionIndex, 0, campaignLevels().length - 1) + 1) + ' // ') : '') + entry.level.name.toUpperCase();
    const dead = save.campaign.deceased;
    const grid = $('roster-grid');
    grid.innerHTML = ZT.OPERATIVES.map((o) => {
      const kia = campaign && dead.includes(o.id);
      const st = o.stats;
      const statRow = (label, val, max, text) => '<div class="op-stat"><span>' + label + '</span><div class="op-bar"><i style="width:' + U.clamp(val / max * 100, 0, 100).toFixed(0) + '%"></i></div><b>' + text + '</b></div>';
      const chips = Object.keys(o.loadout || {}).map((wid) => { const w = ZT.WEAPONS[wid]; return '<span class="op-chip" style="--c:' + w.color + '"><i></i>' + w.short + '</span>'; }).join('') + '<span class="op-chip" style="--c:#55e0d2"><i></i>P-9</span>';
      return '<button type="button" class="op-card' + (kia ? ' kia' : '') + '" data-op="' + o.id + '" style="--ac:' + o.accent + '"' + (kia ? ' disabled' : '') + '>' +
        '<div class="op-top"><img src="' + ZT.Art.portrait(o) + '" alt="' + esc(o.callsign) + ' portrait"><span class="op-num">OP ' + o.num + '</span><span class="op-status ' + (kia ? 'kia' : 'ready') + '">' + (kia ? 'KIA' : 'READY') + '</span>' + (kia ? '<span class="op-stamp">KIA</span>' : '') + '</div>' +
        '<div class="op-body"><div class="op-callsign">' + esc(o.callsign) + '</div><div class="op-role"><span>' + esc(o.role) + '</span><span>' + (chips ? '' : '') + '</span></div>' +
        '<div class="op-tags">' + o.tags.map((t) => '<span>' + esc(t) + '</span>').join('') + '</div>' +
        '<div class="op-stats">' + statRow('VITALS', st.VITALS, 140, String(o.hp)) + statRow('SPEED', st.SPEED, 120, String(st.SPEED)) + statRow('ARMOR', st.ARMOR, 40, String(o.armor)) + '</div>' +
        '<p class="op-passive">' + esc(o.passive) + '</p>' +
        '<div class="op-loadout">' + chips + '</div></div></button>';
    }).join('');
    $('roster-confirm').disabled = true;
    setRosterNote(campaign ? 'Select a living operative. Their loadout and condition carry into the mission.' : 'Sandbox mode: pick any specialist. Campaign roster records are not changed.');
    setView('roster');
  }
  function setRosterNote(text, highlight) {
    const el = $('roster-note');
    el.textContent = text;
    el.style.color = highlight ? '#ffd18a' : '';
  }
  function selectRosterOp(opId) {
    const dead = save.campaign.deceased;
    if (ctx.rosterMode === 'campaign' && dead.includes(opId)) return;
    ctx.selectedOpId = opId;
    document.querySelectorAll('#roster-grid .op-card').forEach((card) => card.classList.toggle('selected', card.dataset.op === opId));
    $('roster-confirm').disabled = false;
    const op = opById(opId);
    const campaign = ctx.rosterMode === 'campaign';
    const alreadyActive = campaign && save.campaign.activeOperative === op.id && save.campaign.operativeState;
    const hint = ctx.rosterHint ? ' ' + ctx.rosterHint : '';
    setRosterNote(op.callsign + ' // ' + op.role + ' — ' + op.passive + (alreadyActive ? ' Carrying over current loadout and condition.' : ' Deploying with a fresh loadout.') + hint);
    uiSound('ui_click');
  }
  function confirmRoster() {
    const opId = ctx.selectedOpId;
    if (!opId) return;
    const op = opById(opId);
    if (ctx.rosterMode === 'campaign' && save.campaign.deceased.includes(opId)) return;
    let state;
    const campaign = ctx.rosterMode === 'campaign';
    if (campaign) {
      if (save.campaign.activeOperative === opId && save.campaign.operativeState) state = parseWeaponStateForDisplay(save.campaign.operativeState, op);
      else state = ZT.createOperativeState(op);
      save.campaign.activeOperative = opId;
      save.campaign.operativeState = ZT.serializeOperativeState(state);
      persist();
    } else state = ZT.createOperativeState(op);
    openBriefing(ctx.rosterMode, ctx.rosterEntry.id, state);
  }
  function leaveRoster() {
    if (ctx.rosterMode === 'sandbox') {
      if (ctx.rosterBack === 'forge') openForge(); else openMissions();
    } else { setView('title'); refreshTitle(); }
  }

  /* ================================================================== */
  /*  BRIEFING                                                           */
  /* ================================================================== */
  function openBriefing(mode, levelId, opState) {
    const entry = ZT.Levels.getEntry(levelId);
    if (!entry || !entry.ok) { gtoast('Level not found.', 'error'); return; }
    const lvl = entry.level, op = opById(opState.id);
    const st = parseWeaponStateForDisplay(opState, op);
    ctx.activeMode = mode;
    ctx.activeEntry = entry;
    ctx.activeOpState = st;
    ctx.missionStartState = ZT.serializeOperativeState(st);
    ctx.missionStartState.id = st.id;
    // serializeOperativeState deepClones and sets pistol reserve 'inf'; hp/armor preserved.
    ctx.briefingBack = mode === 'sandbox' ? (ctx.rosterBack === 'forge' ? 'forge' : 'missions') : 'roster';
    const campaign = mode === 'campaign';
    const idx = U.clamp(save.campaign.missionIndex, 0, Math.max(0, campaignLevels().length - 1));
    $('briefing-eyebrow').textContent = campaign ? ('STEP 02 / 03 — MISSION BRIEFING // ' + U.pad2(idx + 1) + ' OF ' + U.pad2(campaignLevels().length)) : 'SANDBOX DEPLOYMENT — MISSION BRIEFING';
    $('briefing-title').textContent = lvl.name;
    $('briefing-sector').textContent = lvl.sector;
    $('briefing-codename').textContent = lvl.codename || 'UNCATEGORISED';
    $('briefing-text').innerHTML = lvl.briefing.map((para) => '<p>' + esc(para) + '</p>').join('') || '<p>No briefing supplied for this level.</p>';
    // objectives derived from the level data
    const keys = Array.from(new Set(lvl.items.filter((it) => ZT.CONFIG.KEY_ITEMS[it.kind]).map((it) => ZT.CONFIG.KEY_ITEMS[it.kind])));
    const hasBoss = lvl.enemies.some((e) => e.kind === 'warden');
    const objs = [];
    objs.push('Eliminate every hostile on this deck' + (hasBoss ? ' — including the Warden' : ''));
    for (const col of keys) {
      const cols = new Set(Array.from(lvl.doors.values()).filter((d) => d.locked === col));
      objs.push('Recover the ' + col + ' keycard to unlock ' + cols.size + ' sealed door' + (cols.size === 1 ? '' : 's'));
    }
    objs.push('Reach the extraction pad and hold it until the lift engages');
    $('briefing-objectives').innerHTML = objs.map((o) => '<li>' + esc(o) + '</li>').join('');
    const t = lvl.threat;
    let pips = '';
    for (let i = 0; i < 5; i++) pips += '<i class="' + (i < t ? (i >= 4 && t >= 5 ? 'hot' : 'on') : '') + '"></i>';
    $('briefing-threat').innerHTML = pips;
    $('briefing-hostiles').textContent = U.pad2(lvl.enemyCount);
    $('briefing-par').textContent = U.formatTime(lvl.parTime);
    $('briefing-keys').textContent = String(keys.length);
    drawBlueprint($('brief-map'), lvl);
    $('brief-portrait').src = ZT.Art.portrait(op);
    $('brief-portrait').style.setProperty('--op-accent', op.accent);
    $('brief-portrait').style.borderColor = op.accent;
    $('brief-callsign').textContent = op.callsign;
    $('brief-role').textContent = op.role + ' // VITALS ' + st.hp + '/' + op.hp + ' // ARMOR ' + Math.round(st.armor);
    $('brief-role').style.color = op.accent;
    $('brief-passive').textContent = op.passive;
    $('brief-loadout').innerHTML = ZT.WEAPON_ORDER.filter((id) => st.weapons[id] && st.weapons[id].unlocked).map((id) => {
      const w = ZT.WEAPONS[id], ws = st.weapons[id];
      return '<span class="lw-chip" style="--c:' + w.color + '"><i></i>' + w.short + ' <small>' + ws.mag + ' / ' + (ws.reserve === Infinity ? '∞' : ws.reserve) + '</small></span>';
    }).join('');
    $('briefing-note').textContent = campaign
      ? (ctx.pendingNext || (save.campaign.completed.length > 0 && save.campaign.activeOperative === op.id) ? 'Carried-over loadout active. Once you deploy, this operative’s life is on the line.' : 'Insertion is live. Once you deploy, there is no second chance for this operative.')
      : 'Sandbox deployment: the level runs normally but the campaign roster and progress are not changed.';
    $('briefing-deploy').innerHTML = (campaign && idx === campaignLevels().length - 1 ? 'BEGIN FINAL ASSAULT' : 'BEGIN INSERTION') + ' <span>▸</span>';
    $('briefing-cancel').textContent = campaign ? 'ABORT TO COMMAND' : (ctx.briefingBack === 'forge' ? 'BACK TO LEVEL FORGE' : 'BACK TO MISSION SELECT');
    setView('briefing');
  }
  function leaveBriefing() {
    if (ctx.activeMode === 'campaign') { setView('title'); refreshTitle(); }
    else if (ctx.briefingBack === 'forge') openForge(); else openMissions();
  }

  /* ================================================================== */
  /*  MISSION SELECT                                                     */
  /* ================================================================== */
  function openMissions() {
    const list = allLevels();
    if (!ctx.missionSelectId || !list.some((e) => e.id === ctx.missionSelectId)) ctx.missionSelectId = list.length ? list[0].id : null;
    buildMissions();
    setView('missions');
  }
  function buildMissions() {
    const list = allLevels();
    const grid = $('missions-grid');
    if (!ctx.missionSelectId || !list.some((e) => e.id === ctx.missionSelectId)) ctx.missionSelectId = list.length ? list[0].id : null;
    grid.innerHTML = list.map((entry, i) => {
      const lvl = entry.level, raw = entry.raw;
      const keys = new Set(lvl.items.filter((it) => ZT.CONFIG.KEY_ITEMS[it.kind]).map((it) => ZT.CONFIG.KEY_ITEMS[it.kind])).size;
      const best = save.best[lvl.id];
      const blurb = (lvl.briefing && lvl.briefing[0]) || 'No briefing supplied.';
      const sel = entry.id === ctx.missionSelectId;
      return '<button type="button" class="mission-card' + (sel ? ' selected' : '') + '" data-id="' + esc(entry.id) + '">' +
        '<span class="mc-sel">SELECTED</span>' +
        '<div class="mc-top"><span>LVL ' + U.pad2(i + 1) + ' // ' + U.esc(lvl.codename || lvl.sector) + '</span><span class="mc-badge ' + (entry.custom ? 'custom' : '') + '">' + (entry.custom ? 'CUSTOM' : 'CAMPAIGN') + '</span></div>' +
        '<div class="mc-body"><div class="mc-title">' + esc(lvl.name) + '</div><div class="mc-sector">' + esc(lvl.sector) + '</div>' +
        '<div class="mc-blurb">' + esc(blurb) + '</div>' +
        '<div class="mc-meta"><span>THREAT <b>' + lvl.threat + '/5</b></span><span>HOSTILES <b>' + U.pad2(lvl.enemyCount) + '</b></span><span>PAR <b>' + U.formatTime(lvl.parTime) + '</b></span><span>KEYS <b>' + keys + '</b></span>' + (best ? '<span>BEST <b>' + best.score.toLocaleString('en-US') + '</b></span>' : '') + '</div></div></button>';
    }).join('') || '<div class="result-idle" style="padding:20px">No levels registered.</div>';
    $('missions-deploy').disabled = !ctx.missionSelectId;
    updateMissionsNote();
  }
  function updateMissionsNote() {
    const entry = ctx.missionSelectId ? ZT.Levels.getEntry(ctx.missionSelectId) : null;
    if (!entry) { $('missions-note').textContent = 'No level selected.'; return; }
    const lvl = entry.level;
    $('missions-note').textContent = lvl.name.toUpperCase() + ' // ' + lvl.sector + ' — ' + lvl.enemyCount + ' hostiles, par ' + U.formatTime(lvl.parTime) + '. ' + ((lvl.briefing && lvl.briefing[0]) || '');
  }
  function selectMission(id) {
    ctx.missionSelectId = id;
    document.querySelectorAll('#missions-grid .mission-card').forEach((c) => c.classList.toggle('selected', c.dataset.id === id));
    $('missions-deploy').disabled = !id;
    updateMissionsNote();
    uiSound('ui_click');
  }

  /* ================================================================== */
  /*  LEVEL FORGE                                                        */
  /* ================================================================== */
  function refreshForgeLevels() {
    const list = allLevels();
    $('forge-count').textContent = String(list.length);
    $('forge-levels').innerHTML = list.map((e) => '<div class="fl-row"><b>' + esc(e.level.name) + '</b><span>' + e.level.w + '×' + e.level.h + ' · ' + e.level.enemyCount + ' HOSTILES</span><span class="fl-tag ' + (e.custom ? 'custom' : '') + '">' + (e.custom ? 'CUSTOM' : 'CAMPAIGN') + '</span></div>').join('');
  }
  function openForge() {
    refreshForgeLevels();
    setView('forge');
  }
  function renderForgeResult(entry, warnings) {
    const box = $('forge-result-body');
    if (!entry) { box.innerHTML = '<p class="result-idle">No level loaded yet. Drop in a file or paste JSON, then validate. Valid levels are registered instantly and can be launched below.</p>'; return; }
    if (!entry.ok) {
      const errs = entry.errors || ['Unknown error.'];
      box.innerHTML = '<div class="result-title-row err">✕ VALIDATION FAILED // ' + errs.length + ' ERROR' + (errs.length === 1 ? '' : 'S') + '</div><ul class="result-list err">' + errs.map((e) => '<li>' + esc(e) + '</li>').join('') + '</ul>' + ((entry.warnings && entry.warnings.length) ? '<div class="result-title-row warn">WARNINGS</div><ul class="result-list warn">' + entry.warnings.map((e) => '<li>' + esc(e) + '</li>').join('') + '</ul>' : '') + '<p class="result-idle">Fix the data above and validate again — nothing was registered.</p>';
      return;
    }
    const lvl = entry.level;
    const warnHtml = (warnings && warnings.length) ? '<div class="result-title-row warn">WARNINGS</div><ul class="result-list warn">' + warnings.map((e) => '<li>' + esc(e) + '</li>').join('') + '</ul>' : '';
    box.innerHTML = '<div class="result-title-row ok">● LEVEL REGISTERED // ' + esc(lvl.name.toUpperCase()) + '</div>' +
      '<div class="result-ok-grid"><div><span>GRID</span><b>' + lvl.w + '×' + lvl.h + '</b></div><div><span>HOSTILES</span><b>' + lvl.enemyCount + '</b></div><div><span>PICKUPS</span><b>' + lvl.items.length + '</b></div><div><span>ID</span><b style="font-size:12px">' + esc(lvl.id) + '</b></div></div>' +
      warnHtml +
      '<div class="result-launch"><button class="btn btn-primary btn-sm" data-launch="' + esc(lvl.id) + '">LAUNCH LEVEL NOW <span>▸</span></button><button class="btn btn-ghost btn-sm" data-goto-missions="1">VIEW IN MISSION SELECT</button></div>';
  }
  function validateForge() {
    const text = $('forge-json').value.trim();
    if (!text) { renderForgeResult({ ok: false, errors: ['Paste or load some level JSON first.'], warnings: [] }); return; }
    let raw;
    try { raw = JSON.parse(text); }
    catch (e) { renderForgeResult({ ok: false, errors: ['JSON parse error: ' + e.message], warnings: [] }); gtoast('Level JSON could not be parsed.', 'error'); return; }
    let entry;
    try { entry = ZT.Levels.addCustom(raw); }
    catch (e) { renderForgeResult({ ok: false, errors: ['Unexpected loader error: ' + e.message], warnings: [] }); return; }
    if (entry.ok) {
      ctx.forgeEntry = entry;
      renderForgeResult(entry, entry.warnings);
      refreshForgeLevels(); refreshTitle();
      gtoast('LEVEL REGISTERED // ' + entry.level.name.toUpperCase(), 'ok');
      uiSound('pickup_weapon');
    } else {
      renderForgeResult(entry, entry.warnings);
      gtoast('Validation failed — see the report.', 'error');
      uiSound('door_denied');
    }
  }
  function readForgeFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => { $('forge-json').value = String(reader.result || ''); validateForge(); };
    reader.onerror = () => gtoast('Could not read that file.', 'error');
    reader.readAsText(file);
  }

  /* ================================================================== */
  /*  MISSION LIFECYCLE                                                  */
  /* ================================================================== */
  function showCaptureHint(title, sub) {
    $('capture-title').textContent = title;
    $('capture-sub').textContent = sub;
    $('capture-hint').classList.remove('hidden');
  }
  function hideCaptureHint() { const el = $('capture-hint'); if (el) el.classList.add('hidden'); }
  const DEFAULT_CAPTURE_SUB = 'WASD MOVE  ·  SHIFT SPRINT  ·  RMB AIM  ·  LMB FIRE  ·  E USE  ·  ESC PAUSE';
  function enableFallback() {
    if (!ctx.game) return;
    const input = ctx.game.input;
    if (input.isLocked()) return;
    input.fallback = true;
    $('game-frame').classList.add('fallback-look');
    showCaptureHint('FREE-CURSOR AIM ACTIVE', 'Mouse capture is unavailable here — move the mouse across the view to aim, click to fire, ESC to pause.');
    clearTimeout(ctx.hintTimer);
    ctx.hintTimer = setTimeout(() => { if (ctx.view === 'game') hideCaptureHint(); }, 4800);
  }
  function requestCapture() {
    if (!ctx.game) return;
    const input = ctx.game.input;
    input.fallback = false;
    $('game-frame').classList.remove('fallback-look');
    showCaptureHint('CLICK TO CAPTURE MOUSE', DEFAULT_CAPTURE_SUB);
    input.requestLock();
    clearTimeout(ctx.captureTimer); clearTimeout(ctx.hintTimer);
    ctx.captureTimer = setTimeout(() => {
      if (ctx.view === 'game' && ctx.game && ctx.game.state === 'playing' && !input.isLocked()) enableFallback();
    }, 360);
  }
  function startFromSnapshot() {
    if (!ctx.activeEntry || !ctx.missionStartState) { gtoast('No mission selected.', 'error'); return; }
    unlockAudio();
    const op = opById(ctx.missionStartState.id);
    const st = parseWeaponStateForDisplay(U.deepClone(ctx.missionStartState), op);
    setView('game');
    setupHudForMission(ctx.activeEntry, op);
    try {
      ctx.game.loadMission(ctx.activeEntry, st);
      ctx.game.start();
    } catch (e) {
      console.error(e); gtoast('Failed to start mission: ' + e.message, 'error'); setView('title'); refreshTitle(); return;
    }
    requestCapture();
  }
  function deployFromBriefing() {
    startFromSnapshot();
  }
  function pauseGame() {
    if (!ctx.game || ctx.game.state !== 'playing') return;
    ctx.game.pause();
    clearTimeout(ctx.captureTimer); clearTimeout(ctx.hintTimer);
    hideCaptureHint();
    $('bigmap-overlay').classList.remove('show');
    if (ctx.hudCache) ctx.hudCache.showBig = false;
    ctx.audio.stopMusic();
    setView('pause');
    refreshPause();
    if (ctx.game.input.isLocked()) ctx.game.input.exitLock();
  }
  function resumeGame() {
    if (ctx.view !== 'pause' || !ctx.game) return;
    setView('game');
    ctx.game.resume();
    requestCapture();
  }
  function refreshPause() {
    if (!ctx.activeEntry) return;
    const lvl = ctx.activeEntry.level;
    const campaign = ctx.activeMode === 'campaign';
    const idx = campaign ? U.clamp(save.campaign.missionIndex, 0, Math.max(0, campaignLevels().length - 1)) : 0;
    $('pause-mission').textContent = (campaign ? ('MISSION ' + U.pad2(idx + 1) + ' // ') : 'SANDBOX // ') + lvl.name.toUpperCase();
    const op = opById(ctx.activeOpState.id);
    $('pause-op').textContent = op.callsign + ' // ' + op.role + ' // ' + lvl.sector;
    applySettings();
  }
  function restartFromPause() {
    if (ctx.view !== 'pause') return;
    startFromSnapshot();
  }
  function abortToTitle() {
    if (ctx.game) { ctx.game.stop(); if (ctx.game.input.isLocked()) ctx.game.input.exitLock(); }
    clearTimeout(ctx.captureTimer); clearTimeout(ctx.hintTimer);
    hideCaptureHint();
    setView('title'); refreshTitle();
  }
  function abortToSandboxOrigin() {
    if (ctx.game) { ctx.game.stop(); if (ctx.game.input.isLocked()) ctx.game.input.exitLock(); }
    if (ctx.briefingBack === 'forge') openForge(); else openMissions();
  }

  function handleMissionComplete(result) {
    ctx.lastResult = result;
    const camp = save.campaign;
    const levels = campaignLevels();
    const campaign = ctx.activeMode === 'campaign';
    // best score
    const prevBest = save.best[result.levelId];
    if (!prevBest || result.score > prevBest.score) save.best[result.levelId] = { score: result.score, grade: result.grade, time: result.time, accuracy: result.accuracy, kills: result.kills };
    if (campaign) {
      const t = camp.totals;
      t.kills += result.kills; t.shots += result.shots; t.hits += result.hits; t.time += result.time; t.damageTaken += result.damageTaken; t.score += result.score;
      if (!camp.completed.includes(result.levelId)) camp.completed.push(result.levelId);
      const op = ctx.game.operative;
      const nextState = ZT.serializeOperativeState(ctx.game.getOperativeState());
      nextState.id = op.id;
      const curIdx = levels.findIndex((e) => e.id === ctx.activeEntry.id);
      const isFinal = curIdx >= levels.length - 1 || curIdx < 0;
      if (isFinal) {
        camp.complete = true; camp.completed = levels.map((e) => e.id); camp.activeOperative = null; camp.operativeState = null; ctx.pendingNext = null;
        persist();
        setView('victory'); populateVictory(); gameExitLock();
        ctx.audio.startMusic('title');
        setTimeout(() => { if (ctx.view === 'victory' && ctx.audio.ctx) ctx.audio.play('campaign_complete'); }, 450);
      } else {
        const nextEntry = levels[curIdx + 1];
        camp.missionIndex = Math.max(camp.missionIndex, curIdx + 1);
        camp.activeOperative = op.id;
        camp.operativeState = nextState;
        ctx.pendingNext = { levelId: nextEntry.id, opState: parseWeaponStateForDisplay(nextState, op) };
        persist();
        setView('debrief'); populateDebrief(result, true, nextEntry); gameExitLock();
        ctx.audio.startMusic('title');
      }
    } else {
      ctx.pendingNext = null; persist();
      setView('debrief'); populateDebrief(result, false, null); gameExitLock();
      ctx.audio.startMusic('title');
    }
  }
  function gameExitLock() { if (ctx.game && ctx.game.input.isLocked()) ctx.game.input.exitLock(); }

  function handlePlayerDeath(result) {
    ctx.lastResult = result;
    const camp = save.campaign;
    const campaign = ctx.activeMode === 'campaign';
    const op = ctx.game.operative;
    ctx.kiaMode = campaign ? 'campaign' : 'sandbox';
    if (campaign) {
      if (!camp.deceased.includes(op.id)) camp.deceased.push(op.id);
      if (camp.activeOperative === op.id) { camp.activeOperative = null; camp.operativeState = null; }
      camp.totals.deaths++;
      persist();
    }
    populateKia(result, campaign, op);
    setView('kia');
    clearTimeout(ctx.captureTimer); clearTimeout(ctx.hintTimer);
    hideCaptureHint(); ctx.audio.stopMusic();
    gameExitLock();
  }

  function populateDebrief(r, campaign, nextEntry) {
    const lvl = ctx.activeEntry.level;
    const idx = campaign ? U.clamp(save.campaign.missionIndex - 1, 0, Math.max(0, campaignLevels().length - 1)) : 0;
    $('debrief-eyebrow').textContent = campaign ? ('MISSION ' + U.pad2(idx + 1) + ' // AFTER-ACTION REPORT') : 'SANDBOX RUN // AFTER-ACTION REPORT';
    $('debrief-sub').textContent = lvl.sector + ' — ' + lvl.name;
    $('debrief-grade').dataset.grade = r.grade;
    $('debrief-grade').querySelector('b').textContent = r.grade;
    $('debrief-time').textContent = U.formatTime(r.time);
    $('debrief-par').textContent = 'PAR ' + U.formatTime(r.parTime) + (r.time <= r.parTime ? ' // UNDER PAR' : ' // OVER PAR');
    $('debrief-kills').textContent = r.kills + ' / ' + r.total;
    $('debrief-acc').textContent = Math.round(r.accuracy * 100) + '%';
    $('debrief-shots').textContent = r.hits + ' / ' + r.shots + ' TRIGGER PULLS HIT';
    $('debrief-dmg').textContent = String(r.damageTaken);
    $('debrief-vitals').textContent = 'VITALS REMAINING ' + Math.round(r.hp / r.maxHp * 100) + '%';
    $('debrief-score').textContent = r.score.toLocaleString('en-US');
    $('debrief-breakdown').textContent = 'CLEAR +' + r.base + ' · TIME +' + r.timeBonus + ' · ACC +' + r.accBonus + ' · DMG −' + r.dmgPenalty;
    const notes = {
      'breach-point': 'Docking Bay 7 is secure. The lift is taking you down to the cryo decks — expect tighter corridors and things that spit acid.',
      'cold-storage': 'Cryo wing clear. The reactor decks are venting coolant and acid; keep moving, use the bridges, and watch your armor.',
      'reactor-core': 'The reactor is stable for now. The growth above Deck 09 is worse than the briefing admitted. Whatever is controlling it will not go quietly.'
    };
    $('debrief-note').textContent = campaign ? (notes[r.levelId] || 'Deck clear. Rearm, recover, and prepare for the next insertion.') : 'Sandbox run complete. Campaign roster and progress are untouched — use Mission Select to try another level or load one in the Level Forge.';
    $('debrief-squad').innerHTML = miniChips(ctx.activeMode === 'campaign' ? save.campaign.activeOperative : null);
    const nextBtn = $('debrief-next');
    if (campaign && nextEntry) {
      nextBtn.classList.remove('hidden'); nextBtn.innerHTML = 'NEXT ASSIGNMENT // ' + esc(nextEntry.level.name.toUpperCase()) + ' <span>▸</span>';
    } else if (!campaign) {
      nextBtn.classList.remove('hidden'); nextBtn.innerHTML = 'RETURN TO MISSION SELECT <span>▸</span>';
    } else nextBtn.classList.add('hidden');
  }

  function populateKia(r, campaign, op) {
    const dead = save.campaign.deceased;
    const aliveOps = ZT.OPERATIVES.filter((o) => !dead.includes(o.id));
    const squadLost = campaign && aliveOps.length === 0;
    ctx.kiaReset = squadLost;
    $('kia-eyebrow').textContent = campaign ? (squadLost ? 'CAMPAIGN FAILURE // ALL OPERATIVES KIA' : 'SQUAD TELEMETRY // BIOSIGNS LOST') : 'SANDBOX TELEMETRY // SIMULATION CASUALTY';
    $('kia-heading').innerHTML = squadLost ? 'SQUAD <em>LOST</em>' : 'OPERATIVE <em>DOWN</em>';
    $('kia-portrait').src = ZT.Art.portrait(op);
    $('kia-portrait-wrap').style.borderColor = 'rgba(255,87,71,.55)';
    $('kia-callsign').textContent = op.callsign;
    $('kia-role').textContent = op.role + ' // ' + (campaign ? 'KILLED IN ACTION' : 'SIMULATION CASUALTY');
    if (squadLost) $('kia-message').textContent = 'That was the last specialist on the roster. Zero Tolerance has no one left to send. Reset the campaign to rebuild the squad, or undo this casualty and try the mission again.';
    else if (campaign) $('kia-message').textContent = 'The squad has lost ' + op.callsign + '. Their slot on the roster is closed for the rest of this campaign. ' + (aliveOps.length ? aliveOps.length + ' specialist' + (aliveOps.length === 1 ? '' : 's') + ' remain' + (aliveOps.length === 1 ? 's' : '') + ' available.' : '');
    else $('kia-message').textContent = 'Sandbox deployment failed. No roster record was changed — redeploy this operative, or return to command and pick another level.';
    $('kia-stats').innerHTML = '<span>TIME <b>' + U.formatTime(r.time) + '</b></span><span>HOSTILES <b>' + r.kills + ' / ' + r.total + '</b></span><span>ACCURACY <b>' + Math.round(r.accuracy * 100) + '%</b></span><span>PICKUPS <b>' + r.pickups + '</b></span>';
    $('kia-squad').innerHTML = ZT.OPERATIVES.map((o) => {
      const isDead = dead.includes(o.id);
      return '<span class="kia-chip ' + (isDead ? 'dead' : '') + '"><img src="' + ZT.Art.portrait(o) + '" alt="">' + esc(o.callsign) + ' // ' + (isDead ? 'KIA' : o.role) + '</span>';
    }).join('');
    const nextBtn = $('kia-next'), retryBtn = $('kia-retry'), titleBtn = $('kia-title');
    if (campaign) {
      if (squadLost) { nextBtn.classList.remove('hidden'); nextBtn.innerHTML = 'RESET CAMPAIGN <span>▸</span>'; retryBtn.textContent = 'UNDO KIA & RETRY MISSION'; }
      else { nextBtn.classList.remove('hidden'); nextBtn.innerHTML = 'SELECT NEXT OPERATIVE <span>▸</span>'; retryBtn.textContent = 'RESTART THIS MISSION'; }
      titleBtn.textContent = 'ABORT TO COMMAND';
      $('kia-foot').textContent = 'SQUAD STATUS // ' + aliveOps.length + ' OF 5 ACTIVE  ·  ' + dead.length + ' KIA  ·  RETRYING UNDOES THIS CASUALTY';
    } else {
      nextBtn.classList.add('hidden'); retryBtn.textContent = 'REDEPLOY OPERATIVE'; titleBtn.textContent = 'RETURN TO COMMAND';
      $('kia-foot').textContent = 'SANDBOX MODE // ROSTER RECORDS UNCHANGED';
    }
  }

  function retryAfterKia() {
    if (ctx.kiaMode === 'campaign') {
      const camp = save.campaign, opId = ctx.missionStartState.id;
      camp.deceased = camp.deceased.filter((id) => id !== opId);
      camp.activeOperative = opId;
      camp.operativeState = U.deepClone(ctx.missionStartState);
      camp.totals.deaths = Math.max(0, (camp.totals.deaths || 0) - 1);
      persist();
    }
    startFromSnapshot();
  }
  function nextAfterKia() {
    if (ctx.kiaReset) {
      resetCampaignData();
      openRoster('campaign');
      return;
    }
    if (ctx.kiaMode === 'campaign') {
      const nextIdx = U.clamp(save.campaign.missionIndex, 0, Math.max(0, campaignLevels().length - 1));
      openRoster('campaign', null, { back: 'title', hint: 'Pick the specialist who goes in after the casualty.' });
    }
  }

  function populateVictory() {
    const camp = save.campaign, t = camp.totals;
    const acc = t.shots > 0 ? t.hits / t.shots : 0;
    $('victory-score').textContent = Math.round(t.score).toLocaleString('en-US');
    $('victory-kills').textContent = String(t.kills);
    $('victory-time').textContent = U.formatTime(t.time);
    $('victory-acc').textContent = Math.round(acc * 100) + '%';
    $('victory-kia').textContent = String(camp.deceased.length);
    const dead = camp.deceased;
    const kiaCount = dead.length;
    if (kiaCount === 0) $('victory-lede').textContent = 'The Warden is dead. Its brood burns with the nest. Europa-1 is silent again — and all five of your specialists are still breathing.';
    else if (kiaCount <= 2) $('victory-lede').textContent = 'The Warden is dead. Its brood burns with the nest. The reactor clock stopped with minutes to spare — but the victory was bought with the lives of ' + kiaCount + ' of your specialists.';
    else $('victory-lede').textContent = 'The Warden is dead. Its brood burns with the nest. Europa-1 is back in Planet Defense Corps hands, paid for in full by ' + kiaCount + ' of the five specialists who boarded her.';
    $('victory-squad').innerHTML = ZT.OPERATIVES.map((o) => '<span class="squad-mini ' + (dead.includes(o.id) ? 'dead' : '') + '"><img src="' + ZT.Art.portrait(o) + '" alt="">' + esc(o.callsign) + ' // ' + (dead.includes(o.id) ? 'KIA' : 'SURVIVED') + '</span>').join('');
  }

  /* ================================================================== */
  /*  FIELD MANUAL                                                       */
  /* ================================================================== */
  function openManual() { $('screen-manual').classList.add('open'); }
  function closeManual(force) { const m = $('screen-manual'); if (m) m.classList.remove('open'); }

  /* ================================================================== */
  /*  EVENT BINDING                                                      */
  /* ================================================================== */
  function bindUi() {
    // title
    $('btn-continue').addEventListener('click', onContinue);
    $('btn-missions').addEventListener('click', openMissions);
    $('btn-forge').addEventListener('click', openForge);
    $('btn-manual').addEventListener('click', openManual);
    $('btn-reset').addEventListener('click', () => {
      if (!window.confirm('Reset the campaign? Roster casualties, mission progress and best scores will be wiped. Settings are kept.')) return;
      resetCampaignData(); refreshTitle(); gtoast('Campaign reset. All five specialists are active.', 'ok');
    });
    // roster
    $('roster-grid').addEventListener('click', (e) => {
      const card = e.target.closest('.op-card');
      if (!card || card.disabled) return;
      selectRosterOp(card.dataset.op);
    });
    $('roster-confirm').addEventListener('click', confirmRoster);
    $('roster-back').addEventListener('click', leaveRoster);
    $('roster-cancel').addEventListener('click', leaveRoster);
    // briefing
    $('briefing-back').addEventListener('click', () => {
      if (ctx.activeMode === 'campaign') openRoster('campaign', null, { back: 'title' });
      else openRoster('sandbox', ctx.activeEntry.id, { back: ctx.briefingBack === 'forge' ? 'forge' : 'missions' });
    });
    $('briefing-cancel').addEventListener('click', leaveBriefing);
    $('briefing-deploy').addEventListener('click', deployFromBriefing);
    // missions
    $('missions-back').addEventListener('click', () => { setView('title'); refreshTitle(); });
    $('missions-grid').addEventListener('click', (e) => {
      const card = e.target.closest('.mission-card'); if (card) selectMission(card.dataset.id);
    });
    $('missions-grid').addEventListener('dblclick', (e) => {
      const card = e.target.closest('.mission-card'); if (card) { selectMission(card.dataset.id); openRoster('sandbox', card.dataset.id, { back: 'missions' }); }
    });
    $('missions-deploy').addEventListener('click', () => { if (ctx.missionSelectId) openRoster('sandbox', ctx.missionSelectId, { back: 'missions' }); });
    $('missions-forge').addEventListener('click', openForge);
    // forge
    $('forge-back').addEventListener('click', () => { setView('title'); refreshTitle(); });
    $('forge-browse').addEventListener('click', () => $('forge-file').click());
    $('forge-file').addEventListener('change', (e) => { if (e.target.files && e.target.files[0]) { readForgeFile(e.target.files[0]); e.target.value = ''; } });
    const dz = $('forge-drop');
    ['dragenter', 'dragover'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); e.stopPropagation(); dz.classList.add('drag'); }));
    ['dragleave', 'dragend'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove('drag'); }));
    dz.addEventListener('drop', (e) => {
      e.preventDefault(); e.stopPropagation(); dz.classList.remove('drag');
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) readForgeFile(e.dataTransfer.files[0]);
    });
    $('forge-example').addEventListener('click', () => { $('forge-json').value = SAMPLE_LEVEL_JSON; $('forge-json').focus(); });
    $('forge-clear').addEventListener('click', () => { $('forge-json').value = ''; renderForgeResult(null); });
    $('forge-validate').addEventListener('click', validateForge);
    $('forge-result-body').addEventListener('click', (e) => {
      const launch = e.target.closest('[data-launch]');
      if (launch) { openRoster('sandbox', launch.dataset.launch, { back: 'forge' }); return; }
      if (e.target.closest('[data-goto-missions]')) openMissions();
    });
    // pause
    $('pause-resume').addEventListener('click', resumeGame);
    $('pause-restart').addEventListener('click', restartFromPause);
    $('pause-abort').addEventListener('click', () => { abortToTitle(); });
    $('set-sensitivity').addEventListener('input', (e) => { save.settings.sensitivity = parseFloat(e.target.value) || 1; applySettings(); persist(); });
    $('set-volume').addEventListener('input', (e) => { save.settings.volume = U.clamp(parseFloat(e.target.value) || 0, 0, 1); if (save.settings.volume > 0 && save.settings.muted) save.settings.muted = false; applySettings(); persist(); });
    $('set-quality').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-q]'); if (!b) return;
      save.settings.quality = b.dataset.q; applySettings(); persist(); uiSound('ui_click');
    });
    // debrief
    $('debrief-next').addEventListener('click', () => {
      if (ctx.activeMode === 'campaign' && ctx.pendingNext) {
        openBriefing('campaign', ctx.pendingNext.levelId, ctx.pendingNext.opState);
      } else openMissions();
    });
    $('debrief-replay').addEventListener('click', () => {
      // Replays run as sandbox-style sorties so campaign progress can never be awarded twice.
      ctx.activeMode = 'sandbox';
      if (ctx.pendingNext) { /* keep */ }
      startFromSnapshot();
    });
    $('debrief-title').addEventListener('click', () => { abortToTitle(); });
    // kia
    $('kia-next').addEventListener('click', nextAfterKia);
    $('kia-retry').addEventListener('click', retryAfterKia);
    $('kia-title').addEventListener('click', () => { abortToTitle(); });
    // victory
    $('victory-new').addEventListener('click', () => { resetCampaignData(); openRoster('campaign'); });
    $('victory-title').addEventListener('click', () => { abortToTitle(); });
    // manual
    document.querySelectorAll('[data-close-manual]').forEach((el) => el.addEventListener('click', () => closeManual()));
    // capture fallback: clicking the canvas while not captured retries pointer lock
    $('game-canvas').addEventListener('click', () => {
      if (ctx.view === 'game' && ctx.game && ctx.game.state === 'playing' && !ctx.game.input.isLocked() && !ctx.game.input.fallback) requestCapture();
    });
    // pointer lock handling
    document.addEventListener('pointerlockchange', () => {
      if (!ctx.game || ctx.view !== 'game') return;
      const input = ctx.game.input;
      if (input.isLocked()) {
        input.fallback = false; $('game-frame').classList.remove('fallback-look');
        clearTimeout(ctx.captureTimer); clearTimeout(ctx.hintTimer); hideCaptureHint();
      } else if (ctx.game.state === 'playing') {
        pauseGame();
      }
    });
    document.addEventListener('pointerlockerror', () => {
      if (ctx.view === 'game' && ctx.game && ctx.game.state === 'playing') enableFallback();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && ctx.view === 'game' && ctx.game && ctx.game.state === 'playing') pauseGame();
    });
    // global audio unlock + key behavior
    window.addEventListener('pointerdown', unlockAudio, { capture: true });
    window.addEventListener('keydown', unlockAudio, { capture: true });
    window.addEventListener('keydown', (e) => {
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const manualOpen = $('screen-manual').classList.contains('open');
      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (manualOpen) { closeManual(); e.preventDefault(); return; }
        if (ctx.view === 'game' && ctx.game && ctx.game.state === 'playing') {
          if (!ctx.game.input.isLocked()) { e.preventDefault(); pauseGame(); }
          else if (e.code === 'KeyP') { e.preventDefault(); pauseGame(); }
        }
        return;
      }
      if (e.code === 'KeyM' && ['game', 'pause'].includes(ctx.view)) { toggleMute(); }
    });
    // shared click sound (after unlock capture listener runs)
    document.addEventListener('click', (e) => {
      const btn = e.target.closest && e.target.closest('.btn, .menu-btn, .op-card, .mission-card, .segmented button, .modal-close, .link-btn');
      if (btn && !btn.disabled) uiSound('ui_click');
    });
    window.addEventListener('resize', () => { updateUnit(); });
  }

  function buildManual() {
    const rows = ZT.WEAPON_ORDER.map((id) => {
      const w = ZT.WEAPONS[id];
      return '<div class="arsenal-row" style="--wc:' + w.color + '"><b>' + esc(w.name) + '</b><span>' + esc(w.desc) + '</span></div>';
    }).join('');
    $('manual-arsenal').innerHTML = rows;
  }

  /* ================================================================== */
  /*  SAMPLE LEVEL JSON (kept in sync with levels/custom-example.json)   */
  /* ================================================================== */
  const SAMPLE_LEVEL_JSON = `{
  "schema": 1,
  "id": "supply-depot",
  "name": "Supply Depot (Example)",
  "sector": "CUSTOM SECTOR // TEST BED",
  "codename": "LEVEL FORGE SAMPLE",
  "threat": 2,
  "parTime": 150,
  "music": "europa",
  "briefing": [
    "A compact example level showing everything a custom map needs: rooms, a keycard door, a hazard floor, enemy spawns, pickups and an exit pad.",
    "Load this file on the LEVEL FORGE screen (or copy it as a starting point), edit the rows and lists, then load it again. No engine code needs to change."
  ],
  "environment": {
    "floor": "floor_metal",
    "ceiling": "ceil_metal",
    "ambient": 0.84,
    "fogColor": [8, 15, 24],
    "fogDensity": 0.07,
    "fogStrength": 0.6
  },
  "tiles": {
    "#": "hull", "=": "hull_light", "-": "hull_dark", "E": "emblem",
    "T": "tech", "^": "reactor", "!": "hazard_wall",
    "D": "door", "R": "door_red", "h": { "floor": "floor_hazard", "hazard": 8 },
    "g": "grate", "t": { "floor": "floor_lab", "ceiling": "ceil_lab" },
    "X": "exit", ".": "plain"
  },
  "rows": [
    "#EEEEE######=====#",
    "=.....=####=.....T",
    "=.....=####=..tt.T",
    "=.....D....D.....T",
    "=.....=....=.....T",
    "#======#..#=TT####",
    "=======Thh#=======",
    "=......T..!......=",
    "=...g..D..R..XXX.=",
    "=......T..T..XXX.=",
    "=......T..T......=",
    "=------####------="
  ],
  "start": { "x": 2.5, "y": 3.5, "angle": 0 },
  "enemies": [
    { "kind": "skitter", "x": 13.5, "y": 3.5 },
    { "kind": "trooper", "x": 14.5, "y": 1.5 },
    { "kind": "trooper", "x": 8.5, "y": 7.5 },
    { "kind": "spitter", "x": 3.5, "y": 9.5 },
    { "kind": "brute", "x": 15.5, "y": 10.5, "drop": "medkit" }
  ],
  "items": [
    { "kind": "medkit", "x": 1.5, "y": 1.5 },
    { "kind": "ammo_rifle", "x": 5.5, "y": 1.5 },
    { "kind": "armor", "x": 9.5, "y": 5.5 },
    { "kind": "weapon_shotgun", "x": 12.5, "y": 1.5 },
    { "kind": "key_red", "x": 15.5, "y": 2.5 },
    { "kind": "ammo_shells", "x": 16.5, "y": 3.5 },
    { "kind": "medkit", "x": 5.5, "y": 9.5 },
    { "kind": "ammo_cells", "x": 2.5, "y": 8.5 },
    { "kind": "armor", "x": 1.5, "y": 10.5 },
    { "kind": "medkit", "x": 11.5, "y": 7.5 },
    { "kind": "armor", "x": 16.5, "y": 7.5 }
  ]
}`;

  /* ================================================================== */
  /*  BOOT                                                               */
  /* ================================================================== */
  function init() {
    TitleBG.init();
    buildManual();
    $('build-version').textContent = ZT.VERSION;
    ctx.game = new ZT.Game($('game-canvas'), {
      onHud: updateHud,
      onToast: pushHudToast,
      onComplete: handleMissionComplete,
      onDeath: handlePlayerDeath
    });
    ctx.game.setAudio(ctx.audio);
    ZT.app = ctx; // debug / automation handle (game, save state helpers and view context)
    ctx.getSave = function () { return save; };
    ctx.game.setSettings({ sensitivity: save.settings.sensitivity, quality: save.settings.quality });
    ctx.audio.setVolume(save.settings.volume);
    ctx.audio.setMuted(!!save.settings.muted);
    bindUi();
    applySettings();
    // If a custom level file was added, it is only for this session; refresh lists handles it.
    refreshForgeLevels();
    refreshTitle();
    setView('title');
    TitleBG.start();
    requestAnimationFrame(uiTick);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
