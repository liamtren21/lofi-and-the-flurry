import { frostCircle } from './carol-art.js';
import * as THREE from 'three';
import * as TSL from 'three/tsl';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import type { ForestMap } from '../world/forest-map.js';
import type { NightRender } from '../render/night-material.js';

/** How tall the call's fence of light stands. */
const FENCE = 0.21;

function ringMaterial(name: string, color: THREE.Color, strength: { value: number }): MeshBasicNodeMaterial {
  const material = new MeshBasicNodeMaterial({ name, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  material.toneMapped = false; material.fog = false;
  material.colorNode = TSL.vec3(color.r, color.g, color.b).mul(TSL.uniform(1).onRenderUpdate(() => strength.value));
  return material;
}

/**
 * Ground markers: where the next throw lands (a small turning rune) and the music box's call: a low fence of golden
 * light that grows while the box plays. It stands on the ground all round (each point finds the ground under it), so
 * from the low play camera it reads as a glowing loop with height rather than a flat ring seen edge-on as a line.
 */
export class Markers {
  private readonly reticle: THREE.Mesh;
  private readonly call: THREE.Mesh;
  private readonly print=frostCircle();
  private readonly snow:THREE.Mesh;
  private readonly drift=TSL.uniform(0);
  private readonly reticleStrength = { value: 1 };
  private readonly callStrength = { value: 1 };
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: MeshBasicNodeMaterial[] = [];

  /** The call's centre (x, z) and radius. */
  private readonly callShape = new THREE.Vector3(0, 0, -1);
  private readonly sheets:{pos:THREE.BufferAttribute,unit:Float32Array}[]=[];

  constructor(private readonly map: ForestMap, night: NightRender, parent: THREE.Object3D) {
    const reticleGeometry=snowflake();
    const reticleMaterial=ringMaterial('Throw snowflake',new THREE.Color(.82,1,1.4),this.reticleStrength);
    this.reticle=new THREE.Mesh(reticleGeometry,reticleMaterial);
    const edge = snowflake(.019);
    const ink = new MeshBasicNodeMaterial({color:0x214b73,transparent:true,depthWrite:false,side:THREE.DoubleSide});
    ink.opacityNode=TSL.uniform(1).onRenderUpdate(()=>Math.min(.85,this.reticleStrength.value*1.2));
    const outline=new THREE.Mesh(edge,ink);
    outline.renderOrder=3;
    this.reticle.add(outline);
    this.geometries.push(edge);
    this.materials.push(ink);
    const callGeometry = new THREE.CylinderGeometry(1, 1, 1, 72, 1, true).translate(0, 0.5, 0);
    const callMaterial = ringMaterial('Call ring', new THREE.Color(1.0, 0.68, 0.22), this.callStrength);
    // Keep separate unit coordinates for the pattern while draping the mesh on snow and bridge decks.
    const up=TSL.uv().y,around=TSL.uv().x.mul(Math.PI*2);
    const shimmer = TSL.sin(around.mul(18).sub(night.time.mul(5))).mul(0.2).add(0.8);
    const glow = TSL.float(1).sub(up).pow(2.2).mul(0.55).add(TSL.float(1).sub(TSL.smoothstep(0, 0.12, up)).mul(0.9));
    callMaterial.colorNode = TSL.vec3(1.0, 0.68, 0.22).mul(glow.mul(shimmer)).mul(TSL.uniform(1).onRenderUpdate(() => this.callStrength.value));
    this.call = new THREE.Mesh(callGeometry, callMaterial);
    const field=new THREE.PlaneGeometry(2,2,80,80).rotateX(-Math.PI/2);
    const frost=new MeshBasicNodeMaterial({transparent:true,depthWrite:false,side:THREE.DoubleSide});
    const unit=TSL.uv().mul(2).sub(1);
    const c=TSL.cos(this.drift),s=TSL.sin(this.drift);
    const coords=TSL.vec2(unit.x.mul(c).sub(unit.y.mul(s)),unit.y.mul(c).add(unit.x.mul(s)));
    const pattern=TSL.texture(this.print,coords.mul(.5).add(.5));
    const distance=unit.length();
    const ripple=TSL.sin(distance.mul(21).sub(night.time.mul(4))).mul(.5).add(.5).pow(8);
    const glints=TSL.sin(TSL.atan(unit.y,unit.x).mul(24).sub(night.time.mul(3))).mul(.5).add(.5).pow(16)
      .mul(TSL.smoothstep(.82,.98,distance));
    frost.colorNode=pattern.rgb.mul(glints.mul(1.1).add(1.06));
    frost.opacityNode=pattern.a.mul(.94).add(ripple.mul(.066)).mul(TSL.smoothstep(.994,1,distance).oneMinus());
    frost.toneMapped=false;frost.fog=false;
    this.snow=new THREE.Mesh(field,frost);
    this.snow.name='Nordic call • snow';this.snow.frustumCulled=false;this.snow.renderOrder=3;
    this.snow.visible=false;parent.add(this.snow);
    this.geometries.push(reticleGeometry, callGeometry,field);
    for(const geo of [field,callGeometry]){
      const pos=geo.getAttribute('position') as THREE.BufferAttribute;
      pos.setUsage(THREE.DynamicDrawUsage);
      this.sheets.push({pos,unit:new Float32Array(pos.array)});
    }
    this.materials.push(frost);
    this.materials.push(reticleMaterial, callMaterial);
    for (const mesh of [this.reticle, this.call]) { mesh.frustumCulled = false; mesh.renderOrder = 4; mesh.visible = false; parent.add(mesh); }
  }

  /**
   * `ready` dims the marker when nobody is close enough to throw. `flash` (0..1 as it runs) shows a tap's throw landing
   * instead: the marker springs open and fades (touch has no marker to aim with).
   */
  aim(visible: boolean, x: number, z: number, ready: boolean, time: number, flash = -1): void {
    this.reticle.visible = visible;
    if (!visible) return;
    this.reticle.position.set(x, this.map.ground(x, z) + 0.105, z);
    this.reticle.rotation.y = time * .42;
    if (flash >= 0) {
      this.reticle.scale.setScalar(0.7 + 0.9 * Math.sqrt(flash));
      this.reticleStrength.value = 0.9 * (1 - flash) * (1 - flash);
      return;
    }
    const pulse = 1 + Math.sin(time * 6) * 0.06;
    this.reticle.scale.setScalar(pulse);
    this.reticleStrength.value = ready ? 0.75 : 0.25;
  }

  ring(visible: boolean, x: number, z: number, radius: number, time: number): void {
    this.snow.visible = this.call.visible = visible && radius > 0;
    if (!this.call.visible) return;
    if(this.callShape.x!==x||this.callShape.y!==z||this.callShape.z!==radius){
      this.callShape.set(x,z,radius);
      for(const {pos,unit} of this.sheets){
        for(let i=0;i<pos.count;i++){
          const px=x+unit[3*i]*radius,pz=z+unit[3*i+2]*radius;
          pos.setXYZ(i,px,this.map.ground(px,pz)+.077+unit[3*i+1]*FENCE,pz);
        }
        pos.needsUpdate=true;
      }
    }
    this.drift.value=time*.088;
    this.callStrength.value=.45+Math.sin(time*4.5)*.065;
  }

  dispose(): void {
    this.reticle.removeFromParent(); this.call.removeFromParent();this.snow.removeFromParent();this.print.dispose();
    for (const geometry of this.geometries) geometry.dispose();
    for (const material of this.materials) material.dispose();
  }
}

// One ground mesh with a hexagonal centre and six forked arms.
function snowflake(padding=0){
  const v:number[]=[];
  for(let i=0;i<6;i++){
    const a=i*Math.PI/3,c=Math.cos(a),s=Math.sin(a);
    function bar(x:number,z:number,X:number,Z:number,w:number){
      w+=padding;
      const l=Math.hypot(X-x,Z-z),u=(Z-z)*w/l,t=(x-X)*w/l;
      for(const [r,h] of [[x-u,z-t],[x+u,z+t],[X+u,Z+t],[X+u,Z+t],[X-u,Z-t],[x-u,z-t]])
        v.push(c*r-s*h,0,s*r+c*h);
    }
    bar(.06,0,.49,0,.025);
    bar(.115,0,.0575,.0996,.018);
    for(const sign of [-1,1]){
      bar(.225,0,.35,sign*.14,.021);
      bar(.35,0,.43,sign*.08,.016);
    }
  }
  return new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute(v,3));
}
