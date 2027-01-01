import * as THREE from 'three';
import { reducedMotion } from '../util/motion.js';
import { MOON_DIRECTION } from '../render/night-material.js';

// One draw, animated in local space. The whole team follows a high orbit around
// the camera, so even from a hill each deer stays about a third of a moon wide.
export class SleighFlight {
  private readonly geometry=new THREE.BufferGeometry();
  private readonly material=new THREE.MeshBasicMaterial({vertexColors:true, fog:false, toneMapped:false, depthWrite:false});
  readonly mesh=new THREE.Mesh(this.geometry,this.material);
  private readonly joints:((t:number)=>void)[]=[];
  private readonly position:THREE.BufferAttribute;
  constructor(parent:THREE.Object3D){
    const points:number[]=[], colors:number[]=[], indices:number[]=[];
    const sphere=new THREE.SphereGeometry(1,8,5);
    const source=sphere.getAttribute('position');
    const shadow=0x331e2d, coat=0x492334, red=0xa02e37, gold=0xffbf61;
    function oval(x:number,y:number,z:number,rx:number,ry:number,rz:number,angle=0,tint=shadow){
      const start=points.length/3,c=Math.cos(angle),s=Math.sin(angle),color=new THREE.Color(tint);
      for(let i=0;i<source.count;i++){
        const a=source.getX(i)*rx,b=source.getY(i)*ry;
        points.push(x+a*c-b*s,y+a*s+b*c,z+source.getZ(i)*rz);
        colors.push(color.r,color.g,color.b);
      }
      for(const index of sphere.index!.array)indices.push(start+index);
    }
    function bar(x:number,y:number,u:number,v:number,r:number,tint=shadow,z=0){
      oval((x+u)/2,(y+v)/2,z,Math.hypot(u-x,v-y)*.57,r,r,Math.atan2(v-y,u-x),tint);
    }
    const joint=(start:number,x:number,y:number,angle:(t:number)=>number)=>{
      const stop=points.length;
      this.joints.push(t=>{
        const a=angle(t),s=Math.sin(a),c=Math.cos(a);
        for(let k=start;k<stop;k+=3){
          const dx=points[k]-x,dy=points[k+1]-y;
          this.position.setXY(k/3,x+c*dx-s*dy,y+s*dx+c*dy);
        }
      });
    };
    // Curled runners, a deep red coach, parcels and a bundled driver.
    const x=-1.92;
    oval(x,-.12,0,.69,.25,.31,0,red);
    bar(x-.49,-.18,x-.76,.34,.15,coat);
    bar(x+.42,-.23,x+.69,.13,.1,red);
    bar(x-.79,-.5,x+.72,-.5,.057);
    bar(x+.68,-.49,x+.87,-.29,.053);
    bar(x+.84,-.29,x+.72,-.24,.044);
    for(const side of [-1,1])bar(x+.38*side,-.49,x+.31*side,-.23,.055);
    oval(x-.32,.18,0,.32,.29,.24,.25,coat);
    oval(x+.16,.16,0,.21,.28,.21,.13,red);
    oval(x+.2,.47,0,.18,.17,.16);
    bar(x+.29,.56,x-.09,.65,.099,red);
    oval(x-.1,.64,0,.066,.066,.066,0,gold);
    bar(x+.2,.24,x+.54,.15,.06);
    bar(x+.49,.15,x+1.57,.09,.03,gold);
    for(let i=0;i<3;i++){
      const a=-.38+i*1.22,h=.10+i*.075;
      if(i)bar(a-1.15,h-.07,a,h,.027,gold);
      for(const end of [-1,1])for(const side of [-1,1]){
        const hip=a+end*.235,k=points.length;
        bar(hip,h,hip+end*.05,h-.27,.069,shadow,side*.105);
        bar(hip+end*.05,h-.25,hip+end*.20,h-.46,.048,shadow,side*.105);
        joint(k,hip,h,t=>.58*Math.sin(t*8.1+i*1.9+side*1.22+end*1.56));
      }
      oval(a,h,0,.4,.165,.16,0,coat);
      bar(a-.3,h,a-.5,h+.18,.083);
      bar(a+.21,h,a+.38,h+.34,.118,coat);
      oval(a+.44,h+.35,0,.184,.102,.1,-.19);
      bar(a+.38,h+.39,a+.17,h+.64,.045);
      bar(a+.22,h+.56,a+.04,h+.58,.036);
      bar(a+.34,h+.44,a+.38,h+.69,.036);
      bar(a+.36,h+.56,a+.49,h+.66,.033);
      oval(a+.31,h+.18,.13,.06,.06,.06,0,gold);
      if(i===2)oval(a+.61,h+.32,0,.064,.064,.064,0,0xff532b);
    }
    sphere.dispose();
    this.position=new THREE.Float32BufferAttribute(points,3).setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('position',this.position);
    this.geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
    this.geometry.setIndex(indices);
    this.geometry.computeBoundingSphere();
    this.mesh.name='Christmas Eve sleigh';
    this.mesh.renderOrder=3;
    parent.add(this.mesh);
  }
  update(camera:THREE.Camera,time:number,dawn:number){
    const t=time*(reducedMotion?.55:1);
    const arc=(t-11)*.095,angle=Math.atan2(MOON_DIRECTION.x,-MOON_DIRECTION.z)+arc;
    const height=.174+.078*(1-Math.cos(arc*2))+.027*Math.sin(arc*5);
    this.mesh.position.copy(camera.position).addScaledVector(
      this.direction.set(Math.sin(angle),height,-Math.cos(angle)),118);
    this.mesh.rotation.set(0,-angle,.085*Math.cos(arc*5),'YXZ');
    this.mesh.scale.setScalar(2.87*Math.max(0,1-dawn*1.65));
    this.mesh.visible=dawn<.605;
    for(const pose of this.joints)pose(t);
    this.position.needsUpdate=true;
  }
  private readonly direction=new THREE.Vector3();
  dispose(){this.mesh.removeFromParent();this.geometry.dispose();this.material.dispose();}
}
