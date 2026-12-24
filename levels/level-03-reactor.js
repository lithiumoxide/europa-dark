/*
 * CAMPAIGN LEVEL 03 — REACTOR CORE
 * Tiles: # hull | = hull_light | - hull_dark | ^ reactor wall | T tech wall
 *        r reactor floor/ceiling | a acid pool (damaging) | h hazard plate (damaging)
 *        g grate | D door | G gold door | X exit pad | . metal floor
 */
ZT.Levels.register({
  schema: 1,
  id: 'reactor-core',
  name: 'Reactor Core',
  sector: 'EUROPA-1 // DECK 06 — REACTOR SPINE',
  codename: 'HOT ZONE',
  threat: 4,
  parTime: 330,
  music: 'reactor',
  briefing: [
    'The coolant loop is ruptured. Deck 06 is flooded with acid runoff and the reactor chamber is venting heat fast enough to cook a man in his armor.',
    'A gold clearance card is sitting on the far side of the core. The extraction lift is behind a gold lock on the south-east side, and the corridors around it are crawling with the infected.',
    'Use the maintenance bridges across the acid channels. Anything that stays in the green too long will burn through armor and skin alike. Medkits are scattered around the ring — find them.'
  ],
  environment: {
    floor: 'floor_metal', ceiling: 'ceil_metal',
    ambient: 0.8, fogColor: [22, 11, 9], fogDensity: 0.084, fogStrength: 0.6
  },
  tiles: {
    '#': 'hull', '=': 'hull_light', '-': 'hull_dark', '^': 'reactor', 'T': 'tech',
    'r': { floor: 'floor_reactor', ceiling: 'ceil_reactor' },
    'a': 'acid', 'h': 'hazard_floor', 'g': 'grate', 'D': 'door', 'G': 'door_gold', 'X': 'exit', '.': 'plain'
  },
  rows: [
    '##############################',
    '#####TrrrrrrT####TrrrrrrT#####',
    '#####TrrrrrrT####TrrrrrrT#####',
    '#=======D===========D========#',
    '#=...........g..........g...=#',
    '#=..........................=#',
    '#=..^^^^D^^^^^^^^^^^D^^^^^..=#',
    '#=..^rrrrrrrrrrrrrrrrrrrr^..=#',
    '#=..^rrrhrrrrrrrrrrrhrrrr^..=#',
    '#=.h^rrraaarraaaaarraarrr^..=#',
    '#=..^rrrrrrrrrrrrrrrrrrrr^..=#',
    '#=..Drrrrrrrrr^^rrrrrrrrrD..=#',
    '#=..^rrrrrrrrr^^rrrrrrrrr^..=#',
    '#=..^rrrrrrrrrrrrrrrrrrrr^..=#',
    '#=..^rrraaarraaaaarraarrr^..=#',
    '#=..^rrrhrrrrrrrrrrrhrrrr^..=#',
    '#=..^rrrrrrrrrrrrrrrrrrrr^..=#',
    '#=..^^^^D^^^^^^^^^^^D^^^^^..=#',
    '#=....g..........h..........=#',
    '#=......g.h.........g.......=#',
    '#-==D========D==========G===##',
    '#-......--.......=##=.......=#',
    '#-......--.......=##=.......=#',
    '#-......--.......=##=..XXX..=#',
    '#-......--.......=##=..XXX..=#',
    '#-######-###########=#######=#'
  ],
  start: { x: 4.5, y: 23.5, angle: 270 },
  enemies: [
    { kind: 'trooper', x: 10.5, y: 18.5 }, { kind: 'spitter', x: 18.5, y: 19.5 },
    { kind: 'skitter', x: 23.5, y: 18.5 }, { kind: 'brute', x: 2.75, y: 14.5 },
    { kind: 'spitter', x: 2.75, y: 7.5 }, { kind: 'trooper', x: 10.5, y: 4.5 },
    { kind: 'skitter', x: 15.5, y: 5.5 }, { kind: 'spitter', x: 22.5, y: 4.5 },
    { kind: 'trooper', x: 26.5, y: 10.5 }, { kind: 'skitter', x: 26.5, y: 15.5 },
    { kind: 'spitter', x: 7.5, y: 1.5 }, { kind: 'trooper', x: 21.5, y: 1.5 },
    { kind: 'spitter', x: 6.5, y: 12.5 }, { kind: 'brute', x: 12.5, y: 11.5 },
    { kind: 'trooper', x: 17.5, y: 12.5 }, { kind: 'skitter', x: 17.5, y: 7.5 },
    { kind: 'trooper', x: 21.5, y: 8.5 }, { kind: 'trooper', x: 9.5, y: 10.5 },
    { kind: 'skitter', x: 11.5, y: 15.5 }, { kind: 'spitter', x: 18.5, y: 16.5 },
    { kind: 'skitter', x: 22.5, y: 15.5 }, { kind: 'spitter', x: 14.5, y: 22.5 },
    { kind: 'skitter', x: 11.5, y: 23.5 }, { kind: 'brute', x: 26.25, y: 21.5, drop: 'medkit' },
    { kind: 'trooper', x: 22.5, y: 21.5 }
  ],
  items: [
    { kind: 'medkit', x: 2.5, y: 21.5 }, { kind: 'ammo_rifle', x: 7.5, y: 24.5 },
    { kind: 'armor', x: 7.5, y: 19.5 }, { kind: 'ammo_shells', x: 15.5, y: 18.5 },
    { kind: 'medkit', x: 6.5, y: 2.5 }, { kind: 'ammo_rail', x: 10.5, y: 1.5 },
    { kind: 'weapon_rail', x: 11.5, y: 2.5 }, { kind: 'armor', x: 22.5, y: 1.5 },
    { kind: 'ammo_cells', x: 18.5, y: 2.5 }, { kind: 'medkit', x: 20.5, y: 2.5 },
    { kind: 'ammo_rifle', x: 3.5, y: 17.5 }, { kind: 'medkit', x: 2.5, y: 5.5 },
    { kind: 'ammo_shells', x: 7.5, y: 5.5 }, { kind: 'ammo_rifle', x: 17.5, y: 4.5 },
    { kind: 'armor', x: 27.5, y: 7.5 }, { kind: 'ammo_cells', x: 26.5, y: 17.5 },
    { kind: 'medkit', x: 27.5, y: 13.5 }, { kind: 'key_gold', x: 23.5, y: 7.5 },
    { kind: 'weapon_plasma', x: 13.5, y: 7.5 }, { kind: 'medkit', x: 22.5, y: 10.5 },
    { kind: 'armor', x: 6.5, y: 10.5 }, { kind: 'ammo_rifle', x: 10.5, y: 15.5 },
    { kind: 'medkit', x: 16.5, y: 8.5 }, { kind: 'ammo_shells', x: 21.5, y: 15.5 },
    { kind: 'ammo_rail', x: 6.5, y: 13.5 }, { kind: 'ammo_cells', x: 23.5, y: 13.5 },
    { kind: 'ammo_shells', x: 10.5, y: 21.5 }, { kind: 'armor', x: 16.5, y: 24.5 },
    { kind: 'medkit', x: 15.5, y: 23.5 }, { kind: 'ammo_rifle', x: 11.5, y: 21.5 },
    { kind: 'medkit', x: 21.5, y: 24.5 }, { kind: 'armor', x: 27.5, y: 24.5 },
    { kind: 'ammo_cells', x: 22.5, y: 23.5 }
  ]
});
