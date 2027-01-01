import { winter, winterTone } from '../world/winter-palette.js';
import * as THREE from 'three';
import * as TSL from 'three/tsl';
import type { MeshBasicNodeMaterial, Node } from 'three/webgpu';
import type { NightRender } from '../render/night-material.js';
import type { ForestMap, Point } from '../world/forest-map.js';
import { Random, hash2 } from '../util/random.js';

export const EMBER = TSL.vec3(.95,.54,.14);

/**
 * A value each mesh of a shared thorn material carries itself (`mesh.userData[key]`, a number set before it is first
 * drawn), read per render object: every wall, knot or ring shares one material of its kind.
 */
export const perMesh = (key: string): Node<'float'> => TSL.reference(`userData.${key}`, 'float', null) as unknown as Node<'float'>;

/** Gentle night-breeze shiver on the upper whips and thorn tips, anchored at the ground (`base`). */
function windSway(night: NightRender, position: Node<'vec3'>): Node<'vec3'> {
  const base = TSL.attribute<'float'>('base', 'float');
  const reach = TSL.positionLocal.y.sub(base).clamp(0, 2.8).mul(0.35);
  const phase = night.time.mul(1.85).add(TSL.positionLocal.x.mul(0.75)).add(TSL.positionLocal.z.mul(0.55));
  const sway = TSL.sin(phase).mul(0.022).add(TSL.cos(phase.mul(1.7)).mul(0.009)).mul(reach.mul(reach));
  return TSL.vec3(
    position.x.add(night.windDirection.x.mul(sway).add(sway.mul(0.35))),
    position.y,
    position.z.add(night.windDirection.y.mul(sway).sub(sway.mul(0.25))),
  );
}

// One continuous solid crown per tier, with vertex colours for the snowline.
export function briarMaterial(night:NightRender, position:Node<'vec3'>, glow:Node<'vec3'>, name:string, frost:Node<'float'>,
  clear:readonly [number,number]=[.35,.95]):MeshBasicNodeMaterial {
  const base=TSL.vertexColor().rgb;
  const snow=TSL.smoothstep(.23,.58,base.b);
  const relief=night.relief(TSL.positionLocal,TSL.normalLocal,.17);
  const albedo=TSL.mix(base,winterTone(winter.powder),frost.mul(.44)).mul(relief.mul(.15).add(.925));
  return night.createMaterial({name,near:true,albedo,moon:1,wrap:.19,rim:.07,fuzz:.05,
    opacity:TSL.step(night.dither(),TSL.smoothstep(clear[0],clear[1],TSL.positionView.z.negate())),
    emissive:albedo.mul(.12).add(glow.mul(snow.mul(.12).add(.12))),position:windSway(night,position)});
}

export function caneMaterial(night: NightRender, position: Node<'vec3'>, glow: Node<'vec3'>, char: Node<'float'> | null = null,
  clear: readonly [number, number] | null = null, name = 'Thorn canes', far = false): MeshBasicNodeMaterial {
  const base = TSL.vertexColor().rgb;
  const bark = night.relief(TSL.positionLocal, TSL.normalLocal, 0.36);
  const albedo = base.mul(bark.mul(.14).add(.93));
  const tips = TSL.smoothstep(0.18, 0.48, base.r).mul(1.85).add(0.25);
  const opacity = clear ? TSL.step(night.dither(), TSL.smoothstep(clear[0], clear[1], TSL.positionView.z.negate())) : undefined;
  return night.createMaterial({
    name, near: true,
    albedo: char ? TSL.mix(albedo,winterTone(winter.powder),char.mul(.7)) : albedo,
    opacity,
    moon: 1.35, gloss: 0.26, sharpness: 22, rim: 0.22, fuzz: 0.1,
    bump: bark, bumpDepth: 0.005,
    emissive: glow.mul(tips).add(TSL.vec3(1.4,.63,.13).mul(TSL.smoothstep(.48,.77,base.g)).mul(TSL.smoothstep(.62,.9,base.r))), position: windSway(night, position),
    fade: far ? CANE_FAR : undefined,
  });
}

export const CANE_FAR = { from: 17, to: 23 } as const;

/**
 * The ground under each vertex and, along a line (`points`; a wall, an arena's ring), its distance along it, for growing
 * and withering in the shader. (No line, no distance: nothing reads it on a knot or a ring.)
 */
export function tagGround(geometry: THREE.BufferGeometry, map: ForestMap, points: readonly Point[] | null): void {
  const position = geometry.getAttribute('position'), along = points ? new Float32Array(position.count) : null, base = new Float32Array(position.count);
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), z = position.getZ(i);
    if (along && points) along[i] = alongLine(points, x, z);
    base[i] = map.ground(x, z);
  }
  if (along) geometry.setAttribute('along', new THREE.BufferAttribute(along, 1));
  geometry.setAttribute('base', new THREE.BufferAttribute(base, 1));
}

/** How far along a polyline the point (x, z) projects. */
export function alongLine(points: readonly Point[], x: number, z: number): number {
  let best = Infinity, along = 0, run = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], ux = b.x - a.x, uz = b.z - a.z, length = Math.hypot(ux, uz);
    const t = Math.max(0, Math.min(1, ((x - a.x) * ux + (z - a.z) * uz) / (length * length)));
    const d = Math.hypot(x - a.x - ux * t, z - a.z - uz * t);
    if (d < best) { best = d; along = run + length * t; }
    run += length;
  }
  return along;
}

interface CaneChunk { positions: number[]; normals: number[]; colors: number[]; indices: number[] }

/**
 * Thorny canes, built lean (Oct 14 2026 review: through `PropModelKit` they came un-indexed, with two prop attributes
 * nothing reads and an occlusion bake that changed no colour, 30 MB for the walls' canes): indexed, with positions,
 * normals and colours only. Canes go into the current `chunk` (a stretch along a wall), each its own geometry, so the
 * far ones can be left out.
 */
export class CaneBuilder {
  /** Which chunk the next canes go into. */
  chunk = 0;
  private readonly chunks = new Map<number, CaneChunk>();
  private readonly tint = new THREE.Color();

  /** A part: its vertices (with normals) and triangles, coloured `color` with a little grain per vertex. */
  add(positions: readonly number[], normals: readonly number[], indices: readonly number[], color: string): void {
    let chunk = this.chunks.get(this.chunk);
    if (!chunk) { chunk = { positions: [], normals: [], colors: [], indices: [] }; this.chunks.set(this.chunk, chunk); }
    const first = chunk.positions.length / 3, tint = this.tint.set(color);
    for (let i = 0; i < positions.length; i += 3) {
      const grain = hash2(Math.round(positions[i] * 4), Math.round(positions[i + 2] * 4) + Math.round(positions[i + 1] * 7) * 31, 871), shade = 0.84 + grain * 0.26;
      chunk.positions.push(positions[i], positions[i + 1], positions[i + 2]);
      chunk.normals.push(normals[i], normals[i + 1], normals[i + 2]);
      chunk.colors.push(tint.r * shade, tint.g * shade, tint.b * shade);
    }
    for (const index of indices) chunk.indices.push(first + index);
  }

  /** Every chunk's geometry, in order along the line. */
  take(): THREE.BufferGeometry[] {
    const keys = [...this.chunks.keys()].sort((a, b) => a - b), geometries = keys.map(key => {
      const chunk = this.chunks.get(key)!, geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(chunk.positions, 3));
      geometry.setAttribute('normal', new THREE.Float32BufferAttribute(chunk.normals, 3));
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(chunk.colors, 3));
      geometry.setIndex(chunk.indices);
      geometry.computeBoundingSphere();
      return geometry;
    });
    this.chunks.clear();
    return geometries;
  }
}


// Each row follows the same branch lobes. The outer lip curls under the snow,
// so both the green underside and the white overhang have real thickness.
const profile = [
  [.01,.03,0,0x242812],[.67,-.03,.6,winter.firShade],[.94,-.08,1,0x455025],
  [1,.035,1,winter.firLight],[.90,.16,.91,winter.fir],[.94,.19,.85,winter.shaded],
  [.95,.27,.84,0xdbccc1],[.85,.39,.68,winter.powder],[.55,.61,.27,0xf7eade],
  [.27,.86,.08,winter.powder],[.09,.99,0,0xf5e7da],[0,1,0,winter.powder]
] as const;

export class FirBuilder {
  private readonly pos:number[]=[];
  private readonly colors:number[]=[];
  private readonly indices:number[]=[];

  fir(map:ForestMap,kit:CaneBuilder,rng:Random,x:number,z:number,height:number,radius:number):void {
    const ground=map.ground(x,z);
    const tiers=height>1.85?4:3;
    const tilt=rng.range(-.075,.075);
    for(let t=0;t<tiers;t++){
      const f=t/(tiers-1),lobes=8-t,n=lobes*5;
      const start=this.pos.length/3, spin=rng.next()*Math.PI*2;
      const width=radius*(1-.54*f), bottom=ground+height*(.055+.565*f);
      const high=height*(.38+(tiers===3?.045:0)*(1-f));
      const cx=x+tilt*f*height,cz=z+Math.sin(spin)*.045;
      const color=new THREE.Color();
      const offsets=Array.from({length:lobes},()=>rng.range(-.09,.09));
      for(let j=0;j<profile.length;j++){
        const [r,y,amount,tint]=profile[j];
        color.setHex(tint);
        for(let i=0;i<n;i++){
          const a=2*Math.PI*i/n, angle=a+spin, lobe=Math.pow(.5+.5*Math.cos(a*lobes),.7);
          const sway=Math.sin(a*3+spin)*.048+Math.sin(a*2)*.068;
          const tip=lobe*(1+offsets[Math.round(i/5)%lobes]);
          const d=width*r*(1+amount*(sway+.29*tip-.14+.035*Math.sin(3*a*lobes)));
          const dy=high*(y+amount*(sway-.165*tip+.048*Math.sin(5*a+spin)));
          this.pos.push(cx+Math.sin(angle)*d,bottom+dy,cz+Math.cos(angle)*d);
          const shade=1+amount*(.15*tip-.104+.052*Math.cos(7*a));
          this.colors.push(color.r*shade,color.g*shade,color.b*shade);
          if(j){
            const p=start+(j-1)*n+i,q=start+(j-1)*n+(i+1)%n;
            this.indices.push(p,q,p+n,q,q+n,p+n);
          }
          if(j===3 && i%5===0 && rng.next()<.39){
            const red=rng.next()<.52, size=(red?.074:.048)*Math.min(1,height*.55);
            ornament(kit,cx+Math.sin(angle)*(d+.012),bottom+dy+.022,cz+Math.cos(angle)*(d+.012),size,red?'#d32b37':'#ffe09a');
          }
        }
      }
      for(let i=1;i<n-1;i++) this.indices.push(start,start+i+1,start+i);
    }
  }

  take():THREE.BufferGeometry {
    const geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(this.pos,3));
    geo.setAttribute('color',new THREE.Float32BufferAttribute(this.colors,3));
    geo.setIndex(this.indices);
    geo.computeVertexNormals(); geo.computeBoundingSphere();
    return geo;
  }
}

function ornament(kit:CaneBuilder,x:number,y:number,z:number,r:number,color:string):void {
  const pos:number[]=[],norm:number[]=[],idx:number[]=[];
  for(let j=0;j<=5;j++){
    const lat=Math.PI*(j/5-.5);
    for(let i=0;i<8;i++){
      const a=i*Math.PI/4,dx=Math.sin(a)*Math.cos(lat),dy=Math.sin(lat),dz=Math.cos(a)*Math.cos(lat);
      pos.push(x+dx*r,y+dy*r,z+dz*r); norm.push(dx,dy,dz);
      if(j){
        const p=(j-1)*8+i,q=(j-1)*8+(i+1)%8;
        idx.push(p,q,p+8,q,q+8,p+8);
      }
    }
  }
  kit.add(pos,norm,idx,color);
}
