// Floor progression caps at seven. Keep each match independent of the menu
// and other simulations in the same process.
import { ESC } from './config.js';

export const TWISTS = {
  fog: { name: '안개', runner: '앞이 잘 안 보임 · 괴물 시야도 짧음', hunter: '탈출자 시야와 괴물 시야가 짧아짐' },
  quake: { name: '연쇄 작동', runner: '차단문이 바뀔 때 다른 차단문도 함께 바뀜', hunter: '차단문을 바꾸면 다른 한 쌍도 함께 바뀜' },
  swarm: { name: '괴물 떼', runner: '괴물이 더 많이·빨리 나오지만 느림', hunter: '괴물 최대 +1·빠른 등장, 대신 느림' },
  feast: { name: '코어 과잉', runner: '코어가 많지만 괴물이 빠름', hunter: '코어 4개, 대신 괴물이 빠름' },
};

export const PERKS = {
  runner: {
    dash: { name: '출발 질주', text: '질주 장비를 들고 시작 (8초)' },
    compass: { name: '나침반', text: '12초마다 카드키나 출구 방향 표시' },
    power: { name: '긴 반격', text: '코어 반격 시간이 두 배' },
  },
  hunter: {
    hands: { name: '빠른 손', text: '차단문을 더 자주 움직임' },
    drive: { name: '연속 돌진', text: '돌진을 거의 두 배 자주 씀' },
    signal: { name: '긴 신호', text: '탈출자 소리가 두 배 오래 보임' },
  },
};

export function nextTwist(last, rng, floor) {
  if (floor < 3) return null;
  return rng.pick(Object.keys(TWISTS).filter((k) => k !== last));
}

function validate(role, perk) {
  if (perk !== null && (typeof perk !== 'string' || !Object.hasOwn(PERKS[role], perk))) {
    throw new RangeError('Invalid perk for ' + role + ': ' + perk);
  }
}

// The difficulty in the menu shifts the whole climb by this many floors.
const SHIFT = { easy: -1.5, normal: 0, hard: 1.5 };

export function tuneFor(role, floor = 1, twist = null, diff = 'normal', perk = null) {
  validate(role, perk);
  if (floor < 3) twist = null;
  const t = { ...ESC, SHAPES: { ...ESC.SHAPES }, FOG_M: null, SKILL_DELAY: 0.25, QUAKE: twist === 'quake',
    CHARGE_SMART: role === 'hunter' || diff === 'hard' }; // the computer waits for a runner without a side way; otherwise it rushes often, which is there to be dodged
  if (floor === 1) t.ORBS = 0;
  const level = Math.max(0, Math.min(6, floor - 1)) + SHIFT[diff];
  let speed = 1;
  if (role === 'hunter') {
    t.RUN_SPEED *= 0.87 + level * 0.032;
    t.SKILL_DELAY = 0.55 - level * 0.07;
    t.GATE_CD += level * 0.5;
    t.GATE_CD_RUSH += level * 0.25;
  } else {
    // Raise speed most before the third monster joins on floor three.
    speed = 0.82 + level * 0.065 + (level === 1 ? 0.035 : 0);
    t.MONSTER_MAX += +(level >= 2) + +(level >= 5);
    t.MONSTER_EVERY += 4 - level * 1.3;
  }
  // Without skill orbs, first-floor runners need a head start.
  if (floor === 1) {
    if (role === 'hunter') t.RUN_SPEED *= 1.06;
    else speed *= 0.85;
  }
  if (twist === 'fog') {
    t.FOG_M = 18;
    t.MONSTER_SEE = 4.5;
  } else if (twist === 'swarm') {
    t.MONSTER_MAX++;
    t.MONSTER_EVERY *= 0.8;
    speed *= role === 'hunter' ? 0.88 - level * 0.008 : 0.90;
  } else if (twist === 'feast') {
    t.POWER_N = 4;
    t.POWER_RESPAWN *= 0.65;
    speed *= role === 'hunter' ? 1.09 : 1.13;
  }
  t.MONSTER_SPEED = ESC.MONSTER_SPEED.map((v) => v * speed * ESC.RUN_SPEED / t.RUN_SPEED);
  t.POWER_SPEED *= ESC.RUN_SPEED / t.RUN_SPEED;
  t.TEAM_POWER_T = t.POWER_T;
  if (perk === 'power') t.POWER_T = 13;
  if (perk === 'dash') t.START_DASH = 8;
  if (perk === 'hands') {
    t.GATE_CD -= 2.5;
    t.GATE_CD_RUSH -= 1;
    t.GATE_PAIR_CD -= 4;
    t.GATE_PAIR_CD_RUSH -= 2;
  }
  if (perk === 'drive') t.CHARGE_CD -= 2.5;
  if (perk === 'signal') t.PING_SHOW = 3;
  return t;
}
