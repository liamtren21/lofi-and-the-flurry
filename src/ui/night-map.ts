import * as ENGINE from '@gnsx/genesys.js';
import type { NightWorld } from '../game/night-world.js';
import type { MapIcon } from '../game/hour-goal.js';
import type { Point } from '../world/forest-map.js';
import { EDGE as WOODS, inHearthGlow, WALL_OUT } from '../world/forest-map.js';
import { hypot2 } from '../util/math.js';

export type { MapIcon } from '../game/hour-goal.js';

/** Something the map marks, in world metres. */
export interface MapGoal { x: number; z: number }

/**
 * Canvas backing size every dimension below is authored against (CSS scales it). The Keeper sits a little below the
 * middle, so more of the map shows the way ahead; `SCALE` is pixels per metre.
 */
const SIZE = 320, VIEW_X = 160, VIEW_Y = 178, SCALE = 4.1;
/** Markers stay this far inside the edge when what they mark is off the map. */
const EDGE = 126;
const TRAIL = 'rgba(240, 228, 204, 0.52)', TRAIL_EDGE = 'rgba(6, 10, 22, 0.5)', WATER = 'rgba(110, 170, 228, 0.42)', WATER_LIGHT = 'rgba(190, 226, 255, 0.4)';
const GOLD = '#ffd37a', INK = '#3b220c', HOME = '#f6c15c';
/** The Thornwood's walls still standing, and a gate's knot (brighter once its hour has loosened it). */
const THORNS = 'rgba(186, 96, 136, 0.7)', KNOT = 'rgba(214, 120, 150, 0.9)', KNOT_OPEN = 'rgba(255, 168, 96, 0.95)';
/** A goal's pin: its head's radius and how high it stands over the spot it marks (canvas pixels). */
const PIN = { radius: 13, height: 22, icon: 7.4 } as const;
/** The route's dashes (canvas pixels) and how fast they run toward the goal (pixels a second). */
const ROUTE = { dash: 7, gap: 6, speed: 16 } as const;

const projected = { x: 0, y: 0 };
/** World (x, z) to canvas pixels, the camera's forward up. Shared scratch: copy the result before the next call. */
function project(x: number, z: number, cx: number, cz: number, yaw: number): { x: number; y: number } {
  const dx = x - cx, dz = z - cz, c = Math.cos(yaw), s = Math.sin(yaw);
  projected.x = VIEW_X + (dx * c - dz * s) * SCALE;
  projected.y = VIEW_Y + (dx * s + dz * c) * SCALE;
  return projected;
}

/** Pull a canvas point back inside the map's circle; true when it had to be (the thing is off the map). */
function clampToEdge(point: { x: number; y: number }): boolean {
  const dx = point.x - VIEW_X, dy = point.y - VIEW_Y, length = hypot2(dx, dy);
  if (length <= EDGE) return false;
  point.x = VIEW_X + dx / length * EDGE; point.y = VIEW_Y + dy / length * EDGE;
  return true;
}

/**
 * A smooth curve through every point of a line (Catmull-Rom as Béziers), so a trail drawn from a few corners bends
 * like a footpath; it still passes through each corner, so trails that meet there still meet.
 */
function curveThrough(path: Path2D, points: readonly Point[]): void {
  path.moveTo(points[0].x, points[0].z);
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[Math.max(0, i - 1)], b = points[i], c = points[i + 1], d = points[Math.min(points.length - 1, i + 2)];
    path.bezierCurveTo(b.x + (c.x - a.x) / 6, b.z + (c.z - a.z) / 6, c.x - (d.x - b.x) / 6, c.z - (d.z - b.z) / 6, c.x, c.z);
  }
}

/** Points along the same curve, about `step` metres apart (for the thorn walls' barbs). */
function sampleCurve(points: readonly Point[], step: number, out: (x: number, z: number, tx: number, tz: number) => void): void {
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[Math.max(0, i - 1)], b = points[i], c = points[i + 1], d = points[Math.min(points.length - 1, i + 2)];
    const n = Math.max(1, Math.round(hypot2(c.x - b.x, c.z - b.z) / step));
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n, t2 = t * t, t3 = t2 * t;
      const at = (p0: number, p1: number, p2: number, p3: number): number => 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (3 * p1 - p0 - 3 * p2 + p3) * t3);
      const slope = (p0: number, p1: number, p2: number, p3: number): number => 0.5 * ((p2 - p0) + 2 * (2 * p0 - 5 * p1 + 4 * p2 - p3) * t + 3 * (3 * p1 - p0 - 3 * p2 + p3) * t2);
      out(at(a.x, b.x, c.x, d.x), at(a.z, b.z, c.z, d.z), slope(a.x, b.x, c.x, d.x), slope(a.z, b.z, c.z, d.z));
    }
  }
}

/**
 * The night's little map, in the manner of KARTLAND's track map: no frame, no panel, turned so the camera's forward is
 * up, fading into the scene at its rim. Its lines are drawn like an old woods map (Oct 12 2026, Ricardo: "a more curvy
 * path/map… and lines… more clear objective markers and paths"): footpaths curving through their corners over a dark
 * edge, the brook and the river with a glint down their middle, the thorn walls as briars with barbs, the stone wall
 * round the woods, the homes (a window lit once their light is back) and the lit lanterns. It marks what matters
 * tonight: Old Jack (home), the hour's goal as gold pins with what it is drawn in them (a pumpkin, a lantern, thorns…;
 * the nearest pulsing, with a gold route flowing to it along the real paths), the hour's other goal as quieter dark
 * pins, Wicks left out in the woods, and you, with the view's way ahead. Things off the map ride its edge, pointing.
 */
export class NightMap extends ENGINE.Minimap {
  private drawing: CanvasRenderingContext2D | null = null;
  private readonly winterArt = [this.sprite('@project/assets/ui/candle/branding/hud-winter.webp'),
    this.sprite('@project/assets/ui/candle/branding/menu-winter.webp'),
    this.sprite('@project/assets/ui/candle/keepsakes/moonstone-winter.webp')];
  private sprite(asset:string){
    if(typeof Image==='undefined')return null;
    const image=new Image();
    void ENGINE.resolveAssetPathsInText(asset).then(url=>{image.src=url.trim()}).catch(()=>{});
    return image;
  }
  private patch(ctx:CanvasRenderingContext2D,index:number,size:number){
    const atlas=this.winterArt[index>>4];
    if(!atlas?.naturalWidth)return false;
    const step=atlas.naturalWidth/(index===32?1:4);
    ctx.drawImage(atlas,(index%4)*step,((index>>2)%4)*step,step,step,-size/2,-size/2,size,size);
    return true;
  }
  private trails: Path2D | null = null;
  private stream: Path2D | null = null;
  private river: Path2D | null = null;
  private trailWidth = 2.4;
  private streamWidth = 2;
  private riverWidth = 7;
  /** The walls standing and their barbs, rebuilt when a gate burns (`wallsFor`: how many had burned). */
  private walls: Path2D | null = null;
  private barbs: Path2D | null = null;
  private wallsFor = -1;
  /** How much bigger the pins draw than authored (a map shown small, on a phone, keeps them readable). */
  pinScale = 1;
  /** The route on the canvas, smoothed (x, y pairs; reused). */
  private routeXY = new Float32Array(0);

  protected override cacheElements(): void {
    super.cacheElements();
    const canvas = this.layout?.querySelector('canvas');
    this.drawing = canvas instanceof HTMLCanvasElement ? canvas.getContext('2d') : null;
  }

  /** The woods' fixed lines, built once in world metres (the transform places them each frame). */
  private build(world: NightWorld): void {
    const { map } = world;
    this.trails = new Path2D();
    for (const trail of map.trails) curveThrough(this.trails, trail.points);
    this.trailWidth = map.trails.reduce((sum, trail) => sum + trail.width, 0) / Math.max(1, map.trails.length);
    this.stream = new Path2D();
    curveThrough(this.stream, map.stream.points);
    this.streamWidth = map.stream.half * 2;
    this.river = new Path2D();
    curveThrough(this.river, map.river.points);
    this.riverWidth = map.river.half * 2;
  }

  /** The Thornwood's walls still standing: a briar line, with a barb off one side then the other every metre or so. */
  private buildWalls(world: NightWorld): void {
    const walls = new Path2D(), barbs = new Path2D();
    for (const wall of world.brambles.standingWalls()) {
      curveThrough(walls, wall.points);
      let side = 1;
      sampleCurve(wall.points, 1.1, (x, z, tx, tz) => {
        const length = hypot2(tx, tz) || 1, ux = tx / length, uz = tz / length;
        // A short hooked thorn leaning back along the cane.
        barbs.moveTo(x, z); barbs.lineTo(x - uz * side * 0.75 - ux * 0.35, z + ux * side * 0.75 - uz * 0.35);
        side = -side;
      });
    }
    this.walls = walls; this.barbs = barbs;
  }

  /**
   * Draw the map round the Keeper, turned by the camera's yaw: `goals` the hour's goal (gold pins showing `icon`, the
   * first with the walk there, `route`), `also` the hour's other goal (quieter pins showing `alsoIcon`).
   */
  draw(world: NightWorld, yaw: number, goals: readonly MapGoal[], icon: MapIcon, also: readonly MapGoal[], alsoIcon: MapIcon,
    route: readonly Point[], time: number): void {
    const ctx = this.drawing;
    if (!ctx) return;
    if (!this.trails) this.build(world);
    const { keeper, map } = world, cx = keeper.x, cz = keeper.z;
    ctx.clearRect(0, 0, SIZE, SIZE);
    // A faint dusk behind the strokes, so they read over a bright crowd as well as the dark.
    const shade = ctx.createRadialGradient(VIEW_X, VIEW_Y, 20, VIEW_X, VIEW_Y, EDGE + 30);
    shade.addColorStop(0, 'rgba(30, 83, 73, 0.86)'); shade.addColorStop(1, 'rgba(13, 45, 48, .9)');
    ctx.fillStyle = shade; ctx.fillRect(0, 0, SIZE, SIZE);
    this.drawWoods(ctx, world, cx, cz, yaw);
    this.drawPlaces(ctx, world, cx, cz, yaw);
    this.drawView(ctx);
    this.drawRoute(ctx, route, cx, cz, yaw, time);
    this.drawStrays(ctx, world, cx, cz, yaw);
    this.fade(ctx);
    // The markers over the fade: one riding the rim stays as clear as one in the middle.
    this.drawHome(ctx, map.hearth.x, map.hearth.z, cx, cz, yaw);
    const tree=project(map.hearth.x,map.hearth.z,cx,cz,yaw);
    clampToEdge(tree);
    for(const gift of world.pumpkins.list){
      if(gift.state!=='carried'&&gift.state!=='delivering')continue;
      const at=project(gift.x,gift.z,cx,cz,yaw);clampToEdge(at);
      ctx.save();
      ctx.strokeStyle='#ffe5a4';ctx.lineWidth=2.3;
      ctx.setLineDash([3,6]);ctx.lineDashOffset=-time*12;
      ctx.beginPath();ctx.moveTo(at.x,at.y);ctx.lineTo(tree.x,tree.y);ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle='#cf3544';ctx.fillRect(at.x-6,at.y-5,12,10);
      ctx.strokeStyle='#fff1b0';ctx.strokeRect(at.x-6,at.y-5,12,10);
      ctx.beginPath();ctx.moveTo(at.x,at.y-5);ctx.lineTo(at.x,at.y+5);
      ctx.moveTo(at.x-6,at.y-1);ctx.lineTo(at.x+6,at.y-1);ctx.stroke();
      ctx.restore();
    }
    for (const mark of also) this.drawPin(ctx, mark, alsoIcon, cx, cz, yaw, time, 'also');
    for (let i = goals.length - 1; i >= 0; i--) this.drawPin(ctx, goals[i], icon, cx, cz, yaw, time, i === 0 ? 'first' : 'more');
    this.drawKeeper(ctx, keeper.heading, yaw);
  }

  /** The wall round the woods, the water, the thorns and the trails, in world metres under one transform. */
  private drawWoods(ctx: CanvasRenderingContext2D, world: NightWorld, cx: number, cz: number, yaw: number): void {
    ctx.save();
    ctx.translate(VIEW_X, VIEW_Y); ctx.rotate(yaw); ctx.scale(SCALE, SCALE); ctx.translate(-cx, -cz);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // The dry-stone wall round the woods: a row of stones.
    ctx.strokeStyle = 'rgba(214, 206, 190, 0.32)'; ctx.lineWidth = 0.9; ctx.setLineDash([0.9, 0.7]);
    ctx.beginPath(); ctx.ellipse(WOODS.x, WOODS.z, WOODS.rx + WALL_OUT, WOODS.rz + WALL_OUT, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    for (const pond of world.map.ponds) {
      ctx.fillStyle = WATER; ctx.beginPath(); ctx.ellipse(pond.x, pond.z, pond.rx, pond.rz, pond.yaw, 0, Math.PI * 2); ctx.fill();
    }
    for (const [path, width] of [[this.stream, this.streamWidth], [this.river, this.riverWidth]] as const) {
      if (!path) continue;
      ctx.strokeStyle = WATER; ctx.lineWidth = width; ctx.stroke(path);
      // A glint down the water's middle.
      ctx.strokeStyle = WATER_LIGHT; ctx.lineWidth = Math.max(0.35, width * 0.12); ctx.stroke(path);
    }
    const burned = world.brambles.clearedCount;
    if (burned !== this.wallsFor) { this.wallsFor = burned; this.buildWalls(world); }
    if (this.walls && this.barbs) {
      ctx.strokeStyle = THORNS; ctx.lineWidth = 0.75; ctx.stroke(this.walls);
      ctx.lineWidth = 0.4; ctx.stroke(this.barbs);
    }
    for (const gate of world.brambles.list) {
      if (!gate.gate || gate.cleared) continue;
      ctx.fillStyle = gate.sealed ? KNOT : KNOT_OPEN;
      ctx.beginPath(); ctx.arc(gate.plan.x, gate.plan.z, gate.plan.r, 0, Math.PI * 2); ctx.fill();
    }
    if (this.trails) {
      ctx.strokeStyle = TRAIL_EDGE; ctx.lineWidth = this.trailWidth + 1.3; ctx.stroke(this.trails);
      ctx.strokeStyle = TRAIL; ctx.lineWidth = this.trailWidth; ctx.stroke(this.trails);
    }
    // The footbridge over the brook: a plank laid across it.
    const bridge = world.map.stream.bridge, bx = Math.sin(bridge.yaw) * bridge.length / 2, bz = Math.cos(bridge.yaw) * bridge.length / 2;
    ctx.lineCap = 'butt';
    ctx.strokeStyle = 'rgba(70, 44, 22, 0.85)'; ctx.lineWidth = bridge.width * 0.8;
    ctx.beginPath(); ctx.moveTo(bridge.x - bx, bridge.z - bz); ctx.lineTo(bridge.x + bx, bridge.z + bz); ctx.stroke();
    ctx.strokeStyle = 'rgba(214, 170, 112, 0.8)'; ctx.lineWidth = bridge.width * 0.55; ctx.stroke();
    ctx.restore();
  }

  /** The homes (a window aglow once their light is back) and the lanterns burning. Upright, small, quiet. */
  private drawPlaces(ctx: CanvasRenderingContext2D, world: NightWorld, cx: number, cz: number, yaw: number): void {
    ctx.save();
    ctx.lineJoin = 'round';
    for (const home of world.homes) {
      const at = project(home.x, home.z, cx, cz, yaw);
      if (hypot2(at.x - VIEW_X, at.y - VIEW_Y) > EDGE + 10) continue;
      ctx.beginPath();
      ctx.moveTo(at.x - 4.5, at.y + 3.5); ctx.lineTo(at.x - 4.5, at.y - 1); ctx.lineTo(at.x, at.y - 5); ctx.lineTo(at.x + 4.5, at.y - 1); ctx.lineTo(at.x + 4.5, at.y + 3.5);
      ctx.closePath();
      ctx.fillStyle = 'rgba(16, 20, 36, 0.8)'; ctx.fill();
      ctx.strokeStyle = 'rgba(236, 226, 206, 0.34)'; ctx.lineWidth = 1; ctx.stroke();
      if (home.lit) { ctx.fillStyle = '#ffc463'; ctx.fillRect(at.x - 1.3, at.y - 0.4, 2.6, 2.4); }
    }
    for (const lantern of world.lanterns.list) {
      if (!lantern.lit) continue;
      const at = project(lantern.x, lantern.z, cx, cz, yaw);
      if (hypot2(at.x - VIEW_X, at.y - VIEW_Y) > EDGE + 10) continue;
      const glow = ctx.createRadialGradient(at.x, at.y, 0, at.x, at.y, 7);
      glow.addColorStop(0, 'rgba(255, 200, 110, 0.55)'); glow.addColorStop(1, 'rgba(255, 170, 70, 0)');
      ctx.fillStyle = glow; ctx.fillRect(at.x - 7, at.y - 7, 14, 14);
      ctx.fillStyle = '#ffe3a0'; ctx.beginPath(); ctx.arc(at.x, at.y, 1.9, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  /** The view's way ahead (always up: the map turns with the camera), a faint wedge from the Keeper. */
  private drawView(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    const wedge = ctx.createRadialGradient(VIEW_X, VIEW_Y, 4, VIEW_X, VIEW_Y, 70);
    wedge.addColorStop(0, 'rgba(244, 240, 228, 0.16)'); wedge.addColorStop(1, 'rgba(244, 240, 228, 0)');
    ctx.fillStyle = wedge;
    ctx.beginPath(); ctx.moveTo(VIEW_X, VIEW_Y); ctx.arc(VIEW_X, VIEW_Y, 70, -Math.PI / 2 - 0.55, -Math.PI / 2 + 0.55); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  /** The walk to the goal along the real paths: a smoothed gold line over a dark edge, its dashes flowing toward the goal. */
  private drawRoute(ctx: CanvasRenderingContext2D, route: readonly Point[], cx: number, cz: number, yaw: number, time: number): void {
    const count = route.length;
    if (count < 2) return;
    if (this.routeXY.length < count * 2) this.routeXY = new Float32Array(count * 2 + 32);
    const xy = this.routeXY;
    for (let i = 0; i < count; i++) { const at = project(route[i].x, route[i].z, cx, cz, yaw); xy[i * 2] = at.x; xy[i * 2 + 1] = at.y; }
    // Ease out the grid walk's stair steps (twice over the inner points, ends held).
    for (let pass = 0; pass < 2; pass++) {
      let px = xy[0], py = xy[1];
      for (let i = 1; i < count - 1; i++) {
        const x = xy[i * 2], y = xy[i * 2 + 1];
        xy[i * 2] = (px + x * 2 + xy[i * 2 + 2]) / 4; xy[i * 2 + 1] = (py + y * 2 + xy[i * 2 + 3]) / 4;
        px = x; py = y;
      }
    }
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(xy[0], xy[1]);
    for (let i = 1; i < count - 1; i++) ctx.quadraticCurveTo(xy[i * 2], xy[i * 2 + 1], (xy[i * 2] + xy[i * 2 + 2]) / 2, (xy[i * 2 + 1] + xy[i * 2 + 3]) / 2);
    ctx.lineTo(xy[count * 2 - 2], xy[count * 2 - 1]);
    ctx.strokeStyle = 'rgba(14, 10, 4, 0.55)'; ctx.lineWidth = 5.4; ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 211, 122, 0.28)'; ctx.lineWidth = 3; ctx.stroke();
    ctx.setLineDash([ROUTE.dash, ROUTE.gap]); ctx.lineDashOffset = -(time * ROUTE.speed) % (ROUTE.dash + ROUTE.gap);
    ctx.strokeStyle = 'rgba(255, 218, 140, 0.95)'; ctx.lineWidth = 2.6; ctx.stroke();
    ctx.restore();
  }

  /** Wicks left standing out in the woods (not with you, not at home): small pale dots, a dim red when snuffed. */
  private drawStrays(ctx: CanvasRenderingContext2D, world: NightWorld, cx: number, cz: number, yaw: number): void {
    ctx.strokeStyle = 'rgba(6, 10, 22, 0.8)'; ctx.lineWidth = 1.2;
    for (const wick of world.crew.wicks) {
      if (wick.state !== 'idle' && wick.state !== 'snuffed') continue;
      if (inHearthGlow(world.map, wick.x, wick.z)) continue;
      const at = project(wick.x, wick.z, cx, cz, yaw);
      if (hypot2(at.x - VIEW_X, at.y - VIEW_Y) > EDGE) continue;
      ctx.fillStyle = wick.lit ? 'rgba(214, 245, 232, 0.95)' : 'rgba(235, 117, 144, 0.85)';
      ctx.beginPath(); ctx.arc(at.x, at.y, 2.8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
  }

  /** Old Jack: a little glowing jack-o'-lantern, always on the map (on its edge when far). */
  private drawHome(ctx: CanvasRenderingContext2D, x: number, z: number, cx: number, cz: number, yaw: number): void {
    const at = project(x, z, cx, cz, yaw), off = clampToEdge(at);
    ctx.save();
    ctx.translate(at.x, at.y);
    if (off) this.pointer(ctx, at.x, at.y, HOME);
    ctx.shadowColor = 'rgba(255, 140, 40, 0.75)'; ctx.shadowBlur = 14;
    ctx.fillStyle = HOME; ctx.beginPath(); ctx.ellipse(0, 0, 12, 10.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(255, 240, 214, 0.9)'; ctx.lineWidth = 1.6; ctx.stroke();
    if(this.patch(ctx,12,22)){ctx.restore();return;}
    ctx.fillStyle='#103d36';ctx.beginPath();
    ctx.moveTo(0,-9);ctx.lineTo(-6,0);ctx.lineTo(-3,0);ctx.lineTo(-8,6);
    ctx.lineTo(8,6);ctx.lineTo(3,0);ctx.lineTo(6,0);ctx.fill();ctx.fillRect(-1,5,2,4);
    ctx.restore();
  }

  /**
   * A goal's pin, its point on the spot, what it is drawn in its head. `first`: the hour's goal the route leads to (gold,
   * full size, a ring pulsing out from its foot); `more`: its other marks (gold, a little smaller); `also`: the hour's
   * other goal (dark with a gold rim, smaller still).
   */
  private drawPin(ctx: CanvasRenderingContext2D, mark: MapGoal, icon: MapIcon, cx: number, cz: number, yaw: number, time: number,
    kind: 'first' | 'more' | 'also'): void {
    const at = project(mark.x, mark.z, cx, cz, yaw), off = clampToEdge(at);
    const scale = (kind === 'first' ? 1 : kind === 'more' ? 0.84 : 0.74) * this.pinScale, gold = kind !== 'also';
    ctx.save();
    ctx.translate(at.x, at.y);
    if (off) this.pointer(ctx, at.x, at.y, gold ? GOLD : 'rgba(255, 211, 122, 0.7)');
    if (kind === 'first') {
      const pulse = (time * 0.8) % 1;
      ctx.strokeStyle = `rgba(255, 211, 122, ${(0.85 * (1 - pulse)).toFixed(3)})`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 0, 4 + pulse * 16, 0, Math.PI * 2); ctx.stroke();
    }
    // Its foot: a small dot on the spot itself.
    ctx.fillStyle = gold ? GOLD : 'rgba(255, 211, 122, 0.75)';
    ctx.beginPath(); ctx.arc(0, 0, 2.2 * scale, 0, Math.PI * 2); ctx.fill();
    ctx.scale(scale, scale);
    const r = PIN.radius, h = PIN.height, turn = Math.acos(r / h);
    ctx.beginPath(); ctx.arc(0, -h, r, Math.PI / 2 + turn, Math.PI / 2 - turn + Math.PI * 2); ctx.lineTo(0, -1.5); ctx.closePath();
    if (gold) { ctx.shadowColor = 'rgba(255, 196, 90, 0.85)'; ctx.shadowBlur = 9; }
    ctx.fillStyle = gold ? GOLD : 'rgba(28, 20, 12, 0.92)'; ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = gold ? 'rgba(70, 40, 10, 0.9)' : 'rgba(255, 211, 122, 0.9)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.translate(0, -h);
    const art = {pumpkin:6,lantern:7,fire:9,thorns:12,teacup:15,spider:13,house:29,crew:5,bell:14,stone:32};
    if(!this.patch(ctx,art[icon],22))drawIcon(ctx, icon, PIN.icon, gold ? INK : GOLD, gold ? GOLD : 'rgba(28, 20, 12, 1)');
    ctx.restore();
  }

  /** A small arrow beside a marker on the edge, pointing out toward what it marks. */
  private pointer(ctx: CanvasRenderingContext2D, x: number, y: number, color: string): void {
    const angle = Math.atan2(y - VIEW_Y, x - VIEW_X);
    ctx.save();
    ctx.rotate(angle); ctx.translate(19, 0);
    ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(6, 0); ctx.lineTo(-3, -5); ctx.lineTo(-3, 5); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  /** You: a white arrowhead, turned to where the Keeper faces relative to the camera. */
  private drawKeeper(ctx: CanvasRenderingContext2D, heading: number, yaw: number): void {
    ctx.save();
    ctx.translate(VIEW_X, VIEW_Y);
    // Heading is measured from +Z toward +X; on the map +Z points down when yaw is 0.
    ctx.rotate(Math.PI - heading + yaw);
    ctx.shadowColor = 'rgba(0, 0, 0, 0.6)'; ctx.shadowBlur = 6;
    ctx.fillStyle = '#f6f8ff'; ctx.strokeStyle = 'rgba(12, 18, 30, 0.9)'; ctx.lineWidth = 1.6; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(7, 7); ctx.lineTo(0, 3); ctx.lineTo(-7, 7); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  /** Clip the roads before drawing goal pins so edge markers remain readable. */
  private fade(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    ctx.beginPath(); ctx.arc(VIEW_X, VIEW_Y, EDGE+11, 0, Math.PI*2);
    ctx.globalCompositeOperation='destination-in'; ctx.fill();
    ctx.globalCompositeOperation='source-over';
    ctx.lineWidth=4; ctx.strokeStyle='#f5d08d'; ctx.stroke();
    ctx.beginPath(); ctx.arc(VIEW_X, VIEW_Y, EDGE+4, 0, Math.PI*2);
    ctx.lineWidth=1.5; ctx.setLineDash([4,6]); ctx.stroke();
    ctx.restore();
  }

  protected override onDestroy(): void { this.drawing = null; this.trails = null; this.stream = null; this.river = null; this.walls = null; this.barbs = null; super.onDestroy(); }
}

/** What a pin holds, drawn about (0, 0) within about `s` pixels in `ink`, its cut-outs in `paper` (the pin's own colour). */
function drawIcon(ctx: CanvasRenderingContext2D, icon: MapIcon, s: number, ink: string, paper: string): void {
  ctx.fillStyle = ink; ctx.strokeStyle = ink; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  switch (icon) {
    case 'pumpkin':
      ctx.fillRect(-s,-s*.44,s*2,s*1.36);
      ctx.fillStyle=paper;ctx.fillRect(-s*.14,-s*.44,.28*s,1.36*s);
      ctx.fillRect(-s,-s*.05,s*2,s*.15);
      ctx.lineWidth=s*.2;
      for(const side of [-1,1]){
        ctx.beginPath();ctx.ellipse(s*.33*side,-s*.68,s*.34,s*.21,side*-.45,0,Math.PI*2);ctx.stroke();
      }
      break;
    case 'lantern':
      ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.arc(0, -s * 0.78, s * 0.24, Math.PI, 0); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-s * 0.62, -s * 0.44); ctx.lineTo(s * 0.62, -s * 0.44); ctx.lineTo(0, -s * 0.82); ctx.closePath(); ctx.fill();
      ctx.fillRect(-s * 0.5, -s * 0.44, s, s * 1.1);
      ctx.fillRect(-s * 0.66, s * 0.62, s * 1.32, s * 0.28);
      ctx.fillStyle = paper; ctx.beginPath(); ctx.moveTo(0, -s * 0.28); ctx.quadraticCurveTo(s * 0.32, s * 0.12, 0, s * 0.42); ctx.quadraticCurveTo(-s * 0.32, s * 0.12, 0, -s * 0.28); ctx.fill();
      break;
    case 'fire':
      ctx.beginPath(); ctx.moveTo(0, -s); ctx.bezierCurveTo(s * 0.5, -s * 0.35, s * 0.85, s * 0.1, s * 0.62, s * 0.55);
      ctx.quadraticCurveTo(0, s * 1.15, -s * 0.62, s * 0.55); ctx.bezierCurveTo(-s * 0.85, s * 0.1, -s * 0.5, -s * 0.35, 0, -s); ctx.fill();
      ctx.fillStyle = paper; ctx.beginPath(); ctx.moveTo(0, -s * 0.05); ctx.quadraticCurveTo(s * 0.36, s * 0.4, 0, s * 0.68); ctx.quadraticCurveTo(-s * 0.36, s * 0.4, 0, -s * 0.05); ctx.fill();
      break;
    case 'thorns':
      ctx.lineWidth = 1.5;
      for (const side of [-1, 1]) {
        ctx.beginPath(); ctx.moveTo(side * -s * 0.85, s * 0.85); ctx.quadraticCurveTo(side * -s * 0.1, -s * 0.1, side * s * 0.85, -s * 0.85); ctx.stroke();
        for (const t of [-0.45, 0.35]) {
          const x = side * t * s, y = -t * s * 0.95;
          ctx.beginPath(); ctx.moveTo(x - s * 0.08, y - s * 0.08); ctx.lineTo(x + side * s * 0.12 - s * 0.32, y - s * 0.32); ctx.lineTo(x + s * 0.12, y + s * 0.02); ctx.fill();
        }
      }
      break;
    case 'teacup':
      ctx.beginPath(); ctx.moveTo(-s * 0.82, -s * 0.38); ctx.lineTo(s * 0.62, -s * 0.38); ctx.quadraticCurveTo(s * 0.62, s * 0.62, -s * 0.1, s * 0.62);
      ctx.quadraticCurveTo(-s * 0.82, s * 0.62, -s * 0.82, -s * 0.38); ctx.fill();
      ctx.lineWidth = 1.3; ctx.beginPath(); ctx.arc(s * 0.7, -s * 0.02, s * 0.28, -Math.PI / 2, Math.PI / 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-s * 0.95, s * 0.86); ctx.lineTo(s * 0.75, s * 0.86); ctx.stroke();
      break;
    case 'spider':
      ctx.lineWidth = 1.1;
      for (const side of [-1, 1]) for (let i = 0; i < 4; i++) {
        const y = -s * 0.3 + i * s * 0.22, reach = s * (0.95 - Math.abs(i - 1.5) * 0.08);
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(side * reach * 0.6, y - s * 0.32 + i * s * 0.12); ctx.lineTo(side * reach, y + s * 0.18 + i * s * 0.1); ctx.stroke();
      }
      ctx.beginPath(); ctx.ellipse(0, s * 0.3, s * 0.42, s * 0.5, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(0, -s * 0.36, s * 0.3, 0, Math.PI * 2); ctx.fill();
      break;
    case 'house':
      ctx.beginPath(); ctx.moveTo(-s * 0.78, s * 0.85); ctx.lineTo(-s * 0.78, -s * 0.1); ctx.lineTo(0, -s * 0.85); ctx.lineTo(s * 0.78, -s * 0.1); ctx.lineTo(s * 0.78, s * 0.85); ctx.closePath(); ctx.fill();
      ctx.fillStyle = paper; ctx.beginPath(); ctx.moveTo(-s * 0.22, s * 0.85); ctx.lineTo(-s * 0.22, s * 0.25); ctx.arc(0, s * 0.25, s * 0.22, Math.PI, 0); ctx.lineTo(s * 0.22, s * 0.85); ctx.fill();
      break;
    case 'bell':
      // A bell on its yoke, its clapper below.
      ctx.beginPath(); ctx.moveTo(-s * 0.78, s * 0.52); ctx.quadraticCurveTo(-s * 0.5, s * 0.4, -s * 0.46, -s * 0.12);
      ctx.quadraticCurveTo(-s * 0.4, -s * 0.72, 0, -s * 0.74); ctx.quadraticCurveTo(s * 0.4, -s * 0.72, s * 0.46, -s * 0.12);
      ctx.quadraticCurveTo(s * 0.5, s * 0.4, s * 0.78, s * 0.52); ctx.closePath(); ctx.fill();
      ctx.lineWidth = 1.3; ctx.beginPath(); ctx.moveTo(0, -s * 0.74); ctx.lineTo(0, -s * 0.98); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, s * 0.74, s * 0.18, 0, Math.PI * 2); ctx.fill();
      break;
    case 'stone':
      // A millstone on its edge: the wheel and its axle hole.
      ctx.beginPath(); ctx.arc(0, 0, s * 0.86, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = paper; ctx.beginPath(); ctx.arc(0, 0, s * 0.24, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = paper; ctx.lineWidth = 0.9; ctx.beginPath(); ctx.arc(0, 0, s * 0.58, -0.4, 1.1); ctx.stroke();
      break;
    case 'crew':
      ctx.beginPath(); ctx.roundRect(-s * 0.5, -s * 0.1, s, s * 0.98, s * 0.2); ctx.fill();
      ctx.beginPath(); ctx.moveTo(0, -s * 0.98); ctx.quadraticCurveTo(s * 0.42, -s * 0.48, 0, -s * 0.22); ctx.quadraticCurveTo(-s * 0.42, -s * 0.48, 0, -s * 0.98); ctx.fill();
      ctx.fillStyle = paper; for (const side of [-1, 1]) { ctx.beginPath(); ctx.arc(side * s * 0.2, s * 0.32, s * 0.1, 0, Math.PI * 2); ctx.fill(); }
      break;
  }
}
