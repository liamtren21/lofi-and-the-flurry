// Coordinates on a 200 px orthographic portrait spanning 0.60 model units.
// [mouth x, seam y, half width, chin depth, eye separation/2, eye y, eye radius]
import {BufferAttribute} from 'three';
import type {Object3D,SkinnedMesh} from 'three';
const portraits:Record<string,number[]>={
 lofi:[99,132,39,13,16,105,14],legend:[111,138,46,14,0,0,0],
 kid:[101,106,8,7,14,93,6],chief:[99,109,14,7,17,87,6],
 sage:[110,142,42,14,18,105,15],scout:[106,147,44,12,0,0,0],
 diver:[112,142,45,12,17,109,14],grower:[100,98,13,7,14,81,6],
 maker:[109,146,45,13,20,109,15]
};
function fade(x:number){
 const t=Math.max(0,Math.min(1,x));
 return t*t*(3-2*t);
}
export function prepareFace(scene:Object3D,id:string){
 const profile=portraits[id];if(!profile)return;
 const [cx,cy,width,depth,eye,ey,er]=profile;
 scene.traverse(obj=>{
  const o=obj as SkinnedMesh;
  if(!o.isSkinnedMesh)return;
  const g=o.geometry,p=g.attributes.position;
  if(!g.morphAttributes.position){
   const shapes=['Lid','Jaw','Grin','Purse'].map(name=>{
    const a=new BufferAttribute(new Float32Array(p.count*3),3);a.name=name;return a;
   });
   for(let i=0;i<p.count;i++){
    const x=100+p.getX(i)/.003-cx,y=(1.1-p.getY(i))/.003;
    const front=fade((p.getZ(i)-.048)/.055);
    const u=x/width,v=(y-cy)/depth;
    const lip=front*fade((1.27-Math.abs(u))/.54)*fade((1.76-Math.abs(v))/.97);
    const lower=fade((v+.26)/.66);
    const lid=eye?front*fade((1.42-Math.abs(Math.abs(x)-eye)/er)/.6)*fade((1.46-Math.abs(y-ey)/er)/.87):0;
    shapes[0].setXYZ(i,0,.003*(y-ey-1)*lid*.79,0);
    shapes[1].setXYZ(i,0,-.003*depth*(lower*.62-.065)*lip,-.003*depth*.09*lip*lower);
    shapes[2].setXYZ(i,.003*x*.07*lip,.003*depth*(Math.abs(u)-.25)*lip*.54,0);
    shapes[3].setXYZ(i,-.003*x*.17*lip,0,.003*depth*.21*lip);
   }
   g.morphTargetsRelative=true;g.morphAttributes.position=shapes;
  }
  o.updateMorphTargets();
 });
}
