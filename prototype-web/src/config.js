// Tuning values for NHG: Glass Flip (2D maze race -> 3D dual-layer glass maze hunt).
// Units: "tiles" = maze grid tiles, seconds, metres (3D only).
export const CFG = {
  // Maze (outer shapes and sizes live in shapes.js)
  BRAID: 0.45,             // share of dead ends opened into loops
  // 3D scale
  TILE: 4.0,               // metres per tile = corridor width in 3D
  WALL_H: 3.6,             // height of each glass wall layer (floor: 0..WALL_H, ceil: ROOM_H-WALL_H..ROOM_H)
  ROOM_H: 7.4,             // total floor-to-ceiling height (0.2 m crisp gap between glass layers)
  EYE_H: 1.6,
  BODY_H: 1.75,
  // Phase 1: fast 2D search
  READY: 1.8,              // s: snappy 3-2-1 before everyone may move
  P1_SPEED: 6.0,           // tiles/s (fast-tempo 2D rush)
  VIEW_ANGLE: 90,          // vision cone, degrees
  VIEW_RANGE: 7.5,         // tiles
  P1_HINT: 7,              // s until the hint zone shows
  P1_REVEAL: 13,           // s until everyone sees the item
  P1_MAX: 24,              // s until the nearest player gets the item anyway
  HINT_RADIUS: 3.5,        // tiles
  // Transition
  TRANSITION: 2.1,         // s: camera swoop + walls lift to ceiling & crystallize into glass
  COLLAPSE_RATIO: 0.42,    // share of inner walls that rise to form the ceiling glass maze
  COLLAPSE_FALLOFF: 7,     // tiles: spread from pickup point
  // Phase 2: 3D glass-flip hunt
  P2_TIME: 40,             // tight, high-tempo hunt
  P2_SPEED_M: 7.4,         // m/s (brisk movement)
  HUNTER_FREEZE: 1.8,      // s the hunter waits once phase 2 starts
  PING_EVERY: 6.0,         // s between hunter map pings
  PING_SHOW: 2.2,          // s those marks stay
  // Gravity flip & glass shatter
  FLIP_CD: 2.0,            // s cooldown for runners (agile!)
  FLIP_CD_HUNTER: 3.6,     // s cooldown for hunter (heavier)
  FLIP_BOOST: 1.24,        // brief speed burst when a runner lands a gravity flip
  FLIP_BOOST_T: 0.65,      // s duration of flip momentum burst
  FLIP_DUR: 0.22,          // s camera snap roll duration
  GLASS_VIEW: 8.5,         // tiles: visual range through tinted glass walls
  GLASS_RAM_SLOW: 0.35,    // hunter speed factor briefly after smashing through a glass wall
  GLASS_RAM_T: 0.62,       // s duration of that smash impact
  PLAYER_R_M: 0.4,         // collision radius vs walls, metres
  HIT_R_M: 0.52,           // hitbox radius, metres
  SHOT_RANGE: 18,          // tiles
  MOUSE_SENS: 0.002,       // rad per mouse count at sensitivity 100
  // Bots
  BOT_REACT: [0.4, 0.72],  // s before a bot hunter fires at a newly seen target
  BOT_AIM_ERR: 0.05,       // rad, spread of a bot hunter's aim
  BOT_TURN: 8,             // rad/s
  // Match
  RESULTS_TIME: 5,
  SCORE_KILL: 100,
  SCORE_ACE: 100,
  SCORE_SURVIVE: 60,
};

// Derived values in tile units, used by the game logic.
CFG.P2_SPEED = CFG.P2_SPEED_M / CFG.TILE;   // tiles/s
CFG.PLAYER_R = CFG.PLAYER_R_M / CFG.TILE;   // tiles
CFG.HIT_R = CFG.HIT_R_M / CFG.TILE;         // tiles
