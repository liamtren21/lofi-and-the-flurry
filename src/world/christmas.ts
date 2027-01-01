import { sites } from './village-sites.js';
import * as THREE from 'three';
import { at, box, child, frame, Kit } from './prop-kit.js';
import { AUTHORED_PLACES } from './authored-places.js';
import { ROOFS, roofHeight } from './props.js';
import { LANDMARKS } from './forest-layout.js';
import type { ForestMap } from './forest-map.js';

const snow = new THREE.Color(.75,.84,.98), red = new THREE.Color(.69,.024,.036);
const pine = new THREE.Color(.019,.107,.077), oak = new THREE.Color(.24,.078,.03);
const warm = new THREE.Color(1,.58,.18);
type Base = THREE.Matrix4;

function tuft(kit: Kit, b: Base, x:number,y:number,z:number,w:number,h:number,d:number, color=snow) {
  kit.add(new THREE.IcosahedronGeometry(1,1),color,at(b,x,y,z,0,0,0,w,h,d));
}
function bulb(kit:Kit,b:Base,x:number,y:number,z:number,r:number) {
  kit.add(new THREE.IcosahedronGeometry(r,0),warm,at(b,x,y,z),true);
}
function bow(kit:Kit,b:Base,x:number,y:number,z:number,r:number) {
  for (const side of [-1,1]) {
    kit.add(new THREE.IcosahedronGeometry(1,1),red,at(b,x+side*r*.75,y,z,0,0,side*.24,r*.8,r*.59,r*.4));
    kit.add(box(r*.46,r*1.37,r*.22),red,at(b,x+side*r*.45,y-r*.67,z,0,0,side*.45));
  }
  tuft(kit,b,x,y,z+.05,r*.43,r*.46,r*.42,red);
}
function festoon(kit:Kit,b:Base,span:number,high:number,depth:number,sag:number) {
  const n = Math.max(8,2*Math.round(span/.36));
  const cord: THREE.Vector3[] = [];
  for(let i=0;i<=n;i++){
    const t=i*2/n-1,x=t*span,y=high-sag*(1-t*t);
    cord.push(new THREE.Vector3(x,y,depth));
    if(i%3===1) tuft(kit,b,x,y-.085,depth+.045,.079,.089,.079,red);
    else bulb(kit,b,x,y-.088,depth+.054,.058);
  }
  kit.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(cord),n, .069,6,false),pine,b);
  bow(kit,b,0,high-sag,depth+.083,.14);
}

// Use the fitted roof samples in game units. Follow both long eaves, including the chapel's rotated nave.
export function dressVillage(map:ForestMap,home:(i:number)=>Kit,place:(name:string)=>Kit,trail:(x:number,z:number)=>Kit,mountLamp:(b:Base,x:number,y:number,z:number)=>void) {
  const count=map.props.cottages.length;
  ROOFS.forEach((roof,i)=>{
    if(i>count+map.props.houses.length)return; // Gunnar has his own lights.
    const house=map.props.houses[i-count];
    if(house && sites[house.seed])return; // Curved roofs and towers have no straight eave.
    const kit=i<count ? place('Cottage '+i) : home(i-count);
    if(i<count)kit.home=map.props.houses.length+1+i;
    const b=frame(roof.x,map.ground(roof.x,roof.z)-.05,roof.z,roof.yaw);
    const n=Math.ceil(roof.along*4.4);
    for(const side of [-1,1]){
      const face=child(b,0,0,0,(roof.alongZ?Math.PI/2:0)+(side<0?Math.PI:0));
      const samples:{x:number;d:number;y:number}[]=[];
      for(let j=0;j<=n;j++){
        const x=(j*2/n-1)*roof.along*.91;
        let d=roof.across,y=-1;
        for(;d>roof.across*.66;d-=.055){
          const pt=new THREE.Vector3(x,0,d).applyMatrix4(face);
          y=roofHeight(roof,pt.x,pt.z);
          if(y>0)break;
        }
        if(y<0)continue;
        samples.push({x,d,y});

      }
      if(samples.length<4)continue;
      const low=Math.min(...samples.map(v=>v.y));
      const depth=Math.max(...samples.map(v=>v.d));
      festoon(kit,face,roof.along*.82,low-.10,depth-.025,.22);
    }
  });
  for(const site of map.lanterns)if(site.beacon){
    const basin=frame(site.x,map.ground(site.x,site.z)-.05,site.z,0);
    const kit=trail(site.x,site.z);
    kit.add(new THREE.TorusGeometry(1.15,.085,7,36),pine,at(basin,0,1.62,0,Math.PI/2));
    for(let j=0;j<24;j++){
      const a=j*Math.PI/12;
      if(j%3)bulb(kit,basin,Math.sin(a)*1.24,1.59,Math.cos(a)*1.24,.061);
      else bow(kit,child(basin,0,0,0,a),0,1.58,1.24,.106);
    }
  }
  for(const p of AUTHORED_PLACES){
    const b=frame(p.x,map.settleUnder(p.x,p.z,1.3,1.3,p.yaw,.75,.22),p.z,p.yaw);
    const kit=trail(p.x,p.z);
    if(p.kind==='cart'){
      // Market awning sits on the existing four corners of the handcart.
      for(const side of [-1,1]){
        for(const z of [-.99,.99])kit.add(box(.094,1.32,.094),oak,at(b,side*.9,2.16,z));
        kit.add(box(1.35,.135,2.41),red,at(b,side*.58,2.86,0,0,0,-side*.43));
        kit.add(box(1.36,.12,2.47),snow,at(b,side*.59,2.97,0,0,0,-side*.43));
        const sideFace=child(b,0,0,0,side*Math.PI/2);
        festoon(kit,sideFace,1.08,2.6,1.12,.16);
        for(let i=-4;i<=4;i++)kit.add(box(.24,.19,.07),i%2?red:snow,at(sideFace,i*.244,2.57,1.14));
      }
      festoon(kit,b,.93,2.71,1.02,.22);
      bow(kit,b,0,3.02,1.24,.194);
    }
  }
  // Lanterns at the outside of existing tree trunks leave the collision map intact.
  for(const [i,site] of LANDMARKS.entries()){
    const trees=map.trees.filter(t=>{
      const d=Math.hypot(t.x-site.x,t.z-site.z);
      return d>site.r*.54 && d<site.r+5;
    }).sort((a,b)=>Math.hypot(a.x-site.x,a.z-site.z)-Math.hypot(b.x-site.x,b.z-site.z));
    const used:number[]=[];
    const anchors:THREE.Vector3[]=[];
    for(const t of trees){
      const yaw=Math.atan2(site.x-t.x,site.z-t.z);
      if(used.some(a=>Math.cos(yaw-a)>.52))continue;
      used.push(yaw);
      const kit=trail(t.x,t.z),b=frame(t.x,map.ground(t.x,t.z),t.z,yaw);
      if(i===7 || i===6 || i===1 || i===2)anchors.push(new THREE.Vector3(t.x,map.ground(t.x,t.z)+2.8,t.z));
      const out=.38*t.scale+.26;
      kit.add(box(.085,.095,out+.08),oak,at(b,0,1.94,out*.5));
      mountLamp(b,0,1.66,out);
      bow(kit,b,0,1.96,out,.09);
      if(i===0 || i===3 || i===6)tuft(kit,b,0,.02,out*.38,.59,.21,.49);
      if(used.length===4)break;
    }
    // Only string lights between neighbouring trees at the edge of the clearing.
    anchors.sort((a,b)=>Math.atan2(a.x-site.x,a.z-site.z)-Math.atan2(b.x-site.x,b.z-site.z));
    for(let j=0;j<anchors.length;j++){
      const a=anchors[j],b=anchors[(j+1)%anchors.length];
      if(anchors.length<3 || a.distanceTo(b)>17)continue;
      const span=a.distanceTo(b),line:THREE.Vector3[]=[];
      const count=Math.ceil(span/.48);
      for(let k=0;k<=count;k++){
        const t=k/count, v=a.clone().lerp(b,t);
        v.y-=.44*Math.sin(t*Math.PI);
        line.push(v);
        if(k>0&&k<count)bulb(trail(v.x,v.z),new THREE.Matrix4(),v.x,v.y-.052,v.z,.072);
      }
      trail(a.x,a.z).add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(line),count,.021,4),pine,new THREE.Matrix4());
    }
  }
}

export function snowFriend(kit:Kit,b:Base){
  const coal=new THREE.Color(.022,.014,.02);
  tuft(kit,b,0,.49,0,.59,.61,.59);
  tuft(kit,b,0,1.18,0,.44,.43,.44);
  kit.add(new THREE.CylinderGeometry(.42,.46,.15,18),red,at(b,0,.90,0));
  kit.add(box(.18,.46,.09),red,at(b,.26,.72,.445,0,0,.34));
  for(const sign of [-1,1]){
    tuft(kit,b,sign*.147,1.26,.39,.043,.053,.041,coal);
    kit.add(box(.053,.72,.055),oak,at(b,sign*.68,.831,0,0,0,-sign*1.07));
  }
  kit.add(new THREE.ConeGeometry(.075,.32,9),new THREE.Color(.94,.26,.035),at(b,0,1.17,.538,Math.PI/2));
  for(let i=0;i<3;i++)tuft(kit,b,0,.32+.17*i,.565,.047,.047,.047,coal);
  kit.add(new THREE.CylinderGeometry(.29,.41,.27,15),red,at(b,0,1.59,0,0,0,.09));
  kit.add(new THREE.TorusGeometry(.393,.073,7,20),snow,at(b,0,1.47,0,Math.PI/2));
  tuft(kit,b,-.06,1.77,0,.123,.13,.13);
}
