import {movingGait,gaitFrame} from './valley-gait.mjs';
import {prepareFace} from './valley-face.js';
import {dollSurface} from './winter-light.js';
import * as T from 'three';
import * as ENGINE from '@gnsx/genesys.js';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { normalWorld, normalGeometry, normalView, reference, vec3, texture, vertexColor, positionGeometry, smoothstep, mix, float } from 'three/tsl';
import { cinema } from './device-tier.js';
import { modelSlot, modelPath, fitTextures, disposeLoadedScene } from './imported-model.js';

// Linear RGB multipliers for the olive yarn, in Wick.role order.
const hats = [[1.45,.052,.075],[.053,.98,.32],[.055,.57,1.85],[1.85,1.13,.055]] as const;
// Soft edits in the knit mesh's rest space. Each clone owns its own weights.
function knitSmile(mesh:T.Mesh){
  const geometry=mesh.geometry;
  if(!geometry.morphAttributes.position){
    const p=geometry.getAttribute('position');
    const blink=new T.BufferAttribute(new Float32Array(p.count*3),3);
    const smile=new T.BufferAttribute(new Float32Array(p.count*3),3);
    blink.name='Blink';smile.name='Smile';
    for(let i=0;i<p.count;i++){
      const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
      if(z<.05||y<.31||y>.41)continue;
      const eye=x>0?.035:-.039;
      const weight=Math.exp(-(((x-eye)/.014)**2+((y-.378)/.015)**2))*T.MathUtils.smoothstep(z,.068,.084);
      blink.setY(i,(.378-y)*weight*.78);
      const lip=Math.exp(-((x/.029)**2+((y-.35)/.014)**2))*T.MathUtils.smoothstep(z,.05,.065);
      smile.setXYZ(i,x*lip*.26,(Math.abs(x)-.006)*.45*lip,.002*lip);
    }
    geometry.morphTargetsRelative=true;
    geometry.morphAttributes.position=[blink,smile];
  }
  mesh.updateMorphTargets();
}
export async function costume(path: string, roleHats=false, prop=false, night?:import("./night-material.js").NightRender) {
  const asset = await modelSlot(()=>ENGINE.resourceManager.loadModel(ENGINE.AssetPath.fromString(cinema && !prop && path.includes("/models/thaw/") ? path : modelPath(path)), false));
  if (!asset || (!prop&&!asset.animations.length)) throw Error('Missing rig: '+path);
  fitTextures(asset.scene,!prop);
  const scene = asset.scene.clone();
  if(!prop&&path.includes('/thaw/'))prepareFace(scene,path.split('/').pop()!.slice(0,-4));
  const clips=(asset.animations??[]).map(source=>{
    // Leave room for the directed actions between speech cues.
    if(['Idle','Speak','Listen','Guard'].includes(source.name)&&['Britta-V10-Game','MorMus','Ingrid','Fox','Ekorre','Julbocken'].some(n=>path.endsWith('/'+n+'.glb'))){
      const clip=source.clone();
      for(const track of clip.tracks)if(track.name==='Head.quaternion'){
        const rest=new T.Quaternion().fromArray(track.values,0),pose=new T.Quaternion();
        for(let i=4;i<track.values.length;i+=4)pose.fromArray(track.values,i).slerp(rest,.87).toArray(track.values,i);
      }
      return clip;
    }
    if(!path.endsWith('/MorMus.glb')||source.name!=='Push')return source;
    // Bring both mittens onto the narrow handle without mutating cached animations.
    const clip=source.clone();
    for(const track of clip.tracks.filter(t=>/^Arm[LR]\.quaternion/.test(t.name))){
 const q=new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),(track.name[3]==='L'?-1:1)*.62);
 for(let j=0;j<track.values.length;j+=4)new T.Quaternion().fromArray(track.values,j).premultiply(q).toArray(track.values,j);
}
    return clip;
  });
  const materials = new Set<T.Material>();
  const variants = new Map<T.Material,MeshBasicNodeMaterial[]>();
  scene.traverse(obj => {
    const mesh = obj as T.Mesh;
    if (!mesh.isMesh) return;
    const src = mesh.material as T.MeshStandardMaterial;
    const mat = new MeshBasicNodeMaterial();
    mat.side = src.side;
    const albedo = src.map ? texture(src.map).rgb : src.vertexColors ? vertexColor().rgb : vec3(src.color.r,src.color.g,src.color.b);
    const surface=(base:typeof albedo)=>dollSurface(base,src,!!mesh.geometry.attributes.uv,night);
    mat.colorNode = surface(albedo);
    if(/\/(MorMus|Fox|Ingrid|Julbocken|Pushcart|Kyrkskatan|Nystan|Sleigh|Ekorre|Vante|Skata|Halmkalv|Igelkott)\.glb$/.test(path)){
      mesh.userData.focused=0;
      const hover=reference('userData.focused','float',null);
      const rim=normalView.z.abs().oneMinus().max(0).pow(2);
      mat.colorNode=mat.colorNode.add(vec3(1,.57,.14).mul(hover.mul(rim.mul(.87).add(.19))));
    }
    mesh.material = mat;
    materials.add(mat);
    if(roleHats && src.map){
      // Colour only the Mini Yeti crown and wrist fur in the rest pose.
      const p=positionGeometry;
      const crown=smoothstep(.428,.461,p.y);
      const cuff=smoothstep(.127,.146,p.x.abs()).mul(smoothstep(.15,.164,p.x.abs()).oneMinus());
      const mask=crown.max(cuff);
      const ember=reference('userData.ember','float',null);
      const belly=smoothstep(.094,.159,p.y).mul(smoothstep(.192,.248,p.y).oneMinus())
        .mul(smoothstep(.084,.119,p.x.abs()).oneMinus());
      const lip=smoothstep(.12,.78,normalGeometry.y.negate());
      const edge=normalView.z.abs().oneMinus().max(0).pow(3);
      const warmth=vec3(1,.29,.018).mul(belly.mul(lip.mul(3.2).add(.16)))
        .add(vec3(1,.68,.14).mul(belly.mul(lip.pow(3)).mul(1.35)))
        .add(vec3(.57,.25,.065).mul(edge)).mul(ember);
      variants.set(mat,hats.map(([red,green,blue])=>{
        const m=new MeshBasicNodeMaterial();
        m.side=src.side;
        m.colorNode=surface(mix(albedo,vec3(red,green,blue).mul(albedo.r),mask)).add(warmth);
        materials.add(m);
        return m;
      }));
    }
  });
  return {
    make: (role?:number) => {
      const doll=new Doll(asset.scene, scene, clips);
      if(role!==undefined)doll.model.traverse(obj=>{
        if(!(obj as T.Mesh).isMesh)return;
        const mesh=obj as T.Mesh;
        const replacement=variants.get(mesh.material as T.Material)?.[role];
        if(replacement){mesh.material=replacement;doll.luminous.push(mesh);mesh.userData.ember=1;}
      });
      return doll;
    },
    dispose: () => materials.forEach(m => m.dispose()),
    disposeEvicted: () => disposeLoadedScene(asset.scene)
  };
}

export class Doll {
  readonly luminous:T.Mesh[]=[];
  readonly model: T.Group;
  private readonly mixer: T.AnimationMixer;
  private readonly actions = new Map<string,T.AnimationAction>();
  private readonly bones = new Set<T.Skeleton>();
  private active?: T.AnimationAction;
  private readonly travel?: T.Object3D;
  private readonly face?: T.Mesh;
  private readonly accents=new Map<string,{bone:T.Object3D,base:T.Quaternion,active:boolean}>();
  // Restore the mixer output before the next frame, including unkeyed bones.
  accent(name:string,pitch:number,yaw=0,roll=0){
    let a=this.accents.get(name);
    if(!a){
      const bone=this.model.getObjectByName(name);
      if(!bone)return;
      a={bone,base:new T.Quaternion(),active:false};this.accents.set(name,a);
    }
    if(!a.active)a.base.copy(a.bone.quaternion);
    a.active=true;
    a.bone.rotateX(pitch);a.bone.rotateY(yaw);a.bone.rotateZ(roll);
  }
  constructor(source:T.Group, template:T.Group, clips:T.AnimationClip[]) {
    this.model = template.clone();
    // SkinnedMesh.clone shares bone pointers. Remap by hierarchy, including unnamed nodes.
    const mirror = new Map<T.Object3D,T.Object3D>();
    function pair(a:T.Object3D,b:T.Object3D) {
      mirror.set(a,b); a.children.forEach((c,i)=>pair(c,b.children[i]));
    }
    pair(source,this.model);
    for (const [original,copy] of mirror) {
      const mesh = copy as T.SkinnedMesh;
      if(mesh.morphTargetDictionary?.Lid!==undefined||mesh.morphTargetDictionary?.Blink_L!==undefined)this.face=mesh;
      if (!mesh.isSkinnedMesh) continue;
      const skin = (original as T.SkinnedMesh).skeleton;
      const own = new T.Skeleton(skin.bones.map(b=>mirror.get(b) as T.Bone),skin.boneInverses);
      mesh.bind(own,mesh.bindMatrix);
      this.bones.add(own);
      mesh.frustumCulled = false;
      if (mesh.morphTargetDictionary?.Blink !== undefined) this.face = mesh;
    }
    this.travel = this.model.getObjectByName('Root');
    this.mixer = new T.AnimationMixer(this.model);
    for (const clip of clips) this.actions.set(clip.name,this.mixer.clipAction(clip));
  }
  private cycle=0;
  private walking=0;
  private strideRot:Record<string,number[]>={};
  private gaitQ=new T.Quaternion();
  private gaitEuler=new T.Euler();
  private legRig?:{thigh:number,shin:number,width:number,y:number};
  // Called after the base pose, before applying grips, gaze and props.
  stepLegs(dt:number,travel:number,mode:'walk'|'mini'|'carry',arms=true,rate=1,phase?:number){
    if(!this.travel||dt<=0)return;
    if(!this.legRig){
      const a=this.model.getObjectByName('ThighL'),b=this.model.getObjectByName('ShinL'),c=this.model.getObjectByName('FootL');
      if(!a||!b||!c)return;
      const rest=this.bones.values().next().value?.boneInverses[0]?.elements[13];
      this.legRig={thigh:-b.position.y,shin:-c.position.y,width:a.position.x,y:rest===undefined?this.travel.position.y:-rest};
    }
    const {thigh,shin,width,y}=this.legRig,leg=thigh+shin;
    const distance=Math.min(10*dt,travel)/Math.max(.1,this.model.scale.z);
    const g=movingGait(leg,mode,distance/dt,rate);
    this.cycle=(phase??(this.cycle+g.hz*dt))%1;
    const h=gaitFrame(this.cycle,g,thigh,shin,width,this.strideRot);
    this.walking=Math.min(1,this.walking+dt*10);
    for(const key in this.strideRot){
      if(!arms&&/^(Arm|Hand|Fore|Chest|Head)/.test(key))continue;
      this.accent(key,0);
      const bone=this.accents.get(key)?.bone;
      if(!bone)continue;
      const [x,p,r]=this.strideRot[key];
      this.gaitEuler.set(x,p,r,key.startsWith('Thigh')?'YXZ':'ZXY');
      bone.quaternion.slerp(this.gaitQ.setFromEuler(this.gaitEuler),this.walking);
    }
    const flight=Math.max(0,Math.abs(Math.cos(this.cycle*Math.PI*2))-.55);
    this.travel.position.y+=this.walking*(y+h+leg*g.run*.57*flight*flight-this.travel.position.y);
  }
  pose(name:string,dt:number,progress?:number,rate=1,blend=.1) {
    for(const a of this.accents.values())if(a.active){a.bone.quaternion.copy(a.base);a.active=false;}
    if(!['Walk','Work','Call','Throw'].includes(name))this.walking=0;
    const next = this.actions.get(name)!;
    if (this.active!==next) {
      const previous=this.active;
      next.reset().play();
      if (previous && blend) { previous.fadeOut(blend); next.fadeIn(blend); }
      else previous?.stop();
      this.active=next;
    }
    next.timeScale = progress === undefined ? rate : 0;
    if (progress!==undefined) next.time = next.getClip().duration * Math.min(.99999, Math.max(0,progress));
    this.mixer.update(dt);
    // The game controller has already applied the distance of the skating dash.
    if (this.travel) this.travel.position.z=0;
  }
  expression(time:number,smile:number,talk=0,clock=0,surprise=0,squeeze=0,roundness=0) {
    const face=this.face;
    if (!face?.morphTargetInfluences || !face.morphTargetDictionary) return;
    const names=face.morphTargetDictionary;
    const weights=face.morphTargetInfluences;
    const blink=Math.max(squeeze,1-Math.abs(time%4.7-1.6)*12,1-Math.abs(time%7.1-3.4)*11);
    if(names.Lid!==undefined){
      weights[names.Lid]=Math.min(1,blink);
      weights[names.Jaw]=talk;
      weights[names.Grin]=smile*(1-.6*talk);
      weights[names.Purse]=roundness;
      return;
    }
    if(names.Blink!==undefined)weights[names.Blink]=blink;
    if(names.Blink_L!==undefined){
      weights[names.Blink_L]=weights[names.Blink_R]=blink;
      weights[names.BrowUp]=surprise*.55;
      weights[names.Surprise]=surprise*.48;
      const round=.5+.5*Math.sin(clock*6.7),open=.5+.5*Math.sin(clock*11.3+.3);
      weights[names.E_O]=talk*round;
      weights[names.D_AA]=talk*(1-round)*open;
      weights[names.B_EE]=talk*(1-round)*(1-open);
    }
    if (names.Smile!==undefined) face.morphTargetInfluences[names.Smile]=smile;
  }
  dispose() {
    this.model.removeFromParent();
    this.mixer.stopAllAction(); this.mixer.uncacheRoot(this.model);
    this.bones.forEach(s=>s.dispose());
  }
}

