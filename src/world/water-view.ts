import * as THREE from 'three';
import {LIGHT} from '../config.js';
import {handheld} from '../render/device-tier.js';
import {environment} from '../render/winter-light.js';
import * as TSL from 'three/tsl';
import { MeshBasicNodeMaterial, type Node } from 'three/webgpu';
import type { ForestMap } from './forest-map.js';
import { MOON_DIRECTION as MOON, type NightRender } from '../render/night-material.js';

/** How far past the water's edge each fan reaches, in units of the pond's half axes. */
const REACH = 1.08;
/**
 * The current (a flow map): ripples are carried downstream at `speed` (m/s, times each stream's own pace) in two layers,
 * each sliding for `period` seconds from where it started and then starting over, half a period apart, each faded out
 * as it starts over. A pattern slid by the flow times the clock tears apart on the bends (neighbouring stretches flow
 * different ways): half an hour in, the river's ripples ran in stripes across it, the wrong way (Oct 6 2026).
 */
const FLOW = { speed: 0.85, period: 3 } as const;

/**
 * Still black water in the pond basins. It is not lit like the ground, it mirrors: candle light shows as warm
 * ripples, the night sky as a faint sheen and the moon as small glints that twinkle. The shore fades out along
 * the ellipse, so the coarse ground mesh never draws the waterline. Rings spread from the Keeper's legs while
 * they wade. One mesh for every pond.
 */
export class WaterView {
  readonly mesh: THREE.Mesh;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: MeshBasicNodeMaterial;
  /** The wading Keeper: (x, z, ring strength 0..1, unused). */
  private readonly wader = TSL.uniform(new THREE.Vector4(0, 0, 0, 0));

  private readonly front=TSL.uniform(0);
  private readonly clean=TSL.uniform(0);
  constructor(private readonly map: ForestMap, night: NightRender, parent: THREE.Object3D) {
    const positions: number[] = [], shore: number[] = [], flow: number[] = [], indices: number[] = [];
    const arrival:number[]=[],endFade:number[]=[];
    const segments = 48;
    for (const pond of map.ponds) {
      const at=pond===map.ponds[1]?map.thaw.arrival(pond.x,pond.z):-1;
      for(let k=0;k<segments+2;k++){arrival.push(at);endFade.push(1)}
      const base = positions.length / 3, cos = Math.cos(pond.yaw), sin = Math.sin(pond.yaw);
      // A fan over the ellipse; `shore` runs 0 at the middle to REACH at the rim, so it is the elliptical distance.
      positions.push(pond.x, pond.level, pond.z); shore.push(0); flow.push(0, 0, 0);
      for (let i = 0; i <= segments; i++) {
        const angle = i / segments * Math.PI * 2;
        const lx = Math.cos(angle) * pond.rx * REACH, lz = Math.sin(angle) * pond.rz * REACH;
        positions.push(pond.x + lx * cos - lz * sin, pond.level, pond.z + lx * sin + lz * cos); shore.push(REACH); flow.push(0, 0, 0);
        if (i > 0) indices.push(base, base + i + 1, base + i);
      }
    }
    // The brook and the river: a ribbon down each centreline at its own falling level, three vertices across so
    // `shore` is the distance from the middle; `flow` carries its direction so ripples run downstream (the river's
    // slower and broader).
    for (const [stream, pace] of [[map.stream, 1], [map.river, 0.3]] as const) {
      const { points, levels, across, half } = stream;
      for (let i = 0; i < points.length; i++) {
        const nx = across[i].x, nz = across[i].z, dx = nz, dz = -nx, w = half * REACH, p = points[i], base = positions.length / 3;
        positions.push(p.x - nx * w, levels[i], p.z - nz * w, p.x, levels[i], p.z, p.x + nx * w, levels[i], p.z + nz * w);
        const at=stream===map.stream?map.thaw.arrival(p.x,p.z):-1;
        arrival.push(at,at,at);
        // Feather the source into the rocks rather than expose the end of the ribbon.
        const fade=stream===map.stream?Math.min(1,i/2.75):1;
        endFade.push(fade,fade,fade);
        shore.push(REACH, 0, REACH);
        for (let k = 0; k < 3; k++) flow.push(dx * pace, dz * pace, 1);
        // Wound to face up, like the ponds' fans (the water is single-sided).
        if (i > 0) indices.push(base - 3, base - 2, base, base - 2, base + 1, base, base - 2, base - 1, base + 1, base - 1, base + 2, base + 1);
      }
    }
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    this.geometry.setAttribute('endFade',new THREE.Float32BufferAttribute(endFade,1));
    this.geometry.setAttribute('arrival',new THREE.Float32BufferAttribute(arrival,1));
    this.geometry.setAttribute('shore', new THREE.Float32BufferAttribute(shore, 1));
    this.geometry.setAttribute('flow', new THREE.Float32BufferAttribute(flow, 3));
    this.geometry.setIndex(indices);
    this.geometry.computeBoundingSphere();

    this.material = new MeshBasicNodeMaterial({ name: 'Pond water' });
    this.material.transparent = true; this.material.depthWrite = false;
    this.material.toneMapped = false; this.material.fog = false;
    const position = TSL.positionWorld, p = position.xz, t = night.time;
    const distance = TSL.attribute<'float'>('shore', 'float');
    // Ripples from noise, carried downstream along the current (`FLOW`; the ponds barely drift, all one way, which never
    // tears): fine and irregular, two sizes over each other, so the surface breaks the light into streaks and sparks.
    const stream = TSL.attribute<'vec3'>('flow', 'vec3'), still = TSL.vec2(t.mul(0.04), t.mul(0.025)).mul(stream.z.oneMinus());
    const cycle = t.div(FLOW.period), phaseA = TSL.fract(cycle), phaseB = TSL.fract(cycle.add(0.5));
    const current = stream.xy.mul(stream.z).mul(FLOW.speed * FLOW.period);
    // Layer B is fully in while A starts over and out at A's middle; the mix is scaled back to one layer's contrast.
    const weightB = phaseA.mul(2).sub(1).abs(), weightA = weightB.oneMinus(), contrast = weightA.mul(weightA).add(weightB.mul(weightB)).sqrt();
    const drifts = (rate: number): [Node<'vec2'>, Node<'vec2'>] => [current.mul(phaseA.mul(rate)).add(still), current.mul(phaseB.mul(rate)).add(still).add(TSL.vec2(3.7, 1.9))];
    const flowing = (sample: (drift: Node<'vec2'>) => Node<'vec3'>, rate: number): Node<'vec3'> => {
      const [a, b] = drifts(rate);
      return TSL.mix(sample(a), sample(b), weightB).div(contrast);
    };
    const flowingFloat = (sample: (drift: Node<'vec2'>) => Node<'float'>, rate: number): Node<'float'> => {
      const [a, b] = drifts(rate);
      return TSL.mix(sample(a), sample(b), weightB).div(contrast);
    };
    const broad = flowing(drift => TSL.mx_noise_vec3(TSL.vec3(p.sub(drift).mul(2.1), t.mul(0.18))), 1);
    const fine = flowing(drift => TSL.mx_noise_vec3(TSL.vec3(p.sub(drift).mul(5.6), t.mul(0.35).add(7))), 1.6);
    const fromWader = p.sub(this.wader.xy).length();
    const rings = TSL.sin(fromWader.mul(9).sub(t.mul(5))).mul(TSL.exp(fromWader.mul(-1.4))).mul(this.wader.z);
    const away = p.sub(this.wader.xy).div(fromWader.max(0.05));
    const tilt = broad.xy.mul(0.1).add(fine.xy.mul(TSL.mix(0.05, 0.08, stream.z))).add(away.mul(rings.mul(0.12)));
    const normal = TSL.normalize(TSL.vec3(tilt.x, 1, tilt.y));
    const crest = TSL.smoothstep(0.1, 0.7, fine.z.mul(0.6).add(broad.z.mul(0.4)).add(rings.mul(0.6)));
    const view = TSL.normalize(TSL.cameraPosition.sub(position));
    // A dark mirror: the night sky in it, strongest at a glance (Fresnel); the moon's glitter path; the flames on
    // the bank as long broken streaks; only a little of the light that falls on it.
    const glance = TSL.float(1).sub(TSL.dot(view, normal).clamp(0, 1));
    const fresnel = TSL.float(0.03).add(glance.pow(5).mul(0.97));
    const sky = night.fogColor.mul(1.8).add(night.moonColor.mul(0.25));
    const moon = TSL.vec3(MOON.x, MOON.y, MOON.z).normalize();
    const mirrored = TSL.reflect(view.negate(), normal);
    // One reflected ray per water fragment. Intersect the active lights as
    // finite spherical emitters, with a terrain visibility test on hits only.
    const trace = !handheld() && !new URLSearchParams(location.search).has('spatial');
    const reflectedLight = trace ? TSL.Fn(()=>{
      const closest=TSL.float(9).toVar(), energy=TSL.float(0).toVar();
      const ray=mirrored.toVar();
      TSL.Loop(LIGHT.near.count,({i})=>{
        const lamp=night.near.element(i) as unknown as Node<'vec4'>;
        const d=lamp.xyz.sub(position), t=d.dot(ray);
        const radius=(night.nearBody.element(i) as unknown as Node<'vec4'>).x.clamp(.075,.21);
        const disc=radius.mul(radius).sub(d.sub(ray.mul(t)).lengthSq());
        TSL.If(disc.greaterThan(0).and(lamp.w.greaterThan(0)),()=>{
          const hit=t.sub(disc.sqrt());
          TSL.If(hit.greaterThan(.02).and(hit.lessThan(closest)),()=>{
            closest.assign(hit);
            energy.assign(lamp.w.mul(TSL.smoothstep(0,.45,disc.div(radius.mul(radius)))));
          });
        });
      });
      TSL.If(energy.greaterThan(0),()=>{
        for(const f of [.18,.4,.65,.86]){
          const p=position.add(ray.mul(closest.mul(f)));
          energy.mulAssign(TSL.smoothstep(-.025,.04,p.y.sub(night.groundAt(p))));
        }
      });
      return energy.mul(TSL.smoothstep(6,9,closest).oneMinus()).mul(night.nearScale).mul(night.candleScale);
    })() : TSL.float(0);
    const moonPath = TSL.pow(TSL.dot(mirrored, moon).max(0), 500).mul(3).mul(crest.mul(1.2).add(0.2));
    const candles = night.candles(position, TSL.vec3(0, 1, 0), TSL.float(0));
    const streaks = night.specular(position, normal, TSL.float(0), 26).mul(1.5);
    const lit = night.candleColor.mul(candles.mul(crest.mul(0.06).add(0.03)).add(streaks));
    const depth = position.y.sub(night.groundAt(position));
    const deep = TSL.smoothstep(.025,.48,depth);
    const ringSheen = rings.max(0).mul(candles.mul(0.4).add(0.04));
    // Running water (the brook, the river) shows its flow from above too: silver ripple streaks and a faint line of
    // foam along each bank, moving with the current, so a stream reads as water at night and not as a dark ditch.
    const running = stream.z;
    const ripples = TSL.smoothstep(0.35, 0.85, fine.z.mul(0.7).add(broad.z.mul(0.3))).mul(running).mul(0.055);
    const lap = flowingFloat(drift => TSL.mx_noise_float(TSL.vec3(p.sub(drift).mul(3.2), t.mul(0.5))), 1.3);
    // Depth drives shoals. Keep the strip coordinate only as a soft geometry fade.
    const edge=distance.add(lap.mul(.088));
    const shallows=TSL.smoothstep(.01,.24,depth.add(lap.mul(.048))).oneMinus();
    const foam=TSL.smoothstep(.045,.37,lap).mul(shallows).mul(running).mul(.36);
    const water = TSL.mix(TSL.vec3(0.004, 0.008, 0.013), TSL.vec3(0.012, 0.02, 0.026), deep.oneMinus())
      .add(TSL.mix(sky,environment(mirrored,TSL.float(.14)).mul(.47),.74).mul(fresnel))
      .add(lit).add(night.candleColor.mul(reflectedLight).mul(fresnel).mul(12))
      .add(TSL.vec3(0.75, 0.82, 1.0).mul(moonPath.add(ringSheen)))
      .add(night.moonColor.mul(1.6).add(TSL.vec3(0.05, 0.06, 0.08)).mul(ripples.add(foam)));
    const at=TSL.attribute<'float'>('arrival','float');
    const fill=TSL.smoothstep(-.035,.035,this.front.sub(at));
    const clear=TSL.mix(TSL.vec3(.055,.26,.23),TSL.vec3(.009,.117,.175),deep);
    const brook=TSL.mix(TSL.vec3(.031,.064,.062),clear,this.clean);
    const tint=TSL.mix(TSL.vec3(.008,.029,.049),brook,TSL.step(0,at));
    const frost=shallows.mul(TSL.smoothstep(.54,.93,edge)).mul(lap.mul(.43).add(.31).max(0));
    this.material.colorNode=night.finish(water.add(tint).add(night.moonColor.rgb.mul(frost)),position);
    const shallow=TSL.smoothstep(0,.125,depth);
    this.material.opacityNode=TSL.smoothstep(.72,1.015,edge).oneMinus().mul(shallow)
      .mul(TSL.mix(.49,.97,deep)).mul(fill).mul(TSL.attribute<'float'>('endFade','float'));

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = 'Ponds';
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    parent.add(this.mesh);
  }

  /** Per frame: rings grow around the Keeper's legs while they wade, and settle after. */
  update(dt: number, x: number, z: number, wading: boolean): void {
    this.front.value=this.map.thaw.front;
    this.clean.value=this.map.thaw.clean;
    const wader = this.wader.value;
    if (wading) { wader.x = x; wader.y = z; }
    wader.z += ((wading ? 1 : 0) - wader.z) * Math.min(1, dt * (wading ? 4 : 1.2));
  }

  dispose(): void { this.mesh.removeFromParent(); this.geometry.dispose(); this.material.dispose(); }
}
