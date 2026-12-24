/*
 * ZERO TOLERANCE // EUROPA-1 — engine/textures.js
 * All art in the game is generated procedurally at load time: no image files,
 * no network requests. Textures and sprites are authored on tiny pixel grids
 * with emissive masks, then baked into pre-shaded variants for the raycaster.
 */
(function () {
  'use strict';
  const ZT = window.ZT;
  const U = ZT.Util;
  const N_SHADES = ZT.CONFIG.SHADE_LEVELS;

  /* ================================================================== */
  /*  Pixel canvas                                                       */
  /* ================================================================== */
  const colorCache = new Map();
  function P(hex) {
    let c = colorCache.get(hex);
    if (c === undefined) { c = U.hexToPacked(hex); colorCache.set(hex, c); }
    return c;
  }
  function hexOf(hex) { return hex; }

  class Pix {
    constructor(w, h) {
      this.w = w; this.h = h;
      this.data = new Uint32Array(w * h);
      this.em = new Uint8Array(w * h);
    }
    inside(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h; }
    set(x, y, c, e) {
      x |= 0; y |= 0;
      if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
      const i = y * this.w + x;
      this.data[i] = c;
      this.em[i] = e || 0;
    }
    get(x, y) {
      x |= 0; y |= 0;
      if (x < 0 || y < 0 || x >= this.w || y >= this.h) return 0;
      return this.data[y * this.w + x];
    }
    // Standard source-over alpha blend. `a` is 0..1.
    blend(x, y, c, a, e) {
      x |= 0; y |= 0;
      if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
      if (a <= 0) return;
      const i = y * this.w + x;
      const d = this.data[i];
      const da = (d >>> 24) / 255;
      if (da <= 0) {
        const sr = c & 255, sg = (c >>> 8) & 255, sb = (c >>> 16) & 255;
        this.data[i] = U.rgba(sr, sg, sb, Math.round(Math.min(1, a) * 255));
        if (e) this.em[i] = Math.max(this.em[i], e);
        return;
      }
      const oa = Math.min(1, a + da * (1 - a));
      if (oa <= 0) return;
      const dr = d & 255, dg = (d >>> 8) & 255, db = (d >>> 16) & 255;
      const sr = c & 255, sg = (c >>> 8) & 255, sb = (c >>> 16) & 255;
      const r = (sr * a + dr * da * (1 - a)) / oa;
      const g = (sg * a + dg * da * (1 - a)) / oa;
      const b = (sb * a + db * da * (1 - a)) / oa;
      this.data[i] = U.rgba(Math.round(r), Math.round(g), Math.round(b), Math.round(oa * 255));
      if (e) this.em[i] = Math.max(this.em[i], e);
    }
    // Additive light (keeps alpha as max).
    add(x, y, c, a, e) {
      x |= 0; y |= 0;
      if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
      const i = y * this.w + x;
      const d = this.data[i];
      const da = (d >>> 24) / 255;
      const dr = da > 0 ? (d & 255) : 0, dg = da > 0 ? ((d >>> 8) & 255) : 0, db = da > 0 ? ((d >>> 16) & 255) : 0;
      const r = Math.min(255, dr + (c & 255) * a);
      const g = Math.min(255, dg + ((c >>> 8) & 255) * a);
      const b = Math.min(255, db + ((c >>> 16) & 255) * a);
      const oa = Math.max(da, Math.min(1, a));
      this.data[i] = U.rgba(Math.round(r), Math.round(g), Math.round(b), Math.round(oa * 255));
      if (e) this.em[i] = Math.max(this.em[i], e);
    }
    tone(x, y, delta) {
      x |= 0; y |= 0;
      if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
      const i = y * this.w + x;
      const d = this.data[i];
      if ((d >>> 24) === 0) return;
      const r = U.clamp((d & 255) + delta, 0, 255);
      const g = U.clamp(((d >>> 8) & 255) + delta, 0, 255);
      const b = U.clamp(((d >>> 16) & 255) + delta, 0, 255);
      this.data[i] = (d & 0xff000000) | (b << 16) | (g << 8) | r;
    }
    hline(x, y, w, c, e) { for (let i = 0; i < w; i++) this.set(x + i, y, c, e); }
    vline(x, y, h, c, e) { for (let i = 0; i < h; i++) this.set(x, y + i, c, e); }
    rect(x, y, w, h, c, e) {
      for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) this.set(xx, yy, c, e);
    }
    frame(x, y, w, h, c, e) {
      this.hline(x, y, w, c, e); this.hline(x, y + h - 1, w, c, e);
      this.vline(x, y, h, c, e); this.vline(x + w - 1, y, h, c, e);
    }
    line(x0, y0, x1, y1, c, thick, e) {
      thick = Math.max(1, thick || 1);
      x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
      const dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
      const dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
      let err = dx + dy;
      const o = Math.floor((thick - 1) / 2);
      let guard = 0;
      while (guard++ < 4000) {
        if (thick === 1) this.set(x0, y0, c, e);
        else this.rect(x0 - o, y0 - o, thick, thick, c, e);
        if (x0 === x1 && y0 === y1) break;
        const e2 = 2 * err;
        if (e2 >= dy) { err += dy; x0 += sx; }
        if (e2 <= dx) { err += dx; y0 += sy; }
      }
    }
    polyline(pts, c, thick, e) {
      for (let i = 0; i < pts.length - 1; i++) this.line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], c, thick, e);
    }
    ellipse(cx, cy, rx, ry, c, e) {
      const x0 = Math.floor(cx - rx), x1 = Math.ceil(cx + rx), y0 = Math.floor(cy - ry), y1 = Math.ceil(cy + ry);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const dx = (x - cx) / rx, dy = (y - cy) / ry;
        if (dx * dx + dy * dy <= 1.0) this.set(x, y, c, e);
      }
    }
    // Ellipse with vertical shading: pass [top, mid, bottom, highlight] hex array.
    ellipseShaded(cx, cy, rx, ry, cols, e) {
      const x0 = Math.floor(cx - rx), x1 = Math.ceil(cx + rx), y0 = Math.floor(cy - ry), y1 = Math.ceil(cy + ry);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const nx = (x - cx) / rx, ny = (y - cy) / ry;
        if (nx * nx + ny * ny > 1.0) continue;
        // light from upper-left
        const l = (-nx * 0.55 - ny * 0.8 + 1) / 2; // 0..1
        const idx = l > 0.82 ? 3 : l > 0.55 ? 0 : l > 0.28 ? 1 : 2;
        this.set(x, y, P(cols[idx]), e);
      }
    }
    ring(cx, cy, rx, ry, thick, c, e) {
      const x0 = Math.floor(cx - rx), x1 = Math.ceil(cx + rx), y0 = Math.floor(cy - ry), y1 = Math.ceil(cy + ry);
      const irx = Math.max(0.001, rx - thick), iry = Math.max(0.001, ry - thick);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const dx = (x - cx) / rx, dy = (y - cy) / ry;
        if (dx * dx + dy * dy > 1.0) continue;
        const ex = (x - cx) / irx, ey = (y - cy) / iry;
        if (ex * ex + ey * ey < 1.0) continue;
        this.set(x, y, c, e);
      }
    }
    // Soft alpha halo on the sprite plane.
    glow(cx, cy, rx, ry, hex, alpha) {
      const c = P(hex);
      const x0 = Math.floor(cx - rx), x1 = Math.ceil(cx + rx), y0 = Math.floor(cy - ry), y1 = Math.ceil(cy + ry);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const dx = (x - cx) / rx, dy = (y - cy) / ry;
        const d2 = dx * dx + dy * dy;
        if (d2 >= 1) continue;
        this.blend(x, y, c, alpha * (1 - d2) * (1 - d2), 0);
      }
    }
    addGlow(cx, cy, rx, ry, hex, alpha, e) {
      const c = P(hex);
      const x0 = Math.floor(cx - rx), x1 = Math.ceil(cx + rx), y0 = Math.floor(cy - ry), y1 = Math.ceil(cy + ry);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const dx = (x - cx) / rx, dy = (y - cy) / ry;
        const d2 = dx * dx + dy * dy;
        if (d2 >= 1) continue;
        this.add(x, y, c, alpha * (1 - d2) * (1 - d2), e);
      }
    }
    // Brighten/darken randomly for surface grain.
    grain(rng, amount, step) {
      step = step || 1;
      for (let i = 0; i < this.data.length; i++) {
        if ((i % step) !== 0) continue;
        if ((this.data[i] >>> 24) === 0) continue;
        const d = Math.round((rng() - 0.5) * 2 * amount);
        if (d !== 0) {
          const x = i % this.w, y = (i / this.w) | 0;
          this.tone(x, y, d);
        }
      }
    }
    speckle(rng, count, hex, alpha, e) {
      const c = P(hex);
      for (let i = 0; i < count; i++) {
        const x = (rng() * this.w) | 0, y = (rng() * this.h) | 0;
        if (alpha >= 1) this.set(x, y, c, e); else this.blend(x, y, c, alpha, e);
      }
    }
    toCanvas() {
      const cv = document.createElement('canvas');
      cv.width = this.w; cv.height = this.h;
      const ctx = cv.getContext('2d');
      const img = ctx.createImageData(this.w, this.h);
      new Uint32Array(img.data.buffer).set(this.data);
      ctx.putImageData(img, 0, 0);
      return cv;
    }
  }

  /* ================================================================== */
  /*  Palette + drawing helpers                                          */
  /* ================================================================== */
  const C = {
    ink: P('#070b10'), steel0: P('#0b131a'), steel1: P('#16232c'), steel2: P('#243642'), steel3: P('#38525f'),
    steel4: P('#5b7a88'), steelHi: P('#8fb2c0'), white: P('#f4fbff'),
    cyan: P('#4fe3d4'), cyanDim: P('#1f7d7b'), cyanDeep: P('#123f44'), cyanHi: P('#c8fff8'),
    amber: P('#ffb347'), amberDim: P('#c27a22'), amberDeep: P('#6b4418'),
    red: P('#ff4d3d'), redDim: P('#8f241d'), redDeep: P('#45120f'),
    green: P('#65e07a'), greenDim: P('#2a6b3b'), greenDeep: P('#123723'),
    ice: P('#bfeaff'), iceDim: P('#4c93b5'), iceDeep: P('#173a52'),
    violet: P('#9a5cff'), violetDim: P('#4c2b85'), violetDeep: P('#201338'),
    pink: P('#ff5bbd'), pinkDim: P('#8c2b67'),
    bone: P('#d7d3c4'), boneDim: P('#8e8a7e'), boneDeep: P('#4c4a44'),
    yellow: P('#f2c94c'), yellowDim: P('#9c7a25'), orange: P('#ff8a2a'), orangeHi: P('#ffd27a')
  };
  const HX = {
    cyan: '#4fe3d4', cyanHi: '#c8fff8', amber: '#ffb347', red: '#ff4d3d', green: '#65e07a', ice: '#bfeaff',
    violet: '#9a5cff', pink: '#ff5bbd', orange: '#ff8a2a', white: '#f4fbff', cyanDeep: '#0f4a4c'
  };

  function bevel(p, x, y, w, h, base, hi, lo) {
    p.rect(x, y, w, h, base);
    p.hline(x, y, w, hi); p.vline(x, y, h, hi);
    p.hline(x, y + h - 1, w, lo); p.vline(x + w - 1, y, h, lo);
  }
  function hazardBand(p, x, y, w, h, cA, cB, period, eA, eB) {
    period = period || 12;
    for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) {
      const m = (((xx + yy) % period) + period) % period;
      if (m < period / 2) p.set(x + xx, y + yy, cA, eA || 0);
      else p.set(x + xx, y + yy, cB, eB || 0);
    }
  }
  function rivet(p, x, y, hi, lo) {
    p.set(x, y, hi || C.steelHi); p.set(x + 1, y, hi || C.steel4);
    p.set(x, y + 1, C.steel3); p.set(x + 1, y + 1, lo || C.steel0);
  }

  /* ================================================================== */
  /*  Art registry                                                       */
  /* ================================================================== */
  const textures = {};
  const textureKeys = [];
  const sprites = {};
  const spriteKeys = [];
  const variantCache = new Map();

  function addTexture(key, pix) {
    const t = { key, w: pix.w, h: pix.h, data: pix.data, em: pix.em, index: textureKeys.length };
    textures[key] = t; textureKeys.push(key);
  }
  function addSprite(key, frames, meta) {
    const s = { key, frames, meta: meta || {}, index: spriteKeys.length };
    sprites[key] = s; spriteKeys.push(key);
  }

  function pixelsToCanvas(data, w, h) {
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d');
    const img = ctx.createImageData(w, h);
    new Uint32Array(img.data.buffer).set(data);
    ctx.putImageData(img, 0, 0);
    return cv;
  }

  const Art = (ZT.Art = {
    Pix,
    hasTexture(key) { return !!textures[key]; },
    indexOf(key) { return textures[key] ? textures[key].index : -1; },
    getTexture(key) { return textures[key]; },
    getSprite(key) { return sprites[key]; },
    textureKeys,
    spriteKeys,
    // Bake every bitmap into N_SHADES pre-fogged variants for one environment.
    prepare(fogColor, fogStrength) {
      fogColor = fogColor || [8, 14, 22];
      fogStrength = fogStrength === undefined ? 0.62 : fogStrength;
      const key = fogColor[0] + ',' + fogColor[1] + ',' + fogColor[2] + '|' + fogStrength.toFixed(2);
      if (variantCache.has(key)) return variantCache.get(key);
      const fr = fogColor[0], fg = fogColor[1], fb = fogColor[2], fs = fogStrength;
      const out = { key, tex: new Array(textureKeys.length), sprite: {} };

      function shadeSet(src, w, h) {
        const len = w * h;
        const canv = new Array(N_SHADES), pix = new Array(N_SHADES);
        // For sprites we also want a white hit-flash silhouette.
        for (let s = 0; s < N_SHADES; s++) {
          const f = N_SHADES === 1 ? 1 : 1 - s / (N_SHADES - 1);
          const dst = new Uint32Array(len);
          for (let i = 0; i < len; i++) {
            const px = src.data[i];
            const a = px >>> 24;
            if (a === 0) continue;
            const e = src.em[i] * 0.003529; // 0..0.9
            const k = f + (1 - f) * e;      // emissive pixels stay lit
            const ff = (1 - k) * fs;
            const r = (px & 255) * k + fr * ff;
            const g = ((px >>> 8) & 255) * k + fg * ff;
            const b = ((px >>> 16) & 255) * k + fb * ff;
            dst[i] = (a << 24) | ((b > 255 ? 255 : b | 0) << 16) | ((g > 255 ? 255 : g | 0) << 8) | (r > 255 ? 255 : r | 0);
          }
          pix[s] = dst;
          canv[s] = pixelsToCanvas(dst, w, h);
        }
        return { canvas: canv, pixels: pix };
      }

      function shadeAlpha(src, w, h) {
        // Sprites keep their alpha channel; emissive pixels stay bright, and RGB under
        // transparent pixels is preserved as 0 (no colour bleeding).
        const len = w * h;
        const canv = new Array(N_SHADES);
        for (let s = 0; s < N_SHADES; s++) {
          const f = N_SHADES === 1 ? 1 : 1 - s / (N_SHADES - 1);
          const dst = new Uint32Array(len);
          for (let i = 0; i < len; i++) {
            const px = src.data[i];
            const a = px >>> 24;
            if (a === 0) continue;
            const e = src.em[i] * 0.003529;
            const k = f + (1 - f) * e;
            const ff = (1 - k) * fs;
            const r = Math.min(255, (px & 255) * k + fr * ff) | 0;
            const g = Math.min(255, ((px >>> 8) & 255) * k + fg * ff) | 0;
            const b = Math.min(255, ((px >>> 16) & 255) * k + fb * ff) | 0;
            dst[i] = (a << 24) | (b << 16) | (g << 8) | r;
          }
          canv[s] = pixelsToCanvas(dst, w, h);
        }
        return canv;
      }

      for (const keyT of textureKeys) {
        const t = textures[keyT];
        out.tex[t.index] = shadeSet(t, t.w, t.h);
      }
      for (const keyS of spriteKeys) {
        const sp = sprites[keyS];
        const frames = sp.frames.map((f) => {
          const canv = shadeAlpha(f, f.w, f.h);
          // white silhouette (for hit flashes)
          const whiteData = new Uint32Array(f.w * f.h);
          for (let i = 0; i < whiteData.length; i++) {
            const a = f.data[i] >>> 24;
            if (a) whiteData[i] = (a << 24) | 0x00ffffff;
          }
          return { canvas: canv, white: pixelsToCanvas(whiteData, f.w, f.h) };
        });
        out.sprite[keyS] = { frames };
      }
      // Keep memory bounded: cache the two most recent environments.
      if (variantCache.size >= 2) {
        const oldest = variantCache.keys().next().value;
        variantCache.delete(oldest);
      }
      variantCache.set(key, out);
      return out;
    }
  });

  /* ================================================================== */
  /*  WALL TEXTURES (64 x 64)                                            */
  /* ================================================================== */
  function texHull(p) {
    const rng = U.rng(101);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
      const t = y / 63;
      p.set(x, y, U.hexToPacked(U.mixHex('#263a47', '#131f28', t)));
    }
    // seam cross
    p.rect(31, 0, 2, 64, P('#0a1117')); p.rect(0, 31, 64, 2, P('#0a1117'));
    p.vline(33, 0, 31, P('#314958')); p.hline(0, 33, 31, P('#314958'));
    // inset plates
    bevel(p, 3, 3, 27, 26, P('#1f303b'), P('#3d5868'), P('#0c141a'));
    bevel(p, 36, 3, 25, 26, P('#1f303b'), P('#3d5868'), P('#0c141a'));
    bevel(p, 3, 36, 27, 25, P('#1d2d37'), P('#38505e'), P('#0b1218'));
    bevel(p, 36, 36, 25, 25, P('#1d2d37'), P('#38505e'), P('#0b1218'));
    // plate 1 vent slots
    for (let i = 0; i < 4; i++) {
      const y = 9 + i * 5;
      p.rect(8, y, 16, 2, P('#0a1218')); p.hline(8, y + 2, 16, P('#3a5362'));
    }
    // plate 2 amber marker + cyan status lamp
    p.rect(41, 9, 12, 2, C.amberDim); p.rect(41, 13, 7, 2, P('#8296a0')); p.rect(41, 17, 10, 1, P('#4f6673'));
    p.rect(55, 8, 3, 3, C.cyan, 200); p.set(56, 9, C.cyanHi, 255); p.addGlow(56, 9, 6, 6, HX.cyan, 0.35, 0);
    // plate 3 hatch
    for (let i = 0; i < 5; i++) p.line(7 + i * 5, 55, 11 + i * 5, 41, P('#2a404d'));
    // plate 4 X-brace
    p.line(40, 40, 56, 56, P('#2c4351'), 1); p.line(56, 40, 40, 56, P('#2c4351'), 1);
    // rivets
    for (const [x, y] of [[5, 5], [27, 5], [5, 25], [27, 25], [38, 5], [58, 5], [38, 25], [58, 25], [5, 38], [27, 38], [5, 58], [27, 58], [38, 38], [58, 38], [38, 58], [58, 58]]) {
      rivet(p, x, y);
    }
    p.speckle(rng, 55, '#0a1117', 0.35);
    p.speckle(rng, 35, '#6d8c9a', 0.25);
  }

  function texHullLight(p) {
    const rng = U.rng(202);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
      p.set(x, y, U.hexToPacked(U.mixHex('#a5b8c1', '#7d929f', y / 63)));
    }
    p.rect(0, 0, 2, 64, P('#435966')); p.rect(31, 0, 2, 64, P('#435966')); p.rect(0, 31, 64, 2, P('#435966'));
    bevel(p, 4, 4, 26, 24, P('#91a7b1'), P('#c7d8de'), P('#5f7683'));
    bevel(p, 35, 4, 26, 24, P('#91a7b1'), P('#c7d8de'), P('#5f7683'));
    bevel(p, 4, 35, 26, 26, P('#8da3ad'), P('#c2d3d9'), P('#5a717d'));
    bevel(p, 35, 35, 26, 26, P('#8da3ad'), P('#c2d3d9'), P('#5a717d'));
    // top light bar
    p.rect(8, 10, 46, 7, P('#234c53'));
    p.rect(9, 11, 44, 5, C.cyan, 255);
    p.rect(10, 12, 42, 2, C.cyanHi, 255);
    p.rect(8, 17, 46, 1, P('#5d7683'));
    // small indicators
    p.rect(40, 22, 4, 3, C.amberDim); p.rect(46, 22, 4, 3, P('#3c525e')); p.set(41, 23, C.amber, 140);
    // vent grille lower left
    for (let i = 0; i < 3; i++) { p.rect(9, 41 + i * 5, 15, 2, P('#405663')); p.hline(9, 43 + i * 5, 15, P('#bdd0d6')); }
    // lower right panel label
    p.rect(41, 42, 14, 2, P('#405663')); p.rect(41, 47, 9, 2, P('#405663')); p.rect(41, 52, 12, 2, P('#405663'));
    // hazard foot
    hazardBand(p, 4, 58, 56, 3, C.amber, P('#1a242b'), 10, 30, 0);
    for (const [x, y] of [[6, 6], [28, 6], [37, 6], [59, 6], [6, 26], [28, 26], [37, 26], [59, 26], [6, 37], [28, 37], [6, 58], [28, 58], [37, 58], [59, 58]]) rivet(p, x, y, P('#d3e2e7'), P('#4d6470'));
    p.speckle(rng, 45, '#4f6570', 0.25); p.speckle(rng, 25, '#e3f0f4', 0.3);
  }

  function texHullDark(p) {
    const rng = U.rng(303);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) p.set(x, y, U.hexToPacked(U.mixHex('#0f1921', '#070c11', y / 63)));
    for (let x = 3; x < 64; x += 10) {
      p.vline(x, 0, 64, P('#1d2e39')); p.vline(x + 1, 0, 64, P('#263c49')); p.vline(x + 5, 0, 64, P('#05090d')); p.vline(x + 6, 0, 64, P('#05090d'));
    }
    p.rect(0, 27, 64, 10, P('#071016')); p.rect(0, 27, 64, 1, P('#223642')); p.rect(0, 36, 64, 1, P('#020507'));
    for (let x = 4; x < 60; x += 5) { p.rect(x, 30, 3, 4, P('#1a2a34')); p.vline(x, 30, 4, P('#2c4351')); }
    p.rect(28, 12, 3, 3, C.cyanDim, 120); p.set(29, 13, C.cyan, 180);
    p.rect(18, 46, 28, 2, P('#0a1218')); p.rect(18, 50, 18, 1, P('#223642'));
    for (let y = 4; y < 64; y += 16) { rivet(p, 7, y, P('#3d5665')); rivet(p, 57, y, P('#3d5665')); }
    p.grain(rng, 4); p.speckle(rng, 50, '#000000', 0.3);
  }

  function texHazardWall(p) {
    const rng = U.rng(404);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) p.set(x, y, U.hexToPacked(U.mixHex('#d59b27', '#b37b1d', y / 63)));
    // steel cap + base
    bevel(p, 0, 0, 64, 8, P('#2c3f4b'), P('#54717f'), P('#0a1217'));
    bevel(p, 0, 56, 64, 8, P('#263842'), P('#4a6674'), P('#080e13'));
    // diagonal stripes
    hazardBand(p, 0, 35, 64, 19, P('#14191e'), P('#d59b27'), 16);
    p.hline(0, 35, 64, P('#e7b84c')); p.hline(0, 54, 64, P('#8f6115'));
    // vertical pipes
    for (const px of [8, 25]) {
      p.rect(px, 6, 7, 50, P('#4a5b66')); p.vline(px + 1, 6, 50, P('#9ab1bc')); p.vline(px + 3, 6, 50, P('#7e97a3')); p.vline(px + 5, 6, 50, P('#24323b')); p.vline(px + 6, 6, 50, P('#141d24'));
      for (const cy of [14, 40]) { p.rect(px - 1, cy, 9, 4, P('#1d2a33')); p.hline(px - 1, cy, 9, P('#6b8795')); }
    }
    // warning sign plate
    bevel(p, 37, 10, 22, 20, P('#172128'), P('#405b69'), P('#070c10'));
    // yellow warning triangle with dark bolt
    for (let i = 0; i < 9; i++) {
      const yy = 21 - i;
      p.hline(48 - Math.min(i, 7), yy, Math.min(i, 7) * 2 + 1, C.amber, 40);
    }
    p.rect(47, 15, 3, 4, P('#1a1c1d')); p.set(48, 20, P('#1a1c1d')); p.set(49, 19, P('#1a1c1d')); p.set(47, 14, P('#ffe08a'), 200);
    // stencilled marks
    p.rect(38, 25, 9, 1, P('#7f97a3')); p.rect(38, 27, 5, 1, P('#7f97a3'));
    for (const [x, y] of [[3, 3], [28, 3], [60, 3], [3, 59], [28, 59], [60, 59], [31, 3], [31, 59]]) rivet(p, x, y);
    p.grain(rng, 6); p.speckle(rng, 50, '#3a2a10', 0.3);
    // scratches
    p.line(6, 22, 12, 18, P('#8b5c18'), 1, 0); p.line(35, 48, 43, 44, P('#8b5c18'), 1, 0);
  }

  function texEmblem(p) {
    texHull(p);
    // Clear a painted panel area (opaque, non-emissive)
    bevel(p, 7, 5, 50, 36, P('#152530'), P('#36505f'), P('#081116'));
    // Stylised Europa & orbit ring in PDC amber/cyan
    const ringCol = P('#d8963a'), ringLo = P('#8b5c18'), cy = C.cyan;
    p.ring(32, 23, 25, 9, 2, ringCol);
    p.ring(32, 23, 25, 9, 1, P('#f4c56b'));
    // planet disc
    for (let y = 10; y <= 36; y++) for (let x = 17; x <= 47; x++) {
      const dx = (x - 32) / 15, dy = (y - 23) / 13;
      const d2 = dx * dx + dy * dy;
      if (d2 > 1) continue;
      // leave the ring visible outside the disc, mask the back half of the ring inside
      const l = (-dx * 0.45 - dy * 0.7 + 1) / 2;
      const c = l > 0.72 ? '#f3c66c' : l > 0.45 ? '#d8963a' : l > 0.22 ? '#a96c22' : '#6d4415';
      p.set(x, y, P(c));
      // ice fissures
      if (Math.abs(Math.sin(x * 0.55 + y * 0.22)) < 0.12 && d2 < 0.8) p.set(x, y, P('#7b4f19'));
    }
    // orbit line crossing in front of the planet
    p.line(7, 24, 32, 31, ringCol, 1); p.line(32, 31, 57, 22, ringCol, 1);
    // tiny stars
    for (const [x, y] of [[12, 11], [50, 9], [53, 31], [10, 31], [45, 34], [18, 9]]) p.set(x, y, C.cyan, 160);
    // PDC chevrons at the foot of the panel
    for (let i = 0; i < 3; i++) {
      p.hline(22 + i * 4, 47 + i, 20 - i * 8, C.amberDim);
    }
    p.rect(27, 52, 10, 2, P('#7f97a3'));
    p.grain(U.rng(505), 3);
  }

  function texLab(p) {
    const rng = U.rng(606);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) p.set(x, y, U.hexToPacked(U.mixHex('#cad8d7', '#a4b8ba', y / 63)));
    p.rect(0, 0, 2, 64, P('#698389')); p.rect(31, 0, 2, 64, P('#698389')); p.rect(0, 31, 64, 2, P('#698389'));
    bevel(p, 4, 4, 26, 25, P('#b9cbcb'), P('#e1ebea'), P('#829a9e'));
    bevel(p, 35, 4, 26, 25, P('#b9cbcb'), P('#e1ebea'), P('#829a9e'));
    bevel(p, 4, 35, 26, 26, P('#b5c7c8'), P('#dde8e7'), P('#7e979b'));
    bevel(p, 35, 35, 26, 26, P('#b5c7c8'), P('#dde8e7'), P('#7e979b'));
    // glass specimen window
    p.rect(8, 8, 18, 15, P('#d9f3f0')); p.frame(8, 8, 18, 15, P('#3f7078'));
    p.line(10, 20, 20, 10, P('#ffffff'), 1, 120); p.line(14, 21, 23, 12, P('#ffffff'), 1, 80);
    p.rect(12, 15, 4, 6, P('#2b8a8a')); p.rect(13, 12, 2, 3, P('#5bc9c0')); p.set(14, 16, C.cyanHi, 140);
    // status lights
    p.rect(40, 9, 4, 3, C.green, 160); p.rect(46, 9, 4, 3, C.amber, 130); p.rect(52, 9, 4, 3, P('#5f7c82'));
    p.rect(39, 16, 16, 2, P('#5f7c82')); p.rect(39, 20, 10, 2, P('#5f7c82')); p.rect(39, 24, 13, 2, P('#5f7c82'));
    // lower left vent + teal band
    p.rect(8, 40, 14, 10, P('#56737a')); for (let i = 0; i < 4; i++) p.rect(10, 42 + i * 2, 10, 1, P('#9db4b7'));
    // teal stripe
    p.rect(4, 56, 56, 4, P('#2b8a8a')); p.rect(4, 57, 56, 1, C.cyan, 170);
    p.rect(38, 40, 17, 3, P('#56737a')); p.rect(38, 46, 9, 2, P('#56737a'));
    for (const [x, y] of [[6, 6], [28, 6], [37, 6], [59, 6], [6, 27], [28, 27], [37, 27], [59, 27], [6, 37], [28, 37], [6, 59], [28, 59], [37, 59], [59, 59]]) rivet(p, x, y, P('#e8f2f1'), P('#5d7a80'));
    p.grain(rng, 4); p.speckle(rng, 30, '#ffffff', 0.25);
  }

  function texCryo(p) {
    const rng = U.rng(707);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) p.set(x, y, U.hexToPacked(U.mixHex('#0d293b', '#091a28', y / 63)));
    p.rect(0, 0, 64, 5, P('#23475c')); p.hline(0, 5, 64, P('#5d9ab8')); p.rect(0, 58, 64, 6, P('#18364a')); p.hline(0, 58, 64, P('#4b829f'));
    // stasis tubes
    const tubes = [[4, 17], [23, 40], [46, 59]];
    for (const [x0, x1] of tubes) {
      const cx = (x0 + x1) / 2, w = x1 - x0 + 1;
      p.rect(x0 - 1, 6, w + 2, 52, P('#315d76')); // frame
      for (let y = 8; y < 57; y++) for (let x = x0; x <= x1; x++) {
        const nx = (x - cx) / (w / 2);
        const l = 0.5 - nx * 0.35 - (y - 32) / 140; // glass reflection gradient
        p.set(x, y, U.hexToPacked(U.mixHex('#0b3449', '#5fc6e4', U.clamp(l, 0, 1))));
      }
      // frosted core light bar
      const bx = Math.round(cx - 1);
      p.rect(bx, 11, 2, 38, P('#aeeeff'), 220); p.rect(bx, 16, 2, 26, P('#e9fcff'), 255);
      // frost caps
      p.rect(x0, 8, w, 5, P('#9bd8ec'), 60); p.rect(x0, 50, w, 6, P('#7fc3dc'), 50);
      // tube caps
      p.rect(x0 - 2, 5, w + 4, 3, P('#557b90')); p.hline(x0 - 2, 5, w + 4, P('#a3c8d9'));
      p.rect(x0 - 2, 56, w + 4, 4, P('#345a70')); p.hline(x0 - 2, 56, w + 4, P('#7fa9be'));
      // bubbles
      for (let i = 0; i < 6; i++) {
        const bx2 = x0 + 2 + ((rng() * (w - 4)) | 0), by2 = 12 + ((rng() * 38) | 0);
        p.set(bx2, by2, P('#d9f9ff'), 110); p.set(bx2 + 1, by2 + 1, P('#7ed0ea'));
      }
    }
    // seam glow
    p.vline(21, 6, 52, P('#0a1f2d')); p.vline(42, 6, 52, P('#0a1f2d'));
    // frost speckles
    for (let i = 0; i < 90; i++) p.blend((rng() * 64) | 0, 6 + ((rng() * 52) | 0), C.ice, 0.25 * rng());
    p.speckle(rng, 30, '#ffffff', 0.35);
  }

  function texReactor(p) {
    const rng = U.rng(808);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) p.set(x, y, U.hexToPacked(U.mixHex('#251b18', '#110c0b', y / 63)));
    // frame
    bevel(p, 0, 0, 64, 5, P('#3a2c27'), P('#75584b'), P('#120c0a'));
    bevel(p, 0, 59, 64, 5, P('#30241f'), P('#655046'), P('#0d0908'));
    p.rect(0, 0, 4, 64, P('#2c211d')); p.rect(60, 0, 4, 64, P('#241b18')); p.vline(4, 0, 64, P('#6c5145')); p.vline(59, 0, 64, P('#0d0908'));
    // pipes
    for (const [py, hot] of [[11, 0], [48, 1]]) {
      p.rect(5, py, 54, 5, P('#473a34')); p.hline(5, py, 54, P('#8a7062')); p.hline(5, py + 4, 54, P('#1a1311'));
      p.rect(5, py + 2, 54, 1, hot ? P('#b2561f') : P('#5f4d44'), hot ? 80 : 0);
      for (const cx of [12, 31, 50]) { p.rect(cx, py - 1, 3, 7, P('#221a17')); p.vline(cx, py - 1, 7, P('#827066')); }
    }
    // central glowing grille
    bevel(p, 7, 20, 50, 25, P('#15100f'), P('#59453b'), P('#050303'));
    for (let x = 10; x < 55; x += 5) {
      p.rect(x, 23, 2, 19, P('#0a0707'));
      p.rect(x + 2, 24, 2, 17, P('#ff8a2a'), 240);
      p.rect(x + 2, 29, 2, 7, P('#ffe0a0'), 255);
    }
    // vent arcs / bolts
    for (const [x, y] of [[6, 7], [57, 7], [6, 57], [57, 57], [2, 2], [61, 2]]) rivet(p, x, y, P('#9b8273'), P('#241a16'));
    p.grain(rng, 6); p.speckle(rng, 55, '#050303', 0.4); p.speckle(rng, 25, '#c26a32', 0.3);
    p.addGlow(32, 32, 30, 18, HX.orange, 0.12, 0);
  }

  function texTech(p) {
    const rng = U.rng(909);
    p.rect(0, 0, 64, 64, P('#070d12'));
    const cols = [[3, 13], [17, 27], [31, 41], [45, 55], [59, 61]];
    for (let ci = 0; ci < 4; ci++) {
      const [x0, x1] = cols[ci];
      p.rect(x0, 3, x1 - x0 + 1, 58, P('#0c161d'));
      p.vline(x0, 3, 58, P('#314855')); p.vline(x1, 3, 58, P('#04080b'));
      for (let row = 0; row < 9; row++) {
        const y = 5 + row * 6;
        if (rng() < 0.12) continue;
        p.rect(x0 + 1, y, x1 - x0 - 1, 4, P('#182b36'));
        p.hline(x0 + 1, y, x1 - x0 - 1, P('#3b5b6b'));
        p.rect(x0 + 2, y + 2, (x1 - x0) - 7, 1, P('#0a1319'));
        // LEDs
        const leds = ['#4fe3d4', '#65e07a', '#ffb347', '#ff5bbd', '#ff4d3d'];
        const n = 1 + ((rng() * 2) | 0);
        for (let k = 0; k < n; k++) {
          const lc = leds[(rng() * leds.length) | 0];
          if (rng() < 0.75) p.set(x1 - 2 - k * 2, y + 1, P(lc), 230);
        }
      }
    }
    // cable snake at bottom
    p.polyline([[0, 62], [10, 59], [22, 63], [35, 59], [48, 62], [63, 58]], P('#1d2f3a'), 2);
    p.polyline([[0, 61], [10, 58], [22, 62], [35, 58], [48, 61], [63, 57]], P('#3e5a69'), 1);
    p.grain(rng, 3);
  }

  function texHive(p) {
    const rng = U.rng(1010);
    const veins = [
      [[-2, 12], [10, 16], [20, 9], [33, 17], [45, 10], [58, 20], [66, 16]],
      [[-2, 46], [12, 40], [25, 49], [38, 43], [48, 53], [66, 44]],
      [[14, -2], [19, 12], [12, 27], [22, 40], [18, 66]],
      [[48, -2], [43, 14], [51, 30], [44, 46], [50, 66]]
    ];
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
      const w1 = Math.sin(x * 0.18 + Math.sin(y * 0.11 + 1.2) * 2.2);
      const w2 = Math.sin(y * 0.23 + Math.sin(x * 0.14 + 0.5) * 1.8);
      const w3 = Math.sin((x + y) * 0.09);
      const v = (w1 + w2 + w3) / 3; // -1..1
      const c = v > 0.45 ? '#4b2462' : v > 0.12 ? '#361a4b' : v > -0.25 ? '#271139' : '#170b24';
      p.set(x, y, P(c));
      // wet highlight on ridges
      if (v > 0.62) p.blend(x, y, C.violet, 0.22);
    }
    // draw shadowy thick veins then glowing cores
    for (const pts of veins) {
      p.polyline(pts, P('#10061a'), 5);
      p.polyline(pts, P('#7a2d92'), 3);
      p.polyline(pts, P('#ff5bbd'), 1, 255);
    }
    // pustules with glow
    for (const [cx, cy, rx, ry] of [[35, 31, 7, 6], [8, 31, 4, 5], [56, 34, 5, 4]]) {
      p.ellipseShaded(cx, cy, rx, ry, ['#8d3da6', '#5c2378', '#2c103d', '#dc8bf2']);
      p.ellipse(cx - 1, cy - 1, rx * 0.42, ry * 0.38, P('#ff8fdc'), 200);
      p.set(cx - 2, cy - 2, P('#fff0ff'), 255);
      p.addGlow(cx, cy, rx * 2.4, ry * 2.4, HX.pink, 0.15, 0);
    }
    // pores / spots
    for (let i = 0; i < 26; i++) {
      const x = 2 + ((rng() * 60) | 0), y = 2 + ((rng() * 60) | 0);
      p.set(x, y, P('#a55cc4'), 60);
    }
    p.grain(rng, 3);
  }

  /* ================================================================== */
  /*  DOOR TEXTURES                                                      */
  /* ================================================================== */
  function makeDoorTex(accentHex, locked) {
    return function (p) {
      const acc = P(accentHex);
      // outer frame / jambs
      for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) p.set(x, y, U.hexToPacked(U.mixHex('#2c3e49', '#18252e', y / 63)));
      p.rect(0, 0, 4, 64, P('#3b515e')); p.vline(0, 0, 64, P('#6d8b99')); p.vline(3, 0, 64, P('#0b1319'));
      p.rect(60, 0, 4, 64, P('#334752')); p.vline(60, 0, 64, P('#5d7a87')); p.vline(63, 0, 64, P('#0b1319'));
      // header
      p.rect(4, 0, 56, 8, P('#1a2832')); p.hline(4, 7, 56, P('#4f6b79')); p.hline(4, 0, 56, P('#090f14'));
      hazardBand(p, 4, 0, 56, 2, P('#d59b27'), P('#12171c'), 8, 20, 0);
      // lock indicator bar
      p.rect(21, 2, 22, 5, P('#0a1218')); p.rect(23, 3, 18, 3, acc, locked ? 255 : 170);
      p.rect(29, 3, 6, 3, P('#ffffff'), 220);
      // leaves
      for (const [lx, lw, flip] of [[5, 26, 1], [33, 26, -1]]) {
        bevel(p, lx, 9, lw, 51, P('#3e5664'), P('#6a8998'), P('#17232c'));
        // upper inset panel
        bevel(p, lx + 3, 12, lw - 6, 17, P('#2b404d'), P('#54717f'), P('#14202a'));
        // chevrons pointing to the centre seam
        for (let c = 0; c < 2; c++) {
          const bx = flip === 1 ? lx + 14 - c * 5 : lx + lw - 14 + c * 5;
          for (let k = 0; k < 6; k++) {
            const xx = bx + flip * k;
            p.vline(xx, 15 + k, 11 - k * 2, acc, 190);
            p.set(xx + flip, 15 + k, acc, 140);
          }
        }
        // lower inset panel + vent
        bevel(p, lx + 3, 32, lw - 6, 15, P('#2b404d'), P('#4f6b79'), P('#14202a'));
        for (let i = 0; i < 3; i++) p.rect(lx + 7, 35 + i * 4, lw - 14, 2, P('#0e1820'));
        // foot hazard stripes
        hazardBand(p, lx + 3, 50, lw - 6, 5, P('#c28a24'), P('#12171c'), 10, 20, 0);
        // centre seam edge highlight
        const seam = flip === 1 ? lx + lw - 1 : lx;
        p.vline(seam, 9, 51, P('#0a1116'));
      }
      // centre seam
      p.vline(31, 8, 53, P('#060b0f')); p.vline(32, 9, 52, P('#05090c'));
      // threshold
      p.rect(0, 61, 64, 3, P('#394e5b')); p.hline(0, 61, 64, P('#7895a3')); p.hline(0, 63, 64, P('#090f13'));
      // lock glow
      p.addGlow(32, 4, 14, 9, accentHex, locked ? 0.5 : 0.3, 0);
      // rivets + grime
      for (const [x, y] of [[2, 12], [2, 51], [61, 12], [61, 51], [7, 11], [56, 11]]) rivet(p, x, y);
      p.grain(U.rng(locked ? 1200 : 1100), 3);
    };
  }

  /* ================================================================== */
  /*  FLOOR + CEILING TEXTURES                                           */
  /* ================================================================== */
  function fillGrad(p, top, bottom) {
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) p.set(x, y, U.hexToPacked(U.mixHex(top, bottom, y / (p.h - 1))));
  }
  function tileFloor(p, baseTop, baseBot, seam, hi, lo, lw, lh) {
    const rng = U.rng(lw * 31 + lh * 7 + 3);
    for (let ty = 0; ty < 64; ty += lh) for (let tx = 0; tx < 64; tx += lw) {
      for (let y = 0; y < lh; y++) for (let x = 0; x < lw; x++) {
        const gx = tx + x, gy = ty + y;
        if (x < 2 || y < 2) { p.set(gx, gy, seam); continue; }
        const t = gy / 63;
        p.set(gx, gy, U.hexToPacked(U.mixHex(baseTop, baseBot, t)));
        if (x === 2 || y === 2) p.set(gx, gy, hi);
        if (x === lw - 1 || y === lh - 1) p.set(gx, gy, lo);
      }
    }
    return rng;
  }

  function texFloorMetal(p) {
    const rng = tileFloor(p, '#22313c', '#17222b', P('#0a1218'), P('#3c5666'), P('#0e171e'), 32, 32);
    // diamond-plate dashes
    for (let ty = 0; ty < 64; ty += 32) for (let tx = 0; tx < 64; tx += 32) {
      for (let gy = 6; gy < 28; gy += 7) for (let gx = 6; gx < 28; gx += 7) {
        const ox = tx + gx + (((gy / 7) | 0) % 2) * 3;
        p.set(ox, ty + gy, P('#3a5262')); p.set(ox + 1, ty + gy - 1, P('#344b5a')); p.set(ox + 2, ty + gy - 2, P('#2c414f'));
      }
      // bolts
      for (const [bx, by] of [[4, 4], [27, 4], [4, 27], [27, 27]]) rivet(p, tx + bx, ty + by, P('#688796'), P('#0c151c'));
    }
    // amber guide tick
    p.rect(6, 17, 20, 1, P('#8c6528')); p.set(25, 17, C.amber, 90);
    p.grain(rng, 5);
  }

  function texFloorGrate(p) {
    const rng = U.rng(1313);
    p.rect(0, 0, 64, 64, P('#05090d'));
    for (let i = 0; i < 64; i++) {
      const c = i % 8;
      if (c < 2) {
        for (let j = 0; j < 64; j++) {
          p.set(i, j, c === 0 ? P('#31454f') : P('#1d2c35'));
          p.set(j, i, c === 0 ? P('#2a3c46') : P('#18252d'));
        }
      }
    }
    // glints in the darkness
    for (let i = 0; i < 14; i++) {
      const gx = ((rng() * 8) | 0) * 8 + 3 + ((rng() * 3) | 0), gy = ((rng() * 8) | 0) * 8 + 3 + ((rng() * 3) | 0);
      if (gx < 64 && gy < 64) p.set(gx, gy, P('#22404f'));
    }
    // heavy seams
    for (const s of [0, 32]) { p.rect(s, 0, 2, 64, P('#3f5561')); p.rect(0, s, 64, 2, P('#3f5561')); p.hline(s + 2, 0, 1, P('#080d11')); }
    p.grain(rng, 3);
  }

  function texFloorLab(p) {
    const rng = tileFloor(p, '#9aaeae', '#859a9c', P('#4f696e'), P('#c5d6d5'), P('#647f83'), 32, 32);
    for (let ty = 0; ty < 64; ty += 32) for (let tx = 0; tx < 64; tx += 32) {
      p.rect(tx + 13, ty + 13, 6, 6, P('#2b8585'), 70); p.rect(tx + 14, ty + 14, 4, 4, C.cyan, 120); p.set(tx + 15, ty + 15, P('#e3fffc'), 160);
      p.line(tx + 5, ty + 26, tx + 14, ty + 5, P('#bdd0d0'), 1);
    }
    p.grain(rng, 4); p.speckle(rng, 25, '#ffffff', 0.22);
  }

  function texFloorCryo(p) {
    const rng = tileFloor(p, '#35627b', '#244a61', P('#7cc4df'), P('#8fd4ea'), P('#163549'), 32, 32);
    // seams glow cool (the seam line was overwritten, so add glow line)
    for (const s of [0, 32]) { p.hline(0, s, 64, P('#8fe0f4'), 55); p.vline(s, 0, 64, P('#8fe0f4'), 55); }
    // frost + ice cracks
    for (let ty = 0; ty < 64; ty += 32) for (let tx = 0; tx < 64; tx += 32) {
      for (let i = 0; i < 3; i++) {
        let x = tx + 5 + ((rng() * 22) | 0), y = ty + 5 + ((rng() * 22) | 0);
        for (let k = 0; k < 6; k++) { p.set(x, y, P('#b9ecfa'), 100); x += rng() < 0.5 ? 1 : -1; y += rng() < 0.6 ? 1 : 0; }
      }
    }
    p.speckle(rng, 55, '#d9f7ff', 0.4); p.speckle(rng, 30, '#122f43', 0.35);
    p.grain(rng, 4);
  }

  function texFloorReactor(p) {
    const rng = tileFloor(p, '#222024', '#161517', P('#08080a'), P('#423b38'), P('#0c0b0c'), 32, 32);
    for (let ty = 0; ty < 64; ty += 32) for (let tx = 0; tx < 64; tx += 32) {
      // diamond tread
      for (let gy = 6; gy < 28; gy += 7) for (let gx = 6; gx < 28; gx += 7) {
        const ox = tx + gx + (((gy / 7) | 0) % 2) * 3;
        p.line(ox, ty + gy, ox + 2, ty + gy - 2, P('#403b3d'), 1);
      }
      // glowing cross inset
      p.rect(tx + 12, ty + 14, 8, 2, P('#ff8a2a'), 220); p.rect(tx + 15, ty + 11, 2, 8, P('#ff8a2a'), 220);
      p.rect(tx + 15, ty + 14, 2, 2, P('#ffe3a8'), 255);
      p.rect(tx + 10, ty + 25, 12, 1, P('#0b0a0b'));
    }
    p.grain(rng, 5); p.speckle(rng, 35, '#000000', 0.35);
  }

  function texFloorHive(p) {
    const rng = U.rng(1616);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
      const a = Math.sin(x * 0.2 + Math.sin(y * 0.17) * 1.8);
      const b = Math.sin(y * 0.26 + Math.sin(x * 0.13 + 1) * 2.0);
      const v = (a + b) / 2;
      const c = v > 0.5 ? '#3f1e52' : v > 0.15 ? '#2d153f' : v > -0.2 ? '#1e0e2c' : '#120819';
      p.set(x, y, P(c));
      const ridge = Math.abs(Math.sin((x + y * 0.5) * 0.16 + Math.sin(y * 0.12) * 1.5));
      if (ridge < 0.08) p.set(x, y, P('#b64b9d'), 160);
      else if (ridge < 0.17) p.set(x, y, P('#54235f'));
    }
    // wet glints and spores
    for (let i = 0; i < 22; i++) p.blend((rng() * 64) | 0, (rng() * 64) | 0, C.violet, 0.3);
    for (let i = 0; i < 8; i++) { const x = (rng() * 64) | 0, y = (rng() * 64) | 0; p.set(x, y, P('#ff8fe0'), 180); p.set(x + 1, y, P('#b84fa8'), 80); }
    p.grain(rng, 4);
  }

  function texFloorHazard(p) {
    const rng = U.rng(1717);
    hazardBand(p, 0, 0, 64, 64, P('#d69a24'), P('#14191e'), 22);
    // steel frame
    p.frame(0, 0, 64, 64, P('#415563')); p.frame(1, 1, 62, 60, P('#1c2932'));
    p.frame(0, 0, 64, 64, P('#7d99a7'));
    // corner plates
    for (const [x, y] of [[0, 0], [57, 0], [0, 57], [57, 57]]) bevel(p, x, y, 7, 7, P('#2d3f4a'), P('#688591'), P('#0c141a'));
    // scuffs and dirt
    for (let i = 0; i < 16; i++) p.line((rng() * 64) | 0, (rng() * 64) | 0, (rng() * 64) | 0, (rng() * 64) | 0, P('#2a2113'), 1, 0);
    p.speckle(rng, 80, '#0e1216', 0.35); p.speckle(rng, 40, '#f0c45c', 0.22);
    p.grain(rng, 5);
  }

  function texFloorAcid(p) {
    const rng = U.rng(1818);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
      const w1 = Math.sin(x * 0.2 + Math.sin(y * 0.17 + 1) * 2.0);
      const w2 = Math.sin(y * 0.23 + Math.sin(x * 0.11) * 2.1);
      const v = (w1 + w2 + 2) / 4; // 0..1
      const c = U.mixHex('#0a3b30', '#3fe083', U.clamp(v * 1.15, 0, 1));
      const em = v > 0.55 ? 200 : 120;
      p.set(x, y, U.hexToPacked(c), em);
      if (v > 0.86) p.set(x, y, P('#d2ffe0'), 255);
    }
    // bubbles
    for (let i = 0; i < 9; i++) {
      const cx = 5 + ((rng() * 54) | 0), cy = 5 + ((rng() * 54) | 0), r = 2 + ((rng() * 3) | 0);
      p.ring(cx, cy, r, r, 1, P('#b7ffd0'), 230);
      p.set(cx - 1, cy - 1, P('#f4fff7'), 255);
      p.ellipse(cx + 1, cy + 1, r * 0.45, r * 0.45, P('#0f4a3b'), 100);
    }
    p.speckle(rng, 25, '#f4ffe9', 0.5, 255);
  }

  function texFloorExit(p) {
    const rng = U.rng(1919);
    fillGrad(p, '#123238', '#0c2227');
    // glowing outer border
    p.frame(0, 0, 64, 64, P('#7dffd0'), 255); p.frame(1, 1, 62, 62, P('#2fae87'), 220); p.frame(2, 2, 60, 60, P('#0f3a34'));
    p.rect(0, 0, 64, 2, P('#d9fff0'), 255); p.rect(0, 62, 64, 2, P('#d9fff0'), 255);
    // dark hazard corners
    for (const [x, y] of [[3, 3], [54, 3], [3, 54], [54, 54]]) hazardBand(p, x, y, 7, 7, P('#1c2e33'), P('#3bbf95'), 8, 0, 200);
    // inward chevrons
    for (const [dir, cx] of [[1, 13], [-1, 50]]) {
      for (let k = 0; k < 9; k++) {
        const xx = cx + dir * k;
        for (let yy = 20 + k; yy <= 43 - k; yy++) {
          p.set(xx, yy, k < 2 ? P('#d9fff0') : k < 5 ? P('#6bffc4') : P('#2db28a'), k < 6 ? 240 : 170);
          p.set(xx + dir, yy, P('#1b6f5c'), 80);
        }
      }
    }
    // central diamond
    p.ellipse(32, 32, 13, 13, P('#0a1e21'));
    p.ring(32, 32, 13, 13, 2, P('#6bffc4'), 240);
    for (let k = 0; k < 8; k++) p.hline(32 - k, 32 - 8 + k, k * 2 + 1, k < 5 ? P('#d9fff0') : P('#7dffd0'), 255);
    for (let k = 0; k < 8; k++) p.hline(32 - k, 32 + 8 - k, k * 2 + 1, P('#2db28a'), 170);
    p.addGlow(32, 32, 26, 26, HX.green, 0.22, 0);
    p.grain(rng, 3);
  }

  function texCeilMetal(p) {
    const rng = tileFloor(p, '#0f1921', '#0a1118', P('#05090d'), P('#243641'), P('#030608'), 32, 32);
    // light fixture centered on tile
    bevel(p, 18, 26, 28, 12, P('#1d2c36'), P('#46606e'), P('#05090d'));
    p.rect(21, 29, 22, 6, P('#c5eaff'), 255); p.rect(23, 30, 18, 4, P('#ffffff'), 255);
    p.addGlow(32, 32, 20, 12, HX.ice, 0.35, 0);
    for (const [x, y] of [[5, 5], [26, 5], [5, 26], [26, 26]]) rivet(p, x, y, P('#405969'), P('#060b0f'));
    p.grain(rng, 3);
  }

  function texCeilLab(p) {
    const rng = tileFloor(p, '#a9bcbd', '#8fa5a8', P('#5c777c'), P('#d5e4e3'), P('#6d888d'), 32, 32);
    bevel(p, 8, 8, 48, 48, P('#b6caca'), P('#e3efee'), P('#7f989c'));
    bevel(p, 14, 14, 36, 36, P('#506b72'), P('#849ea3'), P('#263b42'));
    p.rect(17, 17, 30, 30, P('#dff7ff'), 235); p.rect(21, 21, 22, 22, P('#ffffff'), 255);
    p.addGlow(32, 32, 30, 30, HX.ice, 0.25, 0);
    p.grain(rng, 3);
  }

  function texCeilCryo(p) {
    const rng = tileFloor(p, '#10283a', '#0a1b29', P('#07131e'), P('#28506a'), P('#050d15'), 32, 32);
    // frost fan
    p.ring(32, 32, 16, 16, 3, P('#3d6f8a'));
    for (let a = 0; a < 8; a++) {
      const ang = (a / 8) * Math.PI * 2;
      p.line(32 + Math.cos(ang) * 5, 32 + Math.sin(ang) * 5, 32 + Math.cos(ang) * 15, 32 + Math.sin(ang) * 15, P('#4f89a8'), 2);
    }
    p.ellipse(32, 32, 5, 5, P('#67c5e5'), 140); p.ellipse(32, 32, 2, 2, P('#d4f7ff'), 230);
    p.addGlow(32, 32, 22, 22, HX.ice, 0.18, 0);
    p.speckle(rng, 45, '#b7ebff', 0.3); p.grain(rng, 3);
  }

  function texCeilReactor(p) {
    const rng = tileFloor(p, '#171211', '#0d0a0a', P('#050303'), P('#3d302b'), P('#030202'), 32, 32);
    p.rect(0, 4, 64, 4, P('#3a2f2b')); p.hline(0, 4, 64, P('#755e53')); p.hline(0, 8, 64, P('#0a0707'));
    for (const [x0, x1] of [[6, 22], [30, 46]]) {
      p.rect(x0, 27, x1 - x0 + 1, 10, P('#0a0707')); p.rect(x0 + 2, 29, x1 - x0 - 3, 6, P('#ff8a2a'), 230); p.rect(x0 + 4, 31, x1 - x0 - 7, 2, P('#ffe4ae'), 255);
    }
    p.rect(24, 26, 4, 12, P('#2b211d'));
    p.addGlow(32, 32, 30, 20, HX.orange, 0.16, 0);
    p.grain(rng, 4); p.speckle(rng, 30, '#000000', 0.4);
  }

  function texCeilHive(p) {
    const rng = U.rng(2424);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
      const w1 = Math.sin(x * 0.15 + Math.cos(y * 0.12) * 2);
      const w2 = Math.sin(y * 0.19 + Math.sin(x * 0.1 + 1) * 2);
      const v = (w1 + w2) / 2;
      const c = v > 0.45 ? '#3d1c4f' : v > 0.1 ? '#291337' : v > -0.25 ? '#1b0c27' : '#100719';
      p.set(x, y, P(c));
    }
    // radial tendrils
    for (let a = 0; a < 7; a++) {
      const ang = (a / 7) * Math.PI * 2 + 0.3;
      const pts = [];
      for (let r = 3; r <= 30; r += 5) pts.push([32 + Math.cos(ang + Math.sin(r * 0.3) * 0.25) * r, 32 + Math.sin(ang + Math.sin(r * 0.3) * 0.25) * r]);
      p.polyline(pts, P('#5d2680'), 2); p.polyline(pts, P('#b65bd1'), 1, 150);
    }
    // glowing pod
    p.ellipseShaded(32, 32, 12, 10, ['#a644b8', '#6d2a86', '#351545', '#e89bf5']);
    p.ellipse(32, 31, 6, 5, P('#ff7ad6'), 220); p.ellipse(31, 30, 3, 2, P('#ffe4fb'), 255);
    p.addGlow(32, 32, 28, 26, HX.pink, 0.2, 0);
    p.speckle(rng, 18, '#ff9be0', 0.4, 200); p.grain(rng, 3);
  }

  /* ================================================================== */
  /*  Register all textures                                              */
  /* ================================================================== */
  function regTex(key, fn) { const p = new Pix(64, 64); fn(p); addTexture(key, p); }
  regTex('hull', texHull);
  regTex('hull_light', texHullLight);
  regTex('hull_dark', texHullDark);
  regTex('hazard_wall', texHazardWall);
  regTex('emblem', texEmblem);
  regTex('lab', texLab);
  regTex('cryo', texCryo);
  regTex('reactor', texReactor);
  regTex('tech', texTech);
  regTex('hive', texHive);
  regTex('door', makeDoorTex('#4fe3d4', false));
  regTex('door_red', makeDoorTex('#ff4d3d', true));
  regTex('door_blue', makeDoorTex('#4d9bff', true));
  regTex('door_gold', makeDoorTex('#ffd04d', true));
  regTex('floor_metal', texFloorMetal);
  regTex('floor_grate', texFloorGrate);
  regTex('floor_lab', texFloorLab);
  regTex('floor_cryo', texFloorCryo);
  regTex('floor_reactor', texFloorReactor);
  regTex('floor_hive', texFloorHive);
  regTex('floor_hazard', texFloorHazard);
  regTex('floor_acid', texFloorAcid);
  regTex('floor_exit', texFloorExit);
  regTex('ceil_metal', texCeilMetal);
  regTex('ceil_lab', texCeilLab);
  regTex('ceil_cryo', texCeilCryo);
  regTex('ceil_reactor', texCeilReactor);
  regTex('ceil_hive', texCeilHive);

  /* ================================================================== */
  /*  SPRITES — enemies, pickups, projectiles                           */
  /*  (implemented in the next section of this file)                    */
  /* ================================================================== */
  /* ================================================================== */
  /*  SPRITE FACTORIES                                                   */
  /* ================================================================== */
  const FRAME_NAMES = ['idle', 'walk1', 'walk2', 'aim', 'shoot', 'dead1', 'dead2'];

  function framesFromBuilder(fn, count) {
    const arr = [];
    for (let i = 0; i < count; i++) arr.push(fn(i));
    return arr;
  }
  function stars(p, cx, cy, r, col, e) {
    // Little muzzle-flash star.
    p.hline(cx - r, cy, r * 2 + 1, col, e);
    p.vline(cx, cy - r, r * 2 + 1, col, e);
    for (let i = 1; i <= Math.max(1, r - 2); i++) {
      p.set(cx - i, cy - i, col, e); p.set(cx + i, cy - i, col, e);
      p.set(cx - i, cy + i, col, e); p.set(cx + i, cy + i, col, e);
    }
    p.ellipse(cx, cy, Math.max(1.5, r * 0.45), Math.max(1.5, r * 0.45), C.white, 255);
  }

  /* ---------------- SKITTER (fast alien hound) ---------------- */
  function drawSkitter(p, frame) {
    const idle = frame === 0, walkA = frame === 1, walkB = frame === 2, aim = frame === 3, shoot = frame === 4;
    const dead1 = frame === 5, dead2 = frame === 6;
    const cx = 24, ground = 32;
    if (dead1 || dead2) {
      const dy = dead2 ? 2 : 0;
      p.ellipse(cx, ground - 3, 17, 3, U.rgba(0, 0, 0, 95));
      p.ellipse(27, ground - 10 + dy, 11, 6, C.steel0);
      p.ellipseShaded(24, ground - 14 + dy, 12, 6, ['#7a4b99', '#4a2864', '#251336', '#b990d4']);
      // curled legs
      for (const sx of [-1, 1]) {
        for (let k = 0; k < 3; k++) {
          p.polyline([[24 + sx * 9, ground - 15 + dy + k], [24 + sx * (15 + k * 2), ground - 17 + dy + k], [24 + sx * (16 + k * 2), ground - 11 + dy + k * 2]], C.steel0, 2);
        }
      }
      // dead eyes
      p.set(17, ground - 16 + dy, dead2 ? P('#3b5940') : P('#7fb96a'), dead2 ? 0 : 80);
      p.set(30, ground - 17 + dy, dead2 ? P('#3b5940') : P('#7fb96a'), dead2 ? 0 : 80);
      if (!dead2) { p.ellipse(25, ground - 6, 10, 3, U.rgba(60, 130, 70, 110)); }
      return;
    }
    // shadow
    p.ellipse(cx, ground - 1, 19, 3, U.rgba(0, 0, 0, 110));
    const bob = aim || shoot ? -3 : walkA ? -1 : walkB ? 0 : 0;
    const cy = 19 + bob;
    // acid glow beneath when attacking
    if (aim || shoot) p.glow(cx, ground - 4, 15, 8, HX.green, shoot ? 0.5 : 0.25);
    // legs: three per side, jointed
    const phase = walkA ? 1 : walkB ? -1 : 0;
    for (const side of [-1, 1]) {
      for (let k = 0; k < 3; k++) {
        const bp = [cx + side * (8 + k * 2), cy + 1 + k * 2];
        let footX = cx + side * (21 - k * 3), footY = ground - 2 - (k === 0 ? 3 : 0);
        let kneeX = cx + side * (16 - k * 1), kneeY = cy - 7 + k * 2;
        if (phase !== 0) {
          const p2 = phase * (k % 2 === 0 ? 1 : -1);
          footX += side * p2 * 2; footY -= p2 * 2; kneeY -= p2 * 2;
        }
        if (aim || shoot) { kneeY -= 4; kneeX += side * 2; footY -= 2; }
        p.polyline([bp, [kneeX, kneeY], [footX, footY]], C.steel0, 3);
        p.polyline([bp, [kneeX, kneeY + 1], [footX, footY]], P('#6e4690'), 1);
        p.set(footX, footY, P('#c6a1e0'));
      }
    }
    // abdomen
    p.ellipseShaded(cx, cy + 1, 12, 9, ['#9160b9', '#5a3279', '#2f1844', '#e0bdf7']);
    // carapace segments
    for (let i = -2; i <= 2; i++) {
      p.ellipse(cx + i * 4, cy - 2, 2, 5, P('#3f1f59'));
      p.set(cx + i * 4 - 1, cy - 5, P('#b184d2'));
    }
    // glowing dorsal vents
    for (const vx of [-5, 0, 5]) p.rect(cx + vx - 1, cy - 4, 2, 3, C.pink, 180);
    // head / mandibles
    p.ellipseShaded(cx, cy + 7, 8, 6, ['#7d4da6', '#452561', '#221233', '#d3a7ee']);
    const open = aim || shoot ? 2 : 0;
    p.line(cx - 4, cy + 11, cx - 6 - open, cy + 15 + open, C.bone, 2);
    p.line(cx + 4, cy + 11, cx + 6 + open, cy + 15 + open, C.bone, 2);
    p.line(cx - 1, cy + 12, cx - 2 - open, cy + 16 + open, C.boneDim, 1);
    p.line(cx + 1, cy + 12, cx + 2 + open, cy + 16 + open, C.boneDim, 1);
    // eyes (acid green)
    for (const [ex, ey, er] of [[-5, 5, 1.6], [5, 5, 1.6], [-2.5, 3, 1.1], [2.5, 3, 1.1]]) {
      p.ellipse(cx + ex, cy + ey, er + 1, er + 1, P('#0a1a0e'));
      p.ellipse(cx + ex, cy + ey, er, er, P('#a8ff6a'), 255);
      p.set(cx + ex - 1, cy + ey - 1, C.white, 255);
      p.addGlow(cx + ex, cy + ey, 5, 5, HX.green, 0.3, 0);
    }
    if (aim || shoot) {
      // bile glow in the mouth
      const r = shoot ? 4 : 2.5;
      p.glow(cx, cy + 14, 10, 8, HX.green, shoot ? 0.7 : 0.35);
      p.ellipse(cx, cy + 14, r, r * 0.8, P('#b6ff6e'), 255);
      p.ellipse(cx, cy + 14, r * 0.5, r * 0.45, C.white, 255);
    }
  }

  /* ---------------- INFECTED TROOPER ---------------- */
  function drawTrooper(p, frame) {
    const idle = frame === 0, walkA = frame === 1, walkB = frame === 2, aim = frame === 3, shoot = frame === 4;
    const dead1 = frame === 5, dead2 = frame === 6;
    const cx = 22;
    if (dead1 || dead2) {
      const dy = dead2 ? 2 : 0;
      p.ellipse(cx, 55, 19, 4, U.rgba(0, 0, 0, 100));
      p.ellipse(cx + 2, 49 + dy, 15, 5, U.rgba(110, 24, 20, 130));
      // legs
      p.line(12, 50 + dy, 5, 54 + dy, P('#1a2c34'), 5); p.line(31, 50 + dy, 39, 55 + dy, P('#1a2c34'), 5);
      // torso on its back
      p.ellipseShaded(cx, 46 + dy, 14, 8, ['#3c5d6b', '#263f4b', '#14252e', '#638694']);
      // shoulder + helmet
      p.ellipseShaded(34, 45 + dy, 6, 7, ['#3c5d6b', '#263f4b', '#14252e', '#638694']);
      p.ellipseShaded(8, 47 + dy, 7, 7, ['#426573', '#2a444f', '#15262e', '#6f92a0']);
      p.rect(6, 46 + dy, 5, 3, P('#1a1512')); if (!dead2) p.set(8, 47 + dy, P('#ff7a4a'), 70);
      // dropped rifle
      p.line(26, 55, 42, 51, P('#141b21'), 2); p.line(27, 54, 42, 50, P('#4e5e6a'), 1);
      return;
    }
    const bob = walkA || walkB ? 1 : 0;
    const top = bob; // body vertical shift
    // shadow
    p.ellipse(cx, 57, 14, 3, U.rgba(0, 0, 0, 105));
    // legs
    const pants = P('#1c3039'), pantsHi = P('#32505e'), boot = P('#0c151a'), bootHi = P('#2b3b44');
    const lx = walkA ? 12 : walkB ? 16 : 14;
    const rx = walkA ? 28 : walkB ? 24 : 26;
    // left leg
    p.rect(lx, 41 + top, 6, 13, pants); p.vline(lx, 41 + top, 13, pantsHi); p.vline(lx + 5, 41 + top, 13, P('#0e1b21'));
    p.rect(lx - 1, 52 + top, 8, 4, boot); p.hline(lx - 1, 52 + top, 8, bootHi);
    // right leg
    p.rect(rx, 41 + top, 6, 13, pants); p.vline(rx, 41 + top, 13, pantsHi); p.vline(rx + 5, 41 + top, 13, P('#0e1b21'));
    p.rect(rx - 1, 52 + top, 8, 4, boot); p.hline(rx - 1, 52 + top, 8, bootHi);
    // knee pads
    p.rect(lx + 1, 47 + top, 4, 3, P('#3d5b68')); p.rect(rx + 1, 47 + top, 4, 3, P('#3d5b68'));
    // torso
    const ty = 21 + top;
    p.rect(14, ty + 2, 16, 19, P('#223a45')); // core
    p.rect(12, ty, 20, 5, P('#2e4a57'));       // upper chest/shoulders
    p.vline(13, ty + 5, 16, P('#3c5e6c')); p.vline(14, ty + 5, 16, P('#2e4b58'));
    p.vline(29, ty + 5, 16, P('#142730')); p.vline(30, ty + 5, 16, P('#0e1e25'));
    // chest armor plate
    bevel(p, 16, ty + 5, 12, 11, P('#31505d'), P('#638897'), P('#12242c'));
    p.rect(19, ty + 8, 6, 3, P('#19313b'));
    // infected veins glowing across the plate
    p.polyline([[18, ty + 13], [22, ty + 11], [26, ty + 14]], C.red, 1, 160);
    p.set(22, ty + 11, P('#ff9a75'), 230); p.set(26, ty + 14, P('#ff7a5a'), 180);
    p.set(18, ty + 8, P('#ff5a42'), 190); p.line(18, ty + 8, 20, ty + 10, P('#d84532'), 1, 140);
    // belt with hazard flashes
    p.rect(14, ty + 17, 16, 3, P('#0f1b21'));
    p.rect(17, ty + 18, 3, 1, C.amber, 110); p.rect(24, ty + 18, 3, 1, C.amber, 110);
    p.rect(21, ty + 17, 2, 3, P('#4f6a77'));
    // shoulder pads
    p.ellipseShaded(10, ty + 3, 6, 7, ['#426675', '#294551', '#13252d', '#7ea5b5']);
    p.ellipseShaded(34, ty + 3, 6, 7, ['#385965', '#223c47', '#102128', '#6d93a2']);
    p.rect(7, ty - 1, 3, 2, C.redDim, 80);
    // neck + helmet
    p.rect(18, ty - 4, 8, 5, P('#12222a'));
    const hy = ty - 11; // center around 10-11
    p.ellipseShaded(cx, hy, 8.5, 9, ['#567b8a', '#34525f', '#1a2f39', '#8fb5c4']);
    // helmet crest
    p.rect(cx - 2, hy - 9, 4, 4, P('#40636f')); p.hline(cx - 1, hy - 9, 2, P('#86aab8'));
    // visor band
    p.rect(cx - 8, hy - 1, 16, 5, P('#060d12'));
    p.rect(cx - 6, hy, 12, 3, P('#ff6338'), 235);
    p.rect(cx - 4, hy + 1, 8, 1, P('#ffd2a0'), 255);
    p.addGlow(cx, hy + 1, 12, 8, HX.orange, 0.35, 0);
    // rebreather
    p.ellipse(cx, hy + 6, 5, 4, P('#1c313a')); p.ellipse(cx, hy + 6, 3, 2, P('#0a1419'));
    p.set(cx - 3, hy + 6, P('#5d7f8d')); p.set(cx + 3, hy + 6, P('#3a5562'));
    // veins from visor to chest
    p.line(cx - 5, hy + 4, cx - 4, hy + 8, C.red, 1, 150);
    p.line(cx + 5, hy + 4, cx + 4, hy + 7, P('#c53a2d'), 1, 130);
    // left arm (screen-left): shoulder to supporting hand
    p.polyline([[9, ty + 7], [8, ty + 14], [13, ty + 17]], P('#294551'), 5);
    p.polyline([[9, ty + 7], [8, ty + 14], [13, ty + 17]], P('#4c7080'), 1);
    p.ellipse(14, ty + 18, 3.5, 3.5, P('#13232b'));
    // right arm: holds grip
    p.polyline([[35, ty + 7], [37, ty + 14], [32, ty + 16]], P('#223c47'), 5);
    p.ellipse(31, ty + 17, 3.5, 3.5, P('#13232b'));
    if (aim || shoot) {
      // rifle raised and pointed at the camera
      p.rect(cx - 5, ty + 7, 10, 8, P('#1b252d')); p.rect(cx - 4, ty + 8, 8, 3, P('#465866'));
      p.ellipse(cx, ty + 12, 4.5, 4.5, P('#080d11')); p.ring(cx, ty + 12, 4.5, 4.5, 2, P('#445764'));
      p.ellipse(cx, ty + 12, 2.2, 2.2, P('#000000'));
      p.ellipse(cx - 8, ty + 15, 4, 3.5, P('#13232b')); p.ellipse(cx + 8, ty + 15, 4, 3.5, P('#13232b'));
      if (shoot) {
        p.glow(cx, ty + 8, 15, 13, HX.orange, 0.55);
        stars(p, cx, ty + 8, 6, P('#ffd27a'), 255);
        p.ellipse(cx, ty + 8, 3, 3, C.white, 255);
      } else {
        p.set(cx, ty + 12, P('#ff9a4d'), 180);
      }
    } else {
      // rifle held low across the body
      p.rect(14, ty + 15, 22, 4, P('#1a232b'));
      p.hline(15, ty + 15, 17, P('#5a6b78'));
      p.rect(34, ty + 16, 6, 2, P('#0c1217'));
      p.rect(24, ty + 19, 4, 6, P('#131b22')); // magazine
      p.rect(19, ty + 16, 5, 2, C.amberDim, 60);
      p.set(40, ty + 17, P('#91a5b2'));
    }
  }

  /* ---------------- SPITTER (acid-floating alien) ---------------- */
  function drawSpitter(p, frame) {
    const idle = frame === 0, flA = frame === 1, flB = frame === 2, aim = frame === 3, shoot = frame === 4;
    const dead1 = frame === 5, dead2 = frame === 6;
    const cx = 24;
    if (dead1 || dead2) {
      const dy = dead2 ? 2 : 0;
      p.ellipse(cx, 53, 17, 3, U.rgba(0, 0, 0, 90));
      p.ellipse(cx, 48 + dy, 15, 5, U.rgba(70, 170, 90, 90));
      p.ellipseShaded(cx, 43 + dy, 13, 8, ['#4f8f66', '#2e624d', '#163731', '#9ad98d']);
      for (const [tx, ty2] of [[11, 50], [36, 51], [24, 52]]) p.polyline([[cx, 45 + dy], [tx, ty2 + dy]], P('#173a33'), 3);
      p.set(cx - 5, 43 + dy, P('#58795e')); p.set(cx + 4, 44 + dy, P('#58795e'));
      p.ellipse(cx, 37 + dy, 7, 3, P('#173a33')); // mouth
      if (!dead2) p.ellipse(cx, 38 + dy, 4, 1.5, P('#9dd67c'), 90);
      return;
    }
    const bob = aim || shoot ? -2 : flA ? -2 : flB ? 1 : 0;
    // ground shadow (it floats)
    p.ellipse(cx, 53, 11 - (aim || shoot ? 1 : 0), 2.5, U.rgba(0, 0, 0, 85));
    // tentacles
    const sway = flA ? 1 : flB ? -1 : 0;
    const tent = [[-7, 42, -9 + sway, 49, -6 - sway, 52], [-3, 44, -4 - sway, 50, -2 + sway, 53], [2, 44, 2 + sway, 51, 4 - sway, 53], [7, 42, 9 - sway, 48, 7 + sway, 52]];
    for (const t of tent) {
      const pts = [[cx + t[0], 34 + bob], [cx + t[0] * 0.8, 40 + bob], [cx + t[1], t[2] + bob], [cx + t[3], t[4] + bob], [cx + t[5], t[5 + 0] ? t[5] : t[5]]];
      // keep explicit points (avoid confusion): rebuild cleanly
      const pp = [[cx + t[0], 35 + bob], [cx + (t[0] + t[1]) / 2, (36 + t[2]) / 2 + bob], [cx + t[1], t[2] + bob], [cx + t[3], t[4] + bob]];
      p.polyline(pp, P('#123029'), 3);
      p.polyline(pp.slice(1), P('#3f8060'), 1);
      p.ellipse(pp[3][0], pp[3][1], 1.6, 1.6, P('#b7ff73'), shoot ? 255 : 190);
    }
    // rear feelers
    for (const sx of [-1, 1]) {
      const pts = [[cx + sx * 8, 18 + bob], [cx + sx * 14, 11 + bob + sway], [cx + sx * 11, 6 + bob]];
      p.polyline(pts, P('#1c463e'), 2); p.polyline(pts, P('#63b07e'), 1);
      p.set(cx + sx * 11, 5 + bob, P('#d2ff8c'), 220);
    }
    // body sac
    const cy = 22 + bob;
    const swell = aim || shoot ? 1 : 0;
    p.addGlow(cx, cy + 1, 23, 23, HX.green, aim || shoot ? 0.35 : 0.18, 0);
    p.ellipseShaded(cx, cy, 13 + swell, 14 + swell, ['#68ad72', '#367756', '#183f36', '#b4ec9a']);
    // sac segments / ribs
    for (let i = -2; i <= 2; i++) {
      p.ring(cx, cy + 1, 10 - Math.abs(i) * 0.8, 5 - Math.abs(i) * 0.2, 1, P('#1d4e42'), 0);
      p.ellipse(cx + i * 4, cy + 4 - Math.abs(i), 1.4, 2.5, P('#8bc986'), 30);
    }
    p.ellipse(cx, cy - 7, 7, 4, P('#a9e39a'), 50);
    // glowing toxic cracks
    p.polyline([[cx - 8, cy - 2], [cx - 4, cy + 2], [cx - 5, cy + 7]], P('#d7ff80'), 1, 220);
    p.polyline([[cx + 7, cy], [cx + 3, cy + 4], [cx + 5, cy + 8]], P('#c9ff6e'), 1, 200);
    p.set(cx - 1, cy + 6, P('#efffc0'), 255);
    // eyes cluster
    for (const [ex, ey, er] of [[-4, -3, 2.4], [4, -3, 2.4], [0, -6, 3.2]]) {
      p.ellipse(cx + ex, cy + ey, er + 1.2, er + 1.2, P('#0a1c14'));
      p.ellipse(cx + ex, cy + ey, er, er, P('#e7ff7a'), 240);
      p.ellipse(cx + ex, cy + ey, er * 0.5, er * 0.5, P('#1b3022'));
      p.set(cx + ex - 1, cy + ey - 1, C.white, 255);
    }
    p.addGlow(cx, cy - 4, 12, 9, HX.green, 0.25, 0);
    // little arms with claws
    for (const sx of [-1, 1]) {
      const raise = aim || shoot ? -5 : 0;
      const pts = [[cx + sx * 12, cy + 2], [cx + sx * 19, cy + 4 + raise + sway * sx], [cx + sx * 17, cy + 9 + raise]];
      p.polyline(pts, P('#1c4a3e'), 3); p.polyline([pts[1], pts[2]], P('#79c68c'), 1);
      p.line(pts[2][0], pts[2][1], pts[2][0] + sx * 3, pts[2][1] + 3, C.bone, 2);
    }
    // mouth
    const my = cy + 10 + swell;
    if (aim || shoot) {
      const mr = shoot ? 6 : 4;
      p.addGlow(cx, my, 15, 13, HX.green, shoot ? 0.65 : 0.35, 0);
      p.ellipse(cx, my, mr + 1.5, mr, P('#0b2118'));
      p.ellipse(cx, my, mr, mr * 0.8, P('#9dff5c'), 255);
      p.ellipse(cx, my, mr * 0.55, mr * 0.45, P('#f2ffd0'), 255);
      if (shoot) { stars(p, cx, my + 1, 4, P('#d8ff8a'), 255); }
    } else {
      p.ellipse(cx, my, 3.5, 2, P('#0e271c'));
      p.set(cx - 1, my, P('#6baf73')); p.set(cx + 1, my, P('#6baf73'));
    }
  }

  /* ---------------- BRUTE (heavy infected) ---------------- */
  function drawBrute(p, frame) {
    const idle = frame === 0, walkA = frame === 1, walkB = frame === 2, aim = frame === 3, shoot = frame === 4;
    const dead1 = frame === 5, dead2 = frame === 6;
    const cx = 34;
    const armorCols = ['#7a4350', '#4d2834', '#28131d', '#b7737d'];
    const plateCols = ['#5d4a55', '#3a2c36', '#1c141b', '#927b87'];
    if (dead1 || dead2) {
      const dy = dead2 ? 3 : 0;
      p.ellipse(cx, 70, 29, 5, U.rgba(0, 0, 0, 110));
      p.ellipse(cx, 62 + dy, 23, 5, U.rgba(120, 24, 36, 120));
      p.ellipseShaded(cx, 54 + dy, 23, 10, ['#5a3540', '#3b222c', '#1c0f16', '#8d5d69']);
      p.ellipseShaded(13, 56 + dy, 9, 8, ['#6b3c46', '#42242e', '#201017', '#a66c77']);
      p.ellipseShaded(cx - 2, 65 + dy, 8, 6, ['#4b5961', '#2c383f', '#131a1e', '#7e969e']);
      if (!dead2) p.set(cx - 6, 65 + dy, P('#ff8a4a'), 120);
      return;
    }
    const bob = walkA || walkB ? 2 : 0;
    const lean = walkA ? 1 : walkB ? -1 : 0;
    p.ellipse(cx, 72, 26, 5, U.rgba(0, 0, 0, 110));
    // legs (thick, short)
    for (const sx of [-1, 1]) {
      const lx = cx + sx * 11 - (walkA && sx < 0 ? 1 : 0), off = sx < 0 ? 1 : 0;
      const legX = lx - 6 + lean * (sx < 0 ? 1 : -1) * 0;
      p.rect(legX, 54, 12, 13 - bob, P('#2a161f'));
      p.rect(legX + 1, 54, 4, 11 - bob, P('#4d2b38'));
      bevel(p, legX - 1, 66 - bob, 14, 6, P('#39434b'), P('#6f808b'), P('#13191e'));
      p.rect(legX + 3, 58, 6, 4, P('#6e3a47'));
      p.set(legX + 5, 68 - bob, P('#ff5b4a'), 150);
    }
    const ty = 26 + bob;
    // back hump/tank
    p.ellipse(18, ty + 8, 9, 14, P('#23141d'));
    p.ellipse(50, ty + 8, 9, 14, P('#1d1119'));
    // torso block
    p.ellipseShaded(cx, ty + 17, 22, 20, armorCols);
    // abdomen / chest plates
    p.ellipseShaded(cx, ty + 22, 15, 12, plateCols);
    // rib plates
    for (let i = 0; i < 3; i++) {
      const yy = ty + 14 + i * 5;
      p.polyline([[cx - 12 + i, yy], [cx, yy + 3], [cx + 12 - i, yy]], P('#1c1219'), 3);
      p.polyline([[cx - 10 + i, yy - 1], [cx, yy + 1], [cx + 10 - i, yy - 1]], P('#a36b77'), 1);
    }
    // glowing veins in chest
    p.polyline([[cx - 9, ty + 15], [cx - 4, ty + 20], [cx - 7, ty + 29]], P('#ff4d3d'), 2, 190);
    p.polyline([[cx + 8, ty + 12], [cx + 4, ty + 21], [cx + 8, ty + 30]], P('#ff8a4a'), 2, 200);
    p.polyline([[cx, ty + 18], [cx + 1, ty + 27]], P('#ff6a8a'), 1, 170);
    p.addGlow(cx, ty + 22, 16, 16, HX.red, 0.22, 0);
    // waist belt with hazard
    p.rect(18, ty + 35, 32, 5, P('#171016'));
    for (let i = 0; i < 5; i++) p.rect(21 + i * 6, ty + 37, 3, 2, i % 2 ? C.amberDim : P('#6a4a1c'));
    // shoulder pauldrons
    for (const sx of [-1, 1]) {
      const px = cx + sx * 23, py = ty + 3;
      p.ellipseShaded(px, py, 11, 12, plateCols);
      p.ellipseShaded(px, py + 1, 8, 9, armorCols);
      p.ring(px, py + 1, 8, 9, 1.5, P('#1a1018'));
      // spikes
      p.line(px + sx * 2, py - 10, px + sx * 6, py - 18, P('#120b10'), 4);
      p.line(px + sx * 2, py - 10, px + sx * 6, py - 17, P('#8c6d7b'), 1);
      for (let k = 0; k < 3; k++) p.set(px + sx * (4 + k * 2), py - 13 - k, k === 2 ? P('#ff7a5a') : C.boneDim, k === 2 ? 120 : 0);
    }
    // head (small, sunk between shoulders)
    const hy = ty - 5;
    p.rect(cx - 6, hy + 2, 12, 7, P('#1a1218'));
    p.ellipseShaded(cx, hy, 8, 8, ['#51606a', '#303e47', '#162127', '#8098a5']);
    p.rect(cx - 7, hy - 1, 14, 5, P('#090f13'));
    p.rect(cx - 5, hy, 3, 2, P('#ff7a3a'), 255); p.rect(cx + 2, hy, 3, 2, P('#ff7a3a'), 255);
    p.rect(cx - 3, hy + 5, 6, 4, P('#121c22')); // mask
    p.set(cx - 2, hy + 6, P('#8ba6b3')); p.set(cx + 2, hy + 6, P('#617986'));
    p.addGlow(cx, hy + 1, 12, 8, HX.orange, 0.35, 0);
    // arms
    const raise = aim || shoot ? -9 : 0;
    const swing = walkA ? 2 : walkB ? -2 : 0;
    for (const sx of [-1, 1]) {
      const shx = cx + sx * 30, shy = ty + 8;
      const elx = cx + sx * (33 + (aim || shoot ? 3 : 0)), ely = ty + 21 + raise + swing * sx;
      const hx = cx + sx * (26 + (aim || shoot ? 4 : 0)), hy2 = ty + (shoot ? 42 : aim ? 36 : 34) + raise + swing * sx * 0.5;
      p.polyline([[shx, shy], [elx, ely], [hx, hy2]], P('#23141d'), 11);
      p.polyline([[shx, shy], [elx, ely], [hx, hy2]], P('#5b3441'), 7);
      p.polyline([[shx - 1, shy], [elx - 1, ely], [hx - 1, hy2]], P('#92606d'), 2);
      // bracer
      p.ellipse(elx, ely + 2, 6, 5, plateCols[1]); p.ellipse(elx - 1, ely + 1, 3, 2, plateCols[0]);
      // massive fist w/ knuckle spikes
      if (aim || shoot) {
        p.ellipseShaded(hx, hy2, 8, 8, plateCols);
        for (let k = 0; k < 3; k++) { p.line(hx + (k - 1) * 5, hy2 + 5, hx + (k - 1) * 5, hy2 + 12, P('#0e090d'), 3); p.set(hx + (k - 1) * 5, hy2 + 12, k === 1 ? C.red : C.boneDim, k === 1 ? 200 : 0); }
        p.ellipse(hx, hy2 + 1, 4, 4, P('#7a2a3a')); p.ellipse(hx, hy2 + 1, 2, 2, C.red, 180);
      } else {
        p.ellipseShaded(hx, hy2, 8, 9, ['#674350', '#40242e', '#201017', '#9d727c']);
        for (let k = 0; k < 3; k++) p.ellipse(hx - 4 + k * 4, hy2 + 5, 2, 3, P('#1b1016'));
        p.set(hx, hy2, P('#ff5a4a'), 150);
      }
    }
    if (shoot) {
      // ground shock glow around the fists
      p.addGlow(cx, 68, 30, 8, HX.orange, 0.3, 0);
    }
  }

  /* ---------------- WARDEN (final boss) ---------------- */
  function drawWarden(p, frame) {
    const idle = frame === 0, flA = frame === 1, flB = frame === 2, aim = frame === 3, shoot = frame === 4;
    const dead1 = frame === 5, dead2 = frame === 6;
    const cx = 40;
    const shell = ['#6b4692', '#44285f', '#241436', '#a57bce'];
    const shellDark = ['#513774', '#33204b', '#1a0f29', '#8260a8'];
    if (dead1 || dead2) {
      const dy = dead2 ? 3 : 0;
      p.ellipse(cx, 88, 28, 4, U.rgba(0, 0, 0, 100));
      p.ellipseShaded(cx, 78 + dy, 25, 8, ['#3e2855', '#291a3b', '#150c20', '#6c4a8e']);
      p.ellipseShaded(cx - 8, 70 + dy, 12, 8, ['#513774', '#33204b', '#1a0f29', '#8260a8']);
      for (let i = 0; i < 4; i++) p.polyline([[12 + i * 14, 76 + dy], [8 + i * 15, 84 + dy]], P('#1a0f29'), 4);
      p.ellipse(cx + 3, 72 + dy, 4, 3, dead2 ? P('#59264a') : P('#b03a8a'), dead2 ? 40 : 140);
      if (!dead2) { p.ellipse(cx + 3, 72 + dy, 2, 1.5, P('#ff9ae0'), 220); p.addGlow(cx + 3, 72 + dy, 10, 8, HX.pink, 0.3, 0); }
      return;
    }
    const floatY = aim || shoot ? -3 : flA ? -2 : flB ? 2 : 0;
    const s = flA ? 1 : flB ? -1 : 0;
    const cy = 39 + floatY;
    p.ellipse(cx, 88, 17, 3, U.rgba(0, 0, 0, 85));
    // lower tendrils
    for (let i = 0; i < 7; i++) {
      const t = (i - 3) / 3; // -1..1
      const bx = cx + t * 17;
      const pts = [[bx, cy + 17], [cx + t * 22 + s * 3, cy + 31], [cx + t * 16 - s * 4, cy + 42], [cx + t * 24 + s * 2, 86 + (i % 2)]];
      p.polyline(pts, P('#1b0f2a'), 5);
      p.polyline(pts, P('#59327d'), 3);
      p.polyline(pts, P('#9c63c7'), 1);
      p.ellipse(pts[3][0], pts[3][1], 2.2, 2.2, P(i % 2 ? '#ff7ad6' : '#ffb347'), aim || shoot ? 255 : 190);
    }
    // shoulder carapaces + spikes
    for (const sx of [-1, 1]) {
      const px = cx + sx * 23, py = cy - 9;
      // spikes behind shoulders
      for (let k = 0; k < 3; k++) {
        const a = (k - 1) * 0.5 - sx * 0.2;
        const bx = px + sx * 2, by = py - 8;
        const tx = bx + Math.sin(a) * 15 + sx * 4, ty = by - Math.cos(a) * 15;
        p.line(bx, by, tx, ty, P('#1a0f29'), 5);
        p.line(bx, by, tx, ty, P('#5a3a7d'), 2);
        p.set(tx, ty, P('#ffb347'), aim || shoot ? 255 : 170);
      }
      p.ellipseShaded(px, py + 4, 12, 16, shellDark);
      p.ellipseShaded(px, py + 3, 9, 12, shell);
      p.ring(px, py + 3, 9, 12, 1.5, P('#1a0f29'));
      // glowing vents
      for (let k = 0; k < 3; k++) p.rect(px - 1 + sx * (k - 1) * 2, py - 2 + k * 4, 2, 2, C.pink, 180);
    }
    // arms: shoulders to raised claws
    const raise = aim || shoot ? -14 : 0;
    for (const sx of [-1, 1]) {
      const shx = cx + sx * 27, shy = cy - 3;
      const elx = cx + sx * 35, ely = cy + 11 + raise * 0.6 + s * 2;
      const hx = cx + sx * 30, hy2 = cy + 20 + raise + s * 2;
      p.polyline([[shx, shy], [elx, ely], [hx, hy2]], P('#1a0f29'), 8);
      p.polyline([[shx, shy], [elx, ely], [hx, hy2]], P('#54337a'), 4);
      p.polyline([[shx, shy], [elx, ely]], P('#9a6bc4'), 1);
      // claws
      for (let k = -1; k <= 1; k++) {
        const a = k * 0.45;
        const tx = hx + sx * Math.sin(Math.abs(a) + 0.3) * 8 + k * 2, ty = hy2 + 9 + k * 1.5;
        p.line(hx, hy2 + 2, tx, ty, P('#1a0f29'), 3);
        p.line(hx, hy2 + 2, tx, ty, P(k === 0 ? '#ffb347' : '#8e64b5'), 1, k === 0 ? 140 : 0);
      }
      if (aim || shoot) { p.addGlow(hx, hy2 + 4, 11, 11, HX.pink, 0.4, 0); }
    }
    // main carapace body
    p.addGlow(cx, cy, 44, 44, HX.violet, 0.2, 0);
    p.ellipseShaded(cx, cy, 21, 23, shell);
    // carapace ribs
    for (let i = 0; i < 4; i++) {
      const yy = cy + 6 + i * 4;
      p.polyline([[cx - 17 + i * 2, yy], [cx, yy + 3], [cx + 17 - i * 2, yy]], P('#241436'), 2);
      p.polyline([[cx - 15 + i * 2, yy - 1], [cx, yy + 1], [cx + 15 - i * 2, yy - 1]], P('#b18bd8'), 1);
    }
    // central core / maw (lower)
    p.ellipse(cx, cy + 14, 8, 7, P('#190d28'));
    for (let k = 0; k < 4; k++) { p.line(cx - 5 + k * 3.3, cy + 9, cx - 4 + k * 2.6, cy + 18, C.bone, 1); }
    const coreGlow = aim || shoot ? 255 : 200;
    p.ellipse(cx, cy + 13, 5, 3.5, P('#ff5bbd'), coreGlow);
    p.ellipse(cx, cy + 13, 2.5, 1.8, P('#ffe0f6'), 255);
    p.addGlow(cx, cy + 13, 16, 13, HX.pink, aim || shoot ? 0.45 : 0.25, 0);
    // crown / horns
    for (let k = 0; k < 5; k++) {
      const t = (k - 2) / 2; // -1..1
      const bx = cx + t * 15, by = cy - 17 + Math.abs(t) * 5;
      const tx = cx + t * 24 + s * 2, ty = by - 16 + Math.abs(t) * 5 + (k % 2) * 3;
      p.line(bx, by, (bx + tx) / 2 + t * 4, (by + ty) / 2, P('#180d26'), 5);
      p.line(bx, by, (bx + tx) / 2 + t * 4, (by + ty) / 2, P('#6b4692'), 3);
      p.line((bx + tx) / 2 + t * 4, (by + ty) / 2, tx, ty, P('#3c2458'), 3);
      p.line((bx + tx) / 2 + t * 4, (by + ty) / 2, tx, ty, P('#b88add'), 1);
      p.ellipse(tx, ty, 2, 2, k % 2 ? P('#ffb347') : P('#ff5bbd'), 230);
    }
    // head / eye
    const ey = cy - 7;
    p.ellipse(cx, ey, 14, 13, P('#1b0e2c'));
    p.ring(cx, ey, 14, 13, 2, P('#7c55a6'));
    // sclera socket rings
    p.ellipse(cx, ey, 10, 10, P('#2a1340'));
    p.ring(cx, ey, 10, 10, 1.5, P('#ff5bbd'), 200);
    const eyeR = aim || shoot ? 7.5 : 6;
    p.addGlow(cx, ey, 22, 20, HX.pink, aim || shoot ? 0.6 : 0.38, 0);
    p.ellipse(cx, ey, eyeR, eyeR, P('#ff7a4a'), 255);
    p.ellipse(cx, ey, eyeR * 0.72, eyeR * 0.72, P('#ffd27a'), 255);
    p.ellipse(cx, ey, eyeR * 0.36, eyeR * 0.36, P('#1a0714'));
    p.rect(cx - 1, ey - eyeR * 0.72, 2, eyeR * 1.44, P('#2a0a1e'), 255); // slit pupil
    p.set(cx - 3, ey - 4, C.white, 255);
    // brow plates
    p.polyline([[cx - 13, ey - 8], [cx - 4, ey - 12], [cx + 4, ey - 12], [cx + 13, ey - 8]], P('#2a1640'), 3);
    p.polyline([[cx - 12, ey - 9], [cx - 4, ey - 13], [cx + 4, ey - 13], [cx + 12, ey - 9]], P('#b18bd8'), 1);
    // side eyes
    for (const sx of [-1, 1]) {
      p.ellipse(cx + sx * 17, ey + 4, 3.2, 4.2, P('#180d26'));
      p.ellipse(cx + sx * 17, ey + 4, 2, 2.8, P('#ffb347'), 240);
      p.ellipse(cx + sx * 17, ey + 4, 0.9, 1.4, P('#1a0714'));
    }
    if (aim || shoot) {
      // carapace flares and charging particles
      p.addGlow(cx, cy - 6, 26, 20, HX.orange, shoot ? 0.35 : 0.2, 0);
      if (shoot) {
        for (const [dx, dy, r] of [[-20, -18, 3], [19, -15, 2.5], [-25, 3, 2], [24, 6, 2.5]]) {
          p.ellipse(cx + dx, cy + dy, r, r, P('#ffb347'), 255); p.ellipse(cx + dx, cy + dy, r * 0.5, r * 0.5, C.white, 255);
        }
      }
    }
  }

  /* ---------------- register enemy sprites ---------------- */
  addSprite('enemy_skitter', framesFromBuilder((i) => { const p = new Pix(48, 36); drawSkitter(p, i); return p; }, 7), { worldH: 0.66 });
  addSprite('enemy_trooper', framesFromBuilder((i) => { const p = new Pix(44, 60); drawTrooper(p, i); return p; }, 7), { worldH: 0.86 });
  addSprite('enemy_spitter', framesFromBuilder((i) => { const p = new Pix(48, 56); drawSpitter(p, i); return p; }, 7), { worldH: 0.92 });
  addSprite('enemy_brute', framesFromBuilder((i) => { const p = new Pix(68, 76); drawBrute(p, i); return p; }, 7), { worldH: 1.16 });
  addSprite('enemy_warden', framesFromBuilder((i) => { const p = new Pix(80, 92); drawWarden(p, i); return p; }, 7), { worldH: 1.72 });

  /* ================================================================== */
  /*  PICKUPS                                                            */
  /* ================================================================== */
  function pickupShadow(p, cx, cy, rx, ry) { p.ellipse(cx, cy, rx, ry, U.rgba(0, 0, 0, 90)); }

  function makeMedkit() {
    const p = new Pix(36, 36);
    p.glow(18, 18, 17, 17, HX.green, 0.12);
    p.rect(14, 8, 8, 4, P('#445762')); p.rect(16, 9, 4, 2, U.rgba(0, 0, 0, 0));
    bevel(p, 7, 11, 22, 15, P('#dfece8'), P('#ffffff'), P('#81989c'));
    p.rect(7, 22, 22, 4, P('#2f9d8b')); p.hline(7, 22, 22, C.cyan, 110);
    p.hline(8, 26, 20, P('#1a4c49'));
    // latch
    p.rect(17, 12, 2, 3, P('#51666f')); p.rect(17, 23, 2, 2, P('#d7e6e2'));
    // glowing cross
    p.rect(16, 13, 4, 10, C.green, 220); p.rect(13, 16, 10, 4, C.green, 220);
    p.rect(17, 15, 2, 6, P('#d8ffd8'), 255); p.rect(15, 17, 6, 2, P('#d8ffd8'), 255);
    p.addGlow(18, 18, 13, 13, HX.green, 0.3, 0);
    p.speckle(U.rng(51), 10, '#ffffff', 0.3);
    return p;
  }

  function makeArmor() {
    const p = new Pix(36, 36);
    p.glow(18, 18, 17, 17, HX.cyan, 0.14);
    // shield silhouette
    const rows = [[8, 20], [7, 21], [7, 21], [7, 21], [7, 21], [7, 21], [7, 21], [7, 21], [8, 20], [9, 18], [10, 16], [11, 14], [12, 12], [14, 8], [15, 6], [16, 4], [17, 2]];
    for (let i = 0; i < rows.length; i++) {
      const [x0, w] = rows[i], y = 7 + i;
      const c = i < 3 ? '#7fd8e8' : i < 11 ? '#3f97b1' : '#235f76';
      p.rect(x0, y, w, 1, P(c));
      p.vline(x0, y, 1, P('#a8eff8'));
    }
    // inner plate
    p.polyline([[12, 10], [18, 8], [24, 10], [24, 18], [18, 28], [12, 18], [12, 10]], P('#153e52'), 1);
    p.hline(18, 8, 1, P('#c7f7ff'));
    // emblem: upward chevron + dot
    p.polyline([[13, 18], [18, 12], [23, 18]], P('#b8f4ff'), 2, 170);
    p.polyline([[14, 23], [18, 18], [22, 23]], C.cyan, 2, 200);
    p.ellipse(18, 18, 2, 2, C.cyanHi, 255);
    p.addGlow(18, 18, 14, 14, HX.cyan, 0.25, 0);
    return p;
  }

  function makeKey(accentHex) {
    const p = new Pix(36, 36);
    const acc = P(accentHex);
    p.glow(18, 18, 16, 16, accentHex, 0.35);
    // shadow
    p.ellipse(18, 29, 7, 2, U.rgba(0, 0, 0, 70));
    // card body
    bevel(p, 11, 8, 14, 20, P('#14232d'), P('#5c7785'), P('#070d12'));
    p.rect(13, 10, 10, 4, acc, 240);
    p.rect(13, 16, 10, 5, P('#0b151c')); p.frame(13, 16, 10, 5, P('#2d4350'));
    // chip
    p.rect(15, 17, 6, 3, P('#ffd27a'), 180); p.set(16, 18, P('#6b4a20')); p.set(19, 18, P('#6b4a20'));
    // accent stripe / lock glyph
    p.rect(13, 23, 10, 2, acc, 210);
    p.ring(18, 11, 3, 2, 1, P('#e8fbff'), 230);
    p.addGlow(18, 13, 13, 14, accentHex, 0.3, 0);
    return p;
  }

  function makeAmmo(accentHex, variant) {
    const p = new Pix(36, 36);
    const acc = P(accentHex);
    p.glow(18, 19, 16, 14, accentHex, 0.13);
    // crate
    if (variant === 'cells') {
      // energy canister
      bevel(p, 11, 10, 14, 18, P('#2c3d36'), P('#66807a'), P('#0e1614'));
      p.rect(13, 13, 10, 11, P('#0b1713'));
      p.rect(14, 14, 8, 9, P('#7dff9a'), 230); p.rect(16, 16, 4, 5, P('#e4ffe8'), 255);
      p.rect(13, 8, 10, 3, P('#445a52')); p.hline(13, 8, 10, P('#a0bbb2'));
      p.rect(14, 27, 8, 2, acc, 200);
    } else if (variant === 'shells') {
      bevel(p, 7, 15, 22, 12, P('#4f3a2e'), P('#8d6c58'), P('#1d1410'));
      for (let i = 0; i < 4; i++) {
        const sx = 10 + i * 4;
        p.rect(sx, 10, 3, 7, acc, 160); p.rect(sx, 15, 3, 3, P('#ffd27a')); p.set(sx, 10, P('#ffd9a0'));
      }
      p.rect(7, 23, 22, 2, P('#241813'));
      p.rect(15, 18, 6, 5, P('#1a1310')); p.rect(16, 19, 4, 3, acc, 170);
    } else {
      // rifle / rail crates: long ammo box
      bevel(p, 6, 14, 24, 13, P('#2c3b45'), P('#68818e'), P('#0d151a'));
      p.rect(8, 16, 20, 3, acc, 190);
      p.rect(8, 21, 20, 1, P('#16242c'));
      for (let i = 0; i < 5; i++) { const bx = 9 + i * 4; p.rect(bx, 11, 2, 5, acc, 200); p.set(bx, 11, P('#fff2cf')); }
      p.rect(15, 16, 6, 8, P('#172229')); p.rect(16, 18, 4, 4, acc, 220);
    }
    p.addGlow(18, 18, 15, 13, accentHex, 0.2, 0);
    return p;
  }

  function miniRifle(p, ox, oy, accentHex, kind) {
    const acc = P(accentHex);
    if (kind === 'rifle') {
      p.rect(ox + 4, oy + 8, 34, 6, P('#1a262e')); p.hline(ox + 5, oy + 8, 30, P('#607986'));
      p.rect(ox + 36, oy + 10, 8, 2, P('#0c1318')); p.rect(ox + 4, oy + 9, 7, 6, P('#22333d'));
      p.rect(ox + 18, oy + 14, 5, 7, P('#162128')); p.rect(ox + 14, oy + 6, 12, 2, P('#3b5361'));
      p.rect(ox + 24, oy + 11, 6, 2, acc, 190);
    } else if (kind === 'shotgun') {
      p.rect(ox + 2, oy + 8, 32, 4, P('#25333c')); p.hline(ox + 3, oy + 8, 26, P('#718893'));
      p.rect(ox + 2, oy + 12, 32, 3, P('#1b282f')); p.rect(ox + 26, oy + 8, 16, 8, P('#3a2c24'));
      p.rect(ox + 14, oy + 15, 12, 4, P('#4f3d31')); p.rect(ox + 18, oy + 9, 5, 3, acc, 170);
    } else if (kind === 'rail') {
      p.rect(ox + 2, oy + 7, 30, 3, P('#20313d')); p.rect(ox + 2, oy + 13, 30, 3, P('#20313d'));
      p.rect(ox + 4, oy + 10, 26, 2, acc, 220); p.rect(ox + 18, oy + 4, 14, 3, P('#314a59'));
      p.rect(ox + 31, oy + 7, 9, 9, P('#1a2731')); p.hline(ox + 32, oy + 7, 8, P('#688292'));
      p.ellipse(ox + 36, oy + 5, 3, 2, acc, 200);
    } else if (kind === 'plasma') {
      p.rect(ox + 4, oy + 7, 22, 12, P('#24332f')); p.hline(ox + 5, oy + 7, 20, P('#6d8c82'));
      p.ellipse(ox + 15, oy + 13, 5, 5, P('#0b1512')); p.ellipse(ox + 15, oy + 13, 3.5, 3.5, P('#6cff88'), 235); p.ellipse(ox + 15, oy + 13, 1.5, 1.5, C.white, 255);
      p.rect(ox + 26, oy + 9, 10, 8, P('#1b2925')); p.rect(ox + 34, oy + 11, 4, 4, P('#0d1513'));
      p.rect(ox + 10, oy + 19, 6, 5, P('#16211e'));
    }
  }

  function makeWeaponPickup(kind, accentHex) {
    const p = new Pix(46, 36);
    const acc = P(accentHex);
    p.glow(23, 19, 22, 15, accentHex, 0.16);
    // hover bracket lines
    p.hline(6, 29, 10, acc, 150); p.hline(30, 29, 10, acc, 150); p.set(6, 28, acc, 150); p.set(39, 28, acc, 150);
    miniRifle(p, 2, 4, accentHex, kind);
    p.addGlow(23, 16, 20, 12, accentHex, 0.22, 0);
    return p;
  }

  function makeProjectile(colA, colB, colC) {
    return framesFromBuilder((frame) => {
      const p = new Pix(18, 18);
      const r = frame === 0 ? 5 : 4.3;
      p.glow(9, 9, 9, 9, colA, 0.55);
      p.ellipse(9, 9, r + 1.5, r + 1.5, P(colA), 210);
      p.ellipse(9, 9, r, r, P(colB), 255);
      p.ellipse(8, 8, r * 0.55, r * 0.55, P(colC), 255);
      p.set(7, 7, C.white, 255);
      // sparks trailing behind
      p.set(frame ? 2 : 3, 12 + (frame ? 1 : 0), P(colB), 180);
      p.set(frame ? 15 : 14, 4, P(colA), 160);
      return p;
    }, 2);
  }

  addSprite('pickup_medkit', [makeMedkit()], { worldH: 0.42 });
  addSprite('pickup_armor', [makeArmor()], { worldH: 0.46 });
  addSprite('pickup_key_red', [makeKey('#ff4d3d')], { worldH: 0.44 });
  addSprite('pickup_key_blue', [makeKey('#4d9bff')], { worldH: 0.44 });
  addSprite('pickup_key_gold', [makeKey('#ffd04d')], { worldH: 0.44 });
  addSprite('pickup_ammo_rifle', [makeAmmo('#ffb347', 'rifle')], { worldH: 0.40 });
  addSprite('pickup_ammo_shells', [makeAmmo('#ff5a3a', 'shells')], { worldH: 0.42 });
  addSprite('pickup_ammo_rail', [makeAmmo('#4fd0ff', 'rail')], { worldH: 0.40 });
  addSprite('pickup_ammo_cells', [makeAmmo('#7dff9a', 'cells')], { worldH: 0.44 });
  addSprite('pickup_weapon_rifle', [makeWeaponPickup('rifle', '#ffb347')], { worldH: 0.46 });
  addSprite('pickup_weapon_shotgun', [makeWeaponPickup('shotgun', '#ff7a3a')], { worldH: 0.46 });
  addSprite('pickup_weapon_rail', [makeWeaponPickup('rail', '#4fd0ff')], { worldH: 0.46 });
  addSprite('pickup_weapon_plasma', [makeWeaponPickup('plasma', '#7dff9a')], { worldH: 0.46 });
  addSprite('proj_bolt', makeProjectile('#ff5a2a', '#ffb347', '#fff0c8'), { worldH: 0.2 });
  addSprite('proj_acid', makeProjectile('#3fa04a', '#9dff5c', '#f0ffd0'), { worldH: 0.24 });
  addSprite('proj_boss', makeProjectile('#c2358f', '#ff7ad6', '#fff0fb'), { worldH: 0.26 });
  addSprite('proj_plasma', makeProjectile('#1ea88a', '#6cf5ff', '#f0ffff'), { worldH: 0.26 });

  /* ================================================================== */
  /*  FIRST-PERSON VIEWMODELS                                            */
  /*  Native 128 x 84, drawn by the renderer across the bottom of view.  */
  /*  meta.muzzle = [x, y] in native coordinates, meta.glow = hex.       */
  /* ================================================================== */
  const VM_W = 128, VM_H = 84;

  function drawGlove(p, x, y, w, h, flip) {
    // armored glove: dark teal with cyan knuckle strip
    bevel(p, x, y, w, h, P('#1d333d'), P('#40606e'), P('#0b161c'));
    const kx = flip ? x + w - 4 : x + 1;
    p.rect(kx, y + 2, 3, Math.min(7, h - 4), P('#3c8f96'));
    p.rect(kx + (flip ? -1 : 1), y + 2, 1, Math.min(7, h - 4), C.cyan, 120);
    p.rect(x + 3, y + h - 4, w - 6, 2, P('#12232a'));
  }
  function drawSleeve(p, pts, base, hi) {
    p.polyline(pts, P('#14262e'), 14);
    p.polyline(pts, P(base), 10);
    p.polyline(pts.map((q) => [q[0] - 2, q[1] - 2]), P(hi), 2);
    // armor bands
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
      p.line(mx - 5, my - 4, mx + 5, my + 4, P('#0b181e'), 2);
    }
  }

  function vmPistol() {
    const p = new Pix(VM_W, VM_H);
    // forearm from bottom right
    drawSleeve(p, [[122, 86], [106, 76], [92, 65]], '#24414e', '#4f7687');
    // main slide body
    bevel(p, 46, 34, 60, 16, P('#2c3d49'), P('#7593a3'), P('#0e171e'));
    p.rect(46, 48, 60, 5, P('#1a2832'));
    // barrel / muzzle
    p.rect(38, 37, 10, 10, P('#1b2a33')); p.hline(39, 37, 8, P('#607d8c')); p.rect(36, 39, 4, 6, P('#0c1419'));
    p.ellipse(38, 42, 3.5, 3.5, P('#060a0d')); p.ellipse(38, 42, 2, 2, P('#000000'));
    // slide serrations
    for (let i = 0; i < 6; i++) p.vline(82 + i * 3, 37, 10, P('#16242d'));
    // cyan energy strip
    p.rect(52, 38, 26, 3, C.cyan, 200); p.rect(54, 39, 20, 1, C.cyanHi, 255);
    p.addGlow(64, 39, 26, 10, HX.cyan, 0.25, 0);
    // sight
    p.rect(48, 31, 4, 4, P('#1b2a33')); p.set(49, 31, C.amber, 220); p.rect(96, 31, 4, 3, P('#1b2a33'));
    // frame + trigger guard
    p.rect(62, 51, 34, 10, P('#1d2c35')); p.rect(62, 55, 34, 2, P('#3f5e6e'));
    p.ring(80, 65, 12, 9, 3, P('#16242d'));
    p.rect(76, 57, 7, 3, P('#0a1116'));
    p.set(79, 59, P('#89a5b3'));
    // grip
    bevel(p, 78, 54, 24, 34, P('#1c2a33'), P('#496777'), P('#080e12'));
    for (let i = 0; i < 5; i++) p.hline(82, 60 + i * 5, 16, P('#101b22'));
    p.rect(84, 62, 4, 18, C.cyan, 80);
    // hand around grip
    drawGlove(p, 82, 66, 32, 22, false);
    for (let i = 0; i < 4; i++) { p.hline(86, 70 + i * 4, 17, P('#122229')); p.hline(87, 71 + i * 4, 13, P('#39606f')); }
    // supporting hand
    p.rect(58, 55, 12, 15, P('#1b303a')); p.rect(59, 56, 10, 4, P('#476e7c'));
    p.rect(60, 63, 10, 2, P('#0d1a20')); p.set(66, 60, C.cyan, 140);
    // specular
    p.hline(50, 35, 30, P('#98b8c7'));
    return { p, muzzle: [34, 42], glow: HX.cyan, flashSize: 20 };
  }

  function vmRifle() {
    const p = new Pix(VM_W, VM_H);
    // rear arm / stock side
    drawSleeve(p, [[124, 86], [114, 76], [104, 70]], '#22404d', '#4b7384');
    // long barrel + shroud
    bevel(p, 14, 36, 54, 10, P('#17252e'), P('#4f6d7c'), P('#080f14'));
    p.rect(10, 39, 8, 4, P('#0c1419')); p.hline(10, 39, 7, P('#5e7e8e'));
    for (let i = 0; i < 5; i++) p.rect(18 + i * 7, 38, 3, 6, P('#0a1116'));
    // handguard
    bevel(p, 44, 32, 34, 18, P('#273c48'), P('#638595'), P('#0d181e'));
    for (let i = 0; i < 4; i++) p.rect(49 + i * 7, 36, 3, 10, P('#13222b'));
    p.rect(48, 34, 12, 2, C.amber, 150);
    // receiver
    bevel(p, 76, 30, 44, 26, P('#2a3d49'), P('#7091a2'), P('#0c151b'));
    p.rect(80, 34, 30, 3, P('#415e6e')); p.rect(84, 40, 16, 2, P('#13222b'));
    p.rect(102, 40, 10, 3, C.cyan, 180);
    // top rail + front sight
    p.rect(52, 28, 46, 4, P('#1a2832')); p.hline(52, 28, 46, P('#6d8b9b'));
    for (let i = 0; i < 8; i++) p.vline(56 + i * 5, 28, 2, P('#0b1319'));
    p.rect(22, 31, 4, 5, P('#1a2832')); p.set(23, 30, C.amber, 230);
    // holographic sight
    p.rect(62, 21, 20, 8, P('#16242d')); p.frame(62, 21, 20, 8, P('#547484'));
    p.rect(64, 23, 16, 4, P('#0b1a20')); p.ellipse(72, 25, 2, 2, C.amber, 225);
    p.addGlow(72, 25, 10, 8, HX.amber, 0.25, 0);
    // magazine
    bevel(p, 84, 55, 16, 26, P('#1f303a'), P('#58798a'), P('#0a1318'));
    p.line(86, 59, 96, 77, P('#0e181e'), 2); p.rect(86, 60, 2, 12, C.cyan, 110);
    // grip + trigger guard
    p.rect(108, 55, 18, 25, P('#182730')); p.ring(104, 63, 8, 7, 2, P('#13212a'));
    // hands
    drawGlove(p, 96, 62, 32, 24, false);
    for (let i = 0; i < 4; i++) { p.hline(98, 65 + i * 4, 20, P('#122229')); p.hline(99, 66 + i * 4, 16, P('#3b6272')); }
    drawGlove(p, 48, 49, 26, 19, true);
    for (let i = 0; i < 3; i++) { p.hline(52, 53 + i * 4, 18, P('#122229')); p.hline(53, 54 + i * 4, 14, P('#3b6272')); }
    p.hline(14, 37, 40, P('#82a2b2'));
    return { p, muzzle: [9, 41], glow: HX.amber, flashSize: 24 };
  }

  function vmShotgun() {
    const p = new Pix(VM_W, VM_H);
    drawSleeve(p, [[126, 86], [116, 78], [106, 72]], '#25404b', '#557386');
    // twin barrels
    bevel(p, 8, 32, 66, 8, P('#1a2831'), P('#5d7b8b'), P('#080f14'));
    bevel(p, 8, 41, 66, 8, P('#16232c'), P('#4e6a79'), P('#070d11'));
    p.rect(6, 33, 5, 15, P('#0d171d'));
    p.ellipse(8, 36, 2.5, 2.5, P('#04080b')); p.ellipse(8, 45, 2.5, 2.5, P('#04080b'));
    p.hline(10, 33, 52, P('#8baab9'));
    // heat shield holes
    for (let i = 0; i < 5; i++) { p.rect(18 + i * 9, 37, 4, 2, P('#0b1419')); p.rect(18 + i * 9, 46, 4, 2, P('#0a1217')); }
    // receiver
    bevel(p, 72, 30, 48, 24, P('#293b46'), P('#6c8a9a'), P('#0c151b'));
    p.rect(76, 34, 30, 2, P('#4c6979')); p.rect(80, 38, 18, 2, P('#12212a'));
    // orange shell carrier
    p.rect(88, 42, 22, 5, P('#3a2a1e')); p.frame(88, 42, 22, 5, P('#1b130d'));
    for (let i = 0; i < 4; i++) { p.rect(90 + i * 5, 37, 3, 6, P('#ff6a3a'), 170); p.rect(90 + i * 5, 42, 3, 2, P('#ffd27a')); }
    // pump fore-end
    bevel(p, 40, 51, 32, 13, P('#3b2d25'), P('#7d6252'), P('#140e0b'));
    for (let i = 0; i < 5; i++) p.vline(44 + i * 6, 54, 7, P('#1d1410'));
    // trigger guard and grip
    p.ring(101, 63, 8, 7, 2, P('#13212a'));
    p.rect(106, 54, 18, 28, P('#17262f'));
    // hands: rear hand and pump hand (slightly left)
    drawGlove(p, 99, 62, 29, 24, false);
    for (let i = 0; i < 4; i++) { p.hline(102, 65 + i * 4, 18, P('#122229')); p.hline(103, 66 + i * 4, 14, P('#3b6272')); }
    drawGlove(p, 42, 47, 28, 20, true);
    for (let i = 0; i < 3; i++) { p.hline(46, 51 + i * 4, 20, P('#122229')); p.hline(47, 52 + i * 4, 16, P('#3b6272')); }
    return { p, muzzle: [7, 40], glow: '#ff7a3a', flashSize: 30 };
  }

  function vmRail() {
    const p = new Pix(VM_W, VM_H);
    drawSleeve(p, [[126, 86], [116, 78], [104, 72]], '#223c4c', '#4f6d86');
    // twin rails
    bevel(p, 4, 32, 70, 5, P('#1c2c38'), P('#62849a'), P('#091116'));
    bevel(p, 4, 45, 70, 5, P('#1c2c38'), P('#62849a'), P('#091116'));
    // glowing channel between rails
    p.rect(8, 38, 62, 6, P('#0b1c26')); p.rect(10, 40, 58, 2, P('#4fd0ff'), 235); p.rect(14, 40, 38, 1, P('#e6fbff'), 255);
    for (let i = 0; i < 6; i++) { p.rect(14 + i * 9, 38, 3, 6, P('#1a3444')); }
    // accelerator coils
    for (const cx of [22, 42, 62]) {
      p.rect(cx, 30, 4, 22, P('#2b4252')); p.hline(cx, 30, 4, P('#7b9db2'));
      p.rect(cx + 1, 33, 2, 16, P('#3aa5d8'), 130);
    }
    p.addGlow(40, 41, 34, 9, '#4fd0ff', 0.32, 0);
    // receiver
    bevel(p, 70, 28, 50, 30, P('#283c4b'), P('#7194ab'), P('#0b151c'));
    p.rect(76, 33, 34, 3, P('#456679')); p.rect(96, 43, 16, 3, P('#4fd0ff'), 190);
    // scope
    p.rect(68, 19, 34, 10, P('#172630')); p.frame(68, 19, 34, 10, P('#5e8197'));
    p.ellipse(71, 24, 4, 5, P('#0b1a22')); p.ellipse(71, 24, 2.5, 3.5, P('#4fd0ff'), 220); p.ellipse(70, 23, 1, 1.5, C.white, 255);
    p.addGlow(71, 24, 11, 11, '#4fd0ff', 0.35, 0);
    p.rect(100, 21, 4, 6, P('#263b48'));
    // magazine + grip
    bevel(p, 82, 56, 16, 22, P('#1c2e3b'), P('#54778c'), P('#091217'));
    p.rect(85, 59, 3, 10, P('#4fd0ff'), 140);
    p.rect(110, 54, 16, 28, P('#172630'));
    p.ring(106, 64, 8, 7, 2, P('#13212a'));
    // hands
    drawGlove(p, 98, 63, 30, 23, false);
    for (let i = 0; i < 4; i++) { p.hline(100, 66 + i * 4, 18, P('#122229')); p.hline(101, 67 + i * 4, 15, P('#3b6272')); }
    // foregrip hand supporting under rails
    drawGlove(p, 48, 52, 26, 20, true);
    for (let i = 0; i < 3; i++) { p.hline(52, 56 + i * 4, 18, P('#122229')); p.hline(53, 57 + i * 4, 14, P('#3b6272')); }
    p.rect(58, 48, 5, 8, P('#1c2e3b'));
    return { p, muzzle: [3, 41], glow: '#4fd0ff', flashSize: 26 };
  }

  function vmPlasma() {
    const p = new Pix(VM_W, VM_H);
    drawSleeve(p, [[126, 86], [116, 78], [106, 70]], '#233a36', '#4f7168');
    // wide barrel shroud
    bevel(p, 18, 26, 58, 32, P('#1e2e2b'), P('#5d7f76'), P('#0a1211'));
    p.rect(14, 31, 8, 22, P('#111a18')); p.hline(14, 31, 8, P('#58776e'));
    // vent cutouts
    for (let i = 0; i < 4; i++) { p.rect(22 + i * 8, 30, 4, 7, P('#0b1412')); p.rect(22 + i * 8, 48, 4, 6, P('#0b1412')); }
    // plasma chamber
    p.ellipse(52, 42, 14, 14, P('#0b1715')); p.ring(52, 42, 14, 14, 3, P('#43665d'));
    p.ellipse(52, 42, 10, 10, P('#1a8f70'), 200); p.ellipse(52, 42, 7, 7, P('#6cff9a'), 240); p.ellipse(51, 41, 3.5, 3.5, P('#f0fff4'), 255);
    p.glow(52, 42, 17, 17, HX.green, 0.38);
    p.addGlow(52, 42, 26, 24, HX.green, 0.25, 0);
    // coils around barrel
    for (const cx of [30, 74]) { p.rect(cx, 26, 4, 32, P('#2e4741')); p.hline(cx, 26, 4, P('#86a79d')); }
    // receiver
    bevel(p, 74, 26, 48, 32, P('#233632'), P('#66877e'), P('#0a1211'));
    p.rect(79, 31, 30, 3, P('#45665e')); p.rect(95, 40, 18, 4, P('#6cff9a'), 150);
    // energy cell drum
    p.ellipse(102, 52, 10, 8, P('#14231f')); p.ring(102, 52, 10, 8, 2, P('#4a6b61'));
    p.rect(98, 48, 8, 8, P('#6cff9a'), 180); p.rect(100, 50, 4, 3, C.white, 230);
    // grip
    p.rect(110, 56, 16, 26, P('#182924')); p.ring(104, 65, 8, 7, 2, P('#13211e'));
    // hands
    drawGlove(p, 98, 64, 30, 22, false);
    for (let i = 0; i < 4; i++) { p.hline(100, 67 + i * 4, 18, P('#122229')); p.hline(101, 68 + i * 4, 15, P('#3b6272')); }
    drawGlove(p, 34, 52, 28, 20, true);
    for (let i = 0; i < 3; i++) { p.hline(38, 56 + i * 4, 20, P('#122229')); p.hline(39, 57 + i * 4, 16, P('#3b6272')); }
    return { p, muzzle: [13, 42], glow: '#6cff9a', flashSize: 34 };
  }

  const VM_BUILDERS = { pistol: vmPistol, rifle: vmRifle, shotgun: vmShotgun, rail: vmRail, plasma: vmPlasma };
  ZT.Art.viewmodels = {};
  for (const wid of Object.keys(VM_BUILDERS)) {
    const built = VM_BUILDERS[wid]();
    ZT.Art.viewmodels[wid] = {
      canvas: built.p.toCanvas(),
      muzzle: built.muzzle, glow: built.glow, flashSize: built.flashSize,
      w: VM_W, h: VM_H
    };
  }

  /* ================================================================== */
  /*  OPERATIVE PORTRAITS (64 x 64, used on roster cards)                */
  /* ================================================================== */
  function makePortrait(op) {
    const p = new Pix(64, 64);
    const pal = op.portrait || {};
    const armorA = P(pal.armor || '#2a4a58'), armorHi = P(pal.armorHi || '#5d8a9c'), armorLo = P(pal.armorLo || '#0f2029');
    const visor = pal.visor || '#4fe3d4';
    // background wash + diagonal texture
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) p.set(x, y, U.hexToPacked(U.mixHex(pal.bgTop || '#12222c', pal.bgBot || '#070d12', y / 63)));
    for (let i = -64; i < 64; i += 9) p.line(i, 63, i + 40, 0, P(pal.bgLine || '#18323f'));
    // shoulders
    p.ellipse(32, 74, 34, 24, armorLo); p.ellipse(32, 70, 31, 22, armorA); p.ellipse(26, 66, 18, 12, armorHi);
    p.rect(8, 58, 48, 6, armorLo);
    // collar
    p.rect(23, 50, 18, 10, P('#101d24')); p.rect(25, 50, 14, 3, armorHi);
    // neck
    p.rect(26, 42, 12, 11, P(pal.skin || '#a38069'));
    // helmet shell
    const hcols = [pal.helmet || '#426879', pal.helmetMid || '#2b4856', pal.helmetLo || '#13242c', pal.helmetHi || '#86b1c2'];
    p.ellipseShaded(32, 29, 19, 21, hcols);
    // jaw guard / mask
    p.rect(18, 34, 28, 14, armorLo);
    p.ellipseShaded(32, 42, 13, 9, [pal.mask || '#38525f', '#243b46', '#0d1b22', '#6d92a2']);
    // visor
    p.rect(15, 26, 34, 11, P('#050b0f'));
    p.rect(17, 28, 30, 7, P(visor), 225);
    p.rect(19, 29, 18, 3, P(U.mixHex(visor, '#ffffff', 0.55)), 255);
    p.rect(25, 31, 12, 2, P(U.mixHex(visor, '#000000', 0.45)), 160);
    p.addGlow(32, 31, 26, 15, visor, 0.28, 0);
    // helmet crest + side pods
    p.rect(29, 5, 6, 8, armorA); p.rect(30, 5, 2, 7, armorHi);
    p.ellipse(12, 31, 4, 7, armorA); p.ellipse(52, 31, 4, 7, armorLo); p.rect(9, 27, 2, 3, P(visor), 180);
    // rebreather hoses
    p.polyline([[18, 44], [13, 49], [13, 58]], P('#0c171d'), 3);
    p.polyline([[46, 44], [51, 49], [51, 58]], P('#0c171d'), 3);
    p.polyline([[19, 43], [15, 48], [15, 57]], armorA, 1);
    // vents
    for (let i = 0; i < 3; i++) p.rect(26 + i * 5, 41 + (i % 2) * 2, 3, 2, P('#0a1318'));
    // role accessory
    if (op.id === 'voss') { // assault: amber chevron + antenna
      p.rect(23, 19, 18, 2, C.amber, 140); p.rect(29, 8, 2, 8, armorHi); p.set(30, 7, C.amber, 220);
      p.polyline([[42, 16], [46, 22], [50, 22]], C.amber, 2, 120);
    } else if (op.id === 'kestrel') { // scout: light visor + twin optics
      p.ellipse(21, 31, 4, 3, P('#081015')); p.ring(21, 31, 4, 3, 1, P('#ffb347'), 180);
      p.ellipse(43, 31, 4, 3, P('#081015')); p.ring(43, 31, 4, 3, 1, P('#ffb347'), 180);
      p.set(20, 30, C.white, 255); p.set(42, 30, C.white, 255);
    } else if (op.id === 'brick') { // heavy: massive jaw plate + rivets
      p.rect(15, 38, 34, 12, pal.mask || '#4a3a3c'); p.rect(15, 38, 34, 2, P('#a7898a'));
      for (let i = 0; i < 4; i++) p.rect(19 + i * 8, 42, 4, 4, P('#0c1418'));
      p.rect(30, 18, 4, 7, armorHi);
    } else if (op.id === 'morrow') { // tech: monocle scanner over one eye
      p.ring(43, 31, 7, 7, 2, P('#4fd0ff'), 200); p.ellipse(43, 31, 3, 3, P('#bdeeff'), 240);
      p.addGlow(43, 31, 11, 11, '#4fd0ff', 0.4, 0);
      p.polyline([[50, 27], [56, 22], [58, 14]], P('#456679'), 2);
    } else if (op.id === 'talon') { // medic: green visor + medic cross on shoulder
      p.rect(12, 52, 10, 3, C.green, 200); p.rect(15, 49, 4, 9, C.green, 200);
      p.rect(27, 30, 10, 2, P('#0a241c'), 200);
    }
    // scanline overlay subtle
    for (let y = 0; y < 64; y += 2) for (let x = 0; x < 64; x++) p.tone(x, y, -5);
    // vignette corners
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
      const dx = Math.abs(x - 31.5) / 32, dy = Math.abs(y - 31.5) / 32;
      const d = dx * dx + dy * dy;
      if (d > 1.15) p.blend(x, y, C.ink, (d - 1.15) * 0.75);
    }
    return p.toCanvas().toDataURL('image/png');
  }
  const portraitCache = {};
  Art.portrait = function (op) {
    if (!portraitCache[op.id]) portraitCache[op.id] = makePortrait(op);
    return portraitCache[op.id];
  };


  ZT.P = P; // expose palette helper to other engine modules
})();
