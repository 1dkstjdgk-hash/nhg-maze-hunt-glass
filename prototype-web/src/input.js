// Keyboard and mouse for NHG: Glass Flip.
// Left-click: Attack / Use skill. Space or Right-click: Gravity Flip (Floor <-> Ceiling).
const DIR_KEYS = { KeyD: 0, ArrowRight: 0, KeyS: 1, ArrowDown: 1, KeyA: 2, ArrowLeft: 2, KeyW: 3, ArrowUp: 3 };
const BLOCK = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']);

const typing = (e) => e.target instanceof HTMLInputElement && e.target.type === 'text';

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.down = new Set();
    this.dirStack = [];
    this.mdx = 0;
    this.mdy = 0;
    this.fire = false;
    this.flip = false;
    this.play = false;
    this.look = false;
    this.locked = false;
    this.everLocked = false;
    this.raw = true;
    this.refused = false;
    this.pending = 0;
    this.retryAt = 0;
    this.onKey = null;
    this.onLost = null;

    addEventListener('keydown', (e) => {
      if (BLOCK.has(e.code) && !(e.target instanceof HTMLElement && e.target.closest('#overlay'))) e.preventDefault();
      if (e.repeat || typing(e)) return;
      this.down.add(e.code);
      if (e.code in DIR_KEYS) {
        this.dirStack = this.dirStack.filter((c) => c !== e.code);
        this.dirStack.push(e.code);
      }
      if (e.code === 'Space') this.flip = true;
      this.onKey?.(e.code);
    });
    addEventListener('keyup', (e) => {
      this.down.delete(e.code);
      this.dirStack = this.dirStack.filter((c) => c !== e.code);
    });
    addEventListener('blur', () => {
      this.down.clear();
      this.dirStack = [];
      if (this.play) this.onLost?.();
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.play) this.onLost?.(); });
    document.addEventListener('mousemove', (e) => {
      if (!this.locked || !this.look) return;
      this.mdx += e.movementX || 0;
      this.mdy += e.movementY || 0;
    });
    document.addEventListener('mousedown', (e) => {
      if (!this.play) return;
      if (e.button === 0) {
        if (this.locked) this.fire = true;
        else this.tryLock();
      } else if (e.button === 2 && this.locked) {
        this.flip = true;
      }
    });
    document.addEventListener('pointerlockchange', () => {
      const was = this.locked;
      this.locked = document.pointerLockElement === canvas;
      this.pending = 0;
      if (this.locked) {
        this.everLocked = true;
        this.refused = false;
        this.mdx = this.mdy = 0;
        this.fire = this.flip = false;
        if (!this.play) document.exitPointerLock();
      } else if (was && this.play) {
        this.retryAt = performance.now() + 1300;
        this.onLost?.();
      }
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  setPlay(on) {
    if (on && !this.play) this.refused = false;
    this.play = on;
    if (on) this.tryLock();
    else if (document.pointerLockElement === this.canvas) document.exitPointerLock();
  }

  setLook(on) {
    if (on === this.look) return;
    this.look = on;
    this.mdx = this.mdy = 0;
    this.fire = this.flip = false;
  }

  tryLock() {
    const now = performance.now();
    if (this.pending && now - this.pending > 2000) this.lockFailed();
    if (this.locked || this.refused || this.pending || now < this.retryAt) return;
    if (navigator.userActivation && !navigator.userActivation.isActive) return;
    this.pending = now;
    this.request();
  }

  async request() {
    const c = this.canvas;
    try {
      if (!c.requestPointerLock) throw new Error('no pointer lock');
      await c.requestPointerLock(this.raw ? { unadjustedMovement: true } : undefined);
    } catch (err) {
      if (this.raw && err?.name === 'NotSupportedError') {
        this.raw = false;
        await this.request();
      } else this.lockFailed(err);
    }
  }

  lockFailed(err) {
    this.pending = 0;
    if (this.locked) return;
    this.lastError = String(err);
    if (this.everLocked) this.retryAt = performance.now() + 700;
    else this.refused = true;
  }

  waiting() { return this.play && !this.locked; }

  needsClick() {
    return this.waiting() && !this.pending && !(navigator.userActivation && navigator.userActivation.isActive);
  }

  p1Dir() {
    const c = this.dirStack[this.dirStack.length - 1];
    return c === undefined ? -1 : DIR_KEYS[c];
  }

  key(code) { return this.down.has(code); }

  consumeMouse() {
    const r = [this.mdx, this.mdy];
    this.mdx = this.mdy = 0;
    return r;
  }

  consumeFire() {
    const f = this.fire;
    this.fire = false;
    return f;
  }

  consumeFlip() {
    const f = this.flip;
    this.flip = false;
    return f;
  }
}
