// The escape mode on this computer's screen: menu, input, camera, sound and HUD around the rules in rules.js.
// The person is either a runner in first person or the hunter, who stays on the map until the end.
import { CFG } from '../config.js';
import { ESC } from './config.js';
import { DIRS } from '../maze.js';
import { SKILLS } from '../skills.js';
import { THEMES } from '../themes.js';
import { hasLOS } from '../vision.js';
import { angleDiff, yawFromTheta, thetaFromYaw } from '../movement.js';
import { settings, saveSettings } from '../settings.js';
import { makeRng } from '../rng.js';
import { DIR_ANGLE } from '../rules.js';
import { EscapeRules } from './rules.js';
import { EscapeView } from './view.js';
import { EscapeHud } from './hud.js';
import { nextTwist } from './floors.js';

const T = CFG.TILE;
const NO_OBJECTS = { orbs: [], portals: [], smokes: [], traps: [], powers: [], portalCD: 0 };
const tagName = (p) => `<b style="color:${p.css}">${p.name}</b>`;

export class EscapeGame {
  /** onClassic: leaves for the weapon hunt. */
  constructor(world, hud, input, sfx, onClassic) {
    Object.assign(this, { world, hud, input, sfx, onClassic });
    this.view = new EscapeView(world);
    this.eh = new EscapeHud();
    this.role = settings.role;
    this.paused = false;
    this.closed = false;
    this.floor = 1;
    this.twist = null; // of this floor, chosen when the floor before was won
    this.perk = null; // the person's one perk, kept until the climb ends
    this.loose = false; // a runner without the mouse lock, see frame()
    input.onLost = () => this.pause();
    input.onKey = (code) => this.onKey(code);
    world.setStyle('site');
    sfx.site = true;
    this.setup();
    this.showMenu();
  }

  /** 'menu', 'done' (results on screen) or the state of the round. */
  get state() { return this.screen ?? this.rules.state; }
  /** The values of this round: ESC, changed by the floor and its twist. */
  get tune() { return this.rules.tune ?? ESC; }
  get hunting() { return this.rules.human.role === 'hunter'; }

  snapshot() { return {}; }

  /** Takes everything of this mode off the screen. */
  close() {
    if (this.closed) return;
    this.closed = true;
    this.view.clear();
    this.eh.show(false);
    this.hud.root.classList.remove('onmap');
    this.hud.el.scores.hidden = false;
    this.hud.danger(null);
    this.hud.vignette(0);
    this.hud.shield(false);
    this.hud.lockHint(null);
    this.world.setStyle(null);
    this.world.menuCam = null;
    this.sfx.site = false;
  }

  /** A fresh maze for the chosen role. */
  setup() {
    const r = (this.rules = new EscapeRules({ role: this.role, diff: settings.diff, shape: 'mix', floor: this.floor, twist: this.twist, perk: this.perk }));
    r.emit = (type, d) => this.on(type, d);
    r.drivePeople = (dt) => this.drivePeople(dt);
    r.newRound();
    r.human.name = '나';
    if (this.builtFor !== this.role) { // bodies are only rebuilt when the seats change
      this.world.createPlayers(r.players);
      this.builtFor = this.role;
    }
    this.world.buildMaze(r.baseGrid);
    this.world.resetRound();
    this.view.build(r);
    this.tickAt = -1;
    this.heartT = 0;
    this.wasReady = false;
    this.told = false; // about the noise of steps
    this.steps = new Map(); // player or monster -> { x, y, d } for the sound of their steps
    this.mouse = [0, 0, false];
  }

  /* ---------- screens ---------- */

  showMenu() {
    this.screen = 'menu';
    this.paused = false;
    this.setScene();
    this.world.camMode = 'menu';
    this.input.setLook(false);
    this.input.setPlay(false);
    this.hud.show(false);
    this.eh.show(false);
    this.hud.escapeMenu({
      role: this.role,
      onRole: (role) => { this.role = settings.role = role; saveSettings(); this.sfx.click(); },
      onPick: () => this.sfx.click(),
      onChange: (id) => { if (id !== 'sens') this.sfx.toggle(false); },
      best: () => this.best(),
      onStart: () => this.start(1),
      onClassic: () => this.onClassic(),
    });
  }

  /** Highest floor passed with this role and difficulty. */
  best() { return settings.best[`${this.role}-${settings.diff}`] || 0; }

  /** Called from a button, so the click can lock the mouse to the game. Without arguments a new climb begins. */
  start(floor = 1, twist = null, perk = null) {
    const fromMenu = this.screen === 'menu';
    Object.assign(this, { floor, twist, perk });
    this.sfx.init();
    this.sfx.click();
    this.setup();
    this.screen = null;
    this.hud.hideOverlay();
    this.hud.clearFeed();
    this.hud.show(true);
    this.hud.minimap(false);
    this.hud.crosshair(false);
    this.hud.status('');
    this.hud.set('scores', ''); // the escape HUD lists the players itself
    this.hud.el.scores.hidden = true;
    this.eh.show(true);
    this.hud.root.classList.toggle('onmap', this.hunting); // big words must not cover the hunter's map
    this.input.setLook(false);
    this.input.setPlay(true, this.hunting || this.loose);
    this.hud.banner(''); // nothing may cover the map while it has to be learnt
    if (fromMenu) this.world.tweenTo(this.world.overheadState(), 1, 0, 0, 'overhead');
  }

  pause() {
    if (this.paused || !['memo', 'drop', 'hunt', 'end'].includes(this.state)) return;
    this.paused = true;
    this.input.setPlay(false);
    this.sfx.pause(true);
    this.hud.pause({
      round: this.hunting ? '봉쇄구역 · 술래' : '봉쇄구역 · 탈출자',
      note: '메뉴로 나가면 이번 판은 사라짐.',
      onResume: () => this.unpause(),
      onQuit: () => { this.sfx.pause(false); this.leave(); },
      onChange: (id) => { if (id !== 'sens') this.sfx.toggle(false); },
    });
  }

  unpause() {
    if (!this.paused) return;
    this.paused = false;
    this.sfx.pause(false);
    this.hud.hideOverlay();
    this.input.consumeFire();
    this.input.setPlay(true, this.hunting || this.loose);
  }

  leave() {
    Object.assign(this, { floor: 1, twist: null, perk: null });
    this.setup();
    this.showMenu();
  }

  showResults() {
    this.screen = 'done';
    this.input.setPlay(false);
    this.hud.danger(null);
    this.hud.vignette(0);
    this.hud.shield(false);
    this.hud.lockHint(null);
    this.sfx.verdict(this.rules.result.win);
    const won = this.rules.result.win, record = won && this.floor > this.best();
    if (record) {
      settings.best[`${this.role}-${settings.diff}`] = this.floor;
      saveSettings();
    }
    const rng = makeRng(Math.random() * 2 ** 32);
    const next = won ? { twist: nextTwist(this.twist, rng, this.floor + 1), held: this.perk } : null;
    this.eh.results({
      rules: this.rules,
      best: this.best(),
      record,
      next,
      onNext: (perk) => { this.start(this.floor + 1, next.twist, perk); this.sfx.floor(); },
      onAgain: () => this.start(1),
      onOther: () => { this.role = settings.role = this.hunting ? 'runner' : 'hunter'; saveSettings(); this.start(1); },
      onMenu: () => this.leave(),
    });
  }

  /* ---------- input ---------- */

  onKey(code) {
    if (code === 'KeyP' || (code === 'Escape' && this.input.free)) {
      if (this.paused) this.unpause();
      else this.pause();
      return;
    }
    if (code === 'KeyM') {
      const muted = this.sfx.toggle();
      this.hud.banner(muted ? '소리 끔' : '소리 켬', '', 800);
      return;
    }
    if (this.paused || this.screen) return; // the maze behind a menu must not run
    if (code === 'Space' && this.state === 'memo') { this.rules.skipMemo(); return; } // ready before the time is up
    if (this.state !== 'hunt' || !this.hunting) return;
    const digit = /^(?:Digit|Numpad)([1-9])$/.exec(code);
    if (digit) this.swap(Number(digit[1]));
    else if (code === 'Space') this.charge();
  }

  swap(n) {
    if (!this.rules.gates.some((g) => g.n === n)) return;
    if (!this.rules.swapGate(n)) this.sfx.empty();
  }

  charge() { if (!this.rules.tryCharge()) this.sfx.empty(); }

  readInput(dt) {
    const r = this.rules, me = r.human, inp = this.input;
    if (this.hunting) {
      const clicks = inp.consumeClicks();
      if (r.state !== 'hunt') return;
      for (const [x, y, button] of clicks) {
        const hit = this.view.pick(x, y, r), n = button === 2 ? 2 : 1;
        if (hit?.tile && r.order(n, hit.tile.x + 0.5, hit.tile.y + 0.5)) this.sfx.order?.(n);
      }
      return;
    }
    this.mouse = [0, 0, false];
    if (r.state !== 'hunt') return;
    const [mx, my] = inp.consumeMouse();
    this.mouse = [mx, my, inp.consumeFire()];
    const sens = CFG.MOUSE_SENS * settings.sens;
    me.yaw -= mx * sens;
    me.pitch = Math.max(-1.35, Math.min(1.35, me.pitch - my * sens));
    const turn = (inp.key('ArrowLeft') || inp.key('KeyQ') ? 1 : 0) - (inp.key('ArrowRight') || inp.key('KeyE') ? 1 : 0);
    me.yaw += turn * 2.6 * dt;
    me.theta = thetaFromYaw(me.yaw);
  }

  /** Called by the rules once per step of the hunt. */
  drivePeople(dt) {
    const r = this.rules, me = r.human;
    if (r.state !== 'hunt') return;
    if (this.hunting || !me.alive || me.escaped) return;
    const k = (...c) => (c.some((x) => this.input.key(x)) ? 1 : 0);
    r.walk(me, k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown'), k('KeyD') - k('KeyA'), dt);
    if (this.mouse[2]) r.useSkill(me);
  }

  /* ---------- frame ---------- */

  frame(dt) {
    if (this.paused) { this.draw(0); return; }
    if (this.input.waiting()) { // a runner never plays with a loose cursor
      this.input.tryLock();
      if (this.input.refused) { // this window forbids the lock: go on with a visible cursor
        this.loose = true;
        this.input.setPlay(true, true);
        this.input.setLook(this.state === 'hunt');
        this.hud.feed('마우스 고정 안 됨 · Q, E로도 돌 수 있음');
        return;
      }
      this.hud.lockHint(this.input.needsClick() ? '화면을 클릭하면 계속' : null);
      this.draw(0);
      return;
    }
    if (!this.screen) {
      this.readInput(dt);
      if (this.rules.state === 'hunt' && !this.hunting) this.route = this.rules.routeOf(this.rules.human); // to notice when it changes
      this.rules.update(dt);
      this.follow();
      if (this.rules.state === 'over') this.showResults();
    }
    this.sound(dt);
    this.draw(dt);
    if (!this.screen) this.updateHud();
  }

  /** Count-in and the dive into the maze. */
  follow() {
    const r = this.rules;
    if (r.state === 'memo') {
      const n = Math.ceil(this.tune.MEMO - r.t);
      if (n !== this.tickAt) {
        this.tickAt = n;
        if (n > 0) this.sfx.count(false);
      }
    } else if (r.state === 'drop' && !this.hunting) this.world.updateSwoop(Math.min(1, r.t / ESC.DROP));
  }

  /** Behind the menu: one survivor in the longest corridor, and what waits at its end. */
  setScene() {
    const r = this.rules, g = r.grid;
    let run = { n: 0 };
    for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) for (let d = 0; d < 4; d++) {
      let n = 0;
      while (g.isOpen(x + DIRS[d][0] * n, y + DIRS[d][1] * n)) n++;
      if (n > run.n) run = { x, y, d, n };
    }
    const at = (k) => ({ x: run.x + 0.5 + DIRS[run.d][0] * k, y: run.y + 0.5 + DIRS[run.d][1] * k }), theta = DIR_ANGLE[run.d];
    r.players.forEach((p) => { p.hidden = true; });
    const side = { x: -DIRS[run.d][1] * 0.24, y: DIRS[run.d][0] * 0.24 }, p = at(1.9); // to the right, so the end stays in view
    Object.assign(r.runners[0], { x: p.x + side.x, y: p.y + side.y, theta, hidden: false });
    r.monsters.push({ ...at(Math.min(run.n - 1, 4.6)), n: 1, dir: -1, theta: theta + Math.PI, unit: 0, birthT: 0, stunT: 0, campT: 0, asleep: false });
    this.world.startCollapse([], run.x, run.y, r.baseGrid, r.theme, makeRng(r.seed ^ 0x51ed27), r.plan);
    this.world.shakeK = 0;
    this.world.menuCam = { ...at(0.1), yaw: yawFromTheta(theta) };
  }

  /** May the person at this screen see where p is? */
  shown(p) {
    const r = this.rules;
    if (p.hidden) return false;
    if (!this.hunting || this.screen === 'menu' || r.state === 'over') return true;
    return !p.alive || (r.state === 'hunt' && r.seenBy(p));
  }

  draw(dt) {
    const r = this.rules, first = this.world.camMode === 'fps' || this.world.camMode === 'swoop';
    // The world draws players as it finds them, so it gets copies in which unseen ones are hidden.
    const players = r.players.map((p) => ({ ...p, hidden: !this.shown(p) }));
    this.view.update(dt, r, { map: !first, hunter: this.hunting && !this.screen });
    this.world.render(dt, { state: r.state === 'memo' ? 'ready' : r.state, players, human: r.human, objects: this.screen === 'menu' ? NO_OBJECTS : r.objects, axe: null, spec: null });
  }

  /* ---------- what happened ---------- */

  on(type, d) {
    this.view.on(type, d, this.rules);
    this[`on_${type}`]?.(d);
  }

  on_drop() {
    const r = this.rules, me = r.human;
    this.sfx.boom();
    if (this.hunting) return;
    // Nothing falls here, but the plan view turns into a real place just like in the weapon hunt.
    this.world.startCollapse([], me.x, me.y, r.baseGrid, r.theme, makeRng(r.seed ^ 0x51ed27), r.plan);
    this.world.startSwoop(me.x, me.y, me.theta);
  }

  on_hunt() {
    const me = this.rules.human;
    this.sfx.count(true);
    if (this.hunting) {
      this.hud.banner('사냥 시작', '왼쪽 클릭 1번 · 오른쪽 클릭 2번', 1800);
      this.input.consumeClicks();
      return;
    }
    this.world.updateSwoop(1);
    me.yaw = yawFromTheta(me.theta);
    me.pitch = 0;
    this.input.consumeFire();
    this.world.camMode = 'fps';
    this.input.setLook(true);
    this.hud.big('출발!');
  }

  on_warn(d) {
    const near = Math.min(this.far(d.a), this.far(d.b));
    this.sfx.rumble(this.hunting ? undefined : { v: Math.max(0.25, 1 - near / 14), pan: 0, muffle: near > 5 });
  }

  on_swap(d) {
    this.routeNews();
    const at = d.shut === 'a' ? d.a : d.b;
    this.sfx.rumble(this.loud(at.x + 0.5, at.y + 0.5));
    if (!this.hunting && Math.min(this.far(d.a), this.far(d.b)) < 7) this.world.shake(0.5);
  }

  /** Walls moved: say so when it changes this runner's own way, for better or worse. */
  routeNews() {
    const r = this.rules, me = r.human;
    if (this.hunting || !me.alive || me.escaped) return;
    const by = r.routeOf(me) - this.route;
    if (by >= 4) this.hud.banner('외운 길이 막혔다!', '다른 길을 찾아야 함', 1500);
    else if (by <= -4 && this.route > 12) this.hud.banner('지름길이 열렸다!', '어딘가에 더 빠른 길이 생김', 1500);
  }

  on_key(d) {
    const p = this.rules.players[d.id];
    this.sfx.key();
    this.hud.feed(`${tagName(p)} 카드키 획득 · ${d.held}/${this.tune.KEYS_NEED}`);
    if (p === this.rules.human) this.hud.big('카드키 확보');
  }

  on_unlock() {
    this.sfx.unlock();
    this.hud.banner('출구가 열렸다!', this.hunting ? '못 나가게 막을 것' : '외워 둔 출구로', 1800);
  }

  on_sleep(d) { if (this.hunting) this.hud.feed(`${d.n}번 괴물 잠듦 · 출구 앞에 오래 있으면 잠듦`); }

  on_calloff(d) { if (this.hunting) this.hud.feed(`${d.n}번 문이 막혀서 취소됨`); }

  on_summon(d) {
    this.sfx.growl(this.loud(d.x, d.y));
    if (this.rules.t < 1) return; // the two from the start
    this.hud.feed(this.hunting ? (d.n > ESC.UNITS ? '혼자 다니는 괴물이 늘어남' : `${d.n}번 괴물 돌아옴`) : '<b>괴물이 더 나타남</b>');
  }

  on_bite(d) {
    const p = this.rules.players[d.id];
    this.sfx.bite(this.loud(d.x, d.y));
    this.hud.feed(`${tagName(p)} 물림`);
    if (this.hunting) { this.sfx.hit(); this.hud.big(d.charged ? '돌진 적중!' : '물었다!', 'kill'); }
    if (p !== this.rules.human) return;
    this.hud.hurt();
    this.world.shake(1);
    if (d.lives > 0) this.hud.banner('물렸다!', `한 번 더 잡히면 탈락 · ${ESC.SAFE_T}초 무적`, 1800);
  }

  on_out(d) {
    const p = this.rules.players[d.id];
    this.world.killPlayer(d.id);
    this.sfx.death(this.loud(d.x, d.y));
    this.hud.feed(`${tagName(p)} 탈락`);
    if (this.hunting) this.hud.big('탈락시킴!', 'kill');
    if (p === this.rules.human) this.hud.banner('잡혔다!', '', 1500);
  }

  on_block(d) {
    this.world.burst(d.x * T, 1.2, d.y * T, 30, SKILLS.shield.color, 6);
    this.sfx.block(this.loud(d.x, d.y));
  }

  on_escape(d) {
    const p = this.rules.players[d.id];
    this.sfx.escaped();
    this.hud.feed(`${tagName(p)} 탈출!`);
    if (p === this.rules.human) this.hud.banner('탈출!', `${Math.floor(this.rules.t)}초 만에 빠져나옴`, 1500);
  }

  on_power(d) {
    this.sfx.power();
    if (this.hunting) this.hud.banner('괴물이 겁먹음!', `${this.tune.POWER_T}초 동안 도망칠 것`, 1500);
    else this.hud.banner('역전!', d.id === 0 ? '괴물을 잡아라' : `${this.rules.players[d.id].name} 덕분 · 괴물을 잡아라`, 1500);
  }

  on_eaten(d) {
    this.sfx.eaten(this.loud(d.x, d.y));
    this.hud.feed(`${tagName(this.rules.players[d.id])} 괴물 잡음`);
    if (d.id === 0 && !this.hunting) this.hud.big('잡았다!', 'kill');
  }

  on_orb(d) { if (d.id === 0) this.sfx.gear(); }
  on_skill(d) { this.sfx.skill(this.loud(d.x, d.y), d.kind); }
  on_trap(d) { this.sfx.snap(this.loud(d.x, d.y)); }

  /** Only the hunter hears where runners are; a runner is told once that moving gives them away. */
  on_noise(d) {
    if (this.hunting) { this.sfx.noise?.({ ...this.loud(d.x, d.y), v: d.kind === 'step' ? 0.35 : 0.7 }); return; }
    if (d.id !== 0 || this.told) return;
    this.told = true;
    this.hud.feed('움직이면 발소리로 위치가 들킴 · 멈추면 조용함');
  }

  on_roar(d) {
    this.sfx.roar?.(this.hunting ? this.loud(d.x, d.y) : this.scare(d));
    if (this.inWay(d)) this.hud.banner('돌진이 온다!', '옆길로 피하기', 700);
  }

  on_charge(d) { this.sfx.charge?.(this.hunting ? this.loud(d.x, d.y) : this.scare(d)); }

  on_crash(d) {
    this.sfx.crash?.(this.loud(d.x, d.y));
    if (!this.hunting && this.far({ x: d.x - 0.5, y: d.y - 0.5 }) < 5) this.world.shake(0.7);
  }

  /** A roar carries further than a step. */
  scare(d) { const at = this.loud(d.x, d.y); return { ...at, v: Math.min(1, at.v * 1.5) }; }

  /** Does the person stand in the corridor a monster is about to rush down? */
  inWay(d) {
    const me = this.rules.human;
    if (this.hunting || !me.alive || me.escaped) return false;
    return me.x > Math.min(d.x, d.x1) - 0.5 && me.x < Math.max(d.x, d.x1) + 0.5 && me.y > Math.min(d.y, d.y1) - 0.5 && me.y < Math.max(d.y, d.y1) + 0.5;
  }

  on_end() {
    this.input.setLook(false);
    this.hud.danger(null);
    if (this.world.camMode === 'fps') this.world.tweenTo(this.world.overheadState(), 1.4, 1, 0, 'overhead');
  }

  /* ---------- sound ---------- */

  far(tile) { const me = this.rules.human; return Math.hypot(tile.x + 0.5 - me.x, tile.y + 0.5 - me.y); }

  /** How the person hears a sound made at (x, y): volume, left/right, and whether a wall dulls it. */
  loud(x, y) {
    const r = this.rules, me = r.human, map = this.hunting || this.world.camMode !== 'fps';
    if (map) return { v: 0.7, pan: Math.max(-0.8, Math.min(0.8, (x - r.grid.w / 2) / r.grid.w)), muffle: false };
    const dx = x - me.x, dy = y - me.y, d = Math.hypot(dx, dy);
    if (d < 0.05) return { v: 1, pan: 0, muffle: false };
    const muffle = !hasLOS(r.grid, me.x, me.y, x, y);
    return { v: Math.max(0.05, 1 - d / 14) ** 1.4 * (muffle ? 0.75 : 1), pan: Math.sin(Math.atan2(dy, dx) - me.theta) * Math.min(1, d) * 0.85, muffle };
  }

  /** True each time `o` has moved another `every` tiles. */
  stepped(o, every) {
    const s = this.steps.get(o);
    if (!s) { this.steps.set(o, { x: o.x, y: o.y, d: 0 }); return false; }
    const d = Math.hypot(o.x - s.x, o.y - s.y);
    s.x = o.x;
    s.y = o.y;
    if (d < 1) s.d += d;
    if (s.d < every) return false;
    s.d = 0;
    return true;
  }

  /** The closest monster that can bite, as { m, d }. */
  danger() {
    const r = this.rules, me = r.human;
    let best = null;
    for (const m of r.monsters) {
      if (m.birthT > 0 || m.stunT > 0 || r.powerT > 0) continue;
      const d = Math.hypot(m.x - me.x, m.y - me.y);
      if (!best || d < best.d) best = { m, d };
    }
    return best;
  }

  sound(dt) {
    const s = this.sfx, r = this.rules, me = r.human;
    if (this.screen === 'menu') { s.music('menu'); return; }
    if (this.screen === 'done' || r.state === 'end') { s.music('rest'); return; }
    if (r.state !== 'hunt') { s.music('search', r.state === 'drop' ? 1 : 0.5); return; }
    const near = this.hunting ? null : this.danger(), left = this.tune.TIME - r.t;
    s.music('hunt', Math.min(1, (near ? Math.max(0, 1 - near.d / 8) : 0.4) + (left < this.tune.RUSH ? 0.4 : 0)));
    for (const p of r.runners) {
      if (!p.alive || p.escaped || !this.stepped(p, 2.09 / T) || this.hunting) continue;
      const at = this.loud(p.x, p.y);
      at.v *= p === me ? 0.7 : 0.55;
      if (at.v > 0.13) s.step(at);
    }
    if (this.hunting) {
      const ready = r.units.some((u) => r.lane(r.unit(u.n)));
      if (ready && !this.wasReady) s.ready?.();
      this.wasReady = ready;
    }
    for (const m of r.monsters) {
      if (!this.stepped(m, 1.1)) continue;
      const at = this.loud(m.x, m.y);
      if (this.hunting) at.v = m.unit ? 0.2 : 0;
      if (at.v > 0.1) s.claw(at);
    }
    if (left <= 5 && left > 0 && Math.ceil(left) !== this.tickAt) {
      this.tickAt = Math.ceil(left);
      s.tick();
    }
    this.heartT -= dt;
    if (near && near.d < 5 && this.heartT <= 0) {
      this.heartT = 0.4 + near.d * 0.12;
      s.heart(1 - near.d / 7);
    }
  }

  /* ---------- HUD ---------- */

  updateHud() {
    const r = this.rules, h = this.hud, me = r.human, st = r.state, left = Math.max(0, this.tune.TIME - r.t);
    const label = this.hunting ? '술래' : '탈출자';
    if (st === 'memo') {
      h.top('봉쇄구역', '지도 외우기', String(Math.max(1, Math.ceil(this.tune.MEMO - r.t))), label);
      h.time(Math.max(0, 1 - r.t / this.tune.MEMO), false);
    } else if (st === 'drop') {
      h.top('봉쇄구역', '준비', this.hunting ? '투입' : '진입', label);
      h.time(1, false);
    } else {
      const rush = left <= this.tune.RUSH;
      h.top('봉쇄구역', st === 'hunt' ? (rush ? '길이 더 자주 바뀜' : '탈출까지') : '끝', st === 'hunt' ? String(Math.ceil(left)) : '—', this.hunting ? label : THEMES[r.theme].name);
      if (st === 'hunt') h.time(left / this.tune.TIME, rush);
    }
    this.eh.update(r, this.view);

    const active = st === 'hunt' && !this.hunting && me.alive && !me.escaped, near = active ? this.danger() : null;
    h.lockHint(null);
    h.shield(active && me.shieldT > 0);
    // The arrow appears once a monster is close enough to hear, seen or not.
    h.danger(near && near.d < 3.5 ? angleDiff(me.theta, Math.atan2(near.m.y - me.y, near.m.x - me.x)) : null, near ? near.d * T : 0);
    h.vignette(near && me.safeT <= 0 && r.seenBy(me) ? 1 : 0);
  }
}
