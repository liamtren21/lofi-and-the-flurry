import { CREW } from '../config.js';
import type { CrewContext } from './crew.js';
import type { Wick } from './wick.js';
import type { Pumpkin } from '../items/pumpkin.js';
import type { JobSite } from '../items/job-site.js';
import { angleDelta, turnToward } from '../util/math.js';


/**
 * Is a Wick on its way to its place (`distance` metres off) there? Right at it, or jostled close enough for long
 * enough (`CREW.arrive`): a crowd round a lantern or a gate otherwise kept the last few from ever starting.
 */
function arrived(wick: Wick, distance: number): boolean {
  const arrive = CREW.arrive;
  return distance < arrive.tight || (distance < arrive.loose && wick.stateTime > arrive.wait) || (distance < arrive.reach && wick.stateTime > arrive.giveUp);
}

/** How fast a pusher that started a little off its place shuffles into it (metres a step, plus metres a second). */
const SHUFFLE = { base: 0.02, speed: 1.8 } as const;
/** How fast a Wick that started work off its place at a lantern or thorns walks into it (metres a second). */
const STEP_IN = 1.4;
/** A Wick this far out from a thorn knot's edge is at the thorns: wedged there in the crowd, it may work from there (`stepClear`). */
const THORN_REACH = 0.9;

/** Job assignment and work slots; movement and flocking remain with Crew. */
export class CrewJobs {
  private readonly slot = { x: 0, z: 0 };
  private readonly position = { x: 0, z: 0 };
  constructor(private readonly context: CrewContext,
    private readonly walk: (wick: Wick, x: number, z: number, dt: number) => void,
    private readonly snuff: (wick: Wick) => void,
    private readonly returnGiftTeam: (wick: Wick)=>void) {}

  step(wick: Wick, dt: number): void {
    if (wick.state === 'carry') this.stepCarry(wick, dt);
    else if (wick.state === 'clear') this.stepClear(wick, dt);
    else this.stepKindle(wick, dt);
  }

  private stepCarry(wick: Wick, dt: number): void {
    const pumpkin = this.context.pumpkins.byId(wick.pumpkin);
    if (!pumpkin || !pumpkin.available || pumpkin.slots[wick.slot] !== wick.id) {
      if(pumpkin && (pumpkin.state==='delivering'||pumpkin.state==='gone') && this.context.pumpkins.list.includes(pumpkin)){
        this.returnGiftTeam(wick);
      }else{this.leave(wick);wick.setState('idle');wick.rallying=false;}
      return;
    }
    pumpkin.slotPosition(wick.slot, this.slot);
    if (!wick.attached) {
      // To its place behind the pumpkin: round it, never through it.
      const x = this.slot.x, z = this.slot.z;
      this.around(pumpkin, wick, this.slot);
      this.walk(wick, this.slot.x, this.slot.z, dt);
      // The pumpkin is solid: jostled against it, the Wick stays at its skin.
      const ox = wick.x - pumpkin.x, oz = wick.z - pumpkin.z, rim = pumpkin.radius + CREW.radius, near = ox * ox + oz * oz;
      if (near < rim * rim && near > 1e-8) { const d = Math.sqrt(near); wick.x = pumpkin.x + ox / d * rim; wick.z = pumpkin.z + oz / d * rim; }
      if (arrived(wick, Math.sqrt((x - wick.x) ** 2 + (z - wick.z) ** 2))) wick.attached = true;
      return;
    }
    // Pushing: braced against it from behind, the pumpkin moves the Wick (one that started work a little off its place
    // shuffles into it). It faces the way the pumpkin goes, turned in toward its middle from the flanks, and takes short
    // quick steps.
    let mx = this.slot.x - wick.x, mz = this.slot.z - wick.z;
    const off = Math.sqrt(mx * mx + mz * mz), most = SHUFFLE.base + SHUFFLE.speed * dt;
    if (off > most) { mx *= most / off; mz *= most / off; }
    wick.x += mx; wick.z += mz;
    wick.vx = mx / dt; wick.vz = mz / dt;
    if (mx * mx + mz * mz > 1e-6) wick.hop += Math.sqrt(mx * mx + mz * mz) * 3.2;
    wick.heading = turnToward(wick.heading, pumpkin.course + pumpkin.slotTurn(wick.slot) * 0.5, dt * 8);
  }

  /** At a cold lantern: walk to a slot around its foot, then stand and coax the flame up. */
  private stepKindle(wick: Wick, dt: number): void {
    const lantern = this.context.lanterns.byId(wick.lantern);
    if (!lantern || !lantern.open || lantern.slots[wick.slot] !== wick.id) { this.leave(wick); wick.setState('idle'); return; }
    lantern.slotPosition(wick.slot, this.slot);
    if (!wick.attached) { this.walkIntoSlot(wick, dt); return; }
    if (!this.stepIn(wick, dt)) wick.hop += dt * 1.6;
    wick.heading = turnToward(wick.heading, Math.atan2(lantern.x - wick.x, lantern.z - wick.z), dt * 8);
  }

  /**
   * While the pumpkin stands between the Wick and `target` (its place behind it), aim instead at a point a little way
   * round its rim on the shorter side, so the Wick walks round it.
   */
  private around(pumpkin: Pumpkin, wick: Wick, target: { x: number; z: number }): void {
    const wx = wick.x - pumpkin.x, wz = wick.z - pumpkin.z, distance = Math.sqrt(wx * wx + wz * wz), clear = pumpkin.radius + 0.28;
    const from = Math.atan2(wx, wz), turn = angleDelta(from, Math.atan2(target.x - pumpkin.x, target.z - pumpkin.z));
    if (Math.abs(turn) < 0.7 || distance > clear + 1.2) return;
    const angle = from + Math.sign(turn) * 0.7, reach = Math.max(clear, Math.min(distance, clear + 0.3));
    target.x = pumpkin.x + Math.sin(angle) * reach; target.z = pumpkin.z + Math.cos(angle) * reach;
  }

  /**
   * A Wick that took its place at a lantern or thorns while still off it (jostled, see `arrived`) walks the rest of the
   * way into it (`slot`), hopping as it goes; true while it is still on its way.
   */
  private stepIn(wick: Wick, dt: number): boolean {
    let mx = this.slot.x - wick.x, mz = this.slot.z - wick.z;
    const off = Math.sqrt(mx * mx + mz * mz), most = STEP_IN * dt;
    if (off > most) { mx *= most / off; mz *= most / off; }
    wick.x += mx; wick.z += mz;
    if (off < 0.01) { wick.vx = wick.vz = 0; return false; }
    wick.vx = mx / dt; wick.vz = mz / dt;
    wick.hop += Math.sqrt(mx * mx + mz * mz) * 3.2;
    return true;
  }

  /** Walk toward the slot; there (see `arrived`), the Wick has taken its place. */
  private walkIntoSlot(wick: Wick, dt: number): void {
    this.walk(wick, this.slot.x, this.slot.z, dt);
    if (arrived(wick, Math.sqrt((this.slot.x - wick.x) ** 2 + (this.slot.z - wick.z) ** 2))) wick.attached = true;
  }

  /** The free place at a lantern or thorns nearest (x, z), where a thrown Wick came down (-1 when none is free). */
  private nearestSlot(site: JobSite & { slotPosition(slot: number, out: { x: number; z: number }): void }, x: number, z: number): number {
    let best = -1, bestScore = Infinity;
    for (let slot = 0; slot < site.slots.length; slot++) {
      if (site.slots[slot] >= 0) continue;
      site.slotPosition(slot, this.position);
      const score = (this.position.x - x) ** 2 + (this.position.z - z) ** 2;
      if (score < bestScore) { bestScore = score; best = slot; }
    }
    return best;
  }

  /** Off the Snuffer's smoke: a hop back toward the Keeper, then it runs on to them (no flame is lost to it). */
  bounce(wick: Wick): void {
    const keeper = this.context.keeper, dx = keeper.x - wick.x, dz = keeper.z - wick.z, distance = Math.sqrt(dx * dx + dz * dz) || 1;
    const reach = Math.min(distance * 0.7, 2.6);
    this.position.x = wick.x + dx / distance * reach; this.position.z = wick.z + dz / distance * reach;
    this.context.map.resolveCircle(this.position, CREW.radius);
    wick.hopTo(this.position.x, this.position.z, 0.5, 0.65, true, 0.4);
  }

  /**
   * A Wick thrown at a crow in the air at the end of its arc, up there: it strikes it and drops away back toward the
   * Keeper, or, missed, falls on along its way to the ground and stands there.
   */
  strikeAloft(wick: Wick): void {
    const context = this.context, lift = wick.lift, keeper = context.keeper;
    wick.toLift = 0;
    for (const target of context.strikes) {
      if (!target.aloft || !target.hit(wick.x, wick.z, lift,wick)) continue;
      if(wick.held||wick.state==="fight")return;
      const dx = keeper.x - wick.x, dz = keeper.z - wick.z, distance = Math.sqrt(dx * dx + dz * dz) || 1, reach = Math.min(distance * 0.6, 2.2);
      this.position.x = wick.x + dx / distance * reach; this.position.z = wick.z + dz / distance * reach;
      context.map.resolveCircle(this.position, CREW.radius);
      wick.hopTo(this.position.x, this.position.z, 0.75, 0.25, true, lift);
      return;
    }
    this.position.x = wick.x + Math.sin(wick.heading) * 0.9; this.position.z = wick.z + Math.cos(wick.heading) * 0.9;
    context.map.resolveCircle(this.position, CREW.radius);
    wick.hopTo(this.position.x, this.position.z, 0.5, 0.05, false, lift);
  }

  private takeGift(wick:Wick,gift:Pumpkin):void {
    const slot=gift.freeSlot();
    gift.slots[slot]=wick.id;
    wick.setState('carry'); wick.pumpkin=gift.id; wick.slot=slot; wick.attached=false;
    this.context.feedback.landed(wick);
  }

  /** Where a thrown Wick ends up, and what it decides to do there. */
  land(wick: Wick): void {
    const context = this.context;
    wick.lift = 0;
    const pond = context.map.surfaceWaterAt(wick.x, wick.z);
    if (pond) {
      // A hiss and it is out; it washes up on the nearest shore.
      context.map.shoreOf(pond, wick.x, wick.z, this.position);
      wick.x = this.position.x; wick.z = this.position.z;
      wick.flung = false;
      wick.setState('idle');
      this.snuff(wick);
      return;
    }
    const flung = wick.flung;
    wick.flung = false;
    // A click on a specific parcel takes priority over nearby lamps and brambles.
    if(!flung && !context.jobsHeld && wick.giftTarget>=0){
      const gift=context.pumpkins.byId(wick.giftTarget);
      if(gift?.available && !gift.locked && gift.freeSlot()>=0 &&
          Math.hypot(gift.x-wick.x,gift.z-wick.z)<=gift.radius+CREW.taskRadius){
        this.takeGift(wick,gift);
        return;
      }
    }
    if (this.strike(wick, flung)) return;
    // In a boss battle there is no other work: a Wick that missed the foe hops back to the Keeper.
    if (context.jobsHeld) { if (flung) { wick.setState('idle'); wick.vx = wick.vz = 0; context.feedback.landed(wick); } else this.bounce(wick); return; }
    const barrier = context.brambles.nearestOpen(wick.x, wick.z, CREW.taskRadius + 1.1);
    if (barrier) {
      // A gate's first rows fill first (its places run from the front row back); a ring's nearest place.
      const slot = barrier.gate ? barrier.freeSlot() : this.nearestSlot(barrier, wick.x, wick.z); barrier.slots[slot] = wick.id;
      wick.setState('clear'); wick.bramble = barrier.id; wick.slot = slot; wick.attached = false;
      context.feedback.landed(wick);
      return;
    }
    const lantern = context.lanterns.nearestOpen(wick.x, wick.z, CREW.taskRadius + 0.6);
    const pumpkin = context.pumpkins.nearestOpen(wick.x, wick.z, CREW.taskRadius);
    if (lantern && (!pumpkin || this.closer(wick, lantern.x, lantern.z, pumpkin.x, pumpkin.z))) {
      const slot = this.nearestSlot(lantern, wick.x, wick.z);
      lantern.slots[slot] = wick.id;
      wick.setState('kindle'); wick.lantern = lantern.id; wick.slot = slot; wick.attached = false;
      context.feedback.landed(wick);
      return;
    }
    if (pumpkin) { this.takeGift(wick,pumpkin); return; }
    wick.setState('idle');
    wick.vx = wick.vz = 0;
    context.feedback.landed(wick);
  }

  /**
   * A thrown Wick (not one flung off) landing on a foe or a target: it clings to a leg, bounces off a coat of smoke,
   * startles the foe, or strikes a spiderling, a nest or a keepsake's silk and hops back. True when that was its landing.
   */
  private strike(wick: Wick, flung: boolean): boolean {
    const context = this.context, foe = context.gloam, leg = foe.present && !flung ? foe.legNear(wick.x, wick.z) : -1;
    if (leg >= 0) {
      wick.setState('cling'); wick.leg = leg; wick.climb = wick.pclimb = 0;
      context.feedback.clung(wick);
      return true;
    }
    if (flung || !wick.lit) return false;
    // Landing in the Snuffer's coat of smoke, it bounces off, still lit, and hops back toward the Keeper.
    if (foe.present && foe.repel?.(wick.x, wick.z)) { this.bounce(wick); return true; }
    // A flame landing by it makes it start back.
    if (foe.present) foe.scare?.(wick.x, wick.z);
    for (const target of context.strikes) if (target.hit(wick.x, wick.z,0,wick)) { if(!wick.held&&wick.state!=="fight")this.bounce(wick); return true; }
    return false;
  }

  private closer(wick: Wick, ax: number, az: number, bx: number, bz: number): boolean {
    const da = (ax - wick.x) ** 2 + (az - wick.z) ** 2, db = (bx - wick.x) ** 2 + (bz - wick.z) ** 2;
    return da <= db;
  }

  private stepClear(wick: Wick, dt: number): void {
    const barrier = this.context.brambles.byId(wick.bramble);
    if (!barrier?.open || barrier.slots[wick.slot] !== wick.id) { this.leave(wick); wick.setState('idle'); return; }
    barrier.slotPosition(wick.slot, this.slot);
    // (Wedged in the crowd against the thorns themselves after `giveUp`, it works from there and steps round into its
    // place: Oct 14 2026, Orchard Row's gate stalled 1-4 short of its crowd for good, its last Wicks pressed against the
    // knot 2-3 m from places on its far flank that the crowd stood between.)
    if (!wick.attached && wick.stateTime > CREW.arrive.giveUp && Math.hypot(wick.x - barrier.plan.x, wick.z - barrier.plan.z) < barrier.plan.r + THORN_REACH) wick.attached = true;
    if (!wick.attached) { this.walkIntoSlot(wick, dt); return; }
    if (!this.stepIn(wick, dt)) wick.hop += dt * 2.5;
    wick.heading = turnToward(wick.heading, Math.atan2(barrier.plan.x - wick.x, barrier.plan.z - wick.z), dt * 8);
  }

  /** Let go of any pumpkin or lantern slot, or leg. */
  leave(wick: Wick): void {
    if (wick.state === 'carry' && wick.pumpkin >= 0) this.context.pumpkins.release(wick.pumpkin, wick.id);
    if (wick.state === 'kindle' && wick.lantern >= 0) this.context.lanterns.release(wick.lantern, wick.id);
    if (wick.state === 'clear') this.context.brambles.release(wick.bramble, wick.id);
    wick.bramble = -1; wick.pumpkin = -1; wick.lantern = -1; wick.slot = -1; wick.attached = false; wick.leg = -1;
  }

  /** How many Wicks stand at work this step: pushing each load (`carriers`), kindling each lantern and burning each thorn knot (`workers`). */
  countWorkers(wicks: readonly Wick[]): void {
    for (const pumpkin of this.context.pumpkins.list) pumpkin.carriers = 0;
    if (this.context.pumpkins.cup) this.context.pumpkins.cup.carriers = 0;
    for (const load of this.context.pumpkins.heavy) load.carriers = 0;
    for (const lantern of this.context.lanterns.list) lantern.workers = 0;
    for (const barrier of this.context.brambles.list) barrier.workers = 0;
    for (const wick of wicks) {
      if (!wick.attached) continue;
      if (wick.state === 'carry') {
        const pumpkin = this.context.pumpkins.byId(wick.pumpkin);
        if (pumpkin) pumpkin.carriers+=wick.role===1?2:1;
      } else if (wick.state === 'clear') {
        const barrier = this.context.brambles.byId(wick.bramble);
        if (barrier) barrier.workers+=wick.role===0?2:1;
      } else if (wick.state === 'kindle') {
        const lantern = this.context.lanterns.byId(wick.lantern);
        if (lantern) lantern.workers+=wick.role===3?2:1;
      }
    }
  }

}
