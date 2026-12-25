// Weapon definitions for NHG: Glass Flip.
// Balance is checked with `node tools/balance.mjs`: keep average kills per hunt close across all 4 weapons.
// Units: metres, seconds, degrees. Tile values are derived at the bottom.
import { CFG } from './config.js';

export const WEAPONS = {
  gun: {
    id: 'gun', kind: 'gun', name: '권총', obj: '권총을',
    ammo: 4,
    speed: 0.79,
    flipCD: 4.1,
    cd: 0.82, botCd: 1.65,
    reachM: 25,              // 6.25 tiles: crisp high-speed mid-range
    threatCost: 7,
    aimSlow: 0.66,
    pro: '원거리 · 유리 파쇄 탄약 보존 · 관통 반전 시 +1발', con: '가장 느림 · 4발 다 쓰면 라운드 끝',
    runnerTip: '유리 관통 반전으로 터보 가속',
  },
  knife: {
    id: 'knife', kind: 'melee', name: '칼', obj: '칼을',
    ammo: 0,
    speed: 1.16,
    flipCD: 2.38,
    ramSlow: 0.48, ramT: 0.42,
    cd: 0.60,
    reachM: 2.22, arc: 42,
    missSlow: 0.50, missT: 0.84,
    hitSlow: 0.30, hitT: 1.42,
    threatM: 10, threatCost: 0,
    aimSlow: 1,
    pro: '가장 빠름 · 빠른 천장 반전 · 유리 돌파', con: '같은 층 코앞까지 붙어야 함',
    runnerTip: '충격파 반전으로 스턴 + 쿨 리셋',
  },
  shotgun: {
    id: 'shotgun', kind: 'blast', name: '산탄총', obj: '산탄총을',
    ammo: 3,
    speed: 1.00,
    flipCD: 3.8,
    cd: 1.85,
    reachM: 9.2, spread: 7,
    threatCost: 7,
    aimSlow: 1,
    pro: '넓게 퍼짐 · 앞 유리 한 방 파쇄 · 관통 반전 +1발', con: '9.2m까지만 닿음 · 3발',
    runnerTip: '유리가 깨지면 즉시 천장으로 회피',
  },
  axe: {
    id: 'axe', kind: 'throw', name: '투척 도끼', obj: '투척 도끼를',
    ammo: 0,
    speed: 1.18,
    flipCD: 2.5,
    ramSlow: 0.50, ramT: 0.40,
    cd: 0.80,
    reachM: 19,
    flySpeed: 31, gravity: 5.4, hitRM: 0.92, pickRM: 1.8,
    threatCost: 7,
    aimSlow: 1,
    pro: '고속 투척 · 유리 1장 뚫고 비행', con: '던지면 주우러 가야 함',
    runnerTip: '도끼 날아오면 천장 반전 · 던진 직후가 기회',
  },
};

export const WEAPON_IDS = Object.keys(WEAPONS);

const D2R = Math.PI / 180;
export function derive(w) {
  w.reach = w.reachM / CFG.TILE;
  w.threat = (w.threatM ?? w.reachM) / CFG.TILE;
  if (w.arc) w.arcR = w.arc * D2R;
  if (w.spread) w.tanSpread = Math.tan(w.spread * D2R);
  if (w.hitRM) w.hitR = w.hitRM / CFG.TILE;
  if (w.pickRM) w.pickR = w.pickRM / CFG.TILE;
}
Object.values(WEAPONS).forEach(derive);

/** Weapon for every round of a match: each weapon once in random order before any repeats. */
export function makeDeck(mode, rounds, rand = Math.random) {
  if (WEAPONS[mode]) return Array(rounds).fill(mode);
  const deck = [];
  while (deck.length < rounds) {
    const bag = [...WEAPON_IDS];
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [bag[i], bag[j]] = [bag[j], bag[i]];
    }
    if (deck.length && bag[0] === deck[deck.length - 1]) bag.push(bag.shift());
    deck.push(...bag);
  }
  return deck.slice(0, rounds);
}
