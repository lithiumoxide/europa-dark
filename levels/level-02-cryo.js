/*
 * CAMPAIGN LEVEL 02 — COLD STORAGE
 * Tiles: # hull | = hull_light | - hull_dark | L lab wall | C cryo wall
 *        l lab floor/ceiling | c cryo floor/ceiling | g grate
 *        D door | B blue door | X exit pad | . metal floor
 */
ZT.Levels.register({
  schema: 1,
  id: 'cold-storage',
  name: 'Cold Storage',
  sector: 'EUROPA-1 // DECK 03 — CRYO LABS',
  codename: 'SILENT THAW',
  threat: 3,
  parTime: 270,
  music: 'cryo',
  briefing: [
    'The cryo wing never lost power. That is the problem. Every stasis pod on Deck 03 is cycling open, and the crew inside came out wrong.',
    'The lab ring wraps a sunken cryo bay full of blind aisles. A blue clearance card is frozen somewhere near the north-east pods. The containment lift is sealed behind a blue lock on the south side.',
    'The infected are quicker than they look and some of them spit acid. Sidestep the green globes, and do not let the big one in containment get its hands on you.'
  ],
  environment: {
    floor: 'floor_metal', ceiling: 'ceil_metal',
    ambient: 0.8, fogColor: [9, 20, 34], fogDensity: 0.08, fogStrength: 0.62
  },
  tiles: {
    '#': 'hull', '=': 'hull_light', '-': 'hull_dark', 'L': 'lab', 'C': 'cryo',
    'l': { floor: 'floor_lab', ceiling: 'ceil_lab' },
    'c': { floor: 'floor_cryo', ceiling: 'ceil_cryo' },
    'g': 'grate', 'D': 'door', 'B': 'door_blue', 'X': 'exit', '.': 'plain'
  },
  rows: [
    '##############################',
    '#####LlllllllL#LllllllllL#####',
    '#####LlllllllL#LllllllllL#####',
    '#===LLLLLDLLLLLLLLLDLLLLLL==##',
    '#=........g..........g......##',
    '#=..........................##',
    '#=..C######D#######D#####C..##',
    '#=..CccccccccccccccccccccC..##',
    '#=..CccccccccccccccccccccC..##',
    '#=..CcccCCccccCCccccCCcccC..##',
    '#=.gDcccCCccccCCccccCCcccC..##',
    '#=..CccccccccccccccccccccD..##',
    '#=..CccccccCCccccCCccccccCg.##',
    '#=..CccccccCCccccCCccccccC..##',
    '#=..CccccccccccccccccccccC..##',
    '#=..CCCCDCCCCCCCCCCCDCCCCC..##',
    '#=...g..............g.......##',
    '#=..........................##',
    '#-===D==================B===##',
    '#-.......-#########LllllllllL#',
    '#-.......-#########LllllllllL#',
    '#-.......-#########LlllXXXllL#',
    '#-.......-#########LlllXXXllL#',
    '#-.......-#########LllllllllL#',
    '#---------####################'
  ],
  start: { x: 5.5, y: 21.5, angle: 270 },
  enemies: [
    { kind: 'trooper', x: 12.5, y: 16.5 }, { kind: 'skitter', x: 16.5, y: 17.5 },
    { kind: 'skitter', x: 2.5, y: 13.5 }, { kind: 'trooper', x: 3.0, y: 8.5 }, { kind: 'spitter', x: 8.5, y: 4.5 },
    { kind: 'trooper', x: 22.5, y: 5.5 }, { kind: 'spitter', x: 26.5, y: 8.5 },
    { kind: 'skitter', x: 11.5, y: 1.5 }, { kind: 'trooper', x: 21.5, y: 1.5 },
    { kind: 'skitter', x: 6.5, y: 7.5 }, { kind: 'trooper', x: 12.5, y: 8.5 },
    { kind: 'skitter', x: 10.5, y: 11.5 }, { kind: 'spitter', x: 18.5, y: 11.5 },
    { kind: 'trooper', x: 22.5, y: 7.5 }, { kind: 'skitter', x: 13.5, y: 13.5 },
    { kind: 'skitter', x: 19.5, y: 14.5 }, { kind: 'skitter', x: 6.5, y: 14.5 },
    { kind: 'brute', x: 24.5, y: 20.5, drop: 'medkit' }, { kind: 'trooper', x: 21.5, y: 22.5 }
  ],
  items: [
    { kind: 'medkit', x: 2.5, y: 22.5 }, { kind: 'ammo_shells', x: 7.5, y: 19.5 },
    { kind: 'ammo_rifle', x: 8.5, y: 22.5 }, { kind: 'armor', x: 14.5, y: 16.5 },
    { kind: 'medkit', x: 7.5, y: 1.5 }, { kind: 'ammo_rifle', x: 11.5, y: 2.5 },
    { kind: 'weapon_rail', x: 22.5, y: 2.5 }, { kind: 'armor', x: 16.5, y: 1.5 },
    { kind: 'key_blue', x: 23.5, y: 8.5 }, { kind: 'weapon_shotgun', x: 5.5, y: 8.5 },
    { kind: 'armor', x: 5.5, y: 13.5 }, { kind: 'medkit', x: 13.5, y: 11.5 },
    { kind: 'ammo_shells', x: 23.5, y: 14.5 }, { kind: 'ammo_rifle', x: 19.5, y: 7.5 },
    { kind: 'medkit', x: 15.5, y: 14.5 }, { kind: 'medkit', x: 27.5, y: 22.5 },
    { kind: 'armor', x: 20.5, y: 19.5 }, { kind: 'ammo_rail', x: 22.5, y: 19.5 },
    { kind: 'ammo_cells', x: 21.5, y: 23.5 }, { kind: 'ammo_rifle', x: 3.5, y: 15.5 },
    { kind: 'ammo_shells', x: 26.5, y: 16.5 }
  ]
});
