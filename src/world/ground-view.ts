import {contactFrost} from './contact-frost.js';
import {snowCollar} from './snow-collar.js';
import { VillageLight } from './village-light.js';
import { winter, winterTone } from './winter-palette.js';
import * as THREE from 'three';
import * as TSL from 'three/tsl';
import type { ForestMap } from './forest-map.js';
import type { NightRender } from '../render/night-material.js';
import { dataTexture } from '../render/data-texture.js';
import type { TrailMap } from '../render/trail-map.js';
import { hash2 } from '../util/random.js';
import { pavingTexture } from './paving.js';
import { grassAt, type GrassMap } from './grass-field.js';
import { releaseOnceDrawn } from '../render/memory-budget.js';

// Periodic, low-contrast wind drifts. Bake once, so detail filters smoothly at grazing angles.
function powderTexture(): THREE.DataTexture {
  const size = 256, pixels = new Uint8Array(size * size * 4);
  const ease = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  function noise(u: number, v: number, nx: number, ny: number, seed: number) {
    const x = u * nx, z = v * ny, i = Math.floor(x), j = Math.floor(z);
    const a = ease(x - i), b = ease(z - j);
    const h = (c: number, r: number) => hash2((c+nx) % nx, (r+ny) % ny, seed);
    const top = h(i,j) * (1-a) + h(i+1,j) * a;
    return top * (1-b) + (h(i,j+1) * (1-a) + h(i+1,j+1) * a) * b;
  }
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const u = i / size, v = j / size, k = (j * size + i) * 4;
    const w=v+.052*(noise(u,v,4,4,829)-.5)+.012*(noise(u,v,11,9,830)-.5);
    pixels[k] = 255 * (noise(u,w,4,9,831)*.68 + noise(u,w,11,19,832)*.32);
    pixels[k+1] = 255 * (noise(u,w,9,39,833)*.7 + noise(u,w,22,71,835)*.3);
    pixels[k+2] = 255 * (noise(u,v,72,72,834)*.7 + noise(u,v,158,158,836)*.3);
    // Reuse powder alpha for a seamless clay fracture map. Distances to
    // the two closest jittered sites meet at the fissures.
    const gx=u*10,gz=v*10,ix=Math.floor(gx),iz=Math.floor(gz);
    let near=10,next=10;
    for(let dz=-1;dz<=1;dz++)for(let dx=-1;dx<=1;dx++){
      const a=ix+dx,b=iz+dz,c=(a+10)%10,r=(b+10)%10;
      const px=gx-a-.08-.84*hash2(c,r,731),pz=gz-b-.08-.84*hash2(c,r,732);
      const dist=px*px+pz*pz;
      if(dist<near){next=near;near=dist}else if(dist<next)next=dist;
    }
    pixels[k+3]=255*Math.min(1,(Math.sqrt(next)-Math.sqrt(near))*14);
  }
  return dataTexture(pixels, size, size, THREE.RGBAFormat, THREE.UnsignedByteType,
    {name: 'Windblown powder', repeat: true, anisotropy: 4, onceUploaded: true});
}

export class GroundView {
  readonly village:VillageLight;
  private readonly contact: THREE.DataTexture;
  private contactVersion=-1;
  private readonly furrows: THREE.DataTexture;
  private readonly chapter=TSL.uniform(0);
  private readonly surge=TSL.uniform(0);
  syncBeds(map:ForestMap){
    if(this.contactVersion!==map.beds.contactVersion){
      this.contact.needsUpdate=true;
      this.contactVersion=map.beds.contactVersion;
    }
    this.chapter.value=map.thaw.stage;
    this.surge.value=map.thaw.elapsed;
  }
  readonly mesh: THREE.Mesh;
  private readonly geometry: THREE.BufferGeometry;
  private readonly paving = pavingTexture();
  private readonly detail: THREE.DataTexture;


  /** `grass`: where the grass grows (the soil under thick grass is dark and green, with few leaves on it). */
  constructor(map: ForestMap, night: NightRender, parent: THREE.Object3D, grass: GrassMap, tracks: TrailMap) {
    const columns = map.heightColumns, rows = map.heightRows;
    const channel=new Float32Array(columns*rows);
    const positions = new Float32Array(columns * rows * 3), colors = new Float32Array(columns * rows * 3);


    for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
      const i = row * columns + column, x = map.heightOrigin.x + column, z = map.heightOrigin.z + row;
      positions[i * 3] = x; positions[i * 3 + 1] = map.sample(column, row); positions[i * 3 + 2] = z;
      // Ambient shade at the roots softens the transition from grass to open snow.
      channel[i]=Math.min(2.5,map.bedDistance(x,z));
      const occlusion = 1 - Math.min(1,grassAt(grass, x, z)) * .40;
      colors.fill(occlusion, i * 3, i * 3 + 3);
    }
    const indices = new Uint32Array((columns - 1) * (rows - 1) * 6);
    let k = 0;
    for (let row = 0; row < rows - 1; row++) for (let column = 0; column < columns - 1; column++) {
      const a = row * columns + column, b = a + 1, c = a + columns, d = c + 1;
      // Alternate the split diagonal so the grid never reads as stripes.
      if ((row + column) & 1) { indices[k++] = a; indices[k++] = c; indices[k++] = b; indices[k++] = b; indices[k++] = c; indices[k++] = d; }
      else { indices[k++] = a; indices[k++] = c; indices[k++] = d; indices[k++] = a; indices[k++] = d; indices[k++] = b; }
    }
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.geometry.setAttribute('drift',new THREE.BufferAttribute(map.powderRelief,1));
    this.geometry.setAttribute('bed',new THREE.BufferAttribute(channel,1));
    this.geometry.setAttribute('warmth',new THREE.BufferAttribute(new Float32Array(columns*rows),1));

    this.geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    this.geometry.computeVertexNormals();
    this.geometry.computeBoundingSphere();
    this.detail = powderTexture();
    const place = TSL.positionWorld.xz, mask = night.shadeSample(TSL.positionWorld);
    const wind = TSL.vec2(place.x.mul(0.8).sub(place.y.mul(0.6)), place.x.mul(0.6).add(place.y.mul(0.8)));
    const drifts = TSL.texture(this.detail, wind.div(11.7));
    const detail = TSL.texture(this.detail, place.div(4.7).add(0.32));
    const broad = drifts.r.sub(0.5), ripple = drifts.g.sub(0.5), fine = detail.b.sub(0.5);
    const close = TSL.float(1).sub(TSL.smoothstep(4, 16, TSL.positionView.z.negate()));
    // One continuous path mask across intersections, doorsteps and bridge approaches.
    const lane = mask.b.add(broad.mul(.14)).add(ripple.mul(.07)).add(fine.mul(.04));
    const f=map.beds;
    this.furrows=dataTexture(f.pixels,f.width,f.rows,THREE.RGBAFormat,THREE.UnsignedByteType,{name:'Valley irrigation'});
    this.contact=dataTexture(f.contact,f.width,f.rows,THREE.RedFormat,THREE.UnsignedByteType,{name:'Stone contact'});
    const bankUV=place.sub(TSL.vec2(f.x-f.unit*.5,f.z-f.unit*.5))
      .div(TSL.vec2(f.width*f.unit,f.rows*f.unit));
    const patch=TSL.texture(this.furrows,bankUV);
    const occlusion=TSL.texture(this.contact,bankUV).r;
    const margin=patch.r.add(broad.mul(.23)).add(ripple.mul(.13)).add(fine.mul(.042));
    const cut=TSL.smoothstep(.36,.61,margin);
    const phase=patch.g.mul(255/48).round();
    const reach=this.chapter.sub(phase).add(this.surge).sub(patch.b.mul(.82));
    const flow=TSL.smoothstep(0,.16,reach).mul(cut);
    const waterLine=TSL.smoothstep(.49,.64,margin).mul(flow);
    const micro=TSL.texture(this.detail,wind.div(1.36).add(drifts.rg.mul(.21)));
    const ripplePhase=patch.b.mul(33).sub(night.time.mul(2.3)).add(ripple.mul(8)).add(broad.mul(5)).add(micro.g.mul(2.4));
    const glint=TSL.smoothstep(.87,1,TSL.sin(ripplePhase)).mul(micro.r).mul(waterLine);
    const uncovered=TSL.smoothstep(.12,.91,patch.a.add(broad.mul(.39)).add(fine.mul(.19)));
    const brookBed=TSL.smoothstep(.74,1.64,TSL.attribute<'float'>('bed','float')
      .add(broad.mul(.52)).add(ripple.mul(.33)).add(fine.mul(.19))).oneMinus();
    // Cover individual pavers progressively as the path disappears under the glacier.
    const toe=place.y.add(broad.mul(2.2)).add(ripple.mul(.78)).add(fine.mul(.47))
      .add(place.x.mul(2.7).sin().mul(.31)).add(place.x.abs().min(1.2).mul(.43));
    const apron=TSL.smoothstep(6,9,place.x.abs()).oneMinus();
    const buried=TSL.smoothstep(41.44,44.04,toe).mul(apron);
    const trail=TSL.smoothstep(.29,.55,lane.sub(buried.mul(.78))).mul(buried.mul(.67).oneMinus());
    const bed=brookBed.max(uncovered.mul(trail.oneMinus()));
    const road=trail.mul(brookBed.oneMinus());
    const snow = TSL.float(1).sub(road);
    const lip = TSL.smoothstep(.015,.27,lane).mul(snow).mul(buried.oneMinus());
    const pressure=tracks.at(place).length();
    const tread=TSL.smoothstep(.04,.88,pressure).mul(close).mul(snow);
    const rim=TSL.smoothstep(.01,.12,pressure).mul(TSL.smoothstep(.12,.38,pressure).oneMinus()).mul(close).mul(snow);
    const drift=TSL.attribute<'float'>('drift','float');
    const driftLight=TSL.smoothstep(-.035,.24,drift.add(broad.mul(.21)).add(ripple.mul(.057)));
    const powder=winterTone(winter.fresh).mul(TSL.mix(TSL.vec3(.88,.926,1.005),TSL.vec3(1.06,1.04,1.015),driftLight));
    const crystal=TSL.texture(this.detail,wind.div(1.91)).b;
    const sparkle=TSL.smoothstep(.78,.94,crystal.add(TSL.positionViewDirection.x.mul(.06)))
      .mul(close).mul(snow).mul(bed.oneMinus()).mul(tread.oneMinus());
    const light = broad.mul(.24).add(ripple.mul(.096)).add(fine.mul(close).mul(.018))
      .add(lip.mul(.075)).add(rim.mul(.096)).sub(tread.mul(.22)).add(1);
    const stones = TSL.texture(this.paving, place.div(4.8).add(drifts.rg.mul(.046)));
    const paving = stones.rgb.mul(detail.r.mul(.26).add(.87));
    const fissure=detail.a.oneMinus().mul(.38).mul(close.mul(.7).add(.3));
    const clay=TSL.mix(TSL.vec3(.215,.124,.074),TSL.vec3(.49,.319,.183),drifts.r)
      .mul(fissure.oneMinus()).mul(detail.g.mul(.31).add(.84));
    const wet=waterLine.mul(road.oneMinus());
    const clear=TSL.smoothstep(4.2,5,this.chapter.add(this.surge).sub(1));
    const running=TSL.mix(TSL.vec3(.013,.061,.074),TSL.vec3(.028,.224,.247),clear)
      .mul(detail.g.mul(.42).add(.75)).mul(TSL.smoothstep(.45,.95,margin).mul(.52).add(.48));
    const liquid=TSL.mix(running,TSL.vec3(.31,.137,.039),TSL.step(phase,1.5).mul(clear.oneMinus()));
    const shore=TSL.smoothstep(.18,.54,margin).mul(TSL.smoothstep(.54,.71,margin).oneMinus());
    const gravel=TSL.smoothstep(.31,.74,micro.r.add(fine.mul(.45)));
    const bank=TSL.mix(clay,TSL.vec3(.205,.155,.119),gravel.mul(.63))
      .mul(flow.mul(-.26).add(1)).mul(shore.mul(-.46).add(1)).mul(micro.g.mul(.57).add(.69));
    const toeShade=TSL.smoothstep(43.39,44.96,toe).mul(apron);
    const frost=powder.mul(TSL.mix(TSL.vec3(1),TSL.vec3(.49,.72,.89),toeShade));
    const albedo = TSL.mix(TSL.mix(TSL.mix(frost,paving,road),bank,bed),liquid,wet).mul(occlusion.mul(-.61).add(1)).mul(light).mul(TSL.vertexColor().rgb);
    // Bump only: the stone crowns and snow shoulders leave physics unchanged.
    const dryRelief = broad.mul(.055).add(ripple.mul(.009)).add(detail.r.sub(.5).mul(.012))
      .mul(snow).sub(cut.mul(.055)).add(glint.mul(.009)).add(lip.mul(.034)).sub(road.mul(.032)).add(rim.mul(.006)).sub(tread.mul(.027))
      .add(gravel.mul(bed).mul(.019)).sub(bed.mul(fissure).mul(.021)).add(stones.a.mul(.017).mul(road)).add(fine.mul(close).mul(.00045));
    const relief=TSL.mix(dryRelief,ripple.mul(.007).add(micro.g.mul(.003)).add(glint.mul(.002)),wet);
    this.village=new VillageLight(map);
    this.geometry.setAttribute('wave',new THREE.BufferAttribute(this.village.field(map),4));
    const wave=TSL.attribute<'vec4'>('wave','vec4');
    const arrival=TSL.uniformArray(this.village.elapsed,'float').element(TSL.int(wave.x)) as unknown as import('three/webgpu').Node<'float'>;
    const age=arrival.sub(wave.y);
    const crest=TSL.smoothstep(0,.22,age).mul(TSL.smoothstep(.22,.68,age).oneMinus());
    const spill=TSL.vertexStage(crest.mul(wave.z).mul(.84).add(TSL.smoothstep(.1,.96,age).mul(wave.w).mul(.59)));
    const material = night.createMaterial({ name: 'Winter snow', near: true, albedo, candle:.58,
      emissive: liquid.mul(wet).mul(.18).add(TSL.vec3(.035,.065,.078).mul(glint).mul(road.oneMinus())).add(TSL.vec3(.35,.44,.54).mul(sparkle)).add(paving.mul(road).mul(.105)).add(TSL.vec3(.42,.195,.09).mul(TSL.attribute<'float'>('warmth','float').add(spill)).mul(mask.r.mul(-.7).add(1))),
      roughness:detail.r.mul(.19).add(.71).sub(road.mul(.4)), gloss: road.mul(.072).add(.016).add(wet.mul(.12)), sheen: road.mul(.034).add(.018), sharpness: 24, bump: relief, bumpDepth: 1,
      candleOcclusion: night.keeperShadow.mask(TSL.positionWorld), shade: mask.rg.mul(0.69) });
    // Keep overlapping lights on the snow below the finish pass's clipping
    // point, so contact shadows and snow relief survive the close-up.
    const lit=material.colorNode as import('three/webgpu').Node<'vec3'>;
    const high=lit.sub(.34).max(0);
    material.colorNode=lit.min(.34).add(high.div(high.mul(2.5).add(1)));
    const collarMaterial=material.clone();
    this.collarMaterial=collarMaterial;
    collarMaterial.colorNode=contactFrost(night,material.colorNode as import('three/webgpu').Node<'vec3'>,TSL.smoothstep(.041,.123,drift));
    this.mesh = new THREE.Mesh(this.geometry, material);
    this.mesh.name = 'Forest floor';
    this.mesh.matrixAutoUpdate = false;
    this.mesh.frustumCulled = false;
    parent.add(this.mesh);
    releaseOnceDrawn(this.mesh);
  }


  private readonly collarMaterial:THREE.Material;
  private collar?:THREE.Mesh;
  bankFalls(map:ForestMap,root:THREE.Object3D){
    const cliff=root.getObjectByName('Awakening Falls');
    if(!cliff)return;
    cliff.updateMatrix();
    this.collar=new THREE.Mesh(snowCollar(map,cliff),this.collarMaterial);
    this.collar.name='Wind-packed snow';
    this.mesh.add(this.collar);
  }

  // Small permanent lanterns tint the ground. This never enters the gameplay light grid.
  stampLights(map:ForestMap, lamps: readonly THREE.Vector3[]): void {
    const a=this.geometry.getAttribute('warmth'), cols=map.heightColumns;
    for(const p of lamps){
      const x=p.x-map.heightOrigin.x, z=p.z-map.heightOrigin.z;
      const h=Math.max(.4,p.y-map.ground(p.x,p.z)), radius=1.4+h*.78;
      for(let j=Math.max(0,Math.floor(z-radius));j<=Math.min(map.heightRows-1,z+radius);j++){
        for(let i=Math.max(0,Math.floor(x-radius));i<=Math.min(cols-1,x+radius);i++){
          const falloff=Math.max(0,1-((i-x)**2+(j-z)**2)/(radius*radius));
          const k=j*cols+i;
          a.setX(k,Math.min(.85,a.getX(k)+falloff*falloff*(p.y-map.ground(p.x,p.z)>2.5?.14:.71)));
        }
      }
    }
    a.needsUpdate=true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.collar?.geometry.dispose();
    this.collarMaterial.dispose();
    this.geometry.dispose();
    this.contact.dispose();
    this.furrows.dispose();
    this.detail.dispose();
    this.paving.dispose();

  }
}
