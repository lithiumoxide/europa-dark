/*
 * ZERO TOLERANCE // EUROPA-1 — engine/renderer.js
 * Software raycasting renderer on Canvas 2D:
 *   - per-pixel textured floor + ceiling casting
 *   - DDA textured walls with sliding doors
 *   - pre-shaded palettes (fog + emissive) for walls, floors, ceilings, sprites
 *   - depth-sorted billboards and particles, tracers, viewmodel, muzzle flash
 *   - post effects (vignette, scope, muzzle light, hazard / low-health tint)
 */
(function () {
  'use strict';
  const ZT = window.ZT;
  const U = ZT.Util;
  const N = ZT.CONFIG.SHADE_LEVELS;
  const TAU = Math.PI * 2;

  class Renderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.dctx = canvas.getContext('2d', { alpha: false });
      this.scene = document.createElement('canvas');
      this.sctx = this.scene.getContext('2d', { alpha: false });
      this.w = 0; this.h = 0;
      this.setSize(640, 360);
    }

    setSize(w, h) {
      if (this.w === w && this.h === h) return;
      this.w = w; this.h = h;
      this.canvas.width = w; this.canvas.height = h;
      this.scene.width = w; this.scene.height = h;
      this.img = this.sctx.createImageData(w, h);
      this.buf = new Uint32Array(this.img.data.buffer);
      this.zBuffer = new Float32Array(w);
      this.dctx.imageSmoothingEnabled = false;
      this.sctx.imageSmoothingEnabled = false;
      this._buildOverlays();
    }

    _buildOverlays() {
      const w = this.w, h = this.h;
      // vignette
      const v = document.createElement('canvas'); v.width = w; v.height = h;
      const vc = v.getContext('2d');
      const g = vc.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.34, w * 0.5, h * 0.5, Math.hypot(w, h) * 0.56);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(0.58, 'rgba(0,0,0,0.10)');
      g.addColorStop(1, 'rgba(0,0,0,0.66)');
      vc.fillStyle = g; vc.fillRect(0, 0, w, h);
      // faint top/bottom shading to frame the HUD
      const g2 = vc.createLinearGradient(0, 0, 0, h);
      g2.addColorStop(0, 'rgba(0,0,0,0.28)'); g2.addColorStop(0.14, 'rgba(0,0,0,0)');
      g2.addColorStop(0.86, 'rgba(0,0,0,0)'); g2.addColorStop(1, 'rgba(0,0,0,0.34)');
      vc.fillStyle = g2; vc.fillRect(0, 0, w, h);
      this.vignette = v;
      // low health vignette
      const lh = document.createElement('canvas'); lh.width = w; lh.height = h;
      const lc = lh.getContext('2d');
      const lg = lc.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.28, w * 0.5, h * 0.5, Math.hypot(w, h) * 0.56);
      lg.addColorStop(0, 'rgba(160,0,0,0)');
      lg.addColorStop(0.62, 'rgba(150,0,0,0.22)');
      lg.addColorStop(1, 'rgba(170,0,0,0.78)');
      lc.fillStyle = lg; lc.fillRect(0, 0, w, h);
      this.lowHealth = lh;
    }

    setLevel(level, variants) {
      this.level = level;
      this.vars = variants;
      this.ambient = level.env.ambient;
      this.fogDensity = level.env.fogDensity;
      this.fogColor = level.env.fogColor;
      this.fogStrength = level.env.fogStrength;
      this.fogPacked = U.rgba(
        Math.min(255, this.fogColor[0] * (0.35 + this.fogStrength * 0.65)),
        Math.min(255, this.fogColor[1] * (0.35 + this.fogStrength * 0.65)),
        Math.min(255, this.fogColor[2] * (0.35 + this.fogStrength * 0.65)), 255);
    }

    /* ---------------- camera projection helper ---------------- */
    _project(wx, wy, wz, cam) {
      const relX = wx - cam.x, relY = wy - cam.y;
      const invDet = 1 / (cam.planeX * cam.dirY - cam.dirX * cam.planeY);
      const tx = invDet * (cam.dirY * relX - cam.dirX * relY);
      const ty = invDet * (-cam.planeY * relX + cam.planeX * relY);
      if (ty <= 0.08) return null;
      return {
        tx, ty,
        x: this.w * 0.5 * (1 + tx / ty),
        y: cam.horizon - ((wz - 0.5) * cam.proj) / ty
      };
    }

    /* ============================================================ */
    /*  MAIN RENDER                                                 */
    /* ============================================================ */
    render(game) {
      const W = this.w, H = this.h, level = this.level, vars = this.vars, camIn = game.camera, p = game.player;
      if (!level) return;
      const dctx = this.dctx, sctx = this.sctx;
      const time = game.time;

      // ---- camera derived values ----
      const viewAngle = p.angle + camIn.shakeRot;
      const dirX = Math.cos(viewAngle), dirY = Math.sin(viewAngle);
      const planeLen = camIn.planeLen;
      const planeX = -dirY * planeLen, planeY = dirX * planeLen;
      const proj = W / (2 * planeLen);
      const horizon = H * 0.5 + camIn.pitch * H * 0.5 + camIn.bobY + camIn.kickY;
      const posX = p.x, posY = p.y;
      const cam = { x: posX, y: posY, dirX, dirY, planeX, planeY, proj, horizon };

      // ============================================================
      // 1) FLOOR + CEILING (per-pixel cast)
      // ============================================================
      const buf = this.buf, img = this.img;
      const rayDirX0 = dirX - planeX, rayDirY0 = dirY - planeY;
      const rayDirX1 = dirX + planeX, rayDirY1 = dirY + planeY;
      const invW = 1 / W;
      const LW = level.w, LH = level.h;
      const floorIndex = level.floorIndex, ceilIndex = level.ceilIndex;
      const texSet = vars.tex;
      const ambient = this.ambient, fogD = this.fogDensity;
      const fogPix = this.fogPacked;
      const halfH = H * 0.5;
      let rowOffset = 0;
      for (let y = 0; y < H; y++, rowOffset += W) {
        const pRow = y + 0.5 - horizon;
        if (pRow > -0.35 && pRow < 0.35) { buf.fill(fogPix, rowOffset, rowOffset + W); continue; }
        const isFloor = pRow > 0;
        const absP = isFloor ? pRow : -pRow;
        const rowDist = (0.5 * proj) / absP;
        const stepX = rowDist * (rayDirX1 - rayDirX0) * invW;
        const stepY = rowDist * (rayDirY1 - rayDirY0) * invW;
        let fx = posX + rowDist * rayDirX0;
        let fy = posY + rowDist * rayDirY0;
        // shade bucket for this row
        let f = ambient * Math.exp(-rowDist * fogD);
        if (f > 1) f = 1; else if (f < 0) f = 0;
        let sh = ((1 - f) * (N - 1)) | 0;
        if (sh < 0) sh = 0; else if (sh >= N) sh = N - 1;
        // advance pixel centres
        fx += stepX * 0.5; fy += stepY * 0.5;
        let lastTi = -1, texels = null;
        let o = rowOffset;
        if (isFloor) {
          for (let x = 0; x < W; x++, o++) {
            const cx = Math.floor(fx), cy = Math.floor(fy);
            if (cx >= 0 && cy >= 0 && cx < LW && cy < LH) {
              const ti = floorIndex[cy * LW + cx];
              if (ti !== lastTi) { lastTi = ti; texels = texSet[ti].pixels[sh]; }
              const tx = ((fx - cx) * 64) & 63, ty = ((fy - cy) * 64) & 63;
              buf[o] = texels[(ty << 6) | tx];
            } else { buf[o] = fogPix; lastTi = -1; }
            fx += stepX; fy += stepY;
          }
        } else {
          for (let x = 0; x < W; x++, o++) {
            const cx = Math.floor(fx), cy = Math.floor(fy);
            if (cx >= 0 && cy >= 0 && cx < LW && cy < LH) {
              const ti = ceilIndex[cy * LW + cx];
              if (ti !== lastTi) { lastTi = ti; texels = texSet[ti].pixels[sh]; }
              const tx = ((fx - cx) * 64) & 63, ty = ((fy - cy) * 64) & 63;
              buf[o] = texels[(ty << 6) | tx];
            } else { buf[o] = fogPix; lastTi = -1; }
            fx += stepX; fy += stepY;
          }
        }
      }
      sctx.putImageData(img, 0, 0);
      sctx.imageSmoothingEnabled = false;

      // ============================================================
      // 2) WALLS + DOORS (DDA)
      // ============================================================
      const zBuffer = this.zBuffer;
      const wallIndex = level.wallIndex, isDoor = level.isDoor, doors = level.doors;
      for (let x = 0; x < W; x++) {
        const camX = 2 * (x + 0.5) * invW - 1;
        const rdx = dirX + planeX * camX, rdy = dirY + planeY * camX;
        let mapX = Math.floor(posX), mapY = Math.floor(posY);
        const deltaX = rdx === 0 ? 1e30 : Math.abs(1 / rdx);
        const deltaY = rdy === 0 ? 1e30 : Math.abs(1 / rdy);
        let stepX, stepY, sideDistX, sideDistY;
        if (rdx < 0) { stepX = -1; sideDistX = (posX - mapX) * deltaX; } else { stepX = 1; sideDistX = (mapX + 1 - posX) * deltaX; }
        if (rdy < 0) { stepY = -1; sideDistY = (posY - mapY) * deltaY; } else { stepY = 1; sideDistY = (mapY + 1 - posY) * deltaY; }
        let hit = false, side = 0, perp = 0, tileIdx = -1, door = null, guard = 0;
        while (guard++ < 256) {
          if (sideDistX < sideDistY) { sideDistX += deltaX; mapX += stepX; side = 0; }
          else { sideDistY += deltaY; mapY += stepY; side = 1; }
          if (mapX < 0 || mapY < 0 || mapX >= LW || mapY >= LH) break;
          tileIdx = mapY * LW + mapX;
          if (wallIndex[tileIdx] >= 0) {
            if (isDoor[tileIdx]) {
              const d = doors.get(tileIdx);
              if (d && d.open >= 0.985) { continue; } // fully retracted: see through
              door = d; hit = true;
              break;
            }
            hit = true; break;
          }
        }
        if (!hit) { zBuffer[x] = 1e9; continue; }
        perp = side === 0 ? sideDistX - deltaX : sideDistY - deltaY;
        if (perp < 0.02) perp = 0.02;
        zBuffer[x] = perp;
        const lineH = proj / perp;
        let drawY = horizon - lineH * 0.5;
        let drawH = lineH;
        if (door) {
          const open = U.clamp(door.open, 0, 1);
          drawH = lineH * (1 - open * 0.965);
        }
        // texture coordinate
        let wallX = side === 0 ? posY + perp * rdy : posX + perp * rdx;
        wallX -= Math.floor(wallX);
        let texX = Math.floor(wallX * 64);
        if ((side === 0 && rdx > 0) || (side === 1 && rdy < 0)) texX = 63 - texX;
        if (texX < 0) texX = 0; else if (texX > 63) texX = 63;
        // shade
        let f = ambient * (side === 1 ? 0.82 : 1.0) * Math.exp(-perp * fogD);
        if (f > 1) f = 1; else if (f < 0) f = 0;
        let sh = ((1 - f) * (N - 1)) | 0;
        if (sh < 0) sh = 0; else if (sh >= N) sh = N - 1;
        const ti = wallIndex[tileIdx];
        const tex = texSet[ti].canvas[sh];
        if (drawH > 0.2) sctx.drawImage(tex, texX, 0, 1, 64, x, drawY, 1, drawH + 0.25);
      }

      // ============================================================
      // 3) BILLBOARDS + PARTICLES (depth-sorted)
      // ============================================================
      const drawables = [];
      const invDet = 1 / (planeX * dirY - dirX * planeY);
      function projectPoint(wx, wy) {
        const relX = wx - posX, relY = wy - posY;
        const tx = invDet * (dirY * relX - dirX * relY);
        const ty = invDet * (-planeY * relX + planeX * relY);
        if (ty <= 0.1) return null;
        return { tx, ty, x: W * 0.5 * (1 + tx / ty) };
      }

      // enemies
      if (game.enemies) {
        for (const e of game.enemies) {
          const meta = ZT.Art.getSprite(e.def.sprite).meta;
          const pr = projectPoint(e.x, e.y);
          if (!pr) continue;
          let worldH = e.def.worldH;
          let hover = e.def.zOffset || 0;
          if (e.alive) {
            if (e.def.floats) hover += Math.sin(time * 2.4 + e.phase) * 0.035;
          }
          drawables.push({
            type: 'sprite', key: e.def.sprite, frame: e.frame, tx: pr.tx, ty: pr.ty, sx: pr.x,
            worldH, bottomZ: hover, tint: e.hurtFlash > 0 ? Math.min(0.8, e.hurtFlash * 6) : 0
          });
        }
      }
      // items
      if (game.items) {
        for (const it of game.items) {
          if (!it.active) continue;
          const pr = projectPoint(it.x, it.y);
          if (!pr) continue;
          const meta = ZT.Art.getSprite(it.sprite).meta;
          const hover = 0.11 + Math.sin(time * 2.6 + it.phase) * 0.035;
          drawables.push({
            type: 'sprite', key: it.sprite, frame: 0, tx: pr.tx, ty: pr.ty, sx: pr.x,
            worldH: meta.worldH * 1.04, bottomZ: hover, tint: 0
          });
        }
      }
      // projectiles
      if (game.projectiles) {
        for (const prj of game.projectiles) {
          const pr = projectPoint(prj.x, prj.y);
          if (!pr) continue;
          // Projectiles collide with the player at close range; clip them before the
          // billboard fills the entire viewport for a frame.
          if (pr.ty < 0.46 * (prj.scale || 1)) continue;
          const meta = ZT.Art.getSprite(prj.sprite).meta;
          drawables.push({
            type: 'sprite', key: prj.sprite, frame: prj.friendly ? 0 : (Math.floor(time * 14 + prj.seed) & 1),
            tx: pr.tx, ty: pr.ty, sx: pr.x, worldH: meta.worldH * (prj.scale || 1), centerZ: prj.z, tint: 0
          });
        }
      }
      // particles
      if (game.particles) {
        for (const pt of game.particles) {
          if (pt.life <= 0) continue;
          const pr = projectPoint(pt.x, pt.y);
          if (!pr) continue;
          // Never let a particle right in front of the lens blow up into a screen-filling blob.
          if (pr.ty < 0.34) continue;
          const sy = horizon - ((pt.z - 0.5) * proj) / pr.ty;
          const sizePx = Math.min(H * 0.14, Math.max(1, (pt.size * proj) / pr.ty));
          if (pr.x + sizePx < 0 || pr.x - sizePx > W || sy + sizePx < 0 || sy - sizePx > H) continue;
          drawables.push({
            type: 'particle', tx: pr.tx, ty: pr.ty, sx: pr.x, sy, size: sizePx,
            color: pt.color, alpha: pt.alpha * Math.max(0, pt.life / pt.maxLife), glow: pt.glow,
            stretch: pt.stretch || 0
          });
        }
      }
      drawables.sort((a, b) => b.ty - a.ty);

      // draw loop
      for (const d of drawables) {
        if (d.type === 'sprite') {
          const ty = d.ty;
          if (ty < 0.12) continue;
          const spV = vars.sprite[d.key];
          if (!spV) continue;
          const fr = spV.frames[d.frame] || spV.frames[0];
          const srcW = fr.canvas[0].width, srcH = fr.canvas[0].height;
          const drawH = (d.worldH * proj) / ty;
          const drawW = drawH * (srcW / srcH);
          const left = d.sx - drawW * 0.5;
          let top;
          if (d.centerZ !== undefined) top = horizon - ((d.centerZ - 0.5) * proj) / ty - drawH * 0.5;
          else top = horizon + ((0.5 - d.bottomZ) * proj) / ty - drawH;
          if (left + drawW < 0 || left > W || top + drawH < 0 || top > H) continue;
          let f = ambient * Math.exp(-ty * fogD);
          if (f > 1) f = 1;
          let sh = ((1 - f) * (N - 1)) | 0;
          if (sh < 0) sh = 0; else if (sh >= N) sh = N - 1;
          const frameCanvas = fr.canvas[sh];
          const startX = Math.max(0, Math.floor(left));
          const endX = Math.min(W - 1, Math.ceil(left + drawW) - 1);
          // find contiguous visible spans against the wall z-buffer
          let x = startX;
          while (x <= endX) {
            while (x <= endX && zBuffer[x] <= ty - 0.015) x++;
            if (x > endX) break;
            const spanStart = x;
            while (x <= endX && zBuffer[x] > ty - 0.015) x++;
            const spanEnd = x - 1;
            const sx0 = ((spanStart - left) / drawW) * srcW;
            const sx1 = ((spanEnd + 1 - left) / drawW) * srcW;
            sctx.drawImage(frameCanvas, sx0, 0, Math.max(0.01, sx1 - sx0), srcH, spanStart, top, spanEnd - spanStart + 1, drawH);
            if (d.tint > 0) {
              sctx.save();
              sctx.globalAlpha = Math.min(0.75, d.tint);
              sctx.globalCompositeOperation = 'lighter';
              sctx.drawImage(fr.white, sx0, 0, Math.max(0.01, sx1 - sx0), srcH, spanStart, top, spanEnd - spanStart + 1, drawH);
              sctx.restore();
            }
          }
        } else if (d.type === 'particle') {
          const col = d.color;
          const cx = Math.floor(d.sx);
          if (cx < 0 || cx >= W) continue;
          if (zBuffer[cx] < d.ty - 0.02) continue;
          const al = U.clamp(d.alpha, 0, 1);
          if (al <= 0.01) continue;
          sctx.globalAlpha = 1;
          sctx.globalCompositeOperation = d.glow ? 'lighter' : 'source-over';
          sctx.fillStyle = 'rgba(' + col[0] + ',' + col[1] + ',' + col[2] + ',' + al.toFixed(3) + ')';
          const r = d.size;
          if (d.stretch > 0 && d.glow) {
            // streak along screen Y (sparks/explosion bits)
            sctx.fillRect(Math.round(d.sx - r * 0.5), Math.round(d.sy - r * (1 + d.stretch)), Math.max(1, Math.round(r)), Math.max(1, Math.round(r * (1 + d.stretch * 2))));
          } else if (r < 1.6) {
            sctx.fillRect(Math.round(d.sx - r * 0.5), Math.round(d.sy - r * 0.5), Math.max(1, Math.round(r)), Math.max(1, Math.round(r)));
          } else {
            sctx.beginPath();
            sctx.arc(d.sx, d.sy, r, 0, TAU);
            sctx.fill();
          }
        }
      }
      sctx.globalCompositeOperation = 'source-over';
      sctx.globalAlpha = 1;

      // ============================================================
      // 4) TRACERS (drawn over the 3D scene, under the weapon)
      // ============================================================
      if (game.tracers && game.tracers.length) {
        for (const tr of game.tracers) {
          if (tr.life <= 0) continue;
          const a = this._project(tr.x1, tr.y1, tr.z1, cam);
          const b = this._project(tr.x2, tr.y2, tr.z2, cam);
          if (!a || !b) continue;
          const k = U.clamp(tr.life / tr.maxLife, 0, 1);
          sctx.save();
          sctx.globalCompositeOperation = 'lighter';
          sctx.strokeStyle = 'rgba(' + tr.color[0] + ',' + tr.color[1] + ',' + tr.color[2] + ',' + (0.75 * k).toFixed(3) + ')';
          sctx.lineWidth = (tr.width || 1) * k + 0.5;
          sctx.beginPath(); sctx.moveTo(a.x, a.y); sctx.lineTo(b.x, b.y); sctx.stroke();
          sctx.strokeStyle = 'rgba(255,255,255,' + (0.55 * k).toFixed(3) + ')';
          sctx.lineWidth = Math.max(0.6, (tr.width || 1) * 0.4);
          sctx.beginPath(); sctx.moveTo(a.x, a.y); sctx.lineTo(b.x, b.y); sctx.stroke();
          sctx.restore();
        }
      }

      // ============================================================
      // 5) COMPOSITE TO DISPLAY + POST + VIEWMODEL
      // ============================================================
      dctx.globalCompositeOperation = 'source-over';
      dctx.globalAlpha = 1;
      dctx.imageSmoothingEnabled = false;
      dctx.drawImage(this.scene, 0, 0);

      // muzzle flash ambient light on the world (before weapon)
      const mf = camIn.muzzleFlash;
      if (mf > 0.01 && game.weapon) {
        const vm = ZT.Art.viewmodels[game.weapon.id];
        if (vm) {
          const rgb = U.hexToRgb(vm.glow);
          const g = dctx.createRadialGradient(W * 0.5, H * 0.62, 0, W * 0.5, H * 0.62, W * 0.55);
          g.addColorStop(0, 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',' + (0.30 * mf).toFixed(3) + ')');
          g.addColorStop(0.45, 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',' + (0.10 * mf).toFixed(3) + ')');
          g.addColorStop(1, 'rgba(0,0,0,0)');
          dctx.save();
          dctx.globalCompositeOperation = 'lighter';
          dctx.fillStyle = g; dctx.fillRect(0, 0, W, H);
          dctx.restore();
        }
      }

      // weapon viewmodel
      if (game.weapon && camIn.showWeapon !== false) {
        this._drawWeapon(dctx, game, cam);
      }

      // sniper scope overlay
      if (camIn.scopeK > 0.01) this._drawScope(dctx, camIn.scopeK);

      // hazard tint
      if (camIn.acidFlash > 0.01) {
        dctx.save();
        dctx.fillStyle = 'rgba(70,255,140,' + (0.22 * Math.min(1, camIn.acidFlash)).toFixed(3) + ')';
        dctx.fillRect(0, 0, W, H);
        dctx.restore();
      }

      // damage / low-health vignette
      const hpFrac = game.player.hp / game.player.maxHp;
      if (hpFrac < 0.34 && game.player.alive) {
        const pulse = 0.5 + 0.5 * Math.sin(time * (4.2 + (0.34 - hpFrac) * 8));
        dctx.save();
        dctx.globalAlpha = U.clamp((0.34 - hpFrac) / 0.34 * 0.8 + pulse * 0.18, 0, 0.95);
        dctx.drawImage(this.lowHealth, 0, 0);
        dctx.restore();
      }
      // vignette
      dctx.drawImage(this.vignette, 0, 0);

      // hurt flash (red edges)
      if (camIn.hurtFlash > 0.01) {
        dctx.save();
        dctx.globalAlpha = Math.min(0.85, camIn.hurtFlash);
        dctx.drawImage(this.lowHealth, 0, 0);
        dctx.restore();
      }

      // dying fade
      if (game.overlayFade > 0) {
        dctx.fillStyle = 'rgba(3,5,8,' + Math.min(1, game.overlayFade).toFixed(3) + ')';
        dctx.fillRect(0, 0, W, H);
      }
    }

    /* ============================================================ */
    /*  VIEWMODEL + MUZZLE FLASH                                    */
    /* ============================================================ */
    _drawWeapon(dctx, game, cam) {
      const W = this.w, H = this.h, c = game.camera, wpn = game.weapon;
      const vm = ZT.Art.viewmodels[wpn.id];
      if (!vm) return;
      const aimK = c.aimK;
      const S = (H / 155) * (1 + aimK * 0.05);
      const vmW = vm.w * S, vmH = vm.h * S;
      const bobX = Math.sin(c.bobPhase) * c.bobAmp * W * 0.011;
      const bobY = Math.abs(Math.cos(c.bobPhase)) * c.bobAmp * H * 0.014;
      const swayX = c.swayX * W * 0.018;
      const swayY = c.swayY * H * 0.014;
      const lower = U.clamp(c.weaponLower, 0, 1);
      const recoil = c.recoil || 0;
      const baseX = W * 0.5 - vm.muzzle[0] * S - (1 - aimK) * vmW * 0.115;
      const baseY = H - vmH * 0.72;
      let x = baseX + bobX + swayX + recoil * S * 2.0;
      let y = baseY + bobY + swayY + recoil * S * 4.2 + lower * H * 0.42;
      const rot = lower * 0.42 + recoil * 0.02;
      const flash = c.muzzleFlash;

      if (rot > 0.002 && lower > 0.02) {
        dctx.save();
        const px = x + vmW * 0.55, py = y + vmH * 0.95;
        dctx.translate(px, py); dctx.rotate(rot); dctx.translate(-px, -py);
        dctx.imageSmoothingEnabled = false;
        dctx.drawImage(vm.canvas, Math.round(x), Math.round(y), vmW, vmH);
        dctx.restore();
      } else {
        dctx.save();
        dctx.imageSmoothingEnabled = false;
        dctx.drawImage(vm.canvas, x, y, vmW, vmH);
        dctx.restore();
        if (flash > 0.01) {
          const mx = x + vm.muzzle[0] * S + c.muzzleJitterX * S * 3;
          const my = y + vm.muzzle[1] * S + c.muzzleJitterY * S * 3;
          this._drawMuzzleFlash(dctx, mx, my, (vm.flashSize || 24) * S * (0.75 + flash * 0.5), vm.glow, c.flashSeed, flash);
        }
      }
    }

    _drawMuzzleFlash(ctx, mx, my, size, glowHex, seed, power) {
      const rgb = U.hexToRgb(glowHex);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(mx, my, 0, mx, my, size * 1.45);
      g.addColorStop(0, 'rgba(255,248,225,' + (0.95 * power).toFixed(3) + ')');
      g.addColorStop(0.28, 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',' + (0.62 * power).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(mx, my, size * 1.45, 0, TAU); ctx.fill();
      ctx.translate(mx, my);
      const rng = U.rng((seed | 0) * 7919 + 17);
      ctx.rotate((seed % 32) / 32 * TAU);
      const spikes = 5;
      for (let i = 0; i < spikes; i++) {
        const ang = (i / spikes) * TAU + (rng() - 0.5) * 0.5;
        const len = size * (0.62 + rng() * 0.72);
        const wid = size * 0.13;
        ctx.save(); ctx.rotate(ang);
        ctx.fillStyle = 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',' + (0.72 * power).toFixed(3) + ')';
        ctx.beginPath(); ctx.moveTo(0, -wid); ctx.lineTo(len, 0); ctx.lineTo(0, wid); ctx.closePath(); ctx.fill();
        ctx.fillStyle = 'rgba(255,244,214,' + (0.86 * power).toFixed(3) + ')';
        ctx.beginPath(); ctx.moveTo(0, -wid * 0.42); ctx.lineTo(len * 0.58, 0); ctx.lineTo(0, wid * 0.42); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = 'rgba(255,252,240,' + (0.9 * power).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(0, 0, size * 0.16, 0, TAU); ctx.fill();
      ctx.restore();
    }

    _drawScope(ctx, k) {
      const W = this.w, H = this.h, cx = W * 0.5, cy = H * 0.5, R = H * 0.445;
      ctx.save();
      // darken outside the lens
      ctx.fillStyle = 'rgba(2,5,8,' + (0.86 * k).toFixed(3) + ')';
      ctx.beginPath();
      ctx.rect(0, 0, W, H);
      ctx.arc(cx, cy, R, 0, TAU, true);
      ctx.fill('evenodd');
      // lens rim
      ctx.strokeStyle = 'rgba(79,208,255,' + (0.55 * k).toFixed(3) + ')';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(cx, cy, R - 1, 0, TAU); ctx.stroke();
      ctx.strokeStyle = 'rgba(5,12,18,' + (0.9 * k).toFixed(3) + ')';
      ctx.lineWidth = 6;
      ctx.beginPath(); ctx.arc(cx, cy, R + 4, 0, TAU); ctx.stroke();
      // lens vignette
      const g = ctx.createRadialGradient(cx, cy, R * 0.62, cx, cy, R);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, 'rgba(0,6,12,' + (0.55 * k).toFixed(3) + ')');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.fill();
      // crosshair
      ctx.strokeStyle = 'rgba(150,235,255,' + (0.75 * k).toFixed(3) + ')';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx - R * 0.85, cy); ctx.lineTo(cx - 10, cy);
      ctx.moveTo(cx + 10, cy); ctx.lineTo(cx + R * 0.85, cy);
      ctx.moveTo(cx, cy - R * 0.85); ctx.lineTo(cx, cy - 10);
      ctx.moveTo(cx, cy + 10); ctx.lineTo(cx, cy + R * 0.85);
      ctx.stroke();
      ctx.fillStyle = 'rgba(200,250,255,' + (0.9 * k).toFixed(3) + ')';
      ctx.fillRect(cx - 1, cy - 1, 2, 2);
      // ticks
      for (let i = 1; i <= 3; i++) {
        const y = cy + i * R * 0.14;
        ctx.fillRect(cx - 4, y, 9, 1);
      }
      ctx.restore();
    }
  }

  ZT.Renderer = Renderer;
})();
