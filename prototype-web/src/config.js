// Tuning values for NHG: Glass Flip (1.5x high-speed edition + flip payoffs & clear ceiling sightlines).
// Units: "tiles" = maze grid tiles, seconds, metres (3D only).
export const CFG = {
  // Maze (outer shapes and sizes live in shapes.js)
  BRAID: 0.45,             // share of dead ends opened into loops
  // 3D scale — tighter room height so ceiling glass walls sit right in upper vision!
  TILE: 4.0,               // metres per tile = corridor width in 3D
  WALL_H: 2.8,             // height of each glass wall layer (floor: 0..2.8, ceil: 3.0..5.8)
  ROOM_H: 5.8,             // total floor-to-ceiling height (0.2 m crisp gap between glass layers)
  EYE_H: 1.5,
  BODY_H: 1.7,
  // Phase 1: ultra-fast 2D search (1.5x speed!)
  READY: 1.5,              // s: snappy 3-2-1
  P1_SPEED: 9.0,           // tiles/s (1.5x faster 2D rush!)
  VIEW_ANGLE: 95,          // vision cone, degrees
  VIEW_RANGE: 8.0,         // tiles
  P1_HINT: 5,              // s until the hint zone shows
  P1_REVEAL: 9,            // s until everyone sees the item
  P1_MAX: 16,              // s until the nearest player gets the item anyway
  HINT_RADIUS: 3.5,        // tiles
  // Transition
  TRANSITION: 1.9,         // s: crisp swoop + walls lift to ceiling as glass
  COLLAPSE_RATIO: 0.42,    // share of inner walls that rise to form the ceiling glass maze
  COLLAPSE_FALLOFF: 7,     // tiles
  // Phase 2: 3D high-speed glass-flip hunt (1.5x speed!)
  P2_TIME: 36,             // tight, high-adrenaline hunt at 1.5x speed
  P2_SPEED_M: 11.1,        // m/s (1.5x of 7.4 m/s!)
  HUNTER_FREEZE: 1.4,      // s hunter waits at hunt start
  PING_EVERY: 5.5,         // s between hunter map pings
  PING_SHOW: 2.0,          // s marks stay
  // Gravity flip payoffs & variables
  FLIP_CD: 1.9,            // s cooldown for runners
  FLIP_CD_HUNTER: 3.2,     // s default cooldown for hunter (overridden per weapon)
  FLIP_DUR: 0.18,          // s ultra-snappy 180-deg camera flip
  CEIL_SPEED: 1.12,        // +12% speed bonus while running upside-down on the ceiling!
  FLIP_SMASH_MULT: 1.42,   // turbo speed burst when deliberately smashing a glass wall on flip landing!
  FLIP_SMASH_T: 1.35,      // s duration of flip-smash turbo boost
  FLIP_SMASH_CD_CUT: 0.45, // 45% instant cooldown refund when landing a flip-smash
  FLIP_STOMP_R: 2.5,       // tiles: shockwave radius when flipping right onto an opponent
  FLIP_STOMP_SLOW: 0.30,   // shockwave slow factor on opponent
  FLIP_STOMP_T: 0.95,      // s shockwave stun/slow duration
  GLASS_VIEW: 9.0,         // tiles: visual spotting range through tinted glass
  GLASS_RAM_SLOW: 0.38,    // hunter speed factor briefly after body-ramming glass
  GLASS_RAM_T: 0.55,       // s duration of glass-ram impact
  PLAYER_R_M: 0.4,         // collision radius vs walls, metres
  HIT_R_M: 0.55,           // slightly more generous hitbox at 1.5x speed
  SHOT_RANGE: 18,          // tiles
  MOUSE_SENS: 0.002,       // rad per mouse count at sensitivity 100
  // Bots
  BOT_REACT: [0.34, 0.62], // faster reaction to match 1.5x speed
  BOT_AIM_ERR: 0.05,
  BOT_TURN: 12,            // rad/s (snappy turns at 1.5x speed)
  // Match
  RESULTS_TIME: 4.5,
  SCORE_KILL: 100,
  SCORE_ACE: 100,
  SCORE_SURVIVE: 60,
};

// Derived values in tile units, used by the game logic.
CFG.P2_SPEED = CFG.P2_SPEED_M / CFG.TILE;
CFG.PLAYER_R = CFG.PLAYER_R_M / CFG.TILE;
CFG.HIT_R = CFG.HIT_R_M / CFG.TILE;
