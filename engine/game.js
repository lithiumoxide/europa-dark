/*
 * ZERO TOLERANCE // EUROPA-1 — engine/game.js
 * Simulation layer: player movement & weapons, enemy AI with flow-field
 * pathing, doors/keys, pickups, hazards, exit pads, mission stats.
 * The Game class knows nothing about the campaign, menus or level content.
 */
(function () {
  'use strict';
  const ZT = window.ZT;
  const U = ZT.Util;
  const C = ZT.CONFIG;
  const TAU = Math.PI * 2;
  const SWITCH_TIME = 0.26;
  const DOOR_SPEED = 2.6;

  class Game {
    constructor(canvas, hooks) {
      this.canvas = canvas;
      this.hooks = hooks || {};
      this.renderer = new ZT.Renderer(canvas);
      this.input = new ZT.Input(canvas);
      this.settings = { sensitivity: 1.0, quality: 'medium' };
      this.state = 'idle';
      this.level = null;
      this.time = 0;
      this.audio = null;
      this._last = 0;
      this._loop = this._loop.bind(this);
      this._running = true;
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(this._loop);
    }

    setSettings(s) {
      Object.assign(this.settings, s || {});
      if (s && s.quality) this._applyQuality();
    }
    setAudio(a) { this.audio = a; }
    _applyQuality() {
      const q = C.QUALITY[this.settings.quality] || C.QUALITY.medium;
      this.renderer.setSize(q.width, q.height);
      if (this.level && this.state !== 'idle') this.renderer.render(this);
    }
    sfx(name) { if (this.audio) this.audio.play(name); }
    toast(text, type, dur) {
      if (this.hooks.onToast) this.hooks.onToast({ text, type: type || 'info', dur: dur || 2.0 });
    }

    /* ================================================================ */
    /*  LOOP                                                            */
    /* ================================================================ */
    _loop(ts) {
      if (!this._running) return;
      if (!this._last) this._last = ts;
      let dt = (ts - this._last) / 1000;
      this._last = ts;
      if (dt > 0.05) dt = 0.05;
      if (dt <= 0) dt = 0.016;
      if (this.state === 'playing') {
        this.update(dt);
        this.renderer.render(this);
      } else if (this.state === 'dying') {
        this._updateDying(dt);
        this.renderer.render(this);
      }
      this.input.endFrame();
      requestAnimationFrame(this._loop);
    }

    /* ================================================================ */
    /*  MISSION SETUP                                                   */
    /* ================================================================ */
    loadMission(entry, opStateIn) {
      if (!entry || !entry.level) throw new Error('loadMission: invalid level entry');
      this.state = 'loading';
      this.level = null;
      const src = entry.level;
      // Runtime copy: doors and exploration are mutable, geometry arrays are shared read-only.
      const rt = Object.assign({}, src);
      rt.doors = new Map();
      for (const [idx, d] of src.doors) rt.doors.set(idx, { idx: d.idx, x: d.x, y: d.y, open: 0, target: 0, locked: d.locked, tex: d.tex });
      rt.explored = new Uint8Array(src.w * src.h);
      rt.env = src.env;
      this.entry = entry;
      this.level = rt;
      this.rawLevel = entry.raw;
      this.variants = ZT.Art.prepare(rt.env.fogColor, rt.env.fogStrength);
      this._applyQuality();
      this.renderer.setLevel(rt, this.variants);

      const op = ZT.findOperative(opStateIn && opStateIn.id);
      const st = ZT.normalizeOperativeState(opStateIn, op);
      this.operative = op;
      this.player = {
        x: rt.start.x, y: rt.start.y, angle: U.normAngle(U.deg2rad(rt.start.angle)),
        maxHp: op.hp, hp: U.clamp(st.hp, 1, op.hp), armor: U.clamp(st.armor, 0, 100),
        radius: C.PLAYER_RADIUS, weapons: st.weapons, weaponIndex: st.weaponIndex,
        alive: true, keys: new Set(), stepAcc: 0, stepSide: 0
      };
      this.weaponIndex = this.player.weaponIndex;
      this.weapon = ZT.WEAPONS[ZT.WEAPON_ORDER[this.weaponIndex]] || ZT.WEAPONS.pistol;

      this.enemies = rt.enemies.map((e, i) => this._makeEnemy(e, i));
      this.items = rt.items.map((it, i) => this._makeItem(it, i));
      this.projectiles = [];
      this.particles = [];
      this.tracers = [];
      this.flowDist = new Int16Array(rt.w * rt.h).fill(-1);
      this.flowQueue = new Int32Array(rt.w * rt.h);

      this.stats = { kills: 0, total: rt.enemies.length, shots: 0, hits: 0, damageTaken: 0, pickups: 0, time: 0 };
      this.boss = this.enemies.find((e) => e.def.boss) || null;
      this.bossAwake = false;
      this.bossDefeated = false;
      this.time = 0;
      this.missionTime = 0;
      this.fireCooldown = 0;
      this.reloadT = 0; this.reloadDur = 1;
      this.switchT = 0;
      this.fireBuffer = 0;
      this.hitMarkerT = 0;
      this.sprinting = false;
      this.exitTimer = 0; this.exitAnnounced = false; this.exitHintT = 0;
      this.hazardTick = 0;
      this.interact = null;
      this.overlayFade = 0;
      this.deathT = 0; this.deathReported = false;
      this._flowTimer = 0;
      this._exploreTimer = 0;
      this._doorCooldown = {};
      this.camera = {
        pitch: 0, pitchTarget: 0, bobPhase: 0, bobAmp: 0, bobTarget: 0, bobY: 0,
        planeLen: C.BASE_FOV_PLANE, aimK: 0, aiming: false, scopeK: 0,
        swayX: 0, swayY: 0, recoil: 0, kickY: 0, weaponLower: 0,
        muzzleFlash: 0, flashSeed: 0, muzzleJitterX: 0, muzzleJitterY: 0,
        shakeT: 0, shakeRot: 0, hurtFlash: 0, acidFlash: 0, showWeapon: true
      };
      this.state = 'ready';
      this.input.captureKeys = false;
      this.input.clear();
      this._updateFlow(0, true);
      this._revealAround();
      this._updateCamera(0.016);
      this._pushHud();
      return this;
    }

    start() {
      if (this.state !== 'ready' && this.state !== 'paused') return;
      this.state = 'playing';
      this.input.captureKeys = true;
      this.input.clear();
      this._last = 0;
      if (this.audio) this.audio.startMusic(this.level.music);
    }
    pause() {
      if (this.state !== 'playing') return;
      this.state = 'paused';
      this.input.captureKeys = false;
      this.input.clear();
      if (this.audio) this.audio.stopMusic();
    }
    resume() {
      if (this.state !== 'paused') return;
      this.state = 'playing';
      this.input.captureKeys = true;
      this.input.clear();
      this._last = 0;
      if (this.audio) this.audio.startMusic(this.level.music);
    }
    stop() {
      this.state = 'idle';
      this.input.captureKeys = false;
      this.input.clear();
      if (this.audio) this.audio.stopMusic();
    }
    isPlaying() { return this.state === 'playing'; }
    hasKey(color) { return this.player && this.player.keys.has(color); }
    getOperativeState() {
      const p = this.player, op = this.operative;
      const weapons = {};
      for (const id of ZT.WEAPON_ORDER) {
        const ws = p.weapons[id];
        weapons[id] = { unlocked: ws.unlocked, mag: ws.mag, reserve: id === 'pistol' ? 'inf' : ws.reserve };
      }
      return {
        id: op.id,
        hp: U.clamp(p.hp + (this.state === 'complete' ? 20 : 0), 1, op.hp),
        armor: p.armor, weapons, weaponIndex: this.weaponIndex
      };
    }

    /* ================================================================ */
    /*  ENTITY FACTORIES                                                */
    /* ================================================================ */
    _makeEnemy(src, idx) {
      const def = ZT.ENEMIES[src.kind];
      return {
        id: idx, kind: src.kind, def, x: src.x, y: src.y,
        hp: def.hp, maxHp: def.hp, radius: def.radius,
        alive: true, alerted: false, state: 'chase', stateT: 0,
        cooldown: 0.35 + Math.random() * 0.7, attackKind: null, windupDur: 0,
        hurtFlash: 0, attackAnim: 0, frame: 0, animT: Math.random() * 5, phase: Math.random() * TAU,
        deadT: 0, drop: src.drop || null, strafeDir: Math.random() < 0.5 ? -1 : 1, strafeT: 1 + Math.random() * 2,
        losT: Math.random() * 0.12, hasLOS: false, summonT: def.summonEvery ? 4.2 : 0,
        summoned: !!src.summoned, moved: false
      };
    }
    _makeItem(src, idx) {
      const def = ZT.PICKUPS[src.kind];
      return {
        id: idx, kind: src.kind, def, x: src.x, y: src.y, amount: src.amount === undefined ? null : src.amount,
        active: true, phase: Math.random() * TAU, sprite: def.sprite, dropped: !!src.dropped
      };
    }
    _spawnItem(kind, x, y, dropped) {
      if (!ZT.PICKUPS[kind]) return null;
      const it = this._makeItem({ kind, x, y, dropped: true }, this.items.length + 1000 + Math.floor(Math.random() * 1000));
      if (!this._walkableForItem(x, y)) {
        // nudge onto a nearby walkable tile centre
        let placed = false;
        for (let r = 1; r <= 2 && !placed; r++) {
          for (let a = 0; a < 8 && !placed; a++) {
            const nx = x + Math.cos(a / 8 * TAU) * r * 0.55, ny = y + Math.sin(a / 8 * TAU) * r * 0.55;
            if (this._walkableForItem(nx, ny)) { it.x = nx; it.y = ny; placed = true; }
          }
        }
        if (!placed) { it.x = x; it.y = y; }
      }
      this.items.push(it);
      return it;
    }
    _walkableForItem(x, y) {
      const lvl = this.level, cx = Math.floor(x), cy = Math.floor(y);
      if (cx < 0 || cy < 0 || cx >= lvl.w || cy >= lvl.h) return false;
      const idx = cy * lvl.w + cx;
      if (lvl.wallIndex[idx] >= 0) return false;
      if (lvl.hazard[idx] > 0) return false;
      return true;
    }

    /* ================================================================ */
    /*  UPDATE — PLAYING                                                */
    /* ================================================================ */
    update(dt) {
      this.time += dt;
      this.missionTime += dt;
      this.stats.time = this.missionTime;
      const p = this.player;
      this._handleLook(dt);
      this._handleMovement(dt);
      this._handleWeaponInput(dt);
      this._handleInteraction();
      if (this.state !== 'playing') { this._updateCamera(dt); this._pushHud(); return; }
      this._updateDoors(dt);
      this._updateFlow(dt);
      this._updateEnemies(dt);
      if (this.state === 'playing') {
        this._updateProjectiles(dt);
        this._updateItems(dt);
        this._updateHazardsAndExit(dt);
      }
      this._updateParticles(dt);
      this._updateTracers(dt);
      this._updateExploration(dt);
      this._updateCamera(dt);
      this._pushHud();
    }

    _updateDying(dt) {
      this.time += dt;
      this.deathT += dt;
      this.camera.pitchTarget = -0.26;
      this.camera.aiming = false;
      this.sprinting = false;
      this.overlayFade = U.clamp((this.deathT - 0.55) / 0.85, 0, 0.88);
      this._updateParticles(dt);
      this._updateTracers(dt);
      this._updateCamera(dt);
      if (this.deathT > 1.3 && !this.deathReported) {
        this.deathReported = true;
        this.stats.time = this.missionTime;
        this.state = 'dead';
        if (this.hooks.onDeath) this.hooks.onDeath(this._buildResult(false));
      }
    }

    /* ================================================================ */
    /*  LOOK + MOVEMENT                                                 */
    /* ================================================================ */
    _handleLook(dt) {
      const input = this.input, cam = this.camera, p = this.player, sens = this.settings.sensitivity || 1;
      const mdx = input.consumeMouseDX(), mdy = input.consumeMouseDY();
      const aimHeld = !!input.mouse[2] && p.alive;
      const fwd = (input.down('KeyW') ? 1 : 0) - (input.down('KeyS') ? 1 : 0);
      const wantSprint = (input.down('ShiftLeft') || input.down('ShiftRight')) && fwd > 0 && !aimHeld && this.reloadT <= 0 && this.switchT <= 0.06 && p.alive;
      this._sprintIntent = wantSprint;
      cam.aiming = aimHeld && !wantSprint;
      const aimMult = cam.aiming ? 0.74 : 1.0;
      if (mdx) p.angle = U.normAngle(p.angle + mdx * 0.0022 * sens * aimMult);
      if (mdy) cam.pitchTarget = U.clamp(cam.pitchTarget - mdy * 0.0012 * sens * (cam.aiming ? 0.65 : 1), -0.32, 0.32);
      cam.swayX = U.clamp(cam.swayX + mdx * 0.012 * sens, -1.3, 1.3);
      cam.swayY = U.clamp(cam.swayY + mdy * 0.012 * sens, -1.3, 1.3);
    }

    _handleMovement(dt) {
      const input = this.input, p = this.player, cam = this.camera, op = this.operative;
      const fwd = (input.down('KeyW') ? 1 : 0) - (input.down('KeyS') ? 1 : 0);
      const strafe = (input.down('KeyD') ? 1 : 0) - (input.down('KeyA') ? 1 : 0);
      const sprint = this._sprintIntent && p.alive;
      this.sprinting = sprint;
      const moving = (fwd !== 0 || strafe !== 0) && p.alive;
      p.moving = moving;
      if (!moving) {
        cam.bobTarget = 0;
        return;
      }
      const len = Math.hypot(fwd, strafe) || 1;
      const f = fwd / len, s = strafe / len;
      let speed = 2.95 * op.speed;
      if (sprint) speed *= 1.62;
      if (cam.aiming) speed *= 0.62;
      if (fwd < 0) speed *= 0.78;
      if (this.reloadT > 0) speed *= 0.84;
      const dx = Math.cos(p.angle), dy = Math.sin(p.angle);
      const vx = (dx * f + (-dy) * s) * speed;
      const vy = (dy * f + dx * s) * speed;
      this._moveEntity(p, vx * dt, vy * dt, p.radius);
      // don't let the player stand inside a living enemy
      for (const e of this.enemies) {
        if (!e.alive) continue;
        const ex = p.x - e.x, ey = p.y - e.y, d = Math.hypot(ex, ey), minD = p.radius + e.radius - 0.04;
        if (d > 0.0001 && d < minD) {
          const push = (minD - d);
          this._moveEntity(p, (ex / d) * push, (ey / d) * push, p.radius);
        }
      }
      // head-bob + footsteps
      const rate = sprint ? 13.2 : (cam.aiming ? 6.5 : 9.6);
      cam.bobPhase += dt * rate;
      const speedFrac = speed / (2.95 * op.speed);
      cam.bobTarget = (sprint ? 1.2 : cam.aiming ? 0.32 : 0.78) * U.clamp(speedFrac, 0.4, 1.3);
      p.stepAcc += speed * dt;
      const stride = sprint ? 2.15 : 1.62;
      if (p.stepAcc >= stride) {
        p.stepAcc -= stride;
        p.stepSide = 1 - p.stepSide;
        if (this.audio) this.audio.play('footstep');
      }
    }

    _moveEntity(e, dx, dy, radius) {
      let moved = false;
      if (dx !== 0) {
        const nx = e.x + dx;
        if (this._canStand(nx, e.y, radius)) { e.x = nx; moved = true; }
      }
      if (dy !== 0) {
        const ny = e.y + dy;
        if (this._canStand(e.x, ny, radius)) { e.y = ny; moved = true; }
      }
      return moved;
    }
    _canStand(x, y, r) {
      const lvl = this.level, W = lvl.w, H = lvl.h;
      const minX = Math.floor(x - r), maxX = Math.floor(x + r), minY = Math.floor(y - r), maxY = Math.floor(y + r);
      for (let ty = minY; ty <= maxY; ty++) {
        for (let tx = minX; tx <= maxX; tx++) {
          if (tx < 0 || ty < 0 || tx >= W || ty >= H) return false;
          const idx = ty * W + tx;
          if (lvl.wallIndex[idx] < 0) continue;
          if (lvl.isDoor[idx]) {
            const d = lvl.doors.get(idx);
            if (d && d.open >= 0.7) continue;
          }
          // circle vs solid tile
          const nx = U.clamp(x, tx, tx + 1), ny = U.clamp(y, ty, ty + 1);
          const ddx = x - nx, ddy = y - ny;
          if (ddx * ddx + ddy * ddy < r * r) return false;
        }
      }
      return true;
    }

    /* ================================================================ */
    /*  WEAPONS                                                         */
    /* ================================================================ */
    _handleWeaponInput(dt) {
      const input = this.input, p = this.player, cam = this.camera;
      if (this.fireCooldown > 0) this.fireCooldown -= dt;
      if (this.switchT > 0) this.switchT = Math.max(0, this.switchT - dt);
      if (this.hitMarkerT > 0) this.hitMarkerT = Math.max(0, this.hitMarkerT - dt);
      if (this.fireBuffer > 0) this.fireBuffer -= dt;

      // weapon switching
      for (let i = 0; i < ZT.WEAPON_ORDER.length; i++) {
        if (input.consumePress('Digit' + (i + 1))) this._selectWeapon(i, false);
      }
      const wheel = input.consumeWheel();
      if (wheel !== 0) {
        const dir = wheel > 0 ? 1 : -1;
        for (let k = 1; k <= ZT.WEAPON_ORDER.length; k++) {
          const ni = (this.weaponIndex + dir * k + ZT.WEAPON_ORDER.length * 4) % ZT.WEAPON_ORDER.length;
          if (p.weapons[ZT.WEAPON_ORDER[ni]].unlocked) { this._selectWeapon(ni, false); break; }
        }
      }

      if (this.reloadT > 0) {
        this.reloadT -= dt;
        if (this.reloadT <= 0) { this.reloadT = 0; this._finishReload(); }
        return;
      }
      if (input.consumePress('KeyR')) { this._startReload(); return; }

      const pressed = input.consumeMousePress(0);
      if (pressed) this.fireBuffer = 0.15;
      const def = this.weapon;
      const ws = p.weapons[def.id];
      const wantFire = def.auto ? !!input.mouse[0] : this.fireBuffer > 0;
      if (!wantFire || this.switchT > 0.06 || this.sprinting || !p.alive) return;
      if (ws.mag <= 0) {
        this.fireBuffer = 0;
        if (ws.reserve > 0) { this._startReload(); }
        else if (this.fireCooldown <= 0) { this.sfx('empty'); this.fireCooldown = 0.25; }
        return;
      }
      if (this.fireCooldown > 0) return;
      this.fireBuffer = 0;
      this._fireWeapon();
    }

    _selectWeapon(index, silent) {
      if (index === this.weaponIndex) return false;
      const id = ZT.WEAPON_ORDER[index];
      if (!id || !this.player.weapons[id] || !this.player.weapons[id].unlocked) return false;
      this.reloadT = 0;
      this.weaponIndex = index;
      this.player.weaponIndex = index;
      this.weapon = ZT.WEAPONS[id];
      this.switchT = SWITCH_TIME;
      this.fireBuffer = 0;
      if (!silent) this.sfx('switch');
      return true;
    }
    _startReload() {
      const def = this.weapon, ws = this.player.weapons[def.id];
      if (this.reloadT > 0 || this.switchT > 0.1) return false;
      if (ws.mag >= def.mag || ws.reserve <= 0) return false;
      this.reloadDur = def.reload * this.operative.reloadMul;
      this.reloadT = this.reloadDur;
      this.fireBuffer = 0;
      this.sfx('reload');
      return true;
    }
    _finishReload() {
      const def = this.weapon, ws = this.player.weapons[def.id];
      const need = def.mag - ws.mag;
      if (need <= 0) return;
      if (ws.reserve === Infinity) {
        ws.mag = def.mag;
      } else {
        const take = Math.min(need, ws.reserve);
        ws.mag += take; ws.reserve -= take;
      }
      this.sfx('reload_done');
    }

    _fireWeapon() {
      const def = this.weapon, p = this.player, cam = this.camera;
      const ws = p.weapons[def.id];
      ws.mag--;
      this.stats.shots++;
      this.fireCooldown = def.interval;
      cam.muzzleFlash = 1;
      cam.flashSeed = (Math.random() * 100000) | 0;
      cam.muzzleJitterX = Math.random() * 2 - 1;
      cam.muzzleJitterY = Math.random() * 2 - 1;
      cam.recoil = 1;
      cam.kickY += def.kick * 3.1;
      cam.shakeT = Math.max(cam.shakeT, def.kick * 0.028);
      this.sfx(def.sfx);

      if (def.projectile) {
        const dx = Math.cos(p.angle), dy = Math.sin(p.angle);
        this.projectiles.push({
          x: p.x + dx * 0.55, y: p.y + dy * 0.55, z: 0.46,
          vx: dx * def.projSpeed, vy: dy * def.projSpeed,
          sprite: 'proj_plasma', friendly: true, radius: def.projRadius || 0.16,
          damage: def.damage, splash: def.splash || 0, splashRadius: def.splashRadius || 0,
          life: 3.2, seed: Math.random() * 10, scale: 1.15, color: [110, 250, 180]
        });
        // a little recoil smoke
        for (let i = 0; i < 4; i++) this._addParticle({
          x: p.x + dx * 0.6, y: p.y + dy * 0.6, z: 0.46, vx: dx * (0.4 + Math.random()), vy: dy * (0.4 + Math.random()),
          vz: 0.2 + Math.random() * 0.4, life: 0.25 + Math.random() * 0.15, maxLife: 0.4, size: 0.025 + Math.random() * 0.02,
          color: [120, 255, 180], glow: true, drag: 3, gravity: 0.3
        });
        this._noiseEvent(p.x, p.y, 11);
        return;
      }

      const pellets = def.pellets || 1;
      const moving = p.moving;
      const baseSpread = (cam.aiming ? def.aimSpread : def.spread) + (moving ? (def.moveSpread || 0) : 0);
      let anyHit = false, firstRes = null;
      for (let i = 0; i < pellets; i++) {
        let ang = p.angle;
        if (pellets > 1) ang += U.gauss() * baseSpread * 1.15;
        else ang += U.gauss() * baseSpread;
        const res = this._hitscan(ang, def);
        if (res.hit) anyHit = true;
        if (i === 0) firstRes = res;
      }
      if (anyHit) {
        this.stats.hits++;
        this.hitMarkerT = 0.17;
        this.sfx('hitmarker');
      }
      // tracers
      const dx0 = Math.cos(p.angle), dy0 = Math.sin(p.angle);
      if (def.id === 'rail' && firstRes) {
        this._addTracer(p.x + dx0 * 0.35, p.y + dy0 * 0.35, 0.45, firstRes.ex, firstRes.ey, 0.46, [120, 220, 255], 2.4, 0.24);
      } else if (def.id === 'rifle' && firstRes && (this.stats.shots % 2 === 1)) {
        this._addTracer(p.x + dx0 * 0.4, p.y + dy0 * 0.4, 0.44, firstRes.ex, firstRes.ey, 0.45, [255, 206, 130], 1.0, 0.055);
      }
      this._noiseEvent(p.x, p.y, def.id === 'shotgun' || def.id === 'rail' ? 12 : 9.5);
    }

    _hitscan(angle, def) {
      const p = this.player;
      const dx = Math.cos(angle), dy = Math.sin(angle);
      const maxRange = def.range || 45;
      const wall = this._rayCast(p.x, p.y, dx, dy, maxRange, 0.55);
      const wallDist = wall.hit ? wall.dist : maxRange;
      const cands = [];
      for (const e of this.enemies) {
        if (!e.alive) continue;
        const rx = e.x - p.x, ry = e.y - p.y;
        const t = rx * dx + ry * dy;
        if (t <= 0.12 || t > wallDist + 0.25) continue;
        const perp = Math.abs(rx * dy - ry * dx);
        const hitR = e.radius * 1.05 + 0.04 + (def.pierce ? 0.05 : 0);
        if (perp <= hitR) cands.push({ e, t });
      }
      cands.sort((a, b) => a.t - b.t);
      let pieces = def.pierce || 1;
      let hitAny = false, firstHitT = -1, lastHitT = -1, lastEnemy = null, lastDmg = 0;
      const hitIds = new Set();
      for (const c of cands) {
        if (pieces <= 0) break;
        if (hitIds.has(c.e.id)) continue;
        hitIds.add(c.e.id);
        let dmg = def.damage;
        if (def.falloff) {
          const over = Math.max(0, c.t - def.falloff);
          dmg *= U.clamp(1 - over / ((maxRange - def.falloff) * 1.12), 0.18, 1);
        }
        const crit = Math.random() < 0.07;
        if (crit) dmg *= 1.5;
        dmg = Math.max(1, Math.round(dmg));
        this._damageEnemy(c.e, dmg, dx, dy, c.t, crit);
        if (!hitAny) { hitAny = true; firstHitT = c.t; }
        lastHitT = c.t; lastEnemy = c.e; lastDmg = dmg;
        pieces--;
        if (!def.pierce) break;
      }
      let endT, hitEnemy = null;
      if (def.pierce) {
        endT = hitAny ? Math.max(wallDist, lastHitT + 0.06) : wallDist;
      } else if (hitAny) {
        endT = firstHitT; hitEnemy = lastEnemy;
      } else {
        endT = wallDist;
      }
      const ex = p.x + dx * endT, ey = p.y + dy * endT;
      if (hitEnemy) {
        // impact sparks on the struck target
        for (let i = 0; i < 3; i++) this._addParticle({
          x: ex, y: ey, z: 0.42 + Math.random() * 0.22,
          vx: -dx * (0.4 + Math.random() * 1.0) + (Math.random() - 0.5) * 1.6,
          vy: -dy * (0.4 + Math.random() * 1.0) + (Math.random() - 0.5) * 1.6,
          vz: 0.3 + Math.random() * 1.2, life: 0.16 + Math.random() * 0.16, maxLife: 0.32, size: 0.02 + Math.random() * 0.02,
          color: [255, 224, 160], glow: true, drag: 2.4, gravity: 2.8, stretch: 0.8
        });
      } else if (wall.hit) {
        this._impactWall(ex, ey, dx, dy);
      }
      return { hit: hitAny, ex, ey, dmg: lastDmg, crit: false };
    }

    _impactWall(x, y, dx, dy) {
      const bx = x - dx * 0.05, by = y - dy * 0.05;
      const n = 5 + ((Math.random() * 3) | 0);
      for (let i = 0; i < n; i++) this._addParticle({
        x: bx, y: by, z: 0.35 + Math.random() * 0.25,
        vx: -dx * (0.3 + Math.random() * 1.2) + (Math.random() - 0.5) * 2.2,
        vy: -dy * (0.3 + Math.random() * 1.2) + (Math.random() - 0.5) * 2.2,
        vz: 0.2 + Math.random() * 1.6, life: 0.18 + Math.random() * 0.22, maxLife: 0.4,
        size: 0.02 + Math.random() * 0.025, color: [255, 200, 120], glow: true, drag: 2.2, gravity: 3.2, stretch: 0.9
      });
      for (let i = 0; i < 3; i++) this._addParticle({
        x: bx, y: by, z: 0.35 + Math.random() * 0.2,
        vx: -dx * 0.3 + (Math.random() - 0.5) * 0.8, vy: -dy * 0.3 + (Math.random() - 0.5) * 0.8,
        vz: 0.2 + Math.random() * 0.5, life: 0.3 + Math.random() * 0.25, maxLife: 0.55,
        size: 0.035 + Math.random() * 0.03, color: [130, 140, 150], glow: false, drag: 2.0, gravity: 0.5
      });
      if (Math.random() < 0.35) this.sfx('ricochet');
    }

    _addTracer(x1, y1, z1, x2, y2, z2, color, width, life) {
      this.tracers.push({ x1, y1, z1, x2, y2, z2, color, width, life, maxLife: life });
    }

    /* ================================================================ */
    /*  RAYCASTING / VISION                                             */
    /* ================================================================ */
    _rayCast(x, y, dx, dy, maxDist, doorThreshold) {
      const lvl = this.level, W = lvl.w, H = lvl.h;
      const deltaX = dx === 0 ? 1e30 : Math.abs(1 / dx), deltaY = dy === 0 ? 1e30 : Math.abs(1 / dy);
      let mapX = Math.floor(x), mapY = Math.floor(y);
      let stepX, stepY, sideX, sideY;
      if (dx < 0) { stepX = -1; sideX = (x - mapX) * deltaX; } else { stepX = 1; sideX = (mapX + 1 - x) * deltaX; }
      if (dy < 0) { stepY = -1; sideY = (y - mapY) * deltaY; } else { stepY = 1; sideY = (mapY + 1 - y) * deltaY; }
      let guard = 0;
      while (guard++ < 400) {
        let dist;
        if (sideX < sideY) { dist = sideX; sideX += deltaX; mapX += stepX; } else { dist = sideY; sideY += deltaY; mapY += stepY; }
        if (dist > maxDist) return { hit: false, dist: maxDist, idx: -1, door: null };
        if (mapX < 0 || mapY < 0 || mapX >= W || mapY >= H) return { hit: true, dist, idx: -1, door: null, out: true };
        const idx = mapY * W + mapX;
        if (lvl.wallIndex[idx] >= 0) {
          if (lvl.isDoor[idx]) {
            const d = lvl.doors.get(idx);
            if (d && d.open >= doorThreshold) continue;
            return { hit: true, dist, idx, door: d || null };
          }
          return { hit: true, dist, idx, door: null };
        }
      }
      return { hit: false, dist: maxDist, idx: -1, door: null };
    }
    _hasLOS(x1, y1, x2, y2, threshold) {
      const dx = x2 - x1, dy = y2 - y1, d = Math.hypot(dx, dy);
      if (d < 0.001) return true;
      const res = this._rayCast(x1, y1, dx / d, dy / d, d, threshold === undefined ? 0.6 : threshold);
      return !res.hit || res.dist >= d - 0.03;
    }
    _noiseEvent(x, y, radius) {
      const r2 = radius * radius;
      for (const e of this.enemies) {
        if (!e.alive || e.alerted) continue;
        const d2 = U.dist2(x, y, e.x, e.y);
        if (d2 > r2) continue;
        const d = Math.sqrt(d2);
        if (d < 2.4 || this._hasLOS(e.x, e.y, x, y, 0.55)) {
          if (e.def.boss && d > 9) continue;
          this._alertEnemy(e, true, false);
        }
      }
    }

    /* ================================================================ */
    /*  ENEMY AI                                                        */
    /* ================================================================ */
    _updateFlow(dt, force) {
      this._flowTimer -= dt;
      if (!force && this._flowTimer > 0) return;
      this._flowTimer = 0.34;
      const lvl = this.level, W = lvl.w, H = lvl.h, p = this.player;
      const dist = this.flowDist, queue = this.flowQueue;
      dist.fill(-1);
      const sx = U.clamp(Math.floor(p.x), 0, W - 1), sy = U.clamp(Math.floor(p.y), 0, H - 1);
      const start = sy * W + sx;
      dist[start] = 0;
      let head = 0, tail = 0;
      queue[tail++] = start;
      while (head < tail) {
        const cur = queue[head++];
        const cx = cur % W, cy = (cur / W) | 0, nd = dist[cur] + 1;
        for (let k = 0; k < 4; k++) {
          const nx = cx + (k === 0 ? 1 : k === 1 ? -1 : 0), ny = cy + (k === 2 ? 1 : k === 3 ? -1 : 0);
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const ni = ny * W + nx;
          if (dist[ni] !== -1) continue;
          if (lvl.wallIndex[ni] >= 0) {
            if (!lvl.isDoor[ni]) continue;
            const d = lvl.doors.get(ni);
            if (!d || d.locked !== null) continue; // locked doors hold back the horde
          }
          dist[ni] = nd;
          queue[tail++] = ni;
        }
      }
    }
    _flowTarget(e) {
      const lvl = this.level, W = lvl.w, dist = this.flowDist;
      const cx = U.clamp(Math.floor(e.x), 0, W - 1), cy = U.clamp(Math.floor(e.y), 0, lvl.h - 1);
      const cur = dist[cy * W + cx];
      if (cur < 0) return null;
      if (cur === 0) return { x: this.player.x, y: this.player.y };
      let best = null, bestD = cur;
      for (let k = 0; k < 4; k++) {
        const nx = cx + (k === 0 ? 1 : k === 1 ? -1 : 0), ny = cy + (k === 2 ? 1 : k === 3 ? -1 : 0);
        if (nx < 0 || ny < 0 || nx >= W || ny >= lvl.h) continue;
        const nd = dist[ny * W + nx];
        if (nd >= 0 && nd < bestD) { bestD = nd; best = { x: nx + 0.5, y: ny + 0.5 }; }
      }
      return best || { x: this.player.x, y: this.player.y };
    }
    _enemyOpenDoorAt(tx, ty) {
      const lvl = this.level;
      if (tx < 0 || ty < 0 || tx >= lvl.w || ty >= lvl.h) return;
      const idx = ty * lvl.w + tx;
      if (!lvl.isDoor[idx]) return;
      const d = lvl.doors.get(idx);
      if (d && d.locked === null && d.target === 0) {
        d.target = 1;
        this._doorSound(idx);
      }
    }
    _doorSound(idx) {
      // rate-limit door sounds when several enemies open the same door at once
      const now = this.time;
      if (this._doorCooldown[idx] && now - this._doorCooldown[idx] < 0.3) return;
      this._doorCooldown[idx] = now;
      this.sfx('door_open');
    }
    _moveEnemyToward(e, tx, ty, speed, dt) {
      let dx = tx - e.x, dy = ty - e.y;
      const d = Math.hypot(dx, dy);
      if (d < 0.02) return false;
      dx /= d; dy /= d;
      const step = Math.min(d, speed * dt);
      // open any unlocked door we are about to walk into
      const lx = Math.floor(e.x + dx * (e.radius + 0.55)), ly = Math.floor(e.y + dy * (e.radius + 0.55));
      this._enemyOpenDoorAt(lx, ly);
      this._enemyOpenDoorAt(Math.floor(e.x), Math.floor(e.y));
      const moved = this._moveEntity(e, dx * step, dy * step, e.radius);
      return !!moved;
    }
    _alertEnemy(e, silent, propagate) {
      if (e.alerted || !e.alive) return;
      e.alerted = true;
      e.state = 'chase';
      e.cooldown = Math.max(e.cooldown, (e.def.boss ? 0.8 : 0.7) + Math.random() * 0.45);
      if (e.def.boss) {
        this.bossAwake = true;
        if (!silent) this.toast('WARDEN // OVERSEER OF THE NEST', 'warn', 2.8);
      }
      if (!silent) this.sfx(e.def.alertSfx);
      if (propagate) {
        for (const o of this.enemies) {
          if (o === e || o.alerted || !o.alive || o.def.boss) continue;
          if (U.dist2(e.x, e.y, o.x, o.y) < 5.2 * 5.2) this._alertEnemy(o, true, false);
        }
      }
    }
    _countAlive() {
      let n = 0;
      for (const e of this.enemies) if (e.alive) n++;
      return n;
    }
    _updateEnemies(dt) {
      const p = this.player, lvl = this.level;
      let remaining = 0;
      for (const e of this.enemies) {
        if (e.hurtFlash > 0) e.hurtFlash -= dt;
        if (e.attackAnim > 0) e.attackAnim -= dt;
        if (!e.alive) {
          e.deadT += dt;
          e.frame = e.deadT < 0.2 ? 5 : 6;
          continue;
        }
        remaining++;
        e.phase += dt;
        e.animT += dt;
        e.moved = false;
        if (this.state !== 'playing' || !p.alive) { e.frame = 0; continue; }
        const dx = p.x - e.x, dy = p.y - e.y;
        const dist = Math.hypot(dx, dy) || 0.0001;
        const angToP = Math.atan2(dy, dx);
        e.losT -= dt;
        if (e.losT <= 0) {
          e.losT = 0.11 + Math.random() * 0.05;
          e.hasLOS = dist <= e.def.sight + 1.5 ? this._hasLOS(e.x, e.y, p.x, p.y, 0.58) : false;
        }
        const canSee = e.hasLOS && dist <= e.def.sight;
        if (!e.alerted) {
          if (canSee) this._alertEnemy(e, false, true);
          else { e.frame = e.def.floats ? ((Math.floor(e.phase * 2.2) & 1) ? 1 : 2) : 0; continue; }
        }
        // windup in progress
        if (e.state === 'windup') {
          e.stateT -= dt;
          e.frame = 3;
          if (e.stateT <= 0) {
            this._enemyAttack(e, dist, angToP);
            e.state = 'chase';
            e.attackAnim = 0.2;
            e.cooldown = e.def.cooldown * (0.85 + Math.random() * 0.3);
          }
          continue;
        }
        if (e.cooldown > 0) e.cooldown -= dt;
        // boss summons
        if (e.def.boss && e.def.summonEvery) {
          e.summonT -= dt;
          if (e.summonT <= 0) {
            e.summonT = e.def.summonEvery * (0.9 + Math.random() * 0.2);
            this._summonMinions(e);
            e.attackAnim = 0.5;
          }
        }
        // attack decisions
        if (e.cooldown <= 0) {
          const canMelee = e.def.melee && dist <= (e.def.meleeRange || 1.2) && (e.hasLOS || dist < 1.3);
          const canShoot = e.def.ranged && e.hasLOS && dist <= e.def.range && dist >= Math.max(1.4, (e.def.preferredMin || 2) * 0.5);
          if (e.def.boss && canMelee) {
            e.state = 'windup'; e.stateT = e.def.meleeWindup || 0.35; e.attackKind = 'melee'; e.windupDur = e.stateT; e.frame = 3;
            continue;
          }
          if (canMelee) {
            e.state = 'windup'; e.stateT = e.def.windup; e.attackKind = 'melee'; e.windupDur = e.stateT; e.frame = 3;
            if (e.kind === 'brute') this.sfx('brute_growl');
            continue;
          }
          if (canShoot) {
            e.state = 'windup'; e.stateT = e.def.windup; e.attackKind = 'ranged'; e.windupDur = e.stateT; e.frame = 3;
            continue;
          }
        }
        // movement
        let moving = false;
        if (e.def.melee || (e.def.boss && dist < 3.2)) {
          const range = (e.def.meleeRange || 1.2) * (e.def.boss ? 1.15 : 0.84);
          if (dist > range) {
            const sp = e.def.speed * (e.def.boss && dist > 6 ? 1.3 : 1);
            if (e.hasLOS || dist < 4) moving = this._moveEnemyToward(e, p.x, p.y, sp, dt);
            else {
              const tgt = this._flowTarget(e);
              if (tgt) moving = this._moveEnemyToward(e, tgt.x, tgt.y, sp * 1.14, dt);
            }
          }
        } else if (e.def.ranged) {
          if (!e.hasLOS || dist > e.def.preferredMax) {
            if (e.hasLOS) moving = this._moveEnemyToward(e, p.x, p.y, e.def.speed, dt);
            else {
              const tgt = this._flowTarget(e);
              if (tgt) moving = this._moveEnemyToward(e, tgt.x, tgt.y, e.def.speed * 1.12, dt);
            }
          } else if (dist < e.def.preferredMin) {
            moving = this._moveEnemyToward(e, e.x - dx, e.y - dy, e.def.speed * 0.9, dt);
          } else {
            // strafe to stay mobile
            e.strafeT -= dt;
            if (e.strafeT <= 0) { e.strafeDir *= -1; e.strafeT = 1.0 + Math.random() * 1.8; }
            const sx = (-dy / dist) * e.strafeDir, sy = (dx / dist) * e.strafeDir;
            const step = e.def.speed * 0.52 * dt;
            moving = this._moveEntity(e, sx * step, sy * step, e.radius);
            if (!moving) { e.strafeDir *= -1; e.strafeT = 0.7 + Math.random(); }
          }
        }
        e.moved = moving;
        // animation frame
        if (e.attackAnim > 0) e.frame = 4;
        else if (e.def.floats) e.frame = (Math.floor(e.animT * (moving ? 4.2 : 2.4)) & 1) ? 1 : 2;
        else if (moving) e.frame = (Math.floor(e.animT * e.def.walkRate) & 1) ? 1 : 2;
        else e.frame = 0;
      }
      // gentle separation so enemies don't stack on one another
      const list = this.enemies;
      for (let i = 0; i < list.length; i++) {
        const a = list[i];
        if (!a.alive) continue;
        for (let j = i + 1; j < list.length; j++) {
          const b = list[j];
          if (!b.alive) continue;
          const dx = b.x - a.x, dy = b.y - a.y, minD = a.radius + b.radius;
          const d2 = dx * dx + dy * dy;
          if (d2 > 0.0001 && d2 < minD * minD) {
            const d = Math.sqrt(d2), push = (minD - d) * 0.5;
            const ux = dx / d, uy = dy / d;
            const amt = Math.min(0.04, push);
            if (!a.def.boss) this._moveEntity(a, -ux * amt, -uy * amt, a.radius);
            if (!b.def.boss) this._moveEntity(b, ux * amt, uy * amt, b.radius);
          }
        }
      }
    }

    _enemyAttack(e, dist, angToP) {
      if (this.state !== 'playing') return;
      const p = this.player, def = e.def;
      if (e.attackKind === 'melee') {
        const reach = (def.meleeRange || 1.2) * (def.boss ? 1.35 : 1.45);
        const nowDist = Math.hypot(p.x - e.x, p.y - e.y);
        if (nowDist <= reach && this._hasLOS(e.x, e.y, p.x, p.y, 0.5)) {
          this._damagePlayer(def.damage, { silent: false });
          // slash sparks at the player
          for (let i = 0; i < 5; i++) this._addParticle({
            x: p.x + (Math.random() - 0.5) * 0.3, y: p.y + (Math.random() - 0.5) * 0.3, z: 0.45 + Math.random() * 0.2,
            vx: Math.cos(angToP + Math.PI) * (0.5 + Math.random()), vy: Math.sin(angToP + Math.PI) * (0.5 + Math.random()),
            vz: 0.4 + Math.random(), life: 0.2, maxLife: 0.2, size: 0.03, color: def.blood, glow: true, gravity: 2
          });
        }
        this.sfx(e.kind === 'skitter' ? 'skitter_screech' : e.kind === 'warden' ? 'enemy_boss' : 'brute_growl');
        return;
      }
      const pr = def.projectile;
      const ox = e.x + Math.cos(angToP) * (e.radius + 0.15), oy = e.y + Math.sin(angToP) * (e.radius + 0.15);
      const fan = pr.fan || 1;
      for (let i = 0; i < fan; i++) {
        let ang = angToP;
        if (fan > 1) ang += (i - (fan - 1) / 2) * pr.fanSpread;
        ang += (Math.random() - 0.5) * 2 * (pr.spread || 0.02);
        this.projectiles.push({
          x: ox, y: oy, z: pr.z || 0.47,
          vx: Math.cos(ang) * pr.speed, vy: Math.sin(ang) * pr.speed,
          sprite: pr.sprite, friendly: false, radius: pr.radius || 0.16,
          damage: pr.damage || 8, splash: pr.splash || 0, splashRadius: pr.splashRadius || 0,
          life: 5.5, seed: Math.random() * 10, scale: pr.scale || 1, color: pr.sprite === 'proj_acid' ? [150, 255, 95] : pr.sprite === 'proj_boss' ? [255, 105, 215] : [255, 150, 70]
        });
      }
      this.sfx(def.fireSfx);
    }

    _summonMinions(boss) {
      const def = boss.def;
      const spots = [];
      for (let r = 2.1; r <= 3.6 && spots.length < def.summonCount; r += 0.45) {
        for (let a = 0; a < 12 && spots.length < def.summonCount; a++) {
          const ang = (a / 12) * TAU + r;
          const x = boss.x + Math.cos(ang) * r, y = boss.y + Math.sin(ang) * r;
          if (!this._walkableForItem(x, y)) continue;
          const cx = Math.floor(x), cy = Math.floor(y);
          if (this.level.isDoor[cy * this.level.w + cx] || this.level.isExit[cy * this.level.w + cx]) continue;
          if (U.dist2(x, y, this.player.x, this.player.y) < 3.4 * 3.4) continue;
          if (this.enemies.some((o) => o.alive && U.dist2(o.x, o.y, x, y) < 0.8 * 0.8)) continue;
          spots.push({ x, y });
        }
      }
      for (const sp of spots) {
        const e = this._makeEnemy({ kind: def.summonKind, x: sp.x, y: sp.y, summoned: true }, this.enemies.length + Math.floor(Math.random() * 10000));
        e.alerted = true; e.state = 'chase'; e.cooldown = 0.5 + Math.random() * 0.6;
        this.enemies.push(e);
        this.stats.total++;
        this._burst(sp.x, sp.y, 0.45, [255, 100, 215], 0.35, 14, 0.07);
      }
      if (spots.length) {
        this.sfx('summon');
        this.toast('WARDEN SUMMONS ITS BROOD', 'warn', 1.8);
      }
    }

    _damageEnemy(e, dmg, dx, dy, t, crit) {
      if (!e.alive) return;
      const def = e.def;
      e.hp -= dmg;
      e.hurtFlash = 0.14;
      if (!e.alerted) this._alertEnemy(e, false, true);
      // blood / fluid burst
      const hx = e.x - dx * (e.radius * 0.45), hy = e.y - dy * (e.radius * 0.45);
      const n = crit ? 10 : 6;
      for (let i = 0; i < n; i++) {
        const c = def.blood;
        const jit = () => Math.round((Math.random() - 0.5) * 36);
        this._addParticle({
          x: hx + (Math.random() - 0.5) * 0.16, y: hy + (Math.random() - 0.5) * 0.16, z: 0.36 + Math.random() * 0.34,
          vx: dx * (0.5 + Math.random() * 1.5) + (Math.random() - 0.5) * 1.8,
          vy: dy * (0.5 + Math.random() * 1.5) + (Math.random() - 0.5) * 1.8,
          vz: 0.2 + Math.random() * 1.6, life: 0.3 + Math.random() * 0.32, maxLife: 0.62,
          size: 0.022 + Math.random() * 0.03, color: [U.clamp(c[0] + jit(), 0, 255), U.clamp(c[1] + jit(), 0, 255), U.clamp(c[2] + jit(), 0, 255)],
          glow: Math.random() < 0.35, drag: 2.4, gravity: 4.2, stretch: 0.8
        });
      }
      if (e.hp > 0) {
        if (e.kind === 'brute' && !e.attackAnim) { /* flinch is subtle */ }
        if (e.def.boss) this.sfx('enemy_hurt');
        return;
      }
      // death
      e.hp = 0; e.alive = false; e.deadT = 0; e.frame = 5; e.state = 'dead';
      this.stats.kills++;
      this.sfx('enemy_die');
      const zc = 0.32 + def.worldH * 0.28;
      this._burst(e.x, e.y, zc, def.blood, 0.5, e.def.boss ? 44 : 14, e.def.boss ? 0.13 : 0.07);
      if (def.boss) {
        this.bossDefeated = true;
        this.sfx('explosion');
        this.camera.shakeT = Math.max(this.camera.shakeT, 0.6);
        this._burst(e.x, e.y, 0.55, [255, 160, 80], 1.0, 36, 0.12);
        this.toast('WARDEN DESTROYED — THE NEST IS BROKEN', 'good', 2.8);
      }
      // drops
      if (def.dropTable && def.dropTable.length) {
        let dropKind = e.drop;
        if (!dropKind && Math.random() < (def.dropChance || 0)) {
          dropKind = def.dropTable[(Math.random() * def.dropTable.length) | 0];
        }
        if (dropKind) this._spawnItem(dropKind, e.x, e.y, true);
      }
      if (this._countAlive() === 0) this._allHostilesDown();
    }

    _allHostilesDown() {
      if (this.exitAnnounced || this.state !== 'playing') return;
      this.exitAnnounced = true;
      this.sfx('exit_ready');
      this.toast('ALL HOSTILES NEUTRALISED — PROCEED TO EXTRACTION', 'good', 3.0);
    }

    /* ================================================================ */
    /*  PROJECTILES                                                     */
    /* ================================================================ */
    _updateProjectiles(dt) {
      const p = this.player;
      for (let i = this.projectiles.length - 1; i >= 0; i--) {
        const prj = this.projectiles[i];
        prj.life -= dt;
        if (prj.life <= 0) { this.projectiles.splice(i, 1); continue; }
        const speed = Math.hypot(prj.vx, prj.vy);
        const steps = Math.max(1, Math.ceil((speed * dt) / 0.18));
        const sdt = dt / steps;
        let dead = false, hitEnemy = null, hitPlayer = false, hitWall = false;
        for (let s = 0; s < steps && !dead; s++) {
          prj.x += prj.vx * sdt; prj.y += prj.vy * sdt;
          if (prj.x < 0 || prj.y < 0 || prj.x >= this.level.w || prj.y >= this.level.h) { hitWall = true; dead = true; break; }
          const cx = Math.floor(prj.x), cy = Math.floor(prj.y), idx = cy * this.level.w + cx;
          if (this.level.wallIndex[idx] >= 0) {
            if (this.level.isDoor[idx]) {
              const d = this.level.doors.get(idx);
              if (d && d.open >= 0.62) { /* passes through open doorway */ }
              else { hitWall = true; dead = true; break; }
            } else { hitWall = true; dead = true; break; }
          }
          if (prj.friendly) {
            for (const e of this.enemies) {
              if (!e.alive) continue;
              const rr = e.radius + prj.radius;
              if (U.dist2(prj.x, prj.y, e.x, e.y) <= rr * rr) { hitEnemy = e; dead = true; break; }
            }
          } else if (p.alive) {
            const rr = p.radius + prj.radius;
            if (U.dist2(prj.x, prj.y, p.x, p.y) <= rr * rr) { hitPlayer = true; dead = true; }
          }
        }
        // trail particles
        if (Math.random() < 0.55) {
          const col = prj.sprite === 'proj_plasma' ? [110, 250, 190] : prj.sprite === 'proj_acid' ? [140, 255, 95] : prj.sprite === 'proj_boss' ? [255, 110, 215] : [255, 150, 70];
          this._addParticle({
            x: prj.x + (Math.random() - 0.5) * 0.08, y: prj.y + (Math.random() - 0.5) * 0.08, z: prj.z + (Math.random() - 0.5) * 0.06,
            vx: (Math.random() - 0.5) * 0.2, vy: (Math.random() - 0.5) * 0.2, vz: 0.1 + Math.random() * 0.15,
            life: 0.26, maxLife: 0.26, size: 0.028, color: col, glow: true, drag: 2, gravity: 0
          });
        }
        if (!dead) continue;
        this.projectiles.splice(i, 1);
        this._explodeProjectile(prj, hitEnemy, hitPlayer, hitWall);
      }
    }

    _explodeProjectile(prj, hitEnemy, hitPlayer, hitWall) {
      const p = this.player;
      const px = prj.x, py = prj.y;
      const col = prj.sprite === 'proj_plasma' ? [130, 255, 190] : prj.sprite === 'proj_acid' ? [150, 255, 95] : prj.sprite === 'proj_boss' ? [255, 110, 215] : [255, 160, 80];
      // visuals: flash + sparks + smoke
      const big = prj.friendly ? 1.15 : prj.splash ? 0.85 : 0.5;
      this._burst(px, py, prj.z, col, big * 0.55, Math.round(18 * big + 6), 0.075 * big);
      this._burst(px, py, prj.z, [255, 235, 200], big * 0.4, 6, 0.06);
      for (let i = 0; i < 6; i++) this._addParticle({
        x: px + (Math.random() - 0.5) * 0.3, y: py + (Math.random() - 0.5) * 0.3, z: prj.z + (Math.random() - 0.5) * 0.2,
        vx: (Math.random() - 0.5) * 0.7, vy: (Math.random() - 0.5) * 0.7, vz: 0.3 + Math.random() * 0.4,
        life: 0.5 + Math.random() * 0.35, maxLife: 0.85, size: 0.07 + Math.random() * 0.05, color: [110, 115, 125], glow: false, drag: 1.6, gravity: -0.2
      });
      this.sfx(prj.friendly || prj.splash ? 'explosion' : 'ricochet');
      this.camera.shakeT = Math.max(this.camera.shakeT, prj.friendly ? 0.26 : prj.splash ? 0.18 : 0.06);

      if (prj.friendly) {
        // direct + splash damage to enemies
        const radius = prj.splashRadius || 0.9;
        const direct = prj.damage || 0, splash = prj.splash || 0;
        for (const e of this.enemies) {
          if (!e.alive) continue;
          const d = Math.hypot(e.x - px, e.y - py);
          if (e !== hitEnemy && d > radius + e.radius) continue;
          let dmg = 0;
          if (e === hitEnemy) dmg += direct;
          if (d <= radius + e.radius) {
            const k = U.clamp(1 - d / (radius + e.radius), 0.12, 1);
            dmg += splash * k;
          }
          if (dmg > 0) {
            const a = d > 0.001 ? Math.atan2(e.y - py, e.x - px) : 0;
            // knockback away from blast centre normally, but direct hit pushes away from shooter
            this._damageEnemy(e, Math.max(1, Math.round(dmg)), Math.cos(a), Math.sin(a), d, false);
          }
        }
        // no self-damage for the player's own plasma
      } else {
        const radius = prj.splashRadius || 0;
        if (hitPlayer) this._damagePlayer(prj.damage, { silent: false });
        if (radius > 0) {
          const d = Math.hypot(p.x - px, p.y - py);
          if (d <= radius + p.radius && p.alive) {
            const k = U.clamp(1 - d / (radius + p.radius), 0.2, 1);
            this._damagePlayer(prj.splash * k, { silent: false });
          }
        }
        if (prj.splash && Math.random() < 0.3) this.sfx('hazard');
      }
    }
    _burst(x, y, z, color, spread, count, size) {
      for (let i = 0; i < count; i++) {
        const a = Math.random() * TAU, sp = (0.3 + Math.random() * 1.7) * (spread / 0.4);
        const jit = () => Math.round((Math.random() - 0.5) * 30);
        this._addParticle({
          x, y, z: z + (Math.random() - 0.5) * 0.25,
          vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vz: 0.2 + Math.random() * 2.0 * (spread / 0.4),
          life: 0.25 + Math.random() * 0.4, maxLife: 0.65,
          size: size * (0.7 + Math.random() * 0.9),
          color: [U.clamp(color[0] + jit(), 0, 255), U.clamp(color[1] + jit(), 0, 255), U.clamp(color[2] + jit(), 0, 255)],
          glow: true, drag: 2.6, gravity: 2.6, stretch: 0.9
        });
      }
    }

    /* ================================================================ */
    /*  PLAYER DAMAGE / PICKUPS / HAZARDS / EXIT                        */
    /* ================================================================ */
    _damagePlayer(dmg, opts) {
      opts = opts || {};
      const p = this.player;
      if (!p.alive || this.state !== 'playing' || dmg <= 0) return;
      let remaining = dmg;
      if (!opts.ignoreArmor) {
        const absorbed = Math.min(p.armor, dmg * 0.55);
        p.armor = Math.max(0, p.armor - absorbed);
        remaining = dmg - absorbed;
      }
      p.hp -= remaining;
      this.stats.damageTaken += dmg;
      this.camera.hurtFlash = U.clamp(this.camera.hurtFlash + (opts.silent ? 0.25 : 0.85), 0, 1);
      if (!opts.silent) {
        this.camera.shakeT = Math.max(this.camera.shakeT, 0.24);
        this.sfx('player_hurt');
      }
      if (p.hp <= 0) { p.hp = 0; this._killPlayer(); }
    }

    _killPlayer() {
      if (this.state !== 'playing') return;
      const p = this.player;
      p.alive = false; p.hp = 0;
      this.state = 'dying';
      this.deathT = 0; this.deathReported = false;
      this.sprinting = false;
      this.reloadT = 0; this.fireBuffer = 0;
      this.input.captureKeys = false;
      this.input.clear();
      this.camera.aiming = false;
      this.sfx('death');
      if (this.audio) this.audio.stopMusic();
      this._burst(p.x, p.y, 0.45, [190, 40, 40], 0.6, 18, 0.07);
    }

    _updateItems(dt) {
      const p = this.player;
      const r2 = C.PICKUP_RADIUS * C.PICKUP_RADIUS;
      for (const it of this.items) {
        if (!it.active) continue;
        if (U.dist2(p.x, p.y, it.x, it.y) > r2) continue;
        this._collectItem(it);
      }
    }
    _collectItem(it) {
      const p = this.player, op = this.operative;
      const kind = it.kind, def = it.def;
      const col = def.color;
      switch (kind) {
        case 'medkit': {
          if (p.hp >= p.maxHp) return false;
          const heal = Math.round(25 * op.healMul);
          p.hp = Math.min(p.maxHp, p.hp + heal);
          this.toast('+' + heal + ' VITALS', 'heal', 1.4);
          break;
        }
        case 'armor': {
          if (p.armor >= 100) return false;
          p.armor = Math.min(100, p.armor + 25);
          this.toast('+25 ARMOR', 'armor', 1.4);
          break;
        }
        case 'key_red': case 'key_blue': case 'key_gold': {
          const color = C.KEY_ITEMS[kind];
          p.keys.add(color);
          this.toast(color.toUpperCase() + ' KEYCARD ACQUIRED', 'key', 2.2);
          break;
        }
        case 'ammo_rifle': case 'ammo_shells': case 'ammo_rail': case 'ammo_cells': {
          const wid = def.ammoKey, wdef = ZT.WEAPONS[wid], ws = p.weapons[wid];
          const amount = it.amount != null ? it.amount : def.amount;
          ws.reserve = Math.min(wdef.maxReserve, ws.reserve + amount);
          this.toast('+' + amount + ' ' + wdef.short + ' AMMO', 'ammo', 1.3);
          break;
        }
        case 'weapon_rifle': case 'weapon_shotgun': case 'weapon_rail': case 'weapon_plasma': {
          const wid = def.weapon, wdef = ZT.WEAPONS[wid], ws = p.weapons[wid];
          const isNew = !ws.unlocked;
          if (isNew) { ws.unlocked = true; ws.mag = wdef.mag; ws.reserve = 0; }
          ws.reserve = Math.min(wdef.maxReserve, ws.reserve + def.addReserve);
          if (isNew) {
            this.toast('ACQUIRED // ' + wdef.name, 'weapon', 2.2);
            this._selectWeapon(wdef.index, true);
            this.sfx('switch');
          } else {
            this.toast('+' + def.addReserve + ' ' + wdef.short + ' AMMO', 'ammo', 1.3);
          }
          break;
        }
        default: break;
      }
      it.active = false;
      this.stats.pickups++;
      this.sfx(def.sfx);
      // pickup ring
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * TAU;
        this._addParticle({
          x: it.x + Math.cos(a) * 0.2, y: it.y + Math.sin(a) * 0.2, z: 0.18,
          vx: Math.cos(a) * 0.5, vy: Math.sin(a) * 0.5, vz: 0.8 + Math.random() * 0.5,
          life: 0.35, maxLife: 0.35, size: 0.025, color: U.hexToRgb(col), glow: true, drag: 2.4, gravity: 1.5
        });
      }
      return true;
    }

    _updateHazardsAndExit(dt) {
      const p = this.player, lvl = this.level, W = lvl.w;
      if (!p.alive) return;
      const cx = Math.floor(p.x), cy = Math.floor(p.y);
      if (cx < 0 || cy < 0 || cx >= W || cy >= lvl.h) return;
      const idx = cy * W + cx;
      // hazards
      const hz = lvl.hazard[idx];
      if (hz > 0) {
        p.hp -= hz * dt;
        this.stats.damageTaken += hz * dt;
        this.camera.acidFlash = 1;
        this.hazardTick -= dt;
        if (this.hazardTick <= 0) {
          this.hazardTick = 0.42;
          this.camera.hurtFlash = Math.max(this.camera.hurtFlash, 0.32);
          this.sfx('hazard');
        }
        if (p.hp <= 0) { p.hp = 0; this._killPlayer(); return; }
      }
      if (this.exitHintT > 0) this.exitHintT -= dt;
      // exit pad
      if (lvl.isExit[idx]) {
        const alive = this._countAlive();
        if (alive === 0) {
          this.exitTimer += dt;
          if (this.exitTimer >= 0.45) this._completeMission();
        } else {
          this.exitTimer = 0;
          if (this.exitHintT <= 0) {
            this.exitHintT = 1.8;
            this.sfx('door_denied');
            this.toast('EXTRACTION LOCKED — ' + alive + ' HOSTILE' + (alive === 1 ? '' : 'S') + ' REMAIN', 'warn', 1.8);
          }
        }
      } else {
        this.exitTimer = 0;
      }
    }

    _completeMission() {
      if (this.state !== 'playing') return;
      this.state = 'complete';
      this.stats.time = this.missionTime;
      this.input.captureKeys = false;
      this.input.clear();
      if (this.audio) this.audio.stopMusic();
      this.sfx('mission_complete');
      this._pushHud();
      if (this.hooks.onComplete) this.hooks.onComplete(this._buildResult(true));
    }

    _buildResult(win) {
      const s = this.stats;
      const remaining = this._countAlive();
      const total = s.total;
      const acc = s.shots > 0 ? s.hits / s.shots : 0;
      const par = this.level.parTime;
      const timeFrac = U.clamp(1 - Math.max(0, s.time - par) / (par * 1.4), 0, 1);
      const hpFrac = U.clamp(this.player.hp / this.player.maxHp, 0, 1);
      const overall = acc * 0.4 + timeFrac * 0.35 + hpFrac * 0.25;
      const grade = !win ? 'KIA' : overall >= 0.84 ? 'S' : overall >= 0.69 ? 'A' : overall >= 0.54 ? 'B' : overall >= 0.39 ? 'C' : 'D';
      const timeBonus = Math.max(0, Math.round((par - s.time) * 8));
      const accBonus = Math.round(acc * 600);
      const base = s.kills * 100 + (win ? 500 : 0);
      const dmgPenalty = Math.round(s.damageTaken * 2);
      const score = Math.max(0, base + timeBonus + accBonus - dmgPenalty);
      return {
        win: !!win, time: s.time, kills: s.kills, total, remaining,
        accuracy: acc, shots: s.shots, hits: s.hits, damageTaken: Math.round(s.damageTaken), pickups: s.pickups,
        score, grade, parTime: par, timeBonus, accBonus, base, dmgPenalty,
        hp: Math.max(0, Math.ceil(this.player.hp)), maxHp: this.player.maxHp,
        levelId: this.level.id, levelName: this.level.name, sector: this.level.sector, custom: !!(this.entry && this.entry.custom)
      };
    }

    /* ================================================================ */
    /*  DOORS + INTERACTION                                             */
    /* ================================================================ */
    _updateDoors(dt) {
      for (const d of this.level.doors.values()) {
        if (d.open < d.target) {
          d.open = Math.min(d.target, d.open + dt * DOOR_SPEED);
        }
      }
    }
    _handleInteraction() {
      const p = this.player, lvl = this.level, W = lvl.w;
      const cx = Math.floor(p.x), cy = Math.floor(p.y);
      const onExit = cx >= 0 && cy >= 0 && cx < W && cy < lvl.h && lvl.isExit[cy * W + cx] === 1;
      let prompt = null;
      if (onExit) {
        const alive = this._countAlive();
        if (alive === 0) {
          prompt = { type: 'exit', tone: 'good', text: 'EXTRACTION LIFT READY — HOLD POSITION' };
        } else {
          prompt = { type: 'exit', tone: 'warn', text: 'EXTRACTION SEALED — ' + alive + ' HOSTILE' + (alive === 1 ? '' : 'S') + ' REMAIN' };
        }
      } else {
        const dx = Math.cos(p.angle), dy = Math.sin(p.angle);
        const hit = this._rayCast(p.x, p.y, dx, dy, C.INTERACT_RANGE, 0.985);
        if (hit.hit && hit.door && hit.door.open < 0.7) {
          const d = hit.door;
          if (d.locked) {
            const col = d.locked;
            if (p.keys.has(col)) prompt = { type: 'door', door: d, tone: 'key', text: 'E  SWIPE ' + col.toUpperCase() + ' KEYCARD' };
            else prompt = { type: 'door', door: d, tone: 'locked', text: 'E  ' + col.toUpperCase() + ' CLEARANCE REQUIRED' };
          } else {
            prompt = { type: 'door', door: d, tone: 'normal', text: 'E  OPEN DOOR' };
          }
        }
      }
      this.interact = prompt;
      const used = this.input.consumePress('KeyE') || this.input.consumePress('Space');
      if (used) {
        if (prompt && prompt.type === 'door') this._tryUseDoor(prompt.door);
        else if (onExit && prompt && prompt.tone !== 'good') {
          this.sfx('door_denied');
          this.toast('EXTRACTION LOCKED — CLEAR HOSTILES FIRST', 'warn', 1.6);
        }
      }
    }
    _tryUseDoor(d) {
      if (!d || d.target === 1) return;
      const p = this.player;
      if (d.locked) {
        const col = d.locked;
        if (!p.keys.has(col)) {
          this.sfx('door_denied');
          this.toast(col.toUpperCase() + ' KEYCARD REQUIRED', 'warn', 1.7);
          return;
        }
        d.locked = null;
        d.target = 1;
        this.sfx('key_use');
        this._doorSound(d.idx);
        this.toast(col.toUpperCase() + ' CLEARANCE GRANTED — DOOR UNLOCKED', 'good', 2.2);
        const rgb = U.hexToRgb(C.LOCK_COLORS[col]);
        for (let i = 0; i < 16; i++) {
          const a = Math.random() * TAU;
          this._addParticle({
            x: d.x + 0.5 + Math.cos(a) * 0.4, y: d.y + 0.5 + Math.sin(a) * 0.4, z: 0.3 + Math.random() * 0.5,
            vx: Math.cos(a) * 0.5, vy: Math.sin(a) * 0.5, vz: 0.3 + Math.random() * 0.6, life: 0.4, maxLife: 0.4,
            size: 0.035, color: rgb, glow: true, drag: 2.5, gravity: 0.5
          });
        }
        // the flow field should immediately know this path is open
        this._flowTimer = 0;
        return;
      }
      d.target = 1;
      this._doorSound(d.idx);
    }

    /* ================================================================ */
    /*  PARTICLES / TRACERS / EXPLORATION                               */
    /* ================================================================ */
    _addParticle(o) {
      if (this.particles.length > 520) this.particles.shift();
      this.particles.push({
        x: o.x, y: o.y, z: o.z === undefined ? 0.5 : o.z,
        vx: o.vx || 0, vy: o.vy || 0, vz: o.vz || 0,
        life: o.life || 0.4, maxLife: o.maxLife || o.life || 0.4,
        size: o.size || 0.03, color: o.color || [255, 255, 255],
        alpha: o.alpha === undefined ? 1 : o.alpha, glow: !!o.glow,
        gravity: o.gravity || 0, drag: o.drag === undefined ? 1.5 : o.drag, stretch: o.stretch || 0
      });
    }
    _updateParticles(dt) {
      const arr = this.particles;
      for (let i = arr.length - 1; i >= 0; i--) {
        const pt = arr[i];
        pt.life -= dt;
        if (pt.life <= 0) { arr.splice(i, 1); continue; }
        const dragK = Math.exp(-pt.drag * dt);
        pt.vx *= dragK; pt.vy *= dragK;
        pt.vz -= pt.gravity * dt;
        pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.z += pt.vz * dt;
        if (pt.z < 0.03) { pt.z = 0.03; pt.vz = Math.abs(pt.vz) * 0.28; pt.vx *= 0.6; pt.vy *= 0.6; }
      }
    }
    _updateTracers(dt) {
      for (let i = this.tracers.length - 1; i >= 0; i--) {
        this.tracers[i].life -= dt;
        if (this.tracers[i].life <= 0) this.tracers.splice(i, 1);
      }
    }
    _updateExploration(dt) {
      this._exploreTimer -= dt;
      if (this._exploreTimer <= 0) { this._exploreTimer = 0.11; this._revealAround(); }
    }
    _revealAround() {
      const lvl = this.level, p = this.player, W = lvl.w, H = lvl.h, ex = lvl.explored;
      const sx = U.clamp(Math.floor(p.x), 0, W - 1), sy = U.clamp(Math.floor(p.y), 0, H - 1);
      ex[sy * W + sx] = 1;
      const maxR = 8.0, step = 0.15, rays = 56;
      for (let i = 0; i < rays; i++) {
        const a = (i / rays) * TAU, dx = Math.cos(a), dy = Math.sin(a);
        for (let t = step; t <= maxR; t += step) {
          const cx = Math.floor(p.x + dx * t), cy = Math.floor(p.y + dy * t);
          if (cx < 0 || cy < 0 || cx >= W || cy >= H) break;
          const idx = cy * W + cx;
          ex[idx] = 1;
          if (lvl.wallIndex[idx] >= 0) {
            if (lvl.isDoor[idx]) {
              const d = lvl.doors.get(idx);
              if (d && d.open >= 0.85) continue;
            }
            break;
          }
        }
      }
    }

    /* ================================================================ */
    /*  CAMERA + HUD                                                    */
    /* ================================================================ */
    _updateCamera(dt) {
      const cam = this.camera, H = this.renderer.h, p = this.player, wpn = this.weapon;
      cam.pitch = U.damp(cam.pitch, cam.pitchTarget, 13, dt);
      cam.aimK = U.damp(cam.aimK, cam.aiming ? 1 : 0, 14, dt);
      cam.scopeK = U.damp(cam.scopeK, (cam.aiming && wpn && wpn.scope) ? 1 : 0, 12, dt);
      const targetPlane = cam.aiming && wpn ? wpn.zoomPlane : C.BASE_FOV_PLANE;
      cam.planeLen = U.damp(cam.planeLen, targetPlane, 13, dt);
      cam.bobAmp = U.damp(cam.bobAmp, cam.bobTarget, 8, dt);
      cam.bobY = Math.sin(cam.bobPhase * 2) * cam.bobAmp * H * 0.006 + (this.sprinting ? Math.sin(cam.bobPhase) * H * 0.0022 : 0);
      cam.swayX = U.damp(cam.swayX, 0, 6.5, dt);
      cam.swayY = U.damp(cam.swayY, 0, 6.5, dt);
      cam.muzzleFlash = Math.max(0, cam.muzzleFlash - dt / 0.085);
      cam.recoil = U.damp(cam.recoil, 0, 17, dt);
      cam.kickY = U.damp(cam.kickY, 0, 15, dt);
      cam.hurtFlash = Math.max(0, cam.hurtFlash - dt * 1.8);
      cam.acidFlash = Math.max(0, cam.acidFlash - dt * 3.2);
      cam.shakeT = Math.max(0, cam.shakeT - dt);
      cam.shakeRot = cam.shakeT > 0 ? Math.sin(cam.shakeT * 92) * 0.02 * (cam.shakeT / 0.25) : 0;

      let lowerTarget = 0;
      if (!p.alive) lowerTarget = 1;
      else {
        if (this.sprinting) lowerTarget = Math.max(lowerTarget, 0.8);
        if (this.switchT > 0) {
          const k = 1 - Math.abs((this.switchT / SWITCH_TIME) * 2 - 1);
          lowerTarget = Math.max(lowerTarget, k * 0.95);
        }
        if (this.reloadT > 0) {
          const k = Math.sin(Math.PI * U.clamp(1 - this.reloadT / this.reloadDur, 0, 1));
          lowerTarget = Math.max(lowerTarget, 0.3 + 0.38 * k);
        }
      }
      cam.weaponLower = U.damp(cam.weaponLower, lowerTarget, 15, dt);
    }

    _buildHud() {
      const p = this.player, def = this.weapon, ws = p.weapons[def.id], op = this.operative, cam = this.camera;
      let remaining = 0;
      for (const e of this.enemies) if (e.alive) remaining++;
      const weapons = ZT.WEAPON_ORDER.map((id, i) => {
        const w = p.weapons[id];
        return { id, slot: i + 1, short: ZT.WEAPONS[id].short, unlocked: w.unlocked, active: i === this.weaponIndex, mag: w.mag };
      });
      return {
        hp: Math.max(0, Math.ceil(p.hp)), maxHp: p.maxHp, armor: Math.max(0, Math.ceil(p.armor)),
        opName: op.callsign, opRole: op.role, opAccent: op.accent,
        keys: Array.from(p.keys),
        weapon: {
          id: def.id, name: def.name, short: def.short, kind: def.kind, color: def.color,
          mag: ws.mag, magSize: def.mag, reserve: ws.reserve, reloading: this.reloadT > 0,
          reloadFrac: this.reloadT > 0 ? U.clamp(1 - this.reloadT / this.reloadDur, 0, 1) : 0,
          reloadDur: this.reloadDur
        },
        weapons,
        kills: this.stats.kills, total: this.stats.total, remaining,
        time: this.missionTime, interact: this.interact,
        hitMarker: this.hitMarkerT > 0,
        sprinting: this.sprinting, aiming: cam.aiming, scopeK: cam.scopeK,
        boss: this.boss ? { active: this.boss.alive && this.boss.alerted, name: this.boss.def.name, hpFrac: U.clamp(this.boss.hp / this.boss.maxHp, 0, 1) } : null
      };
    }
    _pushHud() {
      if (this.hooks.onHud) this.hooks.onHud(this._buildHud());
    }
  }

  ZT.Game = Game;
})();
