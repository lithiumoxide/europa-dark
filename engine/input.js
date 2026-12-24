/*
 * ZERO TOLERANCE // EUROPA-1 — engine/input.js
 * Keyboard + pointer-lock mouse input. Keyboard walks/strafe/runs/interacts;
 * the mouse turns the view, aims (right button) and fires (left button).
 */
(function () {
  'use strict';
  const ZT = window.ZT;

  class Input {
    constructor(canvas) {
      this.canvas = canvas;
      this.keys = new Set();
      this.pressed = new Set();
      this.mouse = [false, false, false];
      this.mousePressed = [false, false, false];
      this.dx = 0; this.dy = 0; this.wheel = 0;
      this.captureKeys = false;
      this.onKey = null;
      this.fallback = false;      // free-cursor look when pointer lock is unavailable
      this._lastX = null; this._lastY = null;
      this._bind();
    }

    _bind() {
      window.addEventListener('keydown', (e) => {
        if (this.onKey) this.onKey(e);
        const tag = (e.target && e.target.tagName) || '';
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        if (this.captureKeys && ['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
        if (!e.repeat) this.pressed.add(e.code);
        this.keys.add(e.code);
      });
      window.addEventListener('keyup', (e) => { this.keys.delete(e.code); });
      window.addEventListener('blur', () => { this.clear(); });
      document.addEventListener('visibilitychange', () => { if (document.hidden) this.clear(); });

      this.canvas.addEventListener('mousedown', (e) => {
        if (!this.isLocked() && !(this.fallback && this.captureKeys)) return;
        if (e.button >= 0 && e.button <= 2) { this.mouse[e.button] = true; this.mousePressed[e.button] = true; }
        e.preventDefault();
      });
      window.addEventListener('mouseup', (e) => {
        if (e.button >= 0 && e.button <= 2) this.mouse[e.button] = false;
      });
      this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
      document.addEventListener('mousemove', (e) => {
        if (this.isLocked()) {
          const mx = e.movementX || 0, my = e.movementY || 0;
          this.dx += Math.max(-150, Math.min(150, mx));
          this.dy += Math.max(-150, Math.min(150, my));
          return;
        }
        if (this.fallback && this.captureKeys) {
          // Free-cursor fallback: derive deltas from client coordinates.
          if (this._lastX === null) { this._lastX = e.clientX; this._lastY = e.clientY; return; }
          const mx = e.clientX - this._lastX, my = e.clientY - this._lastY;
          this._lastX = e.clientX; this._lastY = e.clientY;
          if (mx === 0 && my === 0) return;
          this.dx += Math.max(-90, Math.min(90, mx));
          this.dy += Math.max(-90, Math.min(90, my));
        }
      });
      this.canvas.addEventListener('wheel', (e) => {
        if (!this.isLocked() && !(this.fallback && this.captureKeys)) return;
        e.preventDefault();
        this.wheel += Math.sign(e.deltaY);
      }, { passive: false });
    }

    isLocked() { return document.pointerLockElement === this.canvas; }
    requestLock() {
      if (this.isLocked()) return;
      this._lastX = null; this._lastY = null;
      if (!this.canvas.requestPointerLock) { this.fallback = true; return; }
      try {
        const p = this.canvas.requestPointerLock();
        if (p && p.catch) p.catch(() => { this.fallback = true; });
      } catch (e) { this.fallback = true; }
    }
    exitLock() {
      if (this.isLocked() && document.exitPointerLock) { try { document.exitPointerLock(); } catch (e) { /* ignore */ } }
    }

    down(code) { return this.keys.has(code); }
    consumePress(code) {
      if (this.pressed.has(code)) { this.pressed.delete(code); return true; }
      return false;
    }
    consumeMouseDX() { const v = this.dx; this.dx = 0; return v; }
    consumeMouseDY() { const v = this.dy; this.dy = 0; return v; }
    consumeWheel() { const v = this.wheel; this.wheel = 0; return v; }
    consumeMousePress(btn) {
      if (this.mousePressed[btn]) { this.mousePressed[btn] = false; return true; }
      return false;
    }
    clear() {
      this._lastX = null; this._lastY = null;
      this.keys.clear(); this.pressed.clear();
      this.mouse[0] = this.mouse[1] = this.mouse[2] = false;
      this.mousePressed[0] = this.mousePressed[1] = this.mousePressed[2] = false;
      this.dx = 0; this.dy = 0; this.wheel = 0;
    }
    endFrame() {
      this.pressed.clear();
      this.mousePressed[0] = this.mousePressed[1] = this.mousePressed[2] = false;
      this.wheel = 0;
      // don't let unused deltas pile up between frames
      if (Math.abs(this.dx) > 0.001) this.dx *= 0.0;
      if (Math.abs(this.dy) > 0.001) this.dy *= 0.0;
    }
  }

  ZT.Input = Input;
})();
