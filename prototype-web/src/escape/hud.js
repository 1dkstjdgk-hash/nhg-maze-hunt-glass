// HUD and incident-report results screen for 봉쇄구역 (Escape mode).
// Runner: minimalist helmet display. Hunter: control-room terminal with two lunge-capable units.
import { PERKS, TWISTS } from './floors.js';
import { SKILLS } from '../skills.js';
import { icon } from '../icons.js';
import { angleDiff } from '../movement.js';
import { ESC } from './config.js';

const $ = (id) => document.getElementById(id);

const REASON_TEXT = {
  escaped: '출구로 무사히 이탈함',
  caught: '괴물에게 두 번 피격되어 신호 끊김',
  stopped: '탈출자 2명을 구역 내에 봉쇄함',
  lost: '탈출자 2명이 봉쇄선을 이탈함',
  all: '전원 작전 결과가 확정됨',
  time: '제한 시간이 만료됨',
};

const SKILL_DESC = {
  trap: '밟은 괴물 2.5초 기절',
};

const UNIT_STATE_TEXT = {
  off: '대기',
  birth: '투입 중',
  sleep: '잠듦',
  stun: '기절',
  afraid: '겁먹음',
  roar: '포효',
  charge: '돌진',
  ready: '돌진 가능',
  chase: '추격 중',
  go: '이동 중',
  wait: '대기',
  roam: '배회 중',
};

const ICONS = {
  card: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2" y="4.5" width="16" height="11" rx="1" fill="none" stroke="currentColor" stroke-width="1.5"/><line x1="2" y1="8.5" x2="18" y2="8.5" stroke="currentColor" stroke-width="1.5"/><rect x="5" y="11" width="4" height="2" fill="currentColor"/></svg>',
  exit: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 17V3h8v14M10 10h7M14 7l3 3-3 3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="square"/></svg>',
  core: '<svg viewBox="0 0 20 20" aria-hidden="true"><polygon points="10,2 17,6 17,14 10,18 3,14 3,6" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="10" cy="10" r="2.6" fill="currentColor"/></svg>',
  mouseL: '<svg class="escMouseIc" viewBox="0 0 18 24" aria-hidden="true"><rect x="2" y="2" width="14" height="20" rx="6" fill="none" stroke="currentColor" stroke-opacity="0.45" stroke-width="1.4"/><path d="M2.7 8.5V8a5.3 5.3 0 0 1 5.6-5.3V10H2.7Z" fill="var(--u)"/><line x1="9" y1="2.5" x2="9" y2="10.5" stroke="currentColor" stroke-opacity="0.5" stroke-width="1.2"/><line x1="2.5" y1="10.5" x2="15.5" y2="10.5" stroke="currentColor" stroke-opacity="0.5" stroke-width="1.2"/></svg>',
  mouseR: '<svg class="escMouseIc" viewBox="0 0 18 24" aria-hidden="true"><rect x="2" y="2" width="14" height="20" rx="6" fill="none" stroke="currentColor" stroke-opacity="0.45" stroke-width="1.4"/><path d="M15.3 8.5V8a5.3 5.3 0 0 0-5.6-5.3V10h5.6Z" fill="var(--u)"/><line x1="9" y1="2.5" x2="9" y2="10.5" stroke="currentColor" stroke-opacity="0.5" stroke-width="1.2"/><line x1="2.5" y1="10.5" x2="15.5" y2="10.5" stroke="currentColor" stroke-opacity="0.5" stroke-width="1.2"/></svg>',
};

function fmtSec(s) {
  return Math.max(0, s).toFixed(s < 10 ? 1 : 0);
}

function fmtTimecode(t) {
  const s = Math.max(0, t || 0);
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  const ds = Math.floor((s * 10) % 10);
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${ds}`;
}

export class EscapeHud {
  constructor() {
    this.cache = {};
    this.offResultsKey = null;
    this.root = $('escHud');
    if (!this.root) {
      this.root = document.createElement('div');
      this.root.id = 'escHud';
      this.root.hidden = true;
      this.root.innerHTML = '<div id="escFrame" aria-hidden="true"></div><div id="escLeft"></div><div id="escRight"></div><div id="escCompass" hidden></div><div id="escChargeReady" hidden></div>';
      const hud = $('hud') || document.body;
      hud.appendChild(this.root);
    } else {
      if (!this.root.querySelector('#escFrame')) {
        const f = document.createElement('div');
        f.id = 'escFrame';
        f.setAttribute('aria-hidden', 'true');
        this.root.prepend(f);
      }
      if (!this.root.querySelector('#escCompass')) {
        const c = document.createElement('div');
        c.id = 'escCompass';
        c.hidden = true;
        this.root.appendChild(c);
      }
      if (!this.root.querySelector('#escChargeReady')) {
        const r = document.createElement('div');
        r.id = 'escChargeReady';
        r.hidden = true;
        this.root.appendChild(r);
      }
    }
    this.frameEl = this.root.querySelector('#escFrame');
    this.left = this.root.querySelector('#escLeft');
    this.right = this.root.querySelector('#escRight');
    this.compassEl = this.root.querySelector('#escCompass');
    this.chargeReadyEl = this.root.querySelector('#escChargeReady');
  }

  set(key, el, html) {
    if (this.cache[key] === html) return;
    this.cache[key] = html;
    el.innerHTML = html;
  }

  clearResultsListener() {
    if (this.offResultsKey) {
      this.offResultsKey();
      this.offResultsKey = null;
    }
  }

  show(on) {
    const active = !!on;
    this.root.hidden = !active;
    const hud = $('hud');
    if (hud) hud.classList.toggle('escActive', active);
    if (active) this.clearResultsListener();
    else {
      this.compassEl.hidden = true;
      this.chargeReadyEl.hidden = true;
    }
  }

  update(rules) {
    if (!rules || this.root.hidden) return;
    if (rules.state === 'over') {
      this.show(false);
      return;
    }
    const me = rules.human;
    if (!me) return;
    const isHunter = me.role === 'hunter';
    this.root.classList.toggle('cam', isHunter);
    this.root.classList.toggle('visor', !isHunter);
    const frameHtml = isHunter
      ? `<span class="escCorner tl"></span><span class="escCorner tr"></span><span class="escCorner bl"></span><span class="escCorner br"></span>
         <div class="escRecBar"><i class="escRecDot"></i><span>REC · CAM-01</span><span class="escTc">${fmtTimecode(rules.t)}</span></div>`
      : '<span class="escCorner tl"></span><span class="escCorner tr"></span><span class="escCorner bl"></span><span class="escCorner br"></span>';
    this.set('frame', this.frameEl, frameHtml);

    const units = isHunter ? [1, 2].map((n) => this.readUnit(rules, n)) : null;
    const leftHtml = isHunter ? this.renderHunterLeft(rules) : this.renderRunnerLeft(rules);
    const rightHtml = isHunter ? this.renderHunterRight(rules, units) : this.renderRunnerRight(rules);
    this.set('left', this.left, leftHtml);
    this.set('right', this.right, rightHtml);
    this.updateCompass(rules, isHunter);
    this.updateChargeReady(rules, isHunter, units);
  }

  readUnit(rules, n) {
    const u = typeof rules.unitState === 'function' ? rules.unitState(n) : null;
    if (u) return u;
    const m = (rules.monsters || []).find((q) => (q.unit ?? q.n) === n) || null;
    if (!m) return { n, m: null, state: rules.state === 'hunt' ? 'wait' : 'off', backT: 0, cd: 0 };
    let state = 'wait';
    if (m.birthT > 0) state = 'birth';
    else if (m.asleep) state = 'sleep';
    else if (m.stunT > 0) state = 'stun';
    else if (rules.powerT > 0) state = 'afraid';
    else if (m.charge) state = m.charge.w > 0 ? 'roar' : 'charge';
    else if (typeof rules.lane === 'function' && rules.lane(m) && !(m.cd > 0)) state = 'ready';
    else if (m.chase) state = 'chase';
    else if (m.goal) state = 'go';
    return { n, m, state, backT: 0, cd: m.cd || 0 };
  }

  updateChargeReady(rules, isHunter, units) {
    const readyUnits = isHunter && rules.state === 'hunt' && units
      ? units.filter((u) => u.state === 'ready')
      : [];
    if (!readyUnits.length) {
      if (!this.chargeReadyEl.hidden) this.chargeReadyEl.hidden = true;
      return;
    }
    const primary = readyUnits[0].n;
    const label = readyUnits.length > 1 ? '1·2번' : `${primary}번`;
    const html = `<div class="escChargeBanner u${primary}">
      <span class="escChargeUnit">${label}</span>
      <kbd>SPACE</kbd>
      <b>돌진</b>
    </div>`;
    this.chargeReadyEl.hidden = false;
    this.set('chargeReady', this.chargeReadyEl, html);
  }

  updateCompass(rules, isHunter) {
    const target = !isHunter && rules.state === 'hunt' && typeof rules.compass === 'function' ? rules.compass() : null;
    if (!target) {
      if (!this.compassEl.hidden) this.compassEl.hidden = true;
      return;
    }
    const me = rules.human;
    const rel = angleDiff(me.theta, Math.atan2(target.y - me.y, target.x - me.x));
    const tiles = Math.max(1, Math.round(Math.hypot(target.x - me.x, target.y - me.y)));
    const isExit = target.kind === 'exit';
    const label = isExit ? '출구' : '카드키';
    const html = `<div class="escStrip escCompassCard ${isExit ? 'exit' : 'key'}">
      <i class="escCompassArrow" style="transform:rotate(${rel.toFixed(3)}rad)" aria-hidden="true"></i>
      <span class="escIcon">${isExit ? ICONS.exit : ICONS.card}</span>
      <b>${label}</b>
      <span class="escMono">${tiles}칸</span>
    </div>`;
    this.compassEl.hidden = false;
    this.set('compass', this.compassEl, html);
  }

  twistInfo(twistKey) {
    const tw = twistKey ? (TWISTS[twistKey] ?? null) : null;
    if (!tw) return null;
    return { name: tw.name, runner: tw.runner, hunter: tw.hunter };
  }

  perkInfo(role, perkKey) {
    if (!perkKey) return null;
    const seat = role === 'hunter' ? 'hunter' : 'runner';
    const p = PERKS[seat]?.[perkKey];
    return p ? { name: p.name, text: p.text } : { name: perkKey, text: '' };
  }

  showKeyHelp(rules) {
    return rules.state === 'memo' || (rules.state === 'hunt' && rules.t <= 6);
  }

  floorBlock(rules) {
    const floor = rules.floor ?? 1;
    const tw = this.twistInfo(rules.twist);
    const pk = this.perkInfo(rules.human?.role, rules.perk);
    const pkBadge = pk ? `<span class="escPerkTag">${pk.name}</span>` : '';
    const twBadge = tw ? `<span class="escTwistTag">${tw.name}</span>` : '';
    const tags = pkBadge || twBadge ? `<div class="escFloorTags">${pkBadge}${twBadge}</div>` : '';
    return `<div class="escBlock escFloorRow"><span class="escFloorNum">B${String(floor).padStart(2, '0')}F</span>${tags}</div>`;
  }

  memoBlock(rules, isHunter) {
    if (rules.state !== 'memo') return '';
    const tune = rules.tune ?? ESC;
    const need = tune.KEYS_NEED ?? ESC.KEYS_NEED ?? 2;
    const tw = this.twistInfo(rules.twist);
    const goal = isHunter ? '괴물 둘로 몰아넣고 돌진' : `카드키 ${need}개 회수 후 출구 이탈`;
    const twLine = tw
      ? `<div class="escMemoTwist"><em>변칙 · ${tw.name}</em><span>${isHunter ? tw.hunter : tw.runner}</span></div>`
      : '';
    return `<div class="escBlock escMemo">
      <b>${goal}</b>
      ${twLine}
      <div class="escMemoReady"><kbd>SPACE</kbd> 준비 완료</div>
    </div>`;
  }

  keyBlock(rules) {
    const tune = rules.tune ?? ESC;
    const need = tune.KEYS_NEED ?? ESC.KEYS_NEED ?? 2;
    const held = Math.min(need, rules.keysHeld ?? 0);
    const hasKeys = Array.isArray(rules.keys) || rules.keysHeld !== undefined || rules.unlocked !== undefined;
    const unlocked = rules.unlocked ?? (hasKeys ? held >= need : false);
    if (unlocked) {
      return `<div class="escBlock escKeyBox open" aria-label="출구 열림">
        <div class="escRow"><span class="escIconLabel"><span class="escIcon">${ICONS.exit}</span><span class="escKeyBig">출구 개방</span></span></div>
      </div>`;
    }
    const pips = Array.from({ length: need }, (_, i) =>
      `<i class="escKeyPip${i < held ? ' on' : ''}" aria-hidden="true"></i>`,
    ).join('');
    return `<div class="escBlock escKeyBox" aria-label="카드키 ${held}/${need}">
      <div class="escRow">
        <span class="escIconLabel"><span class="escIcon">${ICONS.card}</span><span class="escMicro">카드키</span><span class="escKeyBig">${held}/${need}</span></span>
        <div class="escKeyPips">${pips}</div>
      </div>
    </div>`;
  }

  runnerDotsBlock(rules) {
    const runners = rules.runners || rules.players.filter((p) => p.role === 'runner');
    const dots = runners.map((p) => {
      const cls = p.escaped ? 'out' : !p.alive ? 'dead' : 'run';
      const glyph = p.escaped ? '✓' : !p.alive ? '×' : '';
      const label = p.escaped ? `${p.name} 탈출` : !p.alive ? `${p.name} 탈락` : `${p.name} 생존`;
      return `<span class="escDot ${cls}${p.human ? ' me' : ''}" style="--c:${p.css}" title="${label}" aria-label="${label}">${glyph}</span>`;
    }).join('');
    return `<div class="escBlock escDotsRow"><span class="escMicro">생존자</span><div class="escDots">${dots}</div></div>`;
  }

  powerBlock(rules, isHunter) {
    if (!(rules.powerT > 0)) return '';
    const tune = rules.tune ?? ESC;
    const powerMax = Math.max(0.1, tune.POWER_T ?? ESC.POWER_T);
    const frac = Math.max(0, Math.min(1, rules.powerT / powerMax));
    const aria = isHunter ? `코어 과부하 ${fmtSec(rules.powerT)}초` : `코어 반격 ${fmtSec(rules.powerT)}초`;
    return `<div class="escBlock escPower${isHunter ? ' hunter' : ''}${rules.powerT <= 1.5 ? ' blink' : ''}" aria-label="${aria}">
      <div class="escRow">
        <span class="escIconLabel"><span class="escIcon">${ICONS.core}</span><b>${isHunter ? '코어 과부하' : '코어 활성'}</b></span>
        <span class="escMonoNum">${fmtSec(rules.powerT)}s</span>
      </div>
      <div class="escBar"><i style="transform:scaleX(${frac.toFixed(3)})"></i></div>
    </div>`;
  }

  /* ---------- runner HUD (helmet display) ---------- */

  renderRunnerLeft(rules) {
    const tune = rules.tune ?? ESC;
    const me = rules.human;
    const maxLives = tune.LIVES ?? ESC.LIVES;
    const lives = Math.max(0, Math.min(maxLives, me.lives ?? 0));
    const segs = Array.from({ length: maxLives }, (_, i) =>
      `<i class="escVitalSeg${i < lives ? ' on' : ''}" aria-hidden="true"></i>`,
    ).join('');
    const safeTag = me.alive && lives > 0 && me.safeT > 0 ? `<span class="escSafeTag">무적 ${fmtSec(me.safeT)}s</span>` : '';

    return `${this.floorBlock(rules)}
      ${this.memoBlock(rules, false)}
      ${this.keyBlock(rules)}
      <div class="escBlock escVitals" aria-label="생명 ${lives}/${maxLives}">
        <span class="escMicro">생명</span>
        <div class="escVitalBars">${segs}</div>
        ${safeTag}
      </div>
      ${this.runnerDotsBlock(rules)}
      ${this.powerBlock(rules, false)}`;
  }

  renderRunnerRight(rules) {
    const me = rules.human;
    let skillCard = '';
    if (me.shieldT > 0) {
      skillCard = `<div class="escBlock escSkillBlock">${this.skillBox('shield', SKILLS.shield.css, SKILLS.shield.name, `${fmtSec(me.shieldT)}s`)}</div>`;
    } else if (me.dashT > 0) {
      skillCard = `<div class="escBlock escSkillBlock">${this.skillBox('dash', SKILLS.dash.css, SKILLS.dash.name, `${fmtSec(me.dashT)}s`)}</div>`;
    } else if (me.skill && SKILLS[me.skill]) {
      const s = SKILLS[me.skill];
      const desc = s.id === 'dash' && me.startDash ? `${me.startDash}초간 1.5배 속도` : SKILL_DESC[s.id] ?? s.desc;
      skillCard = `<div class="escBlock escSkillBlock">${this.skillBox(s.id, s.css, s.name, desc)}</div>`;
    }

    const keys = this.showKeyHelp(rules)
      ? '<div class="escBlock escKeys"><div><kbd>WASD</kbd> 이동</div><div><kbd>마우스</kbd> <kbd>Q</kbd> <kbd>E</kbd> 시점</div><div><kbd>클릭</kbd> 장비 사용</div></div>'
      : '';
    return `${skillCard}${keys}`;
  }

  skillBox(id, color, name, desc) {
    return `<div class="escSkill"><div class="escSkillGlyph" style="--c:${color}">${icon(id)}</div><div class="escSkillText"><b>${name}</b><span>${desc}</span></div></div>`;
  }

  /* ---------- hunter HUD (control-room terminal) ---------- */

  renderHunterLeft(rules) {
    const tune = rules.tune ?? ESC;
    const totalTime = tune.TIME ?? ESC.TIME;
    const rushTime = tune.RUSH ?? ESC.RUSH;
    const rush = rules.state === 'hunt' && (totalTime - rules.t) <= rushTime;
    const gateMaxCD = rush ? (tune.GATE_CD_RUSH ?? ESC.GATE_CD_RUSH) : (tune.GATE_CD ?? ESC.GATE_CD);
    const gCD = Math.max(0, rules.gateCD || 0);
    const gFrac = gCD > 0 ? Math.max(0, Math.min(1, 1 - gCD / Math.max(0.1, gateMaxCD))) : 1;
    const gateSwitches = (rules.gates || []).map((g) => {
      let cls = 'ready';
      if (g.warnT > 0) cls = 'warn';
      else if (g.cd > 0) cls = 'cd';
      else if (gCD > 0) cls = 'wait';
      return `<div class="escSwitch ${cls}"><i class="escLed" aria-hidden="true"></i><b>${g.n}</b></div>`;
    }).join('');

    return `${this.floorBlock(rules)}
      ${this.memoBlock(rules, true)}
      ${this.keyBlock(rules)}
      <div class="escBlock escDoorPanel">
        <div class="escRow"><span class="escMicro">차단문</span><span class="escMicro">${gCD > 0 ? `${fmtSec(gCD)}s` : '준비됨'}</span></div>
        <div class="escSwitches">${gateSwitches}</div>
        <div class="escBar${gCD <= 0 ? ' ready' : ''}"><i style="transform:scaleX(${gFrac.toFixed(3)})"></i></div>
      </div>
      ${this.runnerDotsBlock(rules)}`;
  }

  unitCard(u, rules) {
    const tune = rules.tune ?? ESC;
    const cdMax = Math.max(0.1, tune.CHARGE_CD ?? 7);
    const backMax = Math.max(0.1, tune.UNIT_BACK ?? 12);
    const st = u.state || 'wait';
    const stateText = st === 'back' ? `복귀 ${Math.ceil(u.backT || 0)}s` : (UNIT_STATE_TEXT[st] || '대기');
    const clickText = u.n === 1 ? '왼쪽 클릭' : '오른쪽 클릭';
    const mouseIc = u.n === 1 ? ICONS.mouseL : ICONS.mouseR;

    let frac = 1;
    let cdLabel = '';
    if (st === 'back') {
      frac = Math.max(0, Math.min(1, 1 - (u.backT || 0) / backMax));
    } else if (st === 'roar' || st === 'charge') {
      frac = 1;
    } else if (u.cd > 0) {
      frac = Math.max(0, Math.min(1, 1 - u.cd / cdMax));
      cdLabel = `${fmtSec(u.cd)}s`;
    }

    const activeCls = st === 'ready' || st === 'roar' || st === 'charge' ? ` st-${st}`
      : (st === 'back' || st === 'stun' || st === 'sleep' || st === 'afraid' || st === 'off') ? ' st-down'
      : st === 'chase' ? ' st-chase' : '';

    return `<div class="escBlock escUnit u${u.n}${activeCls}">
      <div class="escUnitHead">
        <span class="escUnitId">${mouseIc}<b>${u.n}번</b><span class="escUnitBtn">${clickText}</span></span>
        <span class="escUnitState">${stateText}</span>
      </div>
      <div class="escUnitMeter">
        <div class="escBar"><i style="transform:scaleX(${frac.toFixed(3)})"></i></div>
        ${cdLabel ? `<span class="escUnitCd">${cdLabel}</span>` : ''}
      </div>
    </div>`;
  }

  renderHunterRight(rules, units) {
    const powerWarn = this.powerBlock(rules, true);
    const unitCards = units ? `<div class="escUnits">${units.map((u) => this.unitCard(u, rules)).join('')}</div>` : '';
    const controls = this.showKeyHelp(rules)
      ? `<div class="escBlock escKeys hunter">
          <div><kbd>왼쪽 클릭</kbd> 1번 보내기</div>
          <div><kbd>오른쪽 클릭</kbd> 2번 보내기</div>
          <div><kbd>SPACE</kbd> 돌진 · <kbd>1~5</kbd> 차단문</div>
        </div>`
      : '';
    return `${powerWarn}${unitCards}${controls}`;
  }

  /* ---------- results screen (terse incident report + plain equipment slots) ---------- */

  results({ rules, best = 0, record = false, next = null, onNext, onAgain, onOther, onMenu }) {
    this.clearResultsListener();
    this.root.hidden = true;
    this.compassEl.hidden = true;
    this.chargeReadyEl.hidden = true;
    const ov = $('overlay');
    if (!ov) return;
    const res = rules.result || { win: false, escaped: 0, reason: 'time', time: 0 };
    const st = rules.stats || {};
    const role = rules.human?.role === 'hunter' ? 'hunter' : 'runner';
    const isHunter = role === 'hunter';
    const floor = rules.floor ?? 1;
    const tw = this.twistInfo(rules.twist);
    const runners = rules.runners || rules.players.filter((p) => p.role === 'runner');
    const reason = REASON_TEXT[res.reason] || '작전 종료';
    const floorCode = `B${String(floor).padStart(2, '0')}F`;
    const subParts = ['사건 보고', floorCode, tw ? tw.name : null].filter(Boolean);
    const stillInMaze = res.reason === 'escaped' || res.reason === 'caught' || res.reason === 'stopped' || res.reason === 'lost';

    const runnerPills = runners.map((p) => {
      const cls = p.escaped ? 'out' : !p.alive ? 'dead' : 'stay';
      const glyph = p.escaped ? '✓' : !p.alive ? '×' : '·';
      const state = p.escaped ? '이탈' : !p.alive ? '신호 끊김' : (stillInMaze ? '구역 내' : '미이탈');
      return `<div class="escResPill ${cls}${p.human ? ' me' : ''}">
        <span class="escDot ${cls}" style="--c:${p.css}" aria-hidden="true">${glyph}</span>
        <b>${p.name}</b>
        <span>${state}</span>
      </div>`;
    }).join('');

    const won = !!res.win;
    const title = won ? (isHunter ? '봉쇄 성공' : '탈출 성공') : isHunter ? '봉쇄 실패' : rules.human.alive ? '탈출 실패' : '신호 끊김';
    const statusTag = won ? '통과' : '종료';
    const otherLabel = isHunter ? '탈출자로 전환' : '술래로 전환';
    const bestLine = `<div class="escBestRow${record ? ' newRec' : ''}"><span>최고 기록 <b>${best > 0 ? `${best}층` : '—'}</b></span>${record ? '<span class="escRecordTag">새 기록</span>' : ''}</div>`;
    const hunterStatLine = isHunter
      ? `<p class="escResStat">돌진 적중 <b>${st.hits ?? 0}/${st.charges ?? 0}</b> · 차단문 <b>${st.swaps ?? 0}회</b> · 물기 <b>${st.bites ?? 0}회</b></p>`
      : '';

    const perkKeys = Object.keys(PERKS[role] || {});
    const hasNextOffers = won && !!next && perkKeys.length > 0;
    let pickBlock = '';
    if (hasNextOffers) {
      const nextFloor = floor + 1;
      const nextCode = `B${String(nextFloor).padStart(2, '0')}F`;
      const nextTw = this.twistInfo(next.twist);
      let nextHead;
      if (nextTw) {
        nextHead = `<div class="escNextHead"><span class="escMicro">다음 ${nextCode}</span><b>${nextTw.name}</b><em>${isHunter ? nextTw.hunter : nextTw.runner}</em></div>`;
      } else if (nextFloor === 2) {
        nextHead = `<div class="escNextHead"><span class="escMicro">다음 ${nextCode}</span><b class="newFeat">복도에 스킬 장비가 놓임</b></div>`;
      } else {
        nextHead = `<div class="escNextHead"><span class="escMicro">다음 ${nextCode}</span><b>장비 슬롯 선택</b></div>`;
      }
      const cards = perkKeys.map((key, idx) => {
        const info = this.perkInfo(role, key);
        const keep = next.held && key === next.held;
        return `<button type="button" class="escOffer${keep ? ' keep' : ''}" data-perk="${key}">
          <div class="escOfferTop"><span class="escSlotCode"><kbd>${idx + 1}</kbd></span>${keep ? '<span class="escKeepTag">유지</span>' : ''}</div>
          <b>${info.name}</b>
          <span>${info.text}</span>
        </button>`;
      }).join('');
      pickBlock = `<div class="escNextBox">${nextHead}<div class="escOffers">${cards}</div></div>`;
    }

    const actionBtns = hasNextOffers
      ? `<button id="escOtherBtn" class="ghost">${otherLabel}</button><button id="escMenuBtn" class="ghost">메뉴로</button>`
      : `<button id="escPrimaryBtn" class="go">${won ? `B${String(floor + 1).padStart(2, '0')}F 진입` : '1층부터 재투입'}</button><button id="escOtherBtn" class="ghost">${otherLabel}</button><button id="escMenuBtn" class="ghost">메뉴로</button>`;

    ov.innerHTML = `<div class="card escResult${won ? ' pass' : ' fail'}${hasNextOffers ? ' hasOffers' : ''}">
      <div class="escResTop">
        <p class="sub">${subParts.join(' · ')}</p>
        <span class="escStatusTag ${won ? 'pass' : 'fail'}">${statusTag}</span>
      </div>
      <h2>${title}</h2>
      <p class="lead">${reason}</p>
      ${bestLine}
      ${hunterStatLine}
      <div class="escResRunners">${runnerPills}</div>
      ${pickBlock}
      <div class="btns">${actionBtns}</div>
    </div>`;
    ov.className = 'show escOverlay';

    const openedAt = performance.now();
    const ready = () => performance.now() - openedAt >= 900; // the last presses of Space or a door key belong to the round

    if (hasNextOffers) {
      let chosen = false;
      const choose = (key) => {
        if (chosen || !ready()) return;
        chosen = true;
        this.clearResultsListener();
        onNext?.(key);
      };
      for (const btn of ov.querySelectorAll('.escOffer')) {
        btn.onclick = () => choose(btn.dataset.perk);
      }
      const onKey = (e) => {
        if (e.repeat || !ready()) return;
        const m = /^(?:Digit|Numpad)([1-3])$/.exec(e.code);
        if (!m) return;
        const key = perkKeys[Number(m[1]) - 1];
        if (!key) return;
        e.preventDefault();
        choose(key);
      };
      addEventListener('keydown', onKey);
      this.offResultsKey = () => removeEventListener('keydown', onKey);
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    } else {
      const primary = $('escPrimaryBtn');
      if (primary) {
        primary.onclick = () => {
          if (!ready()) return;
          this.clearResultsListener();
          if (won) (onNext || onAgain)?.(null);
          else onAgain?.();
        };
        primary.focus();
      }
    }

    $('escOtherBtn').onclick = () => { this.clearResultsListener(); onOther?.(); };
    $('escMenuBtn').onclick = () => { this.clearResultsListener(); onMenu?.(); };
  }
}
