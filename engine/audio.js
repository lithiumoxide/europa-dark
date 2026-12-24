/*
 * ZERO TOLERANCE // EUROPA-1 — engine/audio.js
 * A tiny procedural WebAudio synth: every sound effect and music loop is
 * generated at runtime (no audio files). The AudioContext is created on the
 * first user gesture so browser autoplay rules are respected.
 */
(function () {
  'use strict';
  const ZT = window.ZT;

  /* ------------------------- music definitions ------------------------- */
  // 16-step drum/bass patterns; lead patterns are 32 steps.
  // null = rest, numbers = semitone offsets.
  const TRACKS = {
    title: {
      bpm: 76, root: 45, chords: [0, 0, 5, -2], pad: true,
      bass: [0, null, null, null, null, null, null, null, 0, null, null, null, 7, null, null, null],
      lead: [12, null, null, null, null, null, 15, null, 19, null, null, null, null, null, null, null,
             15, null, null, null, null, null, 12, null, 10, null, null, null, null, null, null, null],
      leadType: 'sine', leadGain: 0.07, bassGain: 0.2, padGain: 0.085,
      kick: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], snare: null, hat: null, hatGain: 0.04
    },
    europa: {
      bpm: 108, root: 38, chords: [0, 0, 10, -2], pad: true,
      bass: [0, null, 0, 12, 0, null, 7, 0, 0, null, 0, 12, 0, null, 3, 5],
      lead: [12, null, 15, 19, null, 15, 12, null, 22, null, 19, 15, null, 12, 10, null,
             12, null, 15, 19, null, 24, 22, null, 19, null, 15, 12, null, 15, 12, null],
      leadType: 'square', leadGain: 0.055, bassGain: 0.3, padGain: 0.07,
      kick: [1, 0, 0, 1, 0, 0, 0, 1, 1, 0, 0, 1, 0, 0, 1, 0],
      snare: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
      hat: [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 1], hatGain: 0.075
    },
    cryo: {
      bpm: 94, root: 41, chords: [0, 5, 3, -2], pad: true,
      bass: [0, null, null, 0, null, null, 7, null, 0, null, null, 0, null, 3, null, null],
      lead: [12, null, null, 19, null, null, 15, null, null, 22, null, null, 19, null, 15, null,
             null, 12, null, null, 17, null, null, 15, null, null, 12, null, 10, null, null, null],
      leadType: 'triangle', leadGain: 0.075, bassGain: 0.24, padGain: 0.095,
      kick: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0],
      snare: [0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1],
      hat: [0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0], hatGain: 0.05
    },
    reactor: {
      bpm: 124, root: 36, chords: [0, 0, 3, 5], pad: false,
      bass: [0, 0, 12, 0, 0, 7, 0, 12, 0, 0, 12, 0, 3, 0, 7, 10],
      lead: [19, null, 24, null, 19, 17, null, 15, 19, null, 24, 27, null, 24, 22, null,
             19, null, 24, null, 19, 17, null, 15, 12, null, 15, 17, null, 19, 15, null],
      leadType: 'sawtooth', leadGain: 0.045, bassGain: 0.32, padGain: 0.055,
      kick: [1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 0, 1],
      snare: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1],
      hat: [1, 0, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1], hatGain: 0.065
    },
    command: {
      bpm: 128, root: 37, chords: [0, -2, 3, 0], pad: true,
      bass: [0, 0, 12, 0, 0, 0, 12, 0, 0, 0, 7, 0, 10, 0, 12, 3],
      lead: [12, null, 15, 19, 22, null, 19, 15, 24, null, 22, 19, 15, null, 12, 10,
             12, null, 15, 19, 22, null, 24, 27, 24, null, 22, 19, 17, null, 15, 12],
      leadType: 'square', leadGain: 0.06, bassGain: 0.34, padGain: 0.075,
      kick: [1, 0, 1, 0, 1, 0, 0, 1, 1, 0, 1, 0, 1, 0, 1, 1],
      snare: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1],
      hat: [1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 1], hatGain: 0.07
    }
  };
  function midi(n) { return 440 * Math.pow(2, (n - 69) / 12); }

  class AudioSys {
    constructor() {
      this.ctx = null;
      this.volume = 0.7;
      this.muted = false;
      this.music = null;
      this.mood = null;
      this.lastPlay = {};
    }

    init() {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
        return;
      }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try {
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.comp = this.ctx.createDynamicsCompressor();
        this.comp.threshold.value = -14; this.comp.knee.value = 18; this.comp.ratio.value = 5;
        this.comp.attack.value = 0.004; this.comp.release.value = 0.16;
        this.sfxBus = this.ctx.createGain(); this.sfxBus.gain.value = 0.92;
        this.musicBus = this.ctx.createGain(); this.musicBus.gain.value = 0.56;
        this.sfxBus.connect(this.master); this.musicBus.connect(this.master);
        this.master.connect(this.comp); this.comp.connect(this.ctx.destination);
        this._applyVolume();
        // shared white-noise buffer
        const len = this.ctx.sampleRate * 1.2;
        const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        this.noiseBuf = buf;
        if (this.mood) { const m = this.mood; this.mood = null; this.startMusic(m); }
      } catch (e) {
        this.ctx = null;
      }
    }

    _applyVolume() {
      if (!this.master) return;
      const v = this.muted ? 0 : this.volume;
      this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.03);
    }
    setVolume(v) { this.volume = Math.max(0, Math.min(1, v)); this._applyVolume(); }
    setMuted(m) { this.muted = !!m; this._applyVolume(); }

    /* ---------------- low-level voices ---------------- */
    _tone(t0, type, f, f2, dur, gain, opts) {
      if (!this.ctx) return;
      opts = opts || {};
      const c = this.ctx;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(1, f), t0);
      if (f2 && f2 !== f) osc.frequency.exponentialRampToValueAtTime(Math.max(1, f2), t0 + dur);
      if (opts.detune) osc.detune.setValueAtTime(opts.detune, t0);
      const atk = opts.attack === undefined ? 0.004 : opts.attack;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + atk);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      let node = g;
      if (opts.lp) {
        const filt = c.createBiquadFilter();
        filt.type = 'lowpass'; filt.frequency.setValueAtTime(opts.lp, t0);
        g.connect(filt); node = filt;
      }
      osc.connect(g);
      node.connect(opts.dest || this.sfxBus);
      osc.start(t0); osc.stop(t0 + dur + 0.03);
    }
    _noise(t0, dur, gain, opts) {
      if (!this.ctx) return;
      opts = opts || {};
      const c = this.ctx;
      const src = c.createBufferSource();
      src.buffer = this.noiseBuf;
      const filt = c.createBiquadFilter();
      filt.type = opts.type || 'bandpass';
      filt.frequency.setValueAtTime(Math.max(20, opts.f || 1200), t0);
      if (opts.f2) filt.frequency.exponentialRampToValueAtTime(Math.max(20, opts.f2), t0 + dur);
      filt.Q.value = opts.q === undefined ? 0.9 : opts.q;
      const g = c.createGain();
      const atk = opts.attack === undefined ? 0.003 : opts.attack;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + atk);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(filt); filt.connect(g); g.connect(opts.dest || this.sfxBus);
      src.start(t0, Math.random() * 0.6, dur + 0.05);
    }

    _seq(t0, notes, step, type, gain, dur, opts) {
      for (let i = 0; i < notes.length; i++) {
        if (notes[i] === null || notes[i] === undefined) continue;
        this._tone(t0 + i * step, type, notes[i][0], notes[i][1], dur, gain, opts || {});
      }
    }

    /* ---------------- sound effects ---------------- */
    play(name) {
      if (!this.ctx) return;
      const c = this.ctx, t = c.currentTime + 0.005;
      // simple rate limit for spammy cues
      if (this.lastPlay[name] && t - this.lastPlay[name] < 0.018) return;
      this.lastPlay[name] = t;
      switch (name) {
        case 'ui_click': this._tone(t, 'sine', 620, 880, 0.055, 0.14); this._noise(t, 0.025, 0.08, { f: 3000, type: 'highpass' }); break;
        case 'ui_hover': this._tone(t, 'sine', 480, 520, 0.03, 0.05); break;
        case 'pistol':
          this._noise(t, 0.11, 0.42, { f: 2100, f2: 550, q: 0.7 });
          this._tone(t, 'triangle', 230, 68, 0.11, 0.42);
          this._tone(t, 'square', 980, 220, 0.04, 0.10);
          break;
        case 'rifle':
          this._noise(t, 0.075, 0.34, { f: 2600, f2: 900, q: 0.8 });
          this._tone(t, 'sawtooth', 190, 62, 0.085, 0.28, { lp: 600 });
          this._tone(t, 'square', 130, 55, 0.1, 0.18);
          break;
        case 'shotgun':
          this._noise(t, 0.3, 0.72, { f: 1700, f2: 180, q: 0.6, type: 'lowpass' });
          this._tone(t, 'sine', 140, 34, 0.26, 0.68);
          this._noise(t, 0.05, 0.36, { f: 3200, q: 0.8 });
          break;
        case 'rail':
          this._noise(t, 0.06, 0.32, { f: 4200, f2: 1800, type: 'bandpass', q: 1.5 });
          this._tone(t, 'sawtooth', 1650, 130, 0.34, 0.3, { lp: 2400 });
          this._tone(t, 'square', 3300, 620, 0.06, 0.14);
          this._tone(t + 0.03, 'triangle', 2500, 900, 0.4, 0.16);
          this._tone(t, 'sine', 95, 42, 0.36, 0.45);
          break;
        case 'plasma':
          this._tone(t, 'sine', 200, 44, 0.4, 0.62);
          this._tone(t, 'triangle', 460, 110, 0.24, 0.24);
          this._noise(t, 0.3, 0.34, { f: 900, f2: 160, type: 'lowpass' });
          this._tone(t + 0.02, 'sine', 880, 340, 0.16, 0.14);
          break;
        case 'explosion':
          this._noise(t, 0.56, 0.72, { f: 1000, f2: 70, type: 'lowpass', q: 0.8 });
          this._tone(t, 'sine', 110, 26, 0.5, 0.66);
          this._noise(t, 0.12, 0.34, { f: 2400, f2: 600 });
          break;
        case 'reload':
          this._noise(t, 0.045, 0.24, { f: 2300, q: 1.4 });
          this._tone(t, 'square', 280, 190, 0.04, 0.1, { lp: 900 });
          this._noise(t + 0.16, 0.04, 0.18, { f: 1500, q: 1.2 });
          break;
        case 'reload_done':
          this._noise(t, 0.04, 0.26, { f: 2600, q: 1.3 });
          this._tone(t + 0.01, 'square', 440, 800, 0.06, 0.1, { lp: 1600 });
          break;
        case 'empty':
          this._tone(t, 'square', 1300, 680, 0.03, 0.12, { lp: 2500 });
          this._noise(t, 0.03, 0.14, { f: 3200, type: 'highpass' });
          break;
        case 'switch':
          this._noise(t, 0.06, 0.15, { f: 1400, f2: 800 });
          this._tone(t, 'triangle', 330, 210, 0.07, 0.12);
          break;
        case 'hitmarker':
          this._tone(t, 'sine', 1550, 1250, 0.035, 0.17);
          this._tone(t, 'triangle', 1950, 1900, 0.03, 0.09);
          break;
        case 'ricochet':
          this._noise(t, 0.06, 0.12, { f: 3000, q: 2 });
          this._tone(t, 'triangle', 1900, 700, 0.09, 0.06);
          break;
        case 'enemy_alert':
          this._tone(t, 'sawtooth', 420, 740, 0.16, 0.15, { lp: 1400 });
          this._noise(t, 0.09, 0.12, { f: 2100, q: 1.5 });
          break;
        case 'skitter_screech':
          this._noise(t, 0.24, 0.26, { f: 2900, f2: 1500, q: 2.2 });
          this._tone(t, 'sawtooth', 900, 1350, 0.18, 0.11, { lp: 2200 });
          this._tone(t + 0.06, 'sawtooth', 1350, 820, 0.16, 0.08, { lp: 2000 });
          break;
        case 'brute_growl':
          this._tone(t, 'sawtooth', 98, 68, 0.42, 0.34, { lp: 420, attack: 0.04 });
          this._noise(t, 0.36, 0.22, { f: 320, f2: 180, type: 'lowpass', attack: 0.04 });
          break;
        case 'enemy_bolt':
          this._tone(t, 'sawtooth', 640, 190, 0.2, 0.24, { lp: 1700 });
          this._noise(t, 0.05, 0.14, { f: 2600, f2: 900 });
          break;
        case 'enemy_acid':
          this._tone(t, 'sine', 380, 105, 0.34, 0.32);
          this._tone(t + 0.05, 'sine', 560, 160, 0.24, 0.12);
          this._noise(t, 0.26, 0.17, { f: 750, f2: 250, q: 1.2 });
          break;
        case 'enemy_boss':
          this._tone(t, 'sawtooth', 200, 50, 0.46, 0.4, { lp: 700 });
          this._tone(t, 'sawtooth', 405, 102, 0.26, 0.16, { lp: 1100 });
          this._noise(t, 0.3, 0.24, { f: 420, f2: 150, type: 'lowpass' });
          break;
        case 'summon':
          this._tone(t, 'sawtooth', 140, 430, 0.5, 0.22, { lp: 900, attack: 0.08 });
          this._noise(t, 0.45, 0.18, { f: 480, f2: 1900, q: 1.2, attack: 0.1 });
          this._tone(t + 0.18, 'sine', 880, 1320, 0.3, 0.1);
          break;
        case 'enemy_hurt':
          this._noise(t, 0.075, 0.2, { f: 950, f2: 420, q: 1.1 });
          this._tone(t, 'square', 270, 115, 0.085, 0.14, { lp: 900 });
          break;
        case 'enemy_die':
          this._noise(t, 0.3, 0.32, { f: 1250, f2: 280, q: 0.9 });
          this._tone(t, 'sawtooth', 350, 55, 0.32, 0.22, { lp: 1000 });
          break;
        case 'player_hurt':
          this._tone(t, 'sine', 180, 58, 0.23, 0.52);
          this._noise(t, 0.18, 0.32, { f: 720, f2: 250, type: 'lowpass' });
          break;
        case 'heartbeat':
          this._tone(t, 'sine', 78, 44, 0.12, 0.36, { attack: 0.015 });
          this._tone(t + 0.17, 'sine', 70, 40, 0.13, 0.25, { attack: 0.015 });
          break;
        case 'footstep':
          this._noise(t, 0.055, 0.11, { f: 420, f2: 220, type: 'lowpass' });
          this._tone(t, 'sine', 85, 55, 0.05, 0.08);
          break;
        case 'hazard':
          this._noise(t, 0.16, 0.22, { f: 1400, f2: 420, q: 1.6 });
          this._tone(t, 'sine', 70, 50, 0.14, 0.16);
          break;
        case 'pickup_ammo':
          this._tone(t, 'square', 460, 480, 0.06, 0.11, { lp: 1800 });
          this._tone(t + 0.07, 'square', 680, 720, 0.08, 0.11, { lp: 2000 });
          break;
        case 'pickup_health':
          this._tone(t, 'sine', 520, 660, 0.11, 0.2);
          this._tone(t + 0.09, 'sine', 780, 1040, 0.14, 0.2);
          break;
        case 'pickup_armor':
          this._tone(t, 'triangle', 330, 420, 0.12, 0.22);
          this._tone(t + 0.08, 'triangle', 500, 660, 0.16, 0.2);
          break;
        case 'pickup_key':
          this._tone(t, 'sine', 660, 660, 0.08, 0.17);
          this._tone(t + 0.07, 'sine', 880, 880, 0.08, 0.17);
          this._tone(t + 0.14, 'sine', 1320, 1320, 0.16, 0.2);
          break;
        case 'pickup_weapon':
          this._tone(t, 'square', 330, 330, 0.07, 0.12, { lp: 1600 });
          this._tone(t + 0.07, 'square', 440, 440, 0.07, 0.12, { lp: 1800 });
          this._tone(t + 0.14, 'square', 660, 660, 0.14, 0.13, { lp: 2200 });
          this._noise(t + 0.05, 0.16, 0.12, { f: 1800, q: 1.3 });
          break;
        case 'door_open':
          this._noise(t, 0.42, 0.3, { f: 230, f2: 120, type: 'lowpass', attack: 0.03 });
          this._tone(t, 'sawtooth', 88, 50, 0.38, 0.16, { lp: 260, attack: 0.03 });
          this._noise(t + 0.4, 0.04, 0.2, { f: 1800, q: 1.4 });
          break;
        case 'door_denied':
          this._tone(t, 'square', 165, 130, 0.12, 0.18, { lp: 800 });
          this._tone(t + 0.16, 'square', 145, 115, 0.15, 0.18, { lp: 800 });
          break;
        case 'key_use':
          this._tone(t, 'sine', 640, 660, 0.07, 0.15);
          this._tone(t + 0.07, 'sine', 880, 900, 0.07, 0.15);
          this._tone(t + 0.14, 'sine', 1200, 1220, 0.12, 0.16);
          break;
        case 'exit_ready':
          this._tone(t, 'sine', 520, 520, 0.16, 0.16);
          this._tone(t + 0.15, 'sine', 660, 660, 0.16, 0.16);
          this._tone(t + 0.3, 'sine', 790, 790, 0.34, 0.18);
          break;
        case 'mission_complete': {
          const notes = [293.66, 369.99, 440, 587.33, 739.99, 880, 1174.66];
          notes.forEach((f, i) => { this._tone(t + i * 0.11, 'triangle', f, f, i === notes.length - 1 ? 0.8 : 0.3, 0.16); this._tone(t + i * 0.11, 'sawtooth', f / 2, f / 2, 0.32, 0.06, { lp: 900 }); });
          this._tone(t, 'sine', 73.42, 73.42, 1.4, 0.3, { attack: 0.08 });
          break;
        }
        case 'death':
          this._tone(t, 'sawtooth', 220, 42, 1.2, 0.3, { lp: 600 });
          this._tone(t, 'sine', 110, 30, 1.4, 0.4);
          this._noise(t, 0.9, 0.25, { f: 500, f2: 90, type: 'lowpass' });
          break;
        case 'campaign_complete': {
          const seq = [220, 261.63, 329.63, 392, 440, 523.25, 659.25, 783.99, 1046.5];
          seq.forEach((f, i) => { this._tone(t + i * 0.16, 'triangle', f, f, 0.5, 0.18); this._tone(t + i * 0.16, 'square', f / 2, f / 2, 0.36, 0.06, { lp: 900 }); });
          this._tone(t, 'sine', 55, 55, 2.2, 0.32, { attack: 0.2 });
          this._tone(t + 1.44, 'sine', 1318.5, 1318.5, 1.4, 0.16);
          break;
        }
      }
    }

    /* ---------------- music ---------------- */
    startMusic(mood) {
      if (!TRACKS[mood]) mood = 'europa';
      if (!this.ctx) { this.mood = mood; return; }
      if (this.mood === mood && this.music) return;
      this.stopMusic();
      this.mood = mood;
      const cfg = TRACKS[mood];
      this.music = { cfg, step: 0, next: this.ctx.currentTime + 0.12, timer: null };
      this.music.timer = setInterval(() => this._tick(), 45);
      this._tick();
    }
    stopMusic() {
      if (this.music && this.music.timer) clearInterval(this.music.timer);
      this.music = null; this.mood = null;
    }
    _tick() {
      const m = this.music;
      if (!m || !this.ctx) return;
      if (this.ctx.state !== 'running') return;
      const stepDur = 60 / m.cfg.bpm / 4;
      if (m.next < this.ctx.currentTime - 0.4) m.next = this.ctx.currentTime + 0.05;
      let guard = 0;
      while (m.next < this.ctx.currentTime + 0.17 && guard++ < 12) {
        this._scheduleStep(m, m.step, m.next);
        m.next += stepDur; m.step++;
      }
    }
    _scheduleStep(m, step, t) {
      const cfg = m.cfg, s16 = step % 16, s32 = step % 32;
      const bus = this.musicBus;
      const stepDur = 60 / cfg.bpm / 4;
      const chordIdx = Math.floor(step / 32) % cfg.chords.length;
      const chord = cfg.chords[chordIdx];
      // drums
      if (cfg.kick && cfg.kick[s16]) this._kick(t, s16 === 0 ? 0.62 : 0.5, bus);
      if (cfg.snare && cfg.snare[s16]) this._snare(t, 0.26, bus);
      if (cfg.hat && cfg.hat[s16]) this._hat(t, cfg.hatGain * (s16 % 2 ? 0.7 : 1), bus);
      // bass
      const b = cfg.bass[s16];
      if (b !== null && b !== undefined) {
        const midiN = cfg.root + chord + b;
        this._tone(t, 'sawtooth', midi(midiN), midi(midiN), stepDur * 1.7, cfg.bassGain, { dest: bus, lp: 380, attack: 0.012 });
        this._tone(t, 'square', midi(midiN), midi(midiN), stepDur * 1.4, cfg.bassGain * 0.45, { dest: bus, lp: 900, attack: 0.012 });
      }
      // lead
      const l = cfg.lead[s32];
      if (l !== null && l !== undefined) {
        const f = midi(cfg.root + 12 + chord + l);
        this._tone(t, cfg.leadType, f, f, stepDur * 2.6, cfg.leadGain, { dest: bus, attack: 0.01, lp: 3600 });
        this._tone(t, 'sine', f * 2, f * 2, stepDur * 1.2, cfg.leadGain * 0.28, { dest: bus, attack: 0.01 });
      }
      // pad every bar
      if (cfg.pad && s16 === 0) {
        const barLen = stepDur * 16;
        const baseN = cfg.root + 12 + chord;
        const intervals = [0, 3, 7, 10];
        for (const iv of intervals) {
          const f = midi(baseN + iv);
          this._tone(t, 'sawtooth', f, f, barLen * 1.05, cfg.padGain, { dest: bus, attack: 0.35, lp: 950 });
          this._tone(t, 'triangle', f * 1.005, f * 1.005, barLen * 1.05, cfg.padGain * 0.7, { dest: bus, attack: 0.4 });
        }
      }
      // occasional transition swell every 64 steps
      if (step > 0 && step % 64 === 0) {
        this._noise(t, 0.9, 0.09, { f: 400, f2: 3200, q: 0.9, dest: bus, attack: 0.35 });
      }
    }
    _kick(t, g, dest) {
      if (!this.ctx) return;
      const c = this.ctx, osc = c.createOscillator(), gain = c.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(125, t); osc.frequency.exponentialRampToValueAtTime(42, t + 0.14);
      gain.gain.setValueAtTime(0.0001, t); gain.gain.exponentialRampToValueAtTime(g, t + 0.004); gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      osc.connect(gain); gain.connect(dest); osc.start(t); osc.stop(t + 0.22);
    }
    _snare(t, g, dest) {
      this._noise(t, 0.13, g, { f: 1700, f2: 700, q: 0.8, dest });
      this._tone(t, 'triangle', 210, 120, 0.1, g * 0.6, { dest });
    }
    _hat(t, g, dest) {
      this._noise(t, 0.035, g, { f: 7000, q: 0.9, type: 'highpass', dest });
    }
  }

  ZT.AudioSys = AudioSys;
})();
