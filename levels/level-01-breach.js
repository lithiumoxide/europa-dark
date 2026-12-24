/*
 * CAMPAIGN LEVEL 01 — BREACH POINT
 * Pure data. The engine compiles rows + tiles + entity lists on registration.
 * Tiles: # hull | = hull_light | - hull_dark | E emblem wall | L lab wall
 *        D door | R red door | g grate | X exit pad | . floor
 */
ZT.Levels.register({
  schema: 1,
  id: 'breach-point',
  name: 'Breach Point',
  sector: 'EUROPA-1 // DECK 01 — DOCKING BAY 7',
  codename: 'COLD ENTRY',
  threat: 2,
  parTime: 210,
  music: 'europa',
  briefing: [
    'Europa-1 has gone dark. Forty minutes ago something boarded the flagship through the forward docking ring. Almost nobody answered the distress call.',
    'You are the first boot through Docking Bay 7. Push through the cargo spine, recover a red clearance card from the hold, and reach the lower lift.',
    'The lift stays sealed while any hostile on this deck is still breathing. Watch your corners, use the crates, and do not waste ammunition.'
  ],
  environment: {
    floor: 'floor_metal', ceiling: 'ceil_metal',
    ambient: 0.86, fogColor: [8, 15, 24], fogDensity: 0.068, fogStrength: 0.6
  },
  tiles: {
    '#': 'hull', '=': 'hull_light', '-': 'hull_dark', 'E': 'emblem', 'L': 'lab',
    'D': 'door', 'R': 'door_red', 'g': 'grate', 'X': 'exit', '.': 'plain'
  },
  rows: [
    '##EEEEEEEE=###==============',
    '=..........###=............=',
    '=..........###=............=',
    '=..........=..D...--.......=',
    '=..........D.g=...--.......=',
    '=......-...=..=.......--...=',
    '=......-...=..D.......--...=',
    '=......-...=..=............=',
    '=..........=..==============',
    '=..........=..=#############',
    '#===========..=============#',
    '#####......................#',
    '#####......................#',
    '#---=D===========D======R===',
    '#-.......--###L.....==.....=',
    '#-.......--###L.....==.....=',
    '#-.......--###L.....==.XXX.=',
    '#-.......--###L.....==.XXX.=',
    '#-.......--###L.....==.....=',
    '#-.......--###L.....==.....=',
    '#----------##########======='
  ],
  start: { x: 3.5, y: 4.5, angle: 0 },
  enemies: [
    { kind: 'trooper', x: 8.5, y: 3.5 }, { kind: 'skitter', x: 12.5, y: 8.5 },
    { kind: 'trooper', x: 17.5, y: 2.5 }, { kind: 'trooper', x: 24.5, y: 4.5 },
    { kind: 'skitter', x: 23.0, y: 2.5 }, { kind: 'skitter', x: 20.5, y: 6.5 },
    { kind: 'trooper', x: 3.5, y: 15.5 }, { kind: 'skitter', x: 6.5, y: 17.5 },
    { kind: 'trooper', x: 17.5, y: 17.5 }, { kind: 'skitter', x: 16.5, y: 15.5 },
    { kind: 'trooper', x: 23.0, y: 15.5 }, { kind: 'skitter', x: 25.5, y: 18.5 }
  ],
  items: [
    { kind: 'ammo_rifle', x: 9.5, y: 2.5 }, { kind: 'medkit', x: 2.5, y: 8.5 },
    { kind: 'ammo_rifle', x: 13.5, y: 10.5 }, { kind: 'key_red', x: 25.5, y: 2.5 },
    { kind: 'weapon_rifle', x: 16.5, y: 1.5 }, { kind: 'armor', x: 25.5, y: 6.5 },
    { kind: 'ammo_shells', x: 15.5, y: 5.5 }, { kind: 'armor', x: 3.5, y: 18.5 },
    { kind: 'ammo_shells', x: 7.5, y: 18.5 }, { kind: 'medkit', x: 7.5, y: 15.5 },
    { kind: 'weapon_shotgun', x: 4.5, y: 16.5 }, { kind: 'medkit', x: 15.5, y: 14.5 },
    { kind: 'medkit', x: 19.5, y: 18.5 }, { kind: 'ammo_rifle', x: 19.5, y: 14.5 },
    { kind: 'armor', x: 15.5, y: 18.5 }, { kind: 'ammo_shells', x: 26.5, y: 11.5 },
    { kind: 'ammo_rifle', x: 6.5, y: 12.5 }, { kind: 'medkit', x: 22.5, y: 18.5 },
    { kind: 'armor', x: 26.5, y: 14.5 }
  ]
});
