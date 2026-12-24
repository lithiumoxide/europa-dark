/*
 * CAMPAIGN LEVEL 04 — THE WARDEN'S NEST
 * Tiles: # hull | = hull_light | - hull_dark | T tech wall | V hive wall
 *        l lab floor/ceiling | v hive floor/ceiling | g grate
 *        D door | R red door | X exit pad | . metal floor
 */
ZT.Levels.register({
  schema: 1,
  id: 'wardens-nest',
  name: "The Warden's Nest",
  sector: 'EUROPA-1 // DECK 09 — COMMAND SPIRE',
  codename: 'ZERO TOLERANCE',
  threat: 5,
  parTime: 420,
  music: 'command',
  briefing: [
    'The growth climbs all the way to the command spire. Deck 09 is no longer a ship deck — it is a nest, and something at the centre of it has been directing every infected soul aboard Europa-1.',
    'The command staff called it the Warden. Its chamber is sealed behind red locks on all sides. Find the red clearance card in the overgrown lab wing to the west.',
    'Kill the Warden and every last thing it has spawned, then reach the extraction pad in the south-east room. The core breach clock is still running. End this.'
  ],
  environment: {
    floor: 'floor_metal', ceiling: 'ceil_metal',
    ambient: 0.76, fogColor: [16, 8, 25], fogDensity: 0.088, fogStrength: 0.64
  },
  tiles: {
    '#': 'hull', '=': 'hull_light', '-': 'hull_dark', 'T': 'tech', 'V': 'hive',
    'l': { floor: 'floor_lab', ceiling: 'ceil_lab' },
    'v': { floor: 'floor_hive', ceiling: 'ceil_hive' },
    'g': 'grate', 'D': 'door', 'R': 'door_red', 'X': 'exit', '.': 'plain'
  },
  rows: [
    '##############################',
    '######TllllllT##TllllllT######',
    '######TllllllT##TllllllT######',
    '#========D=========D=========#',
    '#=lllllllllllgllllllllllllll=#',
    '#=lllllllllllllllllllgllllll=#',
    '#=..TTTTDTTTTVVVVVVVRVVVVV..=#',
    '#=..TllllllllVvvvvvvvvvvvV..=#',
    '#=..TllllllllVvvvvvvvvvvvV..=#',
    '#=..TlllVVlllVvvVVvvvVVvvV..=#',
    '#=..TlllVVlllVvvVVvvvVVvvV..=#',
    '#=..DllllllllRvvvvvvvvvvvR..=#',
    '#=..TvvvvvvvvVvvvvvvvvvvvV..=#',
    '#=..TvvvVVvvvVvvVVvvvVVvvV..=#',
    '#=..TvvvVVvvvVvvVVvvvVVvvV..=#',
    '#=..TvvvvvvvvVvvvvvvvvvvvV..=#',
    '#=..TvvvvvvvvVvvvvvvvvvvvV..=#',
    '#=..TTTTDTTTTVVVVVVVRVVVVV..=#',
    '#=....g................g....=#',
    '#=......g...........g.......=#',
    '#-==D========D==========D===##',
    '#-......--llllllllT#=.......=#',
    '#-......--llllllllT#=.......=#',
    '#-......--llllllllT#=..XXX..=#',
    '#-......--llllllllT#=..XXX..=#',
    '#-######-###########=#######=#'
  ],
  start: { x: 4.5, y: 23.5, angle: 270 },
  enemies: [
    { kind: 'trooper', x: 11.5, y: 18.5 }, { kind: 'spitter', x: 17.5, y: 19.5 },
    { kind: 'skitter', x: 24.5, y: 18.5 }, { kind: 'brute', x: 2.75, y: 15.5 },
    { kind: 'spitter', x: 2.75, y: 9.5 }, { kind: 'trooper', x: 2.75, y: 5.5 },
    { kind: 'trooper', x: 12.5, y: 4.5 }, { kind: 'skitter', x: 16.5, y: 5.5 },
    { kind: 'spitter', x: 25.5, y: 4.5 }, { kind: 'brute', x: 26.8, y: 14.5 },
    { kind: 'trooper', x: 26.8, y: 8.5 }, { kind: 'trooper', x: 11.5, y: 1.5 },
    { kind: 'skitter', x: 8.5, y: 2.5 }, { kind: 'spitter', x: 20.5, y: 1.5 },
    { kind: 'trooper', x: 11.5, y: 8.5 }, { kind: 'skitter', x: 6.5, y: 9.5 }, { kind: 'brute', x: 6.5, y: 11.5 },
    { kind: 'skitter', x: 10.5, y: 14.5 }, { kind: 'spitter', x: 11.5, y: 15.5 },
    { kind: 'warden', x: 19.5, y: 11.5 }, { kind: 'spitter', x: 23.5, y: 8.5 },
    { kind: 'spitter', x: 23.5, y: 15.5 }, { kind: 'skitter', x: 11.5, y: 22.5 },
    { kind: 'trooper', x: 16.5, y: 22.5 }, { kind: 'brute', x: 25.5, y: 22.5 },
    { kind: 'trooper', x: 21.5, y: 24.5 }
  ],
  items: [
    { kind: 'medkit', x: 2.5, y: 21.5 }, { kind: 'ammo_rifle', x: 7.5, y: 22.5 },
    { kind: 'ammo_shells', x: 2.5, y: 24.5 }, { kind: 'armor', x: 10.5, y: 21.5 },
    { kind: 'weapon_plasma', x: 17.5, y: 21.5 }, { kind: 'ammo_cells', x: 10.5, y: 23.5 },
    { kind: 'ammo_rail', x: 17.5, y: 23.5 }, { kind: 'medkit', x: 13.5, y: 24.5 },
    { kind: 'ammo_rifle', x: 14.5, y: 21.5 }, { kind: 'armor', x: 8.5, y: 19.5 },
    { kind: 'ammo_shells', x: 21.5, y: 18.5 }, { kind: 'ammo_cells', x: 15.5, y: 18.5 },
    { kind: 'weapon_rail', x: 11.5, y: 2.5 }, { kind: 'ammo_rail', x: 7.5, y: 1.5 },
    { kind: 'medkit', x: 8.5, y: 1.5 }, { kind: 'armor', x: 21.5, y: 2.5 },
    { kind: 'ammo_cells', x: 17.5, y: 2.5 }, { kind: 'medkit', x: 17.5, y: 1.5 },
    { kind: 'ammo_rifle', x: 3.5, y: 12.5 }, { kind: 'medkit', x: 2.5, y: 17.5 },
    { kind: 'ammo_rifle', x: 6.5, y: 4.5 }, { kind: 'medkit', x: 14.5, y: 5.5 },
    { kind: 'ammo_shells', x: 22.5, y: 4.5 }, { kind: 'armor', x: 27.5, y: 10.5 },
    { kind: 'ammo_cells', x: 26.5, y: 16.5 }, { kind: 'medkit', x: 27.5, y: 18.5 },
    { kind: 'key_red', x: 5.5, y: 15.5 }, { kind: 'armor', x: 6.5, y: 7.5 }, { kind: 'medkit', x: 11.5, y: 7.5 },
    { kind: 'ammo_rifle', x: 11.5, y: 11.5 }, { kind: 'ammo_shells', x: 10.5, y: 16.5 },
    { kind: 'ammo_rail', x: 5.5, y: 11.5 }, { kind: 'medkit', x: 14.5, y: 16.5 },
    { kind: 'armor', x: 24.5, y: 7.5 }, { kind: 'ammo_cells', x: 23.5, y: 12.5 },
    { kind: 'ammo_rail', x: 14.5, y: 12.5 }, { kind: 'ammo_rifle', x: 23.5, y: 10.5 },
    { kind: 'medkit', x: 22.5, y: 21.5 }, { kind: 'armor', x: 27.5, y: 24.5 },
    { kind: 'ammo_shells', x: 21.5, y: 21.5 }, { kind: 'ammo_cells', x: 22.5, y: 24.5 }
  ]
});
