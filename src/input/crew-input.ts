import * as ENGINE from '@gnsx/genesys.js';
import type { PadFamily } from '../ui/pad-names.js';
import { coarsePointer } from './coarse-pointer.js';
import type { ControlKind } from '../ui/hud.js';

type AimSource = 'mouse' | 'pad' | 'touch' | 'keys';
/** The last way the player touched any control ('none' before they have): what the prompts and the touch overlay follow. */
export type InputDevice = 'none' | AimSource;

/**
 * A pad's family from the browser's id for it (vendor ids 045e Microsoft, 054c Sony, 057e Nintendo; else Xbox-style
 * names). Chrome names a DualShock or DualSense just "Wireless Controller", which an Xbox pad's name also holds.
 */
export function padFamilyOf(id: string): PadFamily {
  const name = id.toLowerCase();
  if (/045e|xbox|xinput/.test(name)) return 'xbox';
  if (/054c|dualsense|dualshock|playstation|wireless controller/.test(name)) return 'playstation';
  if (/057e|nintendo|pro controller|joy-con/.test(name)) return 'nintendo';
  return 'xbox';
}

const MOVE_KEYS: Record<string, [number, number]> = {
  KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0],
};
const THROW_KEYS = new Set(['KeyJ', 'Enter']);
const RING_KEYS = new Set(['Space', 'KeyK']);
const ROLL_KEYS = new Set(['ShiftLeft', 'ShiftRight', 'KeyL']);
const PAUSE_KEYS = new Set(['Escape', 'KeyP']);
const ZOOM_KEYS: Record<string, number> = { KeyZ: -1, KeyX: 1, Minus: 1, Equal: -1 };
/** Turning the camera: Q looks left, E looks right. */
const TURN_KEYS: Record<string, number> = { BracketLeft: 1, BracketRight: -1 };
const RECENTRE_KEYS = new Set(['KeyC']);
/** The arrow keys step through a menu's buttons. */
const MENU_STEPS: Record<string, [number, number]> = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
/** A stick pushed past this steps a menu once; it must come back inside `FLICK_REST` before it steps again. */
const FLICK = 0.6;
const FLICK_REST = 0.35;
const DEADZONE = 0.18;
/** The floating touch stick: how far a thumb travels for full speed, in CSS pixels. */
const STICK_RADIUS = 58;
const TAP_SLOP = 14;
/** A touch that barely moved and lifted within this is a tap (a throw): a slower, still press counts too. */
const TAP_TIME = 900;
/** Two fingers off the stick spreading or pinching this many pixels step the zoom once. */
const PINCH_STEP = 70;
/** A second finger down within this of the first (ms) makes the two a pinch, the first giving up the stick it took. */
const PINCH_PAIR = 250;
/** Wheel pixels that make one zoom step (a mouse notch is 100 or more), and the quiet after a step that ends the gesture, in ms. */
const WHEEL_STEP = 80;
const WHEEL_QUIET = 180;

const clampUnit = (value: number): number => Math.max(-1, Math.min(1, value));

interface TouchTrack { id: number; x: number; y: number; startX: number; startY: number; startTime: number; stick: boolean; pinch: boolean }
interface CameraDrag { id: number; button: number; x: number; cursor: string }

/**
 * Every way to play, folded into one per-frame intent: keys or stick to walk; the mouse, right stick or taps to aim;
 * a left click (or J), a pad button or a tap to throw at the aim; and a held button (Space, K, a pad face button, the
 * touch button) to play the music box. Walking and the right stick are in screen terms (up is away from the camera);
 * the game turns them with the camera. Holding the right mouse button and dragging turns the camera (the middle button
 * and Alt-left dragging too, for trackpads), as do the bracket keys, the shoulder buttons and right-side touch swipes; C recentres it.
 */
export class CrewInput extends ENGINE.BaseInputHandler {
  enabled = true;
  /** The last thing the player aimed with. */
  aimSource: AimSource = 'keys';
  /**
   * Steering a menu this frame (Oct 12 2026: no menu could be worked from a controller, so a pad could not even start a
   * run): a step (`x`, `y` -1, 0 or 1) from the D-pad, the left stick flicked or the arrow keys, a press from the pad's
   * bottom face button and a back from its right one (`MenuNavigator`). Enter and Space press a focused button themselves.
   */
  readonly menu = { x: 0, y: 0, press: false, back: false };
  private readonly flick = { x: 0, y: 0 };
  /**
   * The last way the player played (Oct 12 2026: a controller was only noticed once it threw or aimed, so its player saw
   * W A S D and Space; a pad or keyboard on a tablet never left the touch overlay). Keys after the mouse stay the mouse
   * (WASD and the mouse are one way of playing).
   */
  device: InputDevice = 'none';
  /** The family of the last controller used, for its buttons' names. */
  padFamily: PadFamily = 'xbox';
  /** Two fingers pinching (off the stick): their last spread, and the spread since the last zoom step. */
  private pinchSpread = -1;
  private pinchAcc = 0;
  /** Mouse position in container pixels. */
  readonly pointer = { x: 0, y: 0, valid: false };
  /** Right stick, -1..1 per axis. */
  readonly padAim = { x: 0, z: 0 };
  /** Touch taps since the last frame, in container pixels: one throw each. */
  readonly taps: { x: number; y: number }[] = [];
  zoomSteps = 0;
  private wheelPixels = 0;
  private wheelLast = 0;
  /** Wheel events up to this time (ms) belong to the gesture that just stepped the zoom: a trackpad flick is one step. */
  private wheelBusy = 0;
  endHourPressed = false;
  pausePressed = false;
  advancePressed = false;
  /** A dodge roll asked for since the last frame (Shift or L, the pad's X, the touch Roll button). */
  rollPressed = false;
  recentrePressed = false;
  /** Horizontal pixels from a touch swipe or mouse camera drag since the last frame. */
  swipe = 0;
  /** Touch stick state, for drawing it. */
  readonly stick = { active: false, originX: 0, originY: 0, x: 0, y: 0 };
  private readonly keys = new Set<string>();
  /** Every key seen going down and not yet up (the engine's own record of them, which a lost focus leaves held). */
  private readonly keysDown = new Set<string>();
  private readonly padMove = { x: 0, z: 0 };
  private keyTurn = 0;
  private padTurn = 0;
  private padThrow = false;
  private padRing = false;
  private mouseThrow = false;
  private pressedAt=0;
  shot=-1;
  readonly releasePoint={x:0,y:0};
  awakenPressed=false;
  rolePressed=-1; knotPressed=false;
  private padShift=false;
  private padCombo=false;
  touchOrder(){
    if(this.enabled){this.device='touch';this.aimSource='touch';}
  }
  squadAction(action:string){
    if(!this.enabled)return;
    if(action==='legend')this.awakenPressed=true;
    if(action==='rush')this.rushPressed=true;
    if(action==='tune')this.tunePressed=true;
    if(action==='home')this.homePressed=true;
    if(action==='knot')this.knotPressed=true;
    if(/^[0-4]$/.test(action))this.rolePressed=Number(action);
  }
  talkPressed=false;
  homePressed=false;
  rushPressed=false;
  tunePressed=false;
  get charging(){return this.enabled && this.mouseThrow;}
  get charge(){return this.charging?Math.min(1,(performance.now()-this.pressedAt)/900):0;}
  get repeatThrow(){return this.enabled && (this.keyThrow||this.padThrow);}
  private keyThrow = false;
  private keyRing = false;
  hudRing = false;
  touchRing = false;
  private readonly touches = new Map<number, TouchTrack>();
  private cameraDrag: CameraDrag | null = null;
  private readonly element: HTMLElement;
  private readonly previousTouchAction: string;
  private boundsLeft = 0;
  private boundsTop = 0;
  private boundsWidth = 0;
  private boundsDirty = true;
  private boundsObserver: ResizeObserver | null = null;
  private readonly localPoint = { x: 0, y: 0 };
  private readonly markBoundsDirty = (): void => { this.boundsDirty = true; };

  constructor(private readonly world: ENGINE.World) {
    super();
    this.element = world.gameContainer!;
    this.previousTouchAction = this.element.style.touchAction;
    this.element.style.touchAction = 'none';
    this.element.addEventListener('pointerdown', this.down);
    window.addEventListener('pointermove', this.pointerMove, { passive: false, capture: true });
    window.addEventListener('pointerup', this.up, true);
    window.addEventListener('pointercancel', this.up, true);
    this.element.addEventListener('lostpointercapture', this.lostCapture);
    this.element.addEventListener('auxclick', this.auxClick);
    window.addEventListener('blur', this.blur);
    window.addEventListener('pointerout', this.pointerOut, true);
    window.addEventListener('gamepaddisconnected', this.padGone);
    window.addEventListener('resize', this.markBoundsDirty);
    window.addEventListener('scroll', this.markBoundsDirty, true);
    if (typeof ResizeObserver !== 'undefined') {
      this.boundsObserver = new ResizeObserver(this.markBoundsDirty);
      this.boundsObserver.observe(this.element);
    }
    this.element.addEventListener('contextmenu', this.context);
    world.inputManager.addInputHandler(this);
  }

  /** Walking intent this frame, length up to 1, in world X/Z. */
  move(out: { x: number; z: number }): void {
    let x = 0, z = 0;
    for (const key of this.keys) { const v = MOVE_KEYS[key]; if (v) { x += v[0]; z += v[1]; } }
    const keyLength = Math.sqrt(x * x + z * z);
    if (keyLength > 1) { x /= keyLength; z /= keyLength; }
    x += this.padMove.x; z += this.padMove.z;
    if (this.stick.active) {
      // The first TAP_SLOP pixels are a dead zone (a resting thumb, or a tap that throws), then the stick ramps to full.
      const dx = this.stick.x - this.stick.originX, dy = this.stick.y - this.stick.originY, reach = Math.sqrt(dx * dx + dy * dy);
      if (reach > TAP_SLOP) {
        const scale = (reach - TAP_SLOP) / (STICK_RADIUS - TAP_SLOP) / reach;
        x += dx * scale; z += dy * scale;
      }
    }
    const length = Math.sqrt(x * x + z * z);
    if (length > 1) { x /= length; z /= length; }
    out.x = this.enabled ? x : 0; out.z = this.enabled ? z : 0;
  }

  /** Held camera turn this frame: +1 looks left, -1 looks right. */
  get turnAxis(): number { return this.enabled ? clampUnit(this.keyTurn + this.padTurn) : 0; }
  private talking=false;
  talkCursor(on:boolean){
    if(this.cameraDrag||this.talking===on)return;
    this.talking=on;
    if(on)this.element.style.setProperty('cursor','pointer','important');
    else this.element.style.removeProperty('cursor');
  }
  get draggingCamera(): boolean { return this.cameraDrag !== null; }

  get throwHeld(): boolean { return this.enabled && (this.mouseThrow || this.padThrow || this.keyThrow); }
  /** The way the player plays now, for prompts and lists of controls: the last device used (before any, a coarse pointer means touch). */
  get controls(): ControlKind {
    const device = this.device;
    if (device === 'touch' || (device === 'none' && coarsePointer())) return 'touch';
    return device === 'pad' ? 'pad' : device === 'keys' ? 'keys' : 'mouse';
  }
  get ringHeld(): boolean { return this.enabled && (this.padRing || this.keyRing || this.touchRing || this.hudRing); }

  /** Clear one-frame edges after the game has read them. */
  endFrame(): void {
    this.talkPressed=false;this.homePressed=false;this.rolePressed=-1;this.knotPressed=false;
    this.awakenPressed=false;this.shot=-1; this.rushPressed=this.tunePressed=false;
    this.taps.length = 0; this.zoomSteps = 0; this.pausePressed = false; this.endHourPressed = false; this.advancePressed = false; this.recentrePressed = false; this.rollPressed = false; this.swipe = 0;
    this.menu.x = this.menu.y = 0; this.menu.press = this.menu.back = false;
  }

  /**
   * Drop the actions held (a throw, the music box, a camera drag, taps), e.g. when a menu or a story beat opens; `all`
   * (the window lost focus, the page was hidden, a controller went away) drops the keys, sticks and touches held too.
   * (Oct 12 2026: dropping held walking keys every story beat stopped the Keeper until the key was pressed again: the
   * engine keeps the key down and swallows its repeats; the window still sends their keyup, so they stay true.)
   */
  release(all = false): void {
    this.talkPressed=false;this.homePressed=false;this.rolePressed=-1;this.knotPressed=false;
    this.awakenPressed=false;this.shot=-1;this.rushPressed=this.tunePressed=false;
    this.stopCameraDrag();
    this.endHourPressed = false;
    this.padShift=false;this.mouseThrow = this.padThrow = this.padRing = this.keyThrow = this.keyRing = this.touchRing = this.hudRing = false;
    this.swipe = 0; this.taps.length = 0;
    if (!all) return;
    this.keys.clear(); this.keyTurn = this.padTurn = 0;
    this.padMove.x = this.padMove.z = 0; this.padAim.x = this.padAim.z = 0;
    this.touches.clear(); this.stick.active = false; this.pinchSpread = -1; this.flick.x = this.flick.y = 0;
  }

  override handleKeyDown(event: KeyboardEvent): boolean {
    const code = event.code;
    this.keysDown.add(code);
    // (Browser and system shortcuts are theirs: Cmd/Ctrl+R reloads, it does not recentre.)
    if (event.ctrlKey || event.metaKey) return false;
    if (!this.menuKey(event)) return false;
    if(this.enabled && !event.repeat && (/^Digit[0-4]$/.test(code)||code==='KeyV')){
      if(code==='KeyV')this.knotPressed=true;else this.rolePressed=Number(code.slice(-1));
      return true;
    }
    if(code==='KeyQ'){
      if(this.enabled&&!event.repeat){this.markKeys();this.awakenPressed=true}
      return true;
    }
    if(code==='KeyE'){
      if(this.enabled&&!event.repeat){this.markKeys();this.talkPressed=true;}
      return true;
    }
    if(code==='KeyH'){this.squadAction('home');return true;}
    if(code==='KeyR'||code==='KeyT'){
      if(!event.repeat && this.enabled){this.markKeys();if(code==='KeyR')this.rushPressed=true;else this.tunePressed=true;}
      return true;
    }
    if (code === 'KeyF') { if (!event.repeat && this.enabled) this.endHourPressed = true; return true; }
    if (PAUSE_KEYS.has(code)) { if (!event.repeat) this.pausePressed = true; return true; }
    if (code in ZOOM_KEYS) { if (!event.repeat) this.zoomSteps += ZOOM_KEYS[code]; return true; }
    if (code in TURN_KEYS) { this.keys.add(code); this.keyTurn = this.heldTurn(); this.markKeys(); return true; }
    if (RECENTRE_KEYS.has(code)) { if (!event.repeat) this.recentrePressed = true; return true; }
    if (code in MOVE_KEYS) { this.keys.add(code); this.markKeys(); return true; }
    if (RING_KEYS.has(code) || ROLL_KEYS.has(code)) this.markKeys();
    if (THROW_KEYS.has(code)) { this.keyThrow = true; this.markKeys(); return true; }
    if (RING_KEYS.has(code)) { this.keyRing = true; event.preventDefault(); return true; }
    if (ROLL_KEYS.has(code)) { if (!event.repeat && this.enabled) this.rollPressed = true; return true; }
    return false;
  }

  override handleKeyUp(event: KeyboardEvent): boolean {
    const code = event.code;
    this.keysDown.delete(code);
    if (code in MOVE_KEYS) { this.keys.delete(code); return true; }
    if (code in TURN_KEYS) { this.keys.delete(code); this.keyTurn = this.heldTurn(); return true; }
    if (THROW_KEYS.has(code)) { this.keyThrow = false; return true; }
    if (RING_KEYS.has(code)) { this.keyRing = false; return true; }
    return false;
  }

  override handleMouseWheel(event: WheelEvent): boolean {
    if (!Number.isFinite(event.deltaY) || event.deltaY === 0) return false;
    // A trackpad or Magic Mouse sends dozens of small events (and an inertia tail) for one flick: they add up to a step,
    // and the rest of the gesture is ignored. A notched wheel in line or page mode is one step per notch.
    const now = performance.now(), busy = now < this.wheelBusy;
    const pixels = event.deltaMode === 0 ? event.deltaY : Math.sign(event.deltaY) * WHEEL_STEP;
    if (now - this.wheelLast > WHEEL_QUIET) this.wheelPixels = 0;
    this.wheelLast = now;
    if (busy) { this.wheelBusy = now + WHEEL_QUIET; return true; }
    this.wheelPixels += pixels;
    if (Math.abs(this.wheelPixels) >= WHEEL_STEP) {
      this.zoomSteps += Math.sign(this.wheelPixels);
      this.wheelPixels = 0; this.wheelBusy = now + WHEEL_QUIET;
    }
    return true;
  }

  override handleGamepadButtonDown(pad: number, button: number): boolean {
    this.markPad(pad);
    this.padMenu(button);
    const B=ENGINE.GamepadButton;
    if(this.enabled&&button===B.LeftStick){this.talkPressed=true;this.aimSource='pad';return true;}
    if(this.enabled&&button===B.FaceTop){if(!this.padShift)this.padCombo=false;this.padShift=true;return true;}
    if(this.enabled&&this.padShift){
      this.padCombo=true;
      if(button===B.DpadLeft){this.rolePressed=5;return true;}
      if(button===B.DpadRight){this.tunePressed=true;return true;}
      if(button===B.DpadDown){this.rushPressed=true;return true;}
      if(button===B.DpadUp){this.knotPressed=true;return true;}
      if(button===B.RightStick){this.homePressed=true;return true;}
    }
    switch (button) {
      case ENGINE.GamepadButton.FaceBottom: case ENGINE.GamepadButton.RightTrigger: this.padThrow = true; this.aimSource = 'pad'; return true;
      case ENGINE.GamepadButton.FaceRight: case ENGINE.GamepadButton.LeftTrigger: this.padRing = true; return true;
      case ENGINE.GamepadButton.FaceLeft: if (this.enabled) this.rollPressed = true; return true;
      case ENGINE.GamepadButton.DpadUp: this.zoomSteps -= 1; return true;
      case ENGINE.GamepadButton.DpadDown: this.zoomSteps += 1; return true;
      case ENGINE.GamepadButton.LeftBumper: case ENGINE.GamepadButton.DpadLeft: this.padTurn = 1; return true;
      case ENGINE.GamepadButton.RightBumper: case ENGINE.GamepadButton.DpadRight: this.padTurn = -1; return true;
      case ENGINE.GamepadButton.RightStick: case ENGINE.GamepadButton.FaceTop: this.recentrePressed = true; return true;
      case ENGINE.GamepadButton.Select: if (this.enabled) this.endHourPressed = true; return true;
      case ENGINE.GamepadButton.Start: this.pausePressed = true; return true;
      default: return false;
    }
  }

  override handleGamepadButtonUp(_pad: number, button: number): boolean {
    if(button===ENGINE.GamepadButton.FaceTop){
      if(this.enabled&&this.padShift&&!this.padCombo)this.awakenPressed=true;
      this.padShift=false;return true;
    }
    switch (button) {
      case ENGINE.GamepadButton.FaceBottom: case ENGINE.GamepadButton.RightTrigger: this.padThrow = false; return true;
      case ENGINE.GamepadButton.FaceRight: case ENGINE.GamepadButton.LeftTrigger: this.padRing = false; return true;
      case ENGINE.GamepadButton.LeftBumper: case ENGINE.GamepadButton.DpadLeft: if (this.padTurn > 0) this.padTurn = 0; return true;
      case ENGINE.GamepadButton.RightBumper: case ENGINE.GamepadButton.DpadRight: if (this.padTurn < 0) this.padTurn = 0; return true;
      default: return false;
    }
  }

  override handleGamepadAxisChange(pad: number, axis: number, value: number): boolean {
    const v = Math.abs(value) < DEADZONE ? 0 : value;
    if (axis === ENGINE.GamepadAxis.LeftStickX) { this.padMove.x = v; this.flickAxis('x', v); }
    else if (axis === ENGINE.GamepadAxis.LeftStickY) { this.padMove.z = v; this.flickAxis('y', v); }
    else if (axis === ENGINE.GamepadAxis.RightStickX) { this.padAim.x = v; if (v) this.aimSource = 'pad'; }
    else if (axis === ENGINE.GamepadAxis.RightStickY) { this.padAim.z = v; if (v) this.aimSource = 'pad'; }
    else return false;
    if (v) this.markPad(pad);
    return true;
  }

  /** A controller was used: its player sees its buttons (named for its family). */
  private markPad(pad: number): void {
    this.device = 'pad'; this.aimSource = 'pad';
    const id = typeof navigator !== 'undefined' ? navigator.getGamepads?.()[pad]?.id : undefined;
    if (id) this.padFamily = padFamilyOf(id);
  }

  /**
   * A key's part in the menus (false: the browser's, not the game's). Enter and Space on a menu's focused button press it;
   * on a HUD button left focused by a click they are the game's. The arrows step through a menu.
   */
  private menuKey(event: KeyboardEvent): boolean {
    const code = event.code;
    if ((code === 'Enter' || code === 'Space') && this.isUi(event)) {
      if (!this.inHud(event)) return false;
      (event.target as HTMLElement).blur();
    }
    if (code === 'Enter' && !event.repeat) this.advancePressed = true;
    const step = MENU_STEPS[code];
    if (step) { this.menu.x = step[0]; this.menu.y = step[1]; }
    return true;
  }

  /** What a pad button does in a menu: the D-pad steps, the bottom face button presses, the right one goes back. */
  private padMenu(button: number): void {
    const B = ENGINE.GamepadButton, menu = this.menu;
    if (button === B.FaceBottom) { this.advancePressed = true; menu.press = true; }
    else if (button === B.FaceRight) menu.back = true;
    else if (button === B.DpadUp || button === B.DpadDown) menu.y = button === B.DpadUp ? -1 : 1;
    else if (button === B.DpadLeft || button === B.DpadRight) menu.x = button === B.DpadLeft ? -1 : 1;
  }

  /** The left stick pushed over steps a menu once, until it comes back toward the middle. */
  private flickAxis(axis: 'x' | 'y', value: number): void {
    const was = this.flick[axis], now = Math.abs(value) > FLICK ? Math.sign(value) : Math.abs(value) < FLICK_REST ? 0 : was;
    if (now !== 0 && now !== was) this.menu[axis] = now;
    this.flick[axis] = now;
  }

  private heldTurn(): number { let turn = 0; for (const key of this.keys) turn += TURN_KEYS[key] ?? 0; return turn; }

  private markKeys(): void {
    if (this.aimSource !== 'mouse') this.aimSource = 'keys';
    if (this.device !== 'mouse') this.device = 'keys';
   
  }

  /** Is the event's target in the HUD over play (its pause and sound buttons), not a menu? */
  private inHud(event: Event): boolean {
    return event.target instanceof Element && !!event.target.closest('[data-hud], .cc-hud, .cc-touch');
  }

  private ensureBounds(): void {
    if (!this.boundsDirty) return;
    this.boundsDirty = false;
    const rect = this.element.getBoundingClientRect();
    this.boundsLeft = rect.left; this.boundsTop = rect.top;
    this.boundsWidth = rect.width || this.element.clientWidth;
  }

  private local(event: PointerEvent): { x: number; y: number } {
    this.ensureBounds();
    this.localPoint.x = event.clientX - this.boundsLeft;
    this.localPoint.y = event.clientY - this.boundsTop;
    return this.localPoint;
  }

  private isUi(event: Event): boolean {
    return event.target instanceof Element && !!event.target.closest('#ui-container');
  }

  private down = (event: PointerEvent): void => {
    if (!this.enabled || this.isUi(event)) return;
    this.boundsDirty = true;
    const point = this.local(event);
    if (event.pointerType === 'touch') {
      this.aimSource = 'touch'; this.device = 'touch';
      const width = this.boundsWidth;
      const stick = !this.stick.active && point.x < width * 0.45;
      const track: TouchTrack = { id: event.pointerId, x: point.x, y: point.y, startX: point.x, startY: point.y, startTime: performance.now(), stick, pinch: false };
      this.touches.set(event.pointerId, track);
      if (stick) { this.stick.active = true; this.stick.originX = this.stick.x = point.x; this.stick.originY = this.stick.y = point.y; }
      // A second finger on the first's heels is a pinch (Oct 15 2026 review: a pinch begun left of the middle walked the
      // Keeper and swiped the camera): the first gives the stick up if it took it a moment ago and has not moved. Held a
      // while, it stays the stick, so a tap to throw while standing still is still a throw.
      else for (const other of this.touches.values()) {
        if (other === track || !other.stick || track.startTime - other.startTime > PINCH_PAIR) continue;
        if (Math.abs(other.x - other.startX) + Math.abs(other.y - other.startY) > TAP_SLOP) continue;
        other.stick = false; this.stick.active = false;
      }
      event.preventDefault();
      return;
    }
    this.aimSource = 'mouse'; this.device = 'mouse';
    this.pointer.x = point.x; this.pointer.y = point.y; this.pointer.valid = true;
    // Right (or middle, or Alt-left) held and dragged turns the camera.
    if (event.button === 2 || event.button === 1 || (event.button === 0 && event.altKey)) {
      this.mouseThrow = false;
      this.cameraDrag = { id: event.pointerId, button: event.button, x: event.clientX, cursor: this.element.style.cursor };
      this.element.setPointerCapture(event.pointerId);
      this.element.style.cursor = 'grabbing';
      event.preventDefault();
      return;
    }
    if (event.button === 0 && this.enabled){this.mouseThrow=true;this.pressedAt=performance.now();}
    event.preventDefault();
  };

  private pointerMove = (event: PointerEvent): void => {
    const drag = this.cameraDrag;
    if (drag?.id === event.pointerId) {
      if (!this.enabled || !(event.buttons & (drag.button === 1 ? 4 : drag.button === 2 ? 2 : 1))) { this.stopCameraDrag(); return; }
      this.swipe += event.clientX - drag.x;
      drag.x = event.clientX;
      event.preventDefault();
      return;
    }
    if (event.pointerType === 'touch') {
      const track = this.touches.get(event.pointerId);
      if (!track) return;
      const point = this.local(event);
      if (this.pinch(track, point)) { event.preventDefault(); return; }
      // A finger dragged sideways on the right half turns the camera (a short tap still throws).
      if (!track.stick && Math.abs(point.x - track.startX) + Math.abs(point.y - track.startY) > TAP_SLOP) this.swipe += point.x - track.x;
      track.x = point.x; track.y = point.y;
      if (track.stick) {
        // The stick's origin follows a thumb that drags past its rim, so turning around is instant.
        let dx = point.x - this.stick.originX, dy = point.y - this.stick.originY;
        const length = Math.sqrt(dx * dx + dy * dy);
        if (length > STICK_RADIUS) { dx *= STICK_RADIUS / length; dy *= STICK_RADIUS / length; this.stick.originX = point.x - dx; this.stick.originY = point.y - dy; }
        this.stick.x = point.x; this.stick.y = point.y;
      }
      event.preventDefault();
      return;
    }
    if (this.isUi(event)) { this.pointer.valid = false; return; }
    const point = this.local(event);
    this.pointer.x = point.x; this.pointer.y = point.y; this.pointer.valid = true;
    if (event.movementX || event.movementY) { this.aimSource = 'mouse'; this.device = 'mouse'; }
  };

  private up = (event: PointerEvent): void => {
    if (this.cameraDrag?.id === event.pointerId) this.stopCameraDrag();
    if (event.pointerType === 'touch') {
      const track = this.touches.get(event.pointerId);
      if (!track) return;
      this.touches.delete(event.pointerId);
      if (track.stick) this.stick.active = false;
      if (track.pinch) { this.pinchSpread = -1; for (const other of this.touches.values()) other.pinch = false; return; }
      // A quick touch that barely moved is a throw, on the stick's half of the screen too.
      const moved = Math.abs(track.x - track.startX) + Math.abs(track.y - track.startY);
      if (event.type === 'pointerup' && this.enabled && moved < TAP_SLOP && performance.now() - track.startTime < TAP_TIME) this.taps.push({ x: track.startX, y: track.startY });
      return;
    }
    if(event.type==='pointerup' && event.button===0 && this.charging){
      this.shot=this.charge;
      const point=this.local(event);
      this.releasePoint.x=point.x; this.releasePoint.y=point.y;
    }
    if (event.type === 'pointercancel' || event.button === 0) this.mouseThrow = false;
  };

  private stopCameraDrag(): void {
    const drag = this.cameraDrag;
    if (!drag) return;
    this.cameraDrag = null;
    this.element.style.cursor = drag.cursor;
    if (this.element.hasPointerCapture(drag.id)) this.element.releasePointerCapture(drag.id);
  }

  private lostCapture = (event: PointerEvent): void => {
    if (this.cameraDrag?.id === event.pointerId) { this.stopCameraDrag(); this.swipe = 0; }
  };

  private auxClick = (event: MouseEvent): void => {
    if (this.enabled && event.button === 1 && !this.isUi(event)) event.preventDefault();
  };

  /**
   * Two fingers off the stick spread or pinch: the zoom steps in or out (Oct 12 2026: touch had no zoom). Those touches
   * neither turn the camera nor throw. True while this touch is one of them.
   */
  private pinch(track: TouchTrack, point: { x: number; y: number }): boolean {
    let other: TouchTrack | null = null;
    for (const t of this.touches.values()) if (t !== track && !t.stick) other = t;
    if (track.stick || !other) return false;
    const spread = Math.hypot(point.x - other.x, point.y - other.y);
    if (!track.pinch) { track.pinch = other.pinch = true; this.pinchSpread = spread; this.pinchAcc = 0; }
    this.pinchAcc += spread - this.pinchSpread; this.pinchSpread = spread;
    track.x = point.x; track.y = point.y;
    if (Math.abs(this.pinchAcc) >= PINCH_STEP) { this.zoomSteps -= Math.sign(this.pinchAcc); this.pinchAcc = 0; }
    return true;
  }

  /**
   * The window lost the focus: nothing stays held. A key held as it went has its keyup sent to another window, and the
   * engine keeps it down and ignores its presses until it is pressed and let go again (Oct 15 2026 review: W did
   * nothing after Alt-Tab), so each one seen held is let go of on the window, where the engine listens.
   */
  private pointerOut = (event: PointerEvent): void => {
    if (!event.relatedTarget && event.pointerType !== 'touch') this.pointer.valid = false;
  };

  private blur = (): void => {
    this.pointer.valid = false;
    const held = [...this.keysDown];
    this.keysDown.clear();
    this.release(true);
    for (const code of held) window.dispatchEvent(new KeyboardEvent('keyup', { code }));
  };
  /** A controller went away (unplugged, asleep): nothing it held stays held. */
  private padGone = (): void => {
    this.padMove.x = this.padMove.z = 0; this.padAim.x = this.padAim.z = 0;
    this.padShift=false;this.padThrow = this.padRing = false; this.padTurn = 0;
  };
  private context = (event: Event): void => { event.preventDefault(); };

  dispose(): void {
    this.release(true);
    this.world.inputManager.removeInputHandler(this);
    this.boundsObserver?.disconnect(); this.boundsObserver = null;
    window.removeEventListener('resize', this.markBoundsDirty);
    window.removeEventListener('scroll', this.markBoundsDirty, true);
    window.removeEventListener('gamepaddisconnected', this.padGone);
    this.element.removeEventListener('pointerdown', this.down);
    window.removeEventListener('pointermove', this.pointerMove, true);
    window.removeEventListener('pointerup', this.up, true);
    window.removeEventListener('pointercancel', this.up, true);
    this.element.removeEventListener('lostpointercapture', this.lostCapture);
    this.element.removeEventListener('auxclick', this.auxClick);
    window.removeEventListener('blur', this.blur);
    window.removeEventListener('pointerout', this.pointerOut, true);
    this.element.removeEventListener('contextmenu', this.context);
    this.element.style.touchAction = this.previousTouchAction;
  }
}
