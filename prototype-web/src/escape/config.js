// Tuning values of the escape mode: three runners look for the one exit in first person, the hunter stays
// on the map, moves walls and commands two monsters.
// Units: "tiles" = maze grid tiles, seconds, metres where the name ends in _M.
import { CFG } from '../config.js';

export const ESC = {
  // Rounds
  MEMO: 5,                 // s everyone sees the whole map
  DROP: CFG.TRANSITION,    // s the runners fall into the maze
  TIME: 90,                // s to get out
  RUSH: 20,                // the last seconds: walls move more often
  END_WAIT: 1.6,           // s between the deciding moment and the results
  RUNNERS_TO_WIN: 2,       // this many out of three must get out for the runners to win as a team
  // Maze: cells across per shape. Smaller than in the weapon hunt, so five seconds are enough to learn a way.
  SHAPES: { square: 11, circle: 13, hexagon: 13, diamond: 15 },
  BRAID: 0.55,
  EXIT_PATH_MIN: 24,       // tiles a runner has to walk at least at the start
  KEYS: 3,                 // on the map; the exit opens once the runners hold KEYS_NEED of them
  KEYS_NEED: 2,
  KEY_GAP: 18,             // tiles (walking) from a key to every start, the exit and the other keys, if there is room
  EXIT_R: 0.62,            // tiles around the middle of the exit tile that count as out
  // Runners
  RUN_SPEED: 1.8,          // tiles/s
  LIVES: 2,                // caught once: hurt, caught twice: out
  SAFE_T: 3,               // s nobody can bite a runner again after a bite
  BITE_DASH: 1.2,          // s of dash after a bite, to get away
  // Gates: pairs of wall tiles, one shut and one open. Using a pair swaps the two.
  GATE_PAIRS: 5,
  GATE_WARN: 2,            // s of light and noise before the walls move
  GATE_HOLD: 3,            // s a swap waits for somebody to leave the closing tile before it is called off
  GATE_CD: 6,              // s until the hunter may move walls again
  GATE_CD_RUSH: 4,
  GATE_PAIR_CD: 14,        // s until the same pair may move again
  GATE_PAIR_CD_RUSH: 8,
  GATE_DETOUR: 6,          // tiles a pair has to cost somebody, or it is not worth having
  EXIT_CLEAR: 3,           // tiles (walking) around the exit without gates and without new monsters
  // Monsters: the hunter commands units 1 and 2, any others roam on their own
  UNITS: 2,
  MONSTER_MAX: 2,          // units and roaming ones together
  UNIT_BACK: 9,            // s until a unit the runners caught is back
  MONSTER_EVERY: 15,       // s until the next roaming one, where the floor has them
  MONSTER_GAP: 9,          // tiles (walking) between a new monster and every runner
  MONSTER_BIRTH: 1.5,      // s a new monster stands still and cannot bite
  MONSTER_R: 0.42,         // tiles: touching distance to a runner
  CORNER_R: 0.6,           // the same on one tile, or the corners of a dead end would be safe
  MONSTER_SPEED: [0.92, 1.18], // speed relative to runners at the start and at the end of the hunt
  MONSTER_SEE: 8,          // tiles a monster can see along open corridors
  MONSTER_STUN: 2.5,       // s it stands still after a bite, a blocked bite
  ORDER_HOLD: 1.5,         // s a fresh order counts more than a runner in sight
  LOOK_EVERY: 1.1,         // s a waiting unit looks one way before it turns
  // The rush: a roar, then straight down the corridor
  CHARGE_WIND: 0.6,        // s of roar, time for a runner to leave the corridor
  CHARGE_MULT: 2.5,
  CHARGE_MIN: 1.2,         // tiles to the runner
  CHARGE_MAX: 7,
  CHARGE_LANE: 9,          // tiles it runs at most
  CHARGE_CD: 6,            // s until the same unit may rush again
  CHARGE_MISS: 1.2,        // s it stands still after running into nothing
  CHARGE_HIT: 1.2,         // s it stands still after a hit, less than after a normal bite: the reward for a good rush
  CHARGE_EARLY: 0.35,      // s a key press waits for a chance that is just about to come
  CHARGE_REACT: 0.25,      // s a computer hunter needs to see its chance
  CAMP_R: 5,               // tiles (walking) around the exit ...
  CAMP_T: 5,               // ... where a monster that stays this long, s, falls asleep
  CAMP_SLEEP: 4,           // s
  // Power pellets: for a while the runners hunt the monsters
  POWER_N: 2,              // on the map at once
  POWER_T: 6,
  POWER_RESPAWN: 18,
  POWER_SPEED: 0.62,       // monsters' speed while they are afraid
  // Skill orbs
  ORBS: 6,
  ORB_RESPAWN: 4,
  PICK_R: 1.5 / CFG.TILE,
  // What the hunter knows: monsters see runners in front of them, and runners make noise while they move
  NOISE_EVERY: 3,          // s of moving between two noises; standing still is silent
  PING_SHOW: 1.5,          // s a noise stays on the hunter's map
  TRAIL_DELAY: 2,          // s until a footprint shows on the hunter's map
  TRAIL_SHOW: 2,           // s it stays
};
