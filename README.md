# EUROPA DARK

**Europa Dark** is a browser-native tactical first-person shooter set aboard the derelict
flagship *Europa-1* — a from-scratch remake and reimagining of the 1994 Sega Genesis game
**Zero Tolerance**, built with a modernised look, modern mouse + keyboard controls, and a
clean split between a reusable **game engine** and **plain-data levels**.

Everything you see and hear is generated procedurally in code at load time: 64×64 wall/
floor/ceiling textures, animated enemy sprites, weapon viewmodels, operative portraits,
UI art and all sound effects and music. No external assets, no libraries, no network
requests, no build step required to play.

---

## Quick start

| Option | How |
|---|---|
| **Play from source** | Open `index.html` in a modern desktop browser (Chrome, Edge, Firefox). It works straight from `file://` — no server needed. |
| **Play the single file** | Open `dist/play.html`. It is the entire game (CSS, engine, levels, shell) inlined into one portable HTML file. |
| **Optional local server** | `python3 -m http.server 8000` from this folder, then visit `http://localhost:8000/`. |

Best with a keyboard and mouse on a desktop browser. Click **DEPLOY** and the game
requests pointer capture so the mouse can turn and aim; if the browser refuses pointer
lock it automatically falls back to a free-cursor mode (move the mouse across the view
to aim, click to fire).

---

## Controls

| Input | Action |
|---|---|
| `W` / `S` | Walk forward / back |
| `A` / `D` | Strafe left / right |
| `Shift` (hold) | Sprint (lowers weapon, blocks firing) |
| Mouse move | Turn direction and aim (vertical too) |
| `LMB` | Fire weapon |
| `RMB` (hold) | Steady aim / zoom (Railspike gets a scope) |
| `E` or `Space` | Open doors, swipe keycards |
| `R` | Reload |
| `1`–`5` / mouse wheel | Select unlocked weapon |
| `Tab` (hold) | Full tactical map |
| `Esc` or `P` | Pause / release mouse |
| `M` | Mute / unmute audio |

---

## What's in the game

- **Campaign — 4 missions**, each a hand-built level in `levels/`:
  *Breach Point* (docking bay), *Cold Storage* (cryo labs), *Reactor Core* (acid-flooded
  reactor spine) and *The Warden's Nest* (boss level).
- **One life per specialist.** Five operatives (Voss, Kestrel, Brick, Morrow, Talon), each
  with different vitals, armor, speed, starting weapons and a passive perk. A fallen
  operative is marked KIA on the roster for the rest of the campaign; the mission is
  retried with whoever is left. Lose all five and the squad is lost.
- **5 weapons** with distinct handling: P-9 Lance pistol (infinite reserve), AR-40 Vector
  rifle, SG-12 Breacher shotgun, RG-9 Railspike scoped railgun (pierces three targets),
  PC-7 Hydra plasma launcher (splash damage). Weapons, ammo, health and armor carry over
  between missions for the active operative.
- **5 hostile types**: skitter (fast melee swarm), trooper (ranged), spitter (acid
  projectiles), brute (armored heavy) and the **Warden** boss (orb fan, melee, summons
  skitters). Enemies use line-of-sight alerting, BFS flow-field pathing, and can open doors.
- **Keys, hazards and extraction.** Colour-coded keycards (red / blue / gold) open matching
  locked doors; acid pools and hazard plates drain health directly; the extraction lift
  only powers up when every hostile on the deck is dead.
- **Sandbox Mission Select** — replay any registered level (campaign or custom) with any
  living operative; no roster or campaign progress is touched.
- **Level Forge** — drop in / paste a JSON level, get instant validation (including
  reachability and key/door logic), register it without touching engine code, and launch
  it immediately. `levels/custom-example.json` is a complete working sample.
- **Field Manual**, pause/settings (mouse sensitivity, quality, volume), after-action
  debrief with grade and score breakdown, best scores in localStorage.
- **Save data** lives in `localStorage` under `zt_europa_save_v2` (campaign progress,
  roster casualties, carried operative state, best scores, settings). **Reset Campaign**
  on the title screen wipes it.

---

## Architecture: engine + levels

The project is deliberately split so that **new levels are data, never engine code**.

```
europa-dark/
├── index.html                 App shell (HUD + menu screens markup) and script order
├── app.js                     Front-end shell: menus, roster, briefing, forge, HUD bindings, save data
├── css/style.css              All visual styling
├── engine/                    ── PART 1: THE ENGINE — knows no specific level ──
│   ├── core.js                ZT namespace, constants, utilities, TILE_PRESETS,
│   │                          compileLevel() + validator, ZT.Levels registry
│   ├── textures.js            Procedural pixel art: textures, sprites, viewmodels, portraits
│   ├── audio.js               WebAudio synth: procedural SFX + 5 step-sequenced music moods
│   ├── input.js               Keyboard + pointer-lock mouse (with free-cursor fallback)
│   ├── renderer.js            Raycasting renderer: DDA walls/doors, floor/ceiling casting,
│   │                          depth-buffered billboards, particles, weapon viewmodel, scope
│   ├── loadout.js             Weapons, operatives, pickups, enemy definitions
│   └── game.js                ZT.Game: simulation loop, movement/collision, weapons, AI,
│                              projectiles, pickups, hazards, exit logic, HUD state, results
├── levels/                    ── PART 2: THE LEVELS — plain data only ──
│   ├── level-01-breach.js     Campaign level 1 (JS file calling ZT.Levels.register)
│   ├── level-02-cryo.js       Campaign level 2
│   ├── level-03-reactor.js    Campaign level 3
│   ├── level-04-nest.js       Campaign level 4 (Warden boss)
│   └── custom-example.json    JSON sample level for the Level Forge
├── tools/build.py             Packages everything into dist/play.html (single file)
└── dist/play.html             Self-contained single-file build
```

### How the two halves meet

```
levels/*.js  or  JSON pasted into Level Forge
        │
        ▼
ZT.Levels.register(raw)          engine/core.js
        │  compileLevel() validates the data and bakes it into fast runtime arrays:
        │  wallIndex / floorIndex / ceilIndex / hazard / isWall / isDoor / isExit / doors Map
        ▼
ZT.Levels registry               one list for campaign + custom levels
        │
        ▼
app.js reads the registry        title → roster → briefing → deploy
        │  new ZT.Game(canvas, hooks)
        ▼
game.loadMission(entry, opState) engine/game.js takes any compiled level entry and runs it
        │
        ▼
ZT.Renderer.render(game) + simulation loop   draws whatever the data describes
```

The engine never references a level id, name or layout. Everything shown in the UI —
briefings, objectives, keycard counts, threat pips, mini-map, boss bar, music mood,
blueprint preview — is derived from the level object and its registry entry. A level
added at runtime through the Forge appears in Mission Select instantly, exactly like a
campaign level.

### Engine modules at a glance

- **`core.js`** — `ZT.CONFIG` (resolution presets, weapon/enemy/item kinds, lock colours,
  music moods), `ZT.Util`, `ZT.TILE_PRESETS`, `ZT.DEFAULT_ENVIRONMENT`, `compileLevel()`,
  and `ZT.Levels` (`register`, `addCustom`, `all`, `valid`, `campaign`, `get`, `getEntry`,
  `removeCustom`, `validate`, `compile`).
- **`renderer.js`** — software-style raycasting onto a low-res canvas that CSS scales up:
  per-pixel floor/ceiling casting with pre-baked shade/fog levels, sliding doors, sorted
  billboards clipped against a depth buffer, particles/tracers, weapon viewmodel, muzzle
  flash, scope, damage/low-health overlays. Internal resolution: 480×270 (low), 640×360
  (medium, default), 800×450 (high).
- **`game.js`** — entity simulation independent of DOM: projectile/hitscan combat,
  enemy AI with line-of-sight + BFS flow field, door interaction, pickups, hazards,
  exit completion, scoring/grading, and a HUD snapshot pushed to `app.js` each frame.
- **`loadout.js`** — all balance data for weapons, operatives, pickups and enemies, plus
  operative state helpers (`createOperativeState`, `normalizeOperativeState`,
  `serializeOperativeState`) used for carry-over saves.
- **`textures.js` / `audio.js` / `input.js`** — asset generation and I/O only.

---

## Adding a level

### Option A — Level Forge (no files needed at all)

1. Title → **LEVEL FORGE**.
2. Drag a `.json` file onto the drop zone, browse for it, or press **paste the example level**.
3. Press **VALIDATE & ADD LEVEL**. If valid, the level is registered immediately and
   appears under *Registered levels*; press **LAUNCH LEVEL NOW** (or deploy it later from
   Mission Select).
4. Custom levels live in memory for the session and can be re-loaded by dropping the same
   file again (a duplicate id is auto-suffixed, e.g. `supply-depot-2`).

### Option B — A permanent level file

Create `levels/level-05-mine.js`:

```js
ZT.Levels.register({
  schema: 1,
  id: 'my-deck',                       // unique slug
  name: 'My Deck',
  sector: 'EUROPA-1 // DECK 12 — MY DECK',
  codename: 'COLD START',
  threat: 3,                           // 1–5, shown as pips
  parTime: 180,                        // seconds, target for time bonus
  music: 'europa',                     // europa | cryo | reactor | command
  briefing: ['Paragraph one.', 'Paragraph two.'],
  environment: {
    floor: 'floor_metal', ceiling: 'ceil_metal',
    ambient: 0.84, fogColor: [8, 15, 24], fogDensity: 0.07, fogStrength: 0.6
  },
  tiles: { '#': 'hull', '.': 'plain', 'D': 'door', 'X': 'exit' },
  rows: [
    '#######',
    '#.....#',
    '#.D...X',
    '#######'
  ],
  start: { x: 1.5, y: 1.5, angle: 0 }, // tile units; angle in degrees, 0 = east, 90 = south
  enemies: [{ kind: 'trooper', x: 5.5, y: 2.5 }],
  items:   [{ kind: 'medkit', x: 1.5, y: 2.5 }]
});
```

Then add one line to `index.html` with the other level scripts:

```html
<script src="levels/level-05-mine.js"></script>
```

Reload. Because it is registered without custom mode, it joins the campaign sequence in
registration order. (Use the Forge / `ZT.Levels.addCustom` for non-campaign levels.)

### Level JSON schema (schema version 1)

| Field | Required | Description |
|---|---|---|
| `schema` | no | `1`. Other values warn but still compile. |
| `id` | yes | Short unique slug. Duplicate ids are rejected by the Forge (auto-suffixed for custom levels). |
| `name` | yes | Display title. |
| `sector`, `codename` | no | Location string and short archive codename shown in menus and the HUD. |
| `briefing` | no | Array of paragraphs for the briefing screen. |
| `threat` | no | `1`–`5` difficulty pips. |
| `parTime` | no | Target time in seconds (scoring). |
| `music` | no | `europa`, `cryo`, `reactor` or `command` (defaults to `europa`). |
| `environment` | no | `floor`, `ceiling` (texture names), `ambient` (0–1 light), `fogColor` `[r,g,b]`, `fogDensity`, `fogStrength`. Defaults: `floor_metal`, `ceil_metal`, 0.82, `[8,14,22]`, 0.075, 0.62. |
| `tiles` | yes | Map from single character to a preset name or a tile object (see below). |
| `rows` | yes | Array of equal-length strings (at least 3; max 64×64). One character per tile. |
| `start` | yes | `{ x, y, angle }` in tile units. Must be a walkable, non-hazard tile. Angle in degrees: 0 east, 90 south. |
| `enemies` | no | `{ kind, x, y, drop? }`. Kinds: `skitter`, `trooper`, `spitter`, `brute`, `warden`. `drop` is an optional item kind. |
| `items` | no | `{ kind, x, y, amount? }`. Kinds: `medkit`, `armor`, `key_red`, `key_blue`, `key_gold`, `ammo_rifle`, `ammo_shells`, `ammo_rail`, `ammo_cells`, `weapon_rifle`, `weapon_shotgun`, `weapon_rail`, `weapon_plasma`. |

Positions use tile units: the centre of tile column `x`, row `y` is `(x + 0.5, y + 0.5)`.

**Tile presets** (`"tiles": { "#": "hull" }`):

`plain` (empty floor), `hull`, `hull_light`, `hull_dark`, `hazard_wall`, `emblem`, `lab`,
`cryo`, `reactor`, `tech`, `hive` (walls) · `door`, `door_red`, `door_blue`, `door_gold`
(sliding doors; colour variants are locked and need the matching keycard) · `exit`
(extraction pad) · `grate`, `hazard_floor` (8 hp/s), `acid` (14 hp/s).

**Tile objects** can start from a preset and override fields:

```json
"t": { "preset": "hull", "wall": "tech", "floor": "floor_lab", "ceiling": "ceil_lab" },
"h": { "floor": "floor_hazard", "hazard": 8 },
"B": { "wall": "door_blue", "locked": "blue" }
```

| Key | Meaning |
|---|---|
| `preset` | Base preset name to copy before applying overrides. |
| `wall` | Wall texture; omit for a walkable floor tile. A wall texture starting with `door` becomes a door. |
| `floor`, `ceiling` | Per-tile floor/ceiling textures (default to the environment's). |
| `door` | `true` to make a sliding door (implied by door textures). |
| `locked` | `"red"`, `"blue"` or `"gold"` — requires that keycard. |
| `exit` | `true` marks an extraction pad tile. At least one is required. |
| `hazard` | Damage per second while standing on the tile. |

**What the validator checks** (run on every register / Forge load, reported in the
validation panel):

- rows exist, are strings, all the same width, and the grid is 3–64 tiles per side;
- every map character is defined in `tiles`; tile keys are single characters; presets,
  textures and lock colours exist;
- `start` exists, is in bounds, on a walkable tile and not on a hazard;
- enemies/items are objects with known kinds, valid positions, not inside walls/doors or
  on hazards, and within the map;
- at least one exit tile exists, and the exit is reachable from the start;
- every enemy and item is reachable from the start (accounting for doors);
- every placed keycard can be reached *before* opening a door of its own colour (so a
  level can't soft-lock itself);
- warnings for >80 enemies or an unknown music mood (falls back to `europa`).

### Built-in texture names

Walls: `hull`, `hull_light`, `hull_dark`, `hazard_wall`, `emblem`, `lab`, `cryo`,
`reactor`, `tech`, `hive`, `door`, `door_red`, `door_blue`, `door_gold`.
Floors: `floor_metal`, `floor_grate`, `floor_lab`, `floor_cryo`, `floor_reactor`,
`floor_hive`, `floor_hazard`, `floor_acid`, `floor_exit`.
Ceilings: `ceil_metal`, `ceil_lab`, `ceil_cryo`, `ceil_reactor`, `ceil_hive`.

---

## Scoring, grading and saves

- **Score** = 100 × kills + 500 clear bonus + time bonus (8/s under par) + accuracy bonus
  (up to 600) − 2 × damage taken.
- **Grade** `S/A/B/C/D` from accuracy (40%), time vs par (35%) and vitals remaining (25%).
- **Carry-over**: on mission complete the operative's current HP, armor, weapon unlocks,
  magazine and reserve ammo are stored in the save and restored when they deploy next.
  Deploying with 0 of a weapon's ammo still lets you keep it for later pickups.
- **Save key**: `zt_europa_save_v2`. **Reset Campaign** on the title screen clears it.

## Building the single-file version

```bash
python3 tools/build.py
```

Reads `index.html`, inlines `css/style.css` and every engine/level/shell script, and
writes `dist/play.html` (~450 KB). The modular source remains the source of truth.

## Releases (GitHub Actions)

Publishing a GitHub release runs `.github/workflows/release.yml`. The workflow checks out
the release tag, rebuilds `dist/play.html`, bundles the whole project (engine, levels,
shell, tools, README and the single-file build) into `europa-dark-<tag>.zip`, and attaches
it to that release as a downloadable asset. The archive extracts to a top-level
`europa-dark/` folder; `.git`, `.github` and existing zip files are left out.

## Notes

- Unofficial fan remake of the 1994 Sega Genesis game *Zero Tolerance*; not affiliated
  with the original game's rights holders. All code, art and audio in this project are
  original and generated procedurally at runtime.
- Internal code keeps the short `ZT` namespace and the `zt_europa_save_v2` storage key
  for continuity — these are not part of the game's title.
- Desktop browsers only (keyboard + mouse). No network access or external dependencies.
- Developer handle: `window.ZT.app` exposes the app context (`ZT.app.view`, `ZT.app.game`,
  `ZT.app.getSave()`), and `ZT.Levels` is the live level registry.
