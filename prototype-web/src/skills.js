// Runner-only objects of the 3D glass-flip hunt: skill orbs and a cross-layer portal pair.
// Units: metres and seconds. Balance is checked with `node tools/balance.mjs`.
import { CFG } from './config.js';

export const SKILLS = {
  dash: { id: 'dash', name: '질주', desc: '2.4초간 1.5배 속도 · 유리 돌파', color: 0xffb000, css: '#ffb000', time: 2.4, mult: 1.5 },
  smoke: { id: 'smoke', name: '연막', desc: '5.5초간 시야 차단', color: 0x6b7280, css: '#6b7280', time: 5.5, r: 5.5 / CFG.TILE },
  trap: { id: 'trap', name: '덫', desc: '밟은 술래 2.2초 느려짐', color: 0x9b4dff, css: '#9b4dff', r: 1.7 / CFG.TILE, slow: 0.25, slowT: 2.2, arm: 0.35 },
  shield: { id: 'shield', name: '보호막', desc: '4.5초간 공격 한 번 막음', color: 0x12b5e5, css: '#12b5e5', time: 4.5 },
};
export const SKILL_IDS = Object.keys(SKILLS);

export const OBJ = {
  ORBS: 12,                 // orbs across floor + ceiling at once
  ORB_RESPAWN: 2,           // s until a taken orb is replaced
  PICK_R: 1.55 / CFG.TILE,
  PORTAL_R: 1.35 / CFG.TILE,
  // Cross-layer slingshot portal: warps between floor and ceiling with a brief burst of speed,
  // but pings the exit on the hunter's map immediately.
  PORTAL_CD: 10,            // s both portals stay closed after a trip
  PORTAL_BOOST: 1.25,       // speed multiplier coming out of a portal (fast tempo!)
  PORTAL_BOOST_T: 1.0,      // s duration of exit speed burst
  PORTAL_GAP: 9,            // tiles between the two portals
  PORTAL_COST: 4,           // how much bots weigh the ping tradeoff (tiles)
  PORTAL_COLOR: 0x00d4a4,
  PORTAL_CSS: '#00d4a4',
};
