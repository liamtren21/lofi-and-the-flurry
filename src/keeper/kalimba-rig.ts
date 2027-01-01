import * as T from 'three';
const patterns=[
 [3,4,2,5,1,6,0,5], [2,4,3,5,2,6,1,4], [1,5,2,6,3,5,2,4],
 [0,6,2,5,1,6,3,4], [3,5,1,4,0,6,2,5]
];
const interval=.3375,lead=.215;
// The GLB origin is at the foot. Pivot around the grip so the tines
// point up and back towards the player's face instead of the audience.
export function holdKalimba(board:T.Group,lift:number){
 const tilt=.48+.64*lift;
 board.rotation.set(tilt,Math.PI,0,'XYZ');
 board.scale.setScalar(.279);
 board.position.set(0,-.10+.157*lift-.14*Math.cos(tilt),
   .255+.058*lift-.14*Math.sin(tilt));
}


export class KalimbaRig {
 // Keep the left thumb on the rim in chest space, including during a throw.
 private sockets=new WeakMap<T.Group,{arm:T.Object3D;fore:T.Object3D;hand:T.Object3D;aim:T.Quaternion;pad:T.Vector3}[]>();
 private point=new T.Vector3();
 private contact=new T.Vector3();
 private neutral=new T.Quaternion();
 carry(board:T.Group,model:T.Group,legend:boolean,lift:number,oneHand:boolean,falling:boolean){
  let pair=this.sockets.get(model);
  if(!pair){
   pair=[1,-1].map(s=>{
    const a=s>0?'L':'R',arm=model.getObjectByName('Arm'+a)!,fore=model.getObjectByName('Fore'+a)!,hand=model.getObjectByName('Hand'+a)!;
    const from=new T.Vector3(s*(legend?.378:.364),(legend?.296:.326)-.392,legend?(s>0?.061:.070):s>0?.098:.105).sub(arm.position);
    const reach=new T.Vector3(-.085*s,-.108,.229);
    return {arm,fore,hand,aim:new T.Quaternion().setFromUnitVectors(from.clone().normalize(),reach.normalize()),pad:from.sub(fore.position).sub(hand.position)};
   });
   this.sockets.set(model,pair);
  }
  for(let i=0;i<2;i++){
   const {arm,fore,hand,aim,pad}=pair[i];
   if(i===1&&oneHand&&lift<.01)continue;
   const weight=falling?0:1-lift;
   arm.quaternion.slerp(aim,weight);
   fore.quaternion.slerp(this.neutral,weight);
   hand.quaternion.slerp(this.neutral,weight);
   if(i===0){
    this.point.copy(pad).applyQuaternion(hand.quaternion).add(hand.position)
     .applyQuaternion(fore.quaternion).add(fore.position).applyQuaternion(arm.quaternion).add(arm.position);
    this.contact.set(-.394,.57,.125).multiplyScalar(board.scale.x).applyQuaternion(board.quaternion);
    board.position.lerp(this.point.sub(this.contact),1-lift);
   }
  }
 }
 // The held pose comes from the Call clip. Timing only drives audio and floating notes.
 private until=lead;
 private cursor=0;
 update(playing:boolean,dt:number,tune:number,contact?:import('../audio/space-track.js').Contact){
  if(!playing){this.until=lead;this.cursor=0;return -1}
  if(contact)return contact.hit?contact.key:-1;
  this.until-=Math.min(.1,Math.max(0,dt));
  if(this.until>0)return -1;
  this.until+=interval;
  const sequence=patterns[tune]??patterns[0];
  return sequence[this.cursor++%sequence.length];
 }
}
