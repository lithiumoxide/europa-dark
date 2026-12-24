/*
 * ZERO TOLERANCE // EUROPA-1 — engine/loadout.js
 * Engine-side gameplay rules: operatives, weapons, pickups and enemy archetypes.
 * Levels only refer to these by id (weapon/item/enemy "kind").
 */
(function () {
  'use strict';
  const ZT = window.ZT;
  const U = ZT.Util;

  ZT.WEAPON_ORDER = ['pistol', 'rifle', 'shotgun', 'rail', 'plasma'];

  ZT.WEAPONS = {
    pistol: {
      id: 'pistol', slot: 1, name: 'P-9 LANCE', short: 'LANCE', kind: 'SIDEARM',
      mag: 12, maxReserve: Infinity, damage: 26, interval: 0.24, auto: false,
      pellets: 1, spread: 0.012, aimSpread: 0.004, moveSpread: 0.014, reload: 0.8,
      range: 34, zoomPlane: 0.72, kick: 1.0, falloff: 0, pierce: 0, scope: false,
      sfx: 'pistol', color: '#4fe3d4',
      desc: 'Standard-issue sidearm. Accurate, infinite reserve, never lets you down.'
    },
    rifle: {
      id: 'rifle', slot: 2, name: 'AR-40 VECTOR', short: 'VECTOR', kind: 'ASSAULT RIFLE',
      mag: 30, maxReserve: 360, damage: 15, interval: 0.095, auto: true,
      pellets: 1, spread: 0.026, aimSpread: 0.012, moveSpread: 0.012, reload: 1.45,
      range: 42, zoomPlane: 0.7, kick: 0.55, falloff: 0, pierce: 0, scope: false,
      sfx: 'rifle', color: '#ffb347',
      desc: 'Full-auto carbine with holographic sight. Good at every range.'
    },
    shotgun: {
      id: 'shotgun', slot: 3, name: 'SG-12 BREACHER', short: 'BREACHER', kind: 'COMBAT SHOTGUN',
      mag: 6, maxReserve: 96, damage: 9, interval: 0.78, auto: false,
      pellets: 8, spread: 0.125, aimSpread: 0.085, moveSpread: 0.012, reload: 1.75,
      range: 17, zoomPlane: 0.77, kick: 1.7, falloff: 6, pierce: 0, scope: false,
      sfx: 'shotgun', color: '#ff7a3a',
      desc: 'Eight-pellet pump shotgun. Devastating in corridors, weak at distance.'
    },
    rail: {
      id: 'rail', slot: 4, name: 'RG-9 RAILSPIKE', short: 'RAILSPIKE', kind: 'PRECISION RAILGUN',
      mag: 4, maxReserve: 60, damage: 110, interval: 0.92, auto: false,
      pellets: 1, spread: 0.002, aimSpread: 0.0008, moveSpread: 0.01, reload: 1.7,
      range: 52, zoomPlane: 0.46, kick: 1.8, falloff: 0, pierce: 3, scope: true,
      sfx: 'rail', color: '#55c8ff',
      desc: 'Scoped magnetic railgun. Hold RMB to zoom; shots pierce up to three targets.'
    },
    plasma: {
      id: 'plasma', slot: 5, name: 'PC-7 HYDRA', short: 'HYDRA', kind: 'PLASMA CANNON',
      mag: 3, maxReserve: 36, damage: 60, interval: 1.0, auto: false,
      pellets: 1, spread: 0.012, aimSpread: 0.006, moveSpread: 0.008, reload: 2.1,
      range: 44, zoomPlane: 0.76, kick: 2.0, falloff: 0, pierce: 0, scope: false,
      projectile: true, projSpeed: 11.5, projRadius: 0.16, splash: 70, splashRadius: 1.9,
      sfx: 'plasma', color: '#7dff9a',
      desc: 'Heavy plasma launcher. Slow orbs detonate with a wide splash radius.'
    }
  };
  for (const id of ZT.WEAPON_ORDER) ZT.WEAPONS[id].index = ZT.WEAPON_ORDER.indexOf(id);

  ZT.OPERATIVES = [
    {
      id: 'voss', num: '01', callsign: 'VOSS', role: 'ASSAULT', accent: '#ffb347',
      hp: 120, armor: 0, speed: 1.0, reloadMul: 1.0, healMul: 1.0,
      loadout: { rifle: 90 }, primary: 'rifle',
      tags: ['BALANCED', 'SUSTAINED FIRE'],
      passive: 'NO SECOND CHANCES — Standard loadout, no modifiers. Does everything well.',
      bio: 'Ex-orbital marine. Breaks defensive lines for a living and has the scars to prove it.',
      stats: { VITALS: 120, SPEED: 100, ARMOR: 0, TECH: 70 },
      portrait: { armor: '#34596b', armorHi: '#6b9caf', armorLo: '#10222b', helmet: '#466f82', helmetMid: '#2b4856', helmetLo: '#13242c', helmetHi: '#8bb6c8', visor: '#ffb347', bgTop: '#1b2d3a', bgBot: '#080f15' }
    },
    {
      id: 'kestrel', num: '02', callsign: 'KESTREL', role: 'SCOUT', accent: '#9be564',
      hp: 90, armor: 0, speed: 1.18, reloadMul: 0.9, healMul: 1.0,
      loadout: { shotgun: 24, rifle: 30 }, primary: 'shotgun',
      tags: ['FAST', 'CQC'],
      passive: 'FLEET FOOT — 18% faster movement and quicker weapon swaps.',
      bio: 'Recon specialist who treats every firefight like a footrace. Gets in first, leaves last.',
      stats: { VITALS: 90, SPEED: 118, ARMOR: 0, TECH: 80 },
      portrait: { armor: '#455a40', armorHi: '#82a273', armorLo: '#18241a', helmet: '#5b7654', helmetMid: '#3b5038', helmetLo: '#1b281b', helmetHi: '#a8d19c', visor: '#a8ff78', bgTop: '#1c2d20', bgBot: '#080f0b' }
    },
    {
      id: 'brick', num: '03', callsign: 'BRICK', role: 'HEAVY', accent: '#ff7a4d',
      hp: 140, armor: 40, speed: 0.88, reloadMul: 1.08, healMul: 1.0,
      loadout: { plasma: 9, shotgun: 12 }, primary: 'plasma',
      tags: ['ARMORED', 'EXPLOSIVE'],
      passive: 'BULWARK — Starts with 40 armor and 140 vitals. Slower on foot.',
      bio: 'Walking siege platform. If the room needs clearing, Brick is already in it.',
      stats: { VITALS: 140, SPEED: 88, ARMOR: 40, TECH: 55 },
      portrait: { armor: '#5c3d3c', armorHi: '#a27672', armorLo: '#241516', helmet: '#70504c', helmetMid: '#4b3533', helmetLo: '#211516', helmetHi: '#b48c86', visor: '#ff8a4a', bgTop: '#2d1c1f', bgBot: '#0f090a' }
    },
    {
      id: 'morrow', num: '04', callsign: 'MORROW', role: 'TECH', accent: '#55c8ff',
      hp: 95, armor: 35, speed: 1.04, reloadMul: 0.78, healMul: 1.0,
      loadout: { rail: 16 }, primary: 'rail',
      tags: ['PRECISION', 'SYSTEMS'],
      passive: 'OVERCLOCK — Reloads 22% faster. Starts with armor and the RG-9 Railspike.',
      bio: 'Europa-1 systems engineer. Knows every conduit on the ship; shoots like she built the gun.',
      stats: { VITALS: 95, SPEED: 104, ARMOR: 35, TECH: 100 },
      portrait: { armor: '#384d76', armorHi: '#7b9bd1', armorLo: '#111b30', helmet: '#486292', helmetMid: '#2e436a', helmetLo: '#131f35', helmetHi: '#8fb5e4', visor: '#62d4ff', bgTop: '#17233e', bgBot: '#070c17' }
    },
    {
      id: 'talon', num: '05', callsign: 'TALON', role: 'MEDIC', accent: '#7dffc8',
      hp: 105, armor: 15, speed: 1.06, reloadMul: 1.0, healMul: 1.5,
      loadout: { rifle: 60, shotgun: 16 }, primary: 'rifle',
      tags: ['SUPPORT', 'VERSATILE'],
      passive: 'TRAUMA KIT — Medkits restore 50% more vitals. Carries rifle and shotgun.',
      bio: 'Squad corpsman with a rifle. Keeps the team breathing; when the team is gone, keeps herself breathing.',
      stats: { VITALS: 105, SPEED: 106, ARMOR: 15, TECH: 85 },
      portrait: { armor: '#365b54', armorHi: '#7ba99f', armorLo: '#10231f', helmet: '#47736b', helmetMid: '#2e504a', helmetLo: '#122622', helmetHi: '#8fc5b9', visor: '#8cffd4', bgTop: '#132a2a', bgBot: '#060f0f' }
    }
  ];

  ZT.PICKUPS = {
    medkit: { name: 'MEDKIT', short: '+VITALS', sprite: 'pickup_medkit', sfx: 'pickup_health', color: '#65e07a' },
    armor: { name: 'ARMOR PLATE', short: '+ARMOR', sprite: 'pickup_armor', sfx: 'pickup_armor', color: '#55c8ff' },
    key_red: { name: 'RED KEYCARD', short: 'RED KEY', sprite: 'pickup_key_red', sfx: 'pickup_key', color: '#ff4d3d' },
    key_blue: { name: 'BLUE KEYCARD', short: 'BLUE KEY', sprite: 'pickup_key_blue', sfx: 'pickup_key', color: '#4d9bff' },
    key_gold: { name: 'GOLD KEYCARD', short: 'GOLD KEY', sprite: 'pickup_key_gold', sfx: 'pickup_key', color: '#ffd04d' },
    ammo_rifle: { name: 'RIFLE AMMO', short: 'ROUNDS', sprite: 'pickup_ammo_rifle', sfx: 'pickup_ammo', color: '#ffb347', ammoKey: 'rifle', amount: 30 },
    ammo_shells: { name: 'SHELL BOX', short: 'SHELLS', sprite: 'pickup_ammo_shells', sfx: 'pickup_ammo', color: '#ff7a3a', ammoKey: 'shotgun', amount: 8 },
    ammo_rail: { name: 'RAIL CELLS', short: 'RAIL CELLS', sprite: 'pickup_ammo_rail', sfx: 'pickup_ammo', color: '#55c8ff', ammoKey: 'rail', amount: 5 },
    ammo_cells: { name: 'PLASMA CELLS', short: 'PLASMA CELLS', sprite: 'pickup_ammo_cells', sfx: 'pickup_ammo', color: '#7dff9a', ammoKey: 'plasma', amount: 4 },
    weapon_rifle: { name: 'AR-40 VECTOR', short: 'VECTOR', sprite: 'pickup_weapon_rifle', sfx: 'pickup_weapon', color: '#ffb347', weapon: 'rifle', addReserve: 30 },
    weapon_shotgun: { name: 'SG-12 BREACHER', short: 'BREACHER', sprite: 'pickup_weapon_shotgun', sfx: 'pickup_weapon', color: '#ff7a3a', weapon: 'shotgun', addReserve: 8 },
    weapon_rail: { name: 'RG-9 RAILSPIKE', short: 'RAILSPIKE', sprite: 'pickup_weapon_rail', sfx: 'pickup_weapon', color: '#55c8ff', weapon: 'rail', addReserve: 5 },
    weapon_plasma: { name: 'PC-7 HYDRA', short: 'HYDRA', sprite: 'pickup_weapon_plasma', sfx: 'pickup_weapon', color: '#7dff9a', weapon: 'plasma', addReserve: 4 }
  };

  ZT.ENEMIES = {
    skitter: {
      kind: 'skitter', name: 'SKITTER', sprite: 'enemy_skitter', worldH: 0.66, zOffset: 0, floats: false,
      hp: 34, speed: 3.45, radius: 0.3, melee: true, meleeRange: 0.95, damage: 11, windup: 0.2, cooldown: 0.85,
      sight: 10, score: 100, dropChance: 0.12, dropTable: ['ammo_shells', 'medkit', 'ammo_rifle'],
      blood: [170, 80, 210], alertSfx: 'skitter_screech', fireSfx: 'skitter_screech', walkRate: 12, hitSfx: 'enemy_hurt'
    },
    trooper: {
      kind: 'trooper', name: 'INFECTED TROOPER', sprite: 'enemy_trooper', worldH: 0.86, zOffset: 0, floats: false,
      hp: 60, speed: 1.95, radius: 0.32, ranged: true, range: 12.5, preferredMin: 3.6, preferredMax: 7.5,
      windup: 0.38, cooldown: 1.55, sight: 12.5, score: 150, dropChance: 0.16, dropTable: ['ammo_rifle', 'medkit', 'ammo_shells'],
      projectile: { sprite: 'proj_bolt', speed: 10.5, damage: 8, radius: 0.13, z: 0.47, scale: 1.0, spread: 0.035 },
      blood: [210, 76, 55], alertSfx: 'enemy_alert', fireSfx: 'enemy_bolt', walkRate: 5.5, hitSfx: 'enemy_hurt'
    },
    spitter: {
      kind: 'spitter', name: 'SPITTER', sprite: 'enemy_spitter', worldH: 0.9, zOffset: 0.14, floats: true,
      hp: 52, speed: 1.45, radius: 0.34, ranged: true, range: 11.5, preferredMin: 4.2, preferredMax: 8.6,
      windup: 0.55, cooldown: 1.9, sight: 11.5, score: 200, dropChance: 0.2, dropTable: ['ammo_cells', 'medkit', 'ammo_rail', 'armor'],
      projectile: { sprite: 'proj_acid', speed: 6.4, damage: 13, radius: 0.2, z: 0.5, scale: 1.05, spread: 0.03, splash: 7, splashRadius: 1.5 },
      blood: [96, 200, 96], alertSfx: 'skitter_screech', fireSfx: 'enemy_acid', walkRate: 4, hitSfx: 'enemy_hurt'
    },
    brute: {
      kind: 'brute', name: 'BRUTE', sprite: 'enemy_brute', worldH: 1.14, zOffset: 0, floats: false,
      hp: 210, speed: 1.7, radius: 0.42, melee: true, meleeRange: 1.35, damage: 26, windup: 0.32, cooldown: 1.25,
      sight: 11.5, score: 400, dropChance: 0.9, dropTable: ['medkit', 'armor', 'ammo_shells'],
      blood: [200, 58, 78], alertSfx: 'brute_growl', fireSfx: 'brute_growl', walkRate: 3.2, hitSfx: 'enemy_hurt'
    },
    warden: {
      kind: 'warden', name: 'THE WARDEN', sprite: 'enemy_warden', worldH: 1.74, zOffset: 0.2, floats: true, boss: true,
      hp: 1250, speed: 1.15, radius: 0.55, ranged: true, range: 17, preferredMin: 4.6, preferredMax: 10.5,
      windup: 0.55, cooldown: 1.45, sight: 24, score: 2500, dropChance: 0, dropTable: [],
      projectile: { sprite: 'proj_boss', speed: 5.8, damage: 12, radius: 0.22, z: 0.56, scale: 1.25, spread: 0.02, fan: 5, fanSpread: 0.36 },
      melee: true, meleeRange: 1.8, damage: 20, meleeWindup: 0.36,
      summonEvery: 9.5, summonCount: 2, summonKind: 'skitter',
      blood: [235, 92, 205], alertSfx: 'enemy_boss', fireSfx: 'enemy_boss', walkRate: 3, hitSfx: 'enemy_hurt'
    }
  };

  /* ------------------------------------------------------------------ */
  /*  Operative state helpers (loadout carried between missions)         */
  /* ------------------------------------------------------------------ */
  ZT.findOperative = function (id) { return ZT.OPERATIVES.find((o) => o.id === id) || ZT.OPERATIVES[0]; };

  ZT.createOperativeState = function (op) {
    const weapons = {};
    for (const id of ZT.WEAPON_ORDER) {
      const def = ZT.WEAPONS[id];
      weapons[id] = { unlocked: false, mag: 0, reserve: 0 };
    }
    weapons.pistol = { unlocked: true, mag: ZT.WEAPONS.pistol.mag, reserve: Infinity };
    for (const id of Object.keys(op.loadout || {})) {
      if (!ZT.WEAPONS[id]) continue;
      const def = ZT.WEAPONS[id];
      weapons[id] = { unlocked: true, mag: def.mag, reserve: op.loadout[id] };
    }
    let weaponIndex = ZT.WEAPON_ORDER.indexOf(op.primary || 'pistol');
    if (weaponIndex < 0 || !weapons[ZT.WEAPON_ORDER[weaponIndex]].unlocked) weaponIndex = 0;
    return { id: op.id, hp: op.hp, armor: op.armor, weapons, weaponIndex };
  };

  ZT.normalizeOperativeState = function (state, op) {
    op = op || ZT.findOperative(state && state.id);
    const fresh = ZT.createOperativeState(op);
    if (!state || typeof state !== 'object') return fresh;
    const out = fresh;
    out.id = op.id;
    out.hp = U.clamp(Number(state.hp), 1, op.hp) || op.hp;
    out.armor = U.clamp(Number(state.armor) || 0, 0, 100);
    if (state.weapons) {
      for (const id of ZT.WEAPON_ORDER) {
        const src = state.weapons[id], def = ZT.WEAPONS[id];
        if (!src) continue;
        if (id === 'pistol') { out.weapons.pistol.unlocked = true; out.weapons.pistol.reserve = Infinity; out.weapons.pistol.mag = U.clamp(Number(src.mag) || def.mag, 0, def.mag); continue; }
        if (!fresh.weapons[id].unlocked && src.unlocked) out.weapons[id] = { unlocked: true, mag: U.clamp(Number(src.mag) || 0, 0, def.mag), reserve: U.clamp(Number(src.reserve) || 0, 0, def.maxReserve) };
        else if (out.weapons[id].unlocked) {
          out.weapons[id].mag = U.clamp(Number(src.mag) || 0, 0, def.mag);
          if (src.reserve !== undefined && src.reserve !== null) out.weapons[id].reserve = U.clamp(Number(src.reserve) || 0, 0, def.maxReserve);
        }
      }
    }
    out.weaponIndex = U.clamp(Number(state.weaponIndex) || 0, 0, ZT.WEAPON_ORDER.length - 1);
    if (!out.weapons[ZT.WEAPON_ORDER[out.weaponIndex]].unlocked) out.weaponIndex = 0;
    return out;
  };

  // Deep copy safe for JSON (Infinity -> 'inf').
  ZT.serializeOperativeState = function (state) {
    const copy = U.deepClone(state);
    if (copy.weapons && copy.weapons.pistol) copy.weapons.pistol.reserve = 'inf';
    return copy;
  };
})();
