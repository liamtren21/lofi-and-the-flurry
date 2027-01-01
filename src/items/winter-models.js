import {clump} from '../world/tree-shape.ts'
import {Random} from '../util/random.ts'
import {indexed, smoothNormals} from '../render/shapes.ts'
import * as T from 'three'
const red=0xd02c34,blue=0x30598d,cream=0xffebc8,gold=0xffbc45,wood=0x8c4123,skin=0xffc18d,ink=0x361424,ivory=0xfffafa,green=0x346437,side=[-1,1],tau=Math.PI*2,S=Math.sin,C=Math.cos
const shapes={},templates={},paint=new T.MeshStandardMaterial({vertexColors:true,roughness:.86}),light=new T.MeshBasicMaterial({vertexColors:true})
function group(p,x=0,y=0,z=0){const g=new T.Group();g.position.set(x,y,z);p?.add(g);return g}
function prim(p,geo,c,x,y,z,w,h,d,a=0,b=0,r=0){
 const q=new T.Object3D();p.add(q);q.position.set(x,y,z);q.scale.set(w,h,d);q.rotation.set(a,b,r);q.geo=geo;q.color=new T.Color(c);return q
}
function ball(p,c,x,y,z,w,h=w,d=w,a=0,b=0,r=0){
 const k=w<.06?'s':'l'
 return prim(p,shapes[k]??=new T.SphereGeometry(1,k==='s'?7:13,k==='s'?5:9),c,x,y,z,w,h,d,a,b,r)
}
const box=(p,c,...args)=>prim(p,shapes.box??=new T.BoxGeometry(),c,...args)
function cyl(p,c,x,y,z,w,h,top=1,a=0,b=0,r=0){
 return prim(p,shapes['c'+top]??=new T.CylinderGeometry(top,1,1,18),c,x,y,z,w,h,w,a,b,r)
}
function ring(p,c,x,y,z,R,r,a=0){
 return prim(p,shapes['r'+r/R]??=new T.TorusGeometry(1,r/R,6,36),c,x,y,z,R,R,R,a)
}
// Bake non-jointed parts into one indexed mesh per joint, shared between instances.
function bake(g){
 let vs=[],ns=[],cs=[],ix=[]
 const v=new T.Vector3(),mat=new T.Matrix3()
 for(let o of g.children.slice()){
  if(!o.geo){if(o.isGroup)bake(o); continue}
  o.updateMatrix();mat.getNormalMatrix(o.matrix)
  const {position,normal}=o.geo.attributes,offset=vs.length/3
  for(let i of o.geo.index.array)ix.push(offset+i)
  for(let j=0;j<position.count;j++){
   v.fromBufferAttribute(position,j).applyMatrix4(o.matrix).toArray(vs,vs.length)
   v.fromBufferAttribute(normal,j).applyNormalMatrix(mat).toArray(ns,ns.length)
   if(o.bough){
    const cover=T.MathUtils.smoothstep(v.y+0.13*S(v.x*8+v.z*4),-0.17,0.44)
    o.color.clone().lerp(new T.Color(0xe0eeff),cover).toArray(cs,cs.length)
   }else o.color.toArray(cs,cs.length)
  }
  g.remove(o)
 }
 if(ix.length){const geo=new T.BufferGeometry()
 for(let [k,list] of Object.entries({position:vs,normal:ns,color:cs}))geo.setAttribute(k,new T.Float32BufferAttribute(list,3))
 geo.setIndex(ix)
 const m=new T.Mesh(geo,g.name.startsWith('lit')?light:paint);m.castShadow=!g.name.startsWith('lit');m.receiveShadow=true;g.add(m)}
}
function face(p,y,z,span){
 for(const i of side){
  ball(p,ink,i*span,y,z,.021,.028,.019)
  ball(p,ivory,i*span+.005,y+.01,z+.017,.006)
  ball(p,0xf2806a,i*span*1.48,y-.054,z-.019,.033,.025,.015)
 }
 ball(p,ink,0,y-.063,z+.012,.036,.023,.012)
 ball(p,0xff5954,0,y-.072,z+.022,.022,.009,.005)
}
function person(root,type){
 const k=type==='kottar',snow=type==='gunnar',old=type==='ingrid',santa=type==='santa',brit=type==='britta'
 const p=group(root);p.name='body'
 p.scale.setScalar(k?.455:snow?2.47:old?1.15:santa?1.16:1)
 let coat=brit?blue:k?wood:snow?ivory:red,hair=old||santa?cream:wood,hat=k?0x799345:red
 if(k||snow){
  ball(p,coat,0,k?.47:.387,0,.334,k?.32:.391,.334)
  if(k)for(let j=0;j<4;j++)for(let a=j*.39;a<tau+j*.39-.1;a+=tau/8){
   const r=[.2,.274,.285,.236][j]
   ball(p,[0xbf6927,0xf2a244,0xbb6120][j%3],S(a)*r,.28+j*.105,C(a)*r,.133,.07,.131,.43,a)
  }
 }else{
  cyl(p,old?green:cream,0,.407,0,.318,.145,.83)
  cyl(p,coat,0,.565,0,.309,.369,.51)
  ring(p,old?cream:red,0,.367,0,.305,.014,Math.PI/2)
  for(let i=0;i<20;i++)ball(p,old?gold:red,S(i*tau/20)*.315,.35,C(i*tau/20)*.315,.013)
  for(let i=0;i<3;i++)ball(p,gold,0,.635-i*.088,.205+i*.036,.027)
  if(santa||old){box(p,old?cream:wood,0,.485,.26,.35,.228,.111,-.34);ball(p,red,0,.48,.32,.043,.037,.015)}
 }
 for(let i=0;i<12;i++)ball(p,k||snow?red:cream,S(i*tau/12)*.189,.74,C(i*tau/12)*.189,.083,.067,.091)
 if(snow){box(p,red,.165,.558,.332,.143,.32,.05);for(let y of [.45,.53,.61])box(p,cream,.165,y,.36,.15,.02,.02)}
 const head=group(p,0,.965,0);head.name='head'
 ball(head,snow?ivory:skin,0,0,0,.268,.244,.256)
 face(head,0,.235,.093)
 if(!snow){
  ball(head,hair,0,.046,-.048,.289,.255,.239)
  for(const i of side){
   ball(head,hair,.217*i,.105,.112,.065,.116,.083,0,0,i*.49)
   if(brit)for(let j=0;j<4;j++)ball(head,j===2?red:wood,i*(.254+.056*j),-.024-.044*S(j),0,j===2?.046:.061)
   if(old)ring(head,wood,i*.093,0,.255,.068,.007)
   if(santa)for(let j=0;j<5;j++)ball(head,ivory,i*j*.044,-.179+j*j*.006,.215-j*.016,.088)
  }
 }
 if(old){ball(head,cream,0,.24,-.076,.154);ring(head,red,0,.215,-.076,.14,.019,Math.PI/2)}
 else if(snow){
  cyl(head,0x84afd3,0,.243,0,.21,.195,.75,0,0,.16)
  ring(head,gold,.01,.16,0,.212,.013,1.57)
  cyl(head,0xff8537,0,-.014,.298,.032,.126,0,Math.PI/2)
 }else{
  ball(head,hat,0,.168,0,.29,.217,.28)
  ring(head,hat,0,.118,0,.262,.046,Math.PI/2)
  if(brit)ball(head,red,-.087,.388,-.02,.111)
  else{ball(head,hat,-.135,.315,0,.185,.09,.11,0,0,.17);ball(head,cream,-.337,.26,0,.069)}
 }
 for(let i of side){
  if(!snow){
   let l=group(p,i*.118,k?.23:.365,0);l.name='leg'+i
   let y=k?-.17:-.3
   cyl(l,cream,0,y*.5,0,.058,-y)
   ball(l,k?0xcc7729:wood,0,y,.035,.076,.061,.109)
   ring(l,cream,0,y+.06,0,.06,.017,1.57)
  }
  let arm=group(p,i*(k?.29:.176),k?.55:.666,0);arm.name='arm'+i
  const len=k?.174:.283
  ball(arm,k?cream:coat,0,-len*.43,0,.076,len*.62,.084)
  ball(arm,k?green:old?cream:red,0,-len,0,.075,.094,.08)
  if(brit&&i===-1){
   const globe=group(arm,0,-len-.01,.121);globe.name='globe'
   cyl(globe,red,0,0,0,.104,.059,.88)
   ring(globe,gold,0,-.02,0,.102,.006,1.57)
   cyl(globe,green,0,.123,0,.069,.164,0)
   ball(globe,gold,0,.206,0,.016)
   const glass=new T.Mesh(new T.SphereGeometry(.123,20,13),new T.MeshPhongMaterial({color:0xbaffff,transparent:true,opacity:.28,depthWrite:false,shininess:65}))
   glass.position.y=.124;globe.add(glass)
  }
 }
}
function beast(root,deer){
 const p=group(root);p.name='body';const fur=deer?0xc9814b:cream
 if(deer)p.scale.setScalar(1.31)
 ball(p,fur,0,.407,0,.207,.21,.4)
 const tail=group(p,0,.45,-.29);tail.name='tail'
 ball(tail,fur,0,.137,-.104,.108,deer?.115:.254,.116,-.79)
 if(!deer)ball(tail,0x8198b6,0,.29,-.237,.076,.104,.076,-.63)
 for(let i of side)for(let j of side){
  const l=group(p,i*.124,.377,j*.246);l.name='paw'+i+':'+j
  ball(l,fur,0,-.146,0,.082,.19,.082);ball(l,deer?ink:ivory,0,-.321,.015,.075,.056,.092)
 }
 const h=group(p,0,.62,.321);h.name='head'
 ball(h,fur,0,0,0,.232,.216,.217)
 for(let i of side){
  cyl(h,fur,i*.163,.176,0,.09,.242,.1,0,0,-i*.365)
  if(deer){
   cyl(h,wood,i*.157,.324,0,.033,.426,.76,0,0,-i*.436)
   cyl(h,wood,i*.233,.398,0,.025,.183,.81,0,0,-i*1.14)
  }
 }
 ball(h,cream,0,-.071,.17,.159,.107,.119)
 face(h,0,.206,.097);ball(h,ink,0,-.036,.289,.036)
 ring(h,deer?red:blue,0,-.183,0,.152,.056,1.57);ball(h,gold,0,-.221,.214,.039)
}

// Four small brass stars on the dial are permanent. Only the crown can be stolen.
function brassStar(g,x,y,z,r){
 for(let i=0;i<5;i++){
   const a=i*tau/5
   cyl(g,0xffc139,x+S(a)*r*.49,y+C(a)*r*.49,z,r*.31,r,0,0,0,-a)
 }
}
function tree(root){
 const random=new Random(432)
 const sprays=Array.from({length:7},()=>{
   const g=clump(new T.Vector3(),1.18,random), p=g.attributes.position
   for(let k=0;k<p.count;k++){
    const z=p.getZ(k)/1.38,taper=1-0.36*z
    p.setXYZ(k,p.getX(k)*taper/1.36,p.getY(k)*taper-z*.38+z*z*.14,z)
   }
   return indexed(smoothNormals(g,Math.PI))
 })
 function spray(parent,a,y,r,length,width,turn,k){
   const q=prim(parent,sprays[k%7],k%2?0x22514a:0x183e39,S(a)*r,y,C(a)*r,width,0.49,length)
   q.rotation.set(0,a+turn,random.range(-.19,.19),'YXZ')
   q.bough=true
 }
 const p=group(root)
 cyl(p,wood,0,1,0,.862,2,.72)

 for(const sign of [-1,1]){
  const face=group(root);face.name=sign===1?'joy':'sleep'
  for(const side of [-1,1])for(let i=-4;i<=4;i++){
    const x=side*.265+i*.025
    ball(face,ink,x,.87+sign*(.045-i*i*.004),.787-x*x*.63,.025)
  }
  ball(face,ink,0,.68,.785,sign===1?.127:.049,sign===1?.082:.036,.046)
  if(sign===1)ball(face,0xff6044,0,.643,.83,.067,.028,.012)
 }

 for(let j=0;j<5;j++){
  let y=1.5+j*1.11,r=2.89-j*.445
  const lit=group(root);lit.name='lit'+j
  // Overlap whorls with a shorter, offset ring of branches between the main limbs.
  for(let k=0;k<11;k++){
    const a=(k+j*.81)*tau/11
    spray(p,a,y+.86+random.range(-.12,.12),r*.38,r*.46,.24+r*.126,.11,k+j)
  }
  for(let i=0;i<16;i++){
   let a=(i+j*.42)*tau/16, x=S(a),z=C(a)
   const lift=random.range(-.10,.16)
   spray(p,a,y+.24+lift,r*.55,r*random.range(.45,.52),.18+r*.12,random.range(-.1,.1),i+j)
   spray(p,a+.08,y+.09+lift,r*.77,r*.24,.11+r*.064,.36,i+2*j)
   ball(p,i%2?gold:red,x*r*.988,y-.158,z*r*.988,.104)
   ball(lit,0xffe5a0,x*r*.991,y-.152,z*r*.991,.115)
  }
  if(j<4){
   let a=j%2?1:-.83,x=S(a),z=C(a)
   let home=prim(p,shapes.box??=new T.BoxGeometry(),red,x*r,y+.473,z*r,.833,.606,.528,0,a)
   for(let i of side)box(p,ivory,x*(r+.02)+i*.22*z,y+.875,z*(r+.02)-x*i*.22,.627,.116,.636,0,a,-i*.614)
   box(p,0x173450,x*(r+.273),y+.49,z*(r+.273),.44,.33,.055,0,a)
   box(lit,0xffdd81,x*(r+.276),y+.49,z*(r+.276),.433,.32,.065,0,a)
   box(p,wood,x*(r+.315),y+.49,z*(r+.315),.031,.341,.065,0,a)
  }
 }
 for(let i=0;i<13;i++){
  const a=i*tau/13
  ball(p,0xe6efff,S(a)*1.44,.055,C(a)*1.44,.69,.17,1.12,0,a)
  if(i%2===0){
   const x=S(a)*1.98,z=C(a)*1.98
   const anchor=group(root,x,.36,z)
   anchor.name='giftAnchor'+i
   anchor.rotation.y=a
  }
 }
 for(let y of [0.064,.08])ring(p,wood,0,y,0,y===.064?2.86:3.16,.041,1.57)
 const train=group(root);train.name='train'
 for(let i=0;i<3;i++){
  const a=-i*.227
  box(train,i%2?cream:red,S(a)*3,.307,C(a)*3,.604,.31,.341,0,a)
  box(train,gold,S(a)*3,.491,C(a)*3,.56,.069,.39,0,a)
  for(let s of side)ball(train,ink,S(a+s*.06)*3.171,.154,C(a+s*.06)*3.171,.094)
 }
 cyl(train,red,.169,.617,3,.074,.204,1.3)
 cyl(p,red,0,3.545,2.42,.709,.124,1,1.57)
 ring(p,gold,0,3.545,2.504,.669,.056)
 for(let i=0;i<12;i++)ball(p,gold,.54*S(i*tau/12),3.545+.54*C(i*tau/12),2.516,.037)

 for(let i=0;i<4;i++){
  let a=i*tau/4,x=.383*S(a),y=3.545+.383*C(a)
  ring(p,gold,x,y,2.53,.143,.018)
  brassStar(p,x,y,2.538,.111)
  const note=group(root,x,y,2.558);note.name='litNote'+i
  brassStar(note,0,0,0,.126)
  ring(note,0xffe69c,0,0,.013,.14,.017)
 }
 cyl(p,gold,.815,3.545,2.425,.046,.286,1,0,0,1.571)
 for(const sign of side)ring(p,gold,.991,3.545+sign*.113,2.43,.108,.035)
 for(const [name,length,z] of [['hour',.313,2.59],['minute',.508,2.63]]){
  const hand=group(root,0,3.545,z);hand.name=name
  box(hand,cream,0,length/2,0,.042,length,.032)
  ball(hand,gold,0,length,0,.047)
 }
 ball(p,gold,0,3.545,2.675,.078)
 // A second train over the branches, on a timber trestle that rises to the right station.
 for(let i=0;i<=45;i++){
  let a=-.045+i*.045,r=2.89,y=2.62+.72*S(a)
  box(p,wood,r*S(a),y,r*C(a),.137,.072,.317,0,a)
  for(let off of [-.13,.13])box(p,gold,(r+off)*S(a),y+.052,(r+off)*C(a),.143,.035,.028,0,a)
  if(i%5===0 && i>0){
    box(p,wood,r*S(a),y-.405,r*C(a),.078,.79,.094,0,a)
    for(let side of [-1,1])box(p,wood,r*S(a)+side*.135*C(a),y-.21,r*C(a)-side*.135*S(a),.064,.47,.069,0,a,-side*.76)
  }
 }
 for(let i=0;i<3;i++){
   let a=.223+.175*i,r=2.89,x=r*S(a),z=r*C(a),y=2.856+.72*S(a)
   box(p,red,x,y,z,.444,.226,.243,0,a)
   box(p,cream,x,y+.135,z,.48,.05,.265,0,a)
   for(let side of [-1,1]){
    let b=a+side*.044
    ball(p,ink,3.017*S(b),y-.119,3.017*C(b),.066)
    box(p,gold,3.017*S(b),y+.017,3.017*C(b),.09,.098,.023,0,b)
   }
   if(!i)cyl(p,red,x-.12,y+.197,z+.03,.046,.159,1.3)
 }
 const leader=prim(p,sprays[3],0x215043,0,6.38,0,.38,.56,.36)
 leader.bough=true
 for(let i of side)ball(p,red,i*.306,6.77,1.06,.458,.235,.221,0,0,i*.256)
 cyl(p,gold,0,7.123,.21,.066,.628)
 for(const i of side){
  box(p,red,.363*i,6.464,.998,.224,.722,.075,0,0,i*.58)
  for(let k=1;k<=3;k++)ball(p,cream,.18*k*i,6.77+k*.027,1.302-.14*(k-1.65)**2,.025)
 }
 const returned=group(root);returned.name='litReturn'
 brassStar(returned,0,0,0,.243)
 const star=group(root);star.name='lit5'
 brassStar(star,0,7.589,.26,.602)
 const gift=group(root);gift.name='offering'

}
export function model(type){
 if(!templates[type]){
  const root=group()
  if(type==='tree')tree(root)
  else if(type==='deer'||type==='wolf')beast(root,type==='deer')
  else person(root,type)
  bake(root);templates[type]=root
 }
 const g=templates[type].clone(),j={}
 g.traverse(o=>{if(o.name)j[o.name]=o})
 if(type==='tree'){
  const guest=model('gunnar')
  guest.name='Gunnar';guest.scale.setScalar(.51);guest.position.set(1.39,.035,3.69)
  guest.rotation.y=-.91;g.add(guest)
  let trainAngle=0,last=0
  g.userData.animate=(t,w,a=0,hour=19,ending=-1,notes=0,wind=0)=>{
   for(let i=0;i<4;i++){
    const token=j['litNote'+i]
    token.visible=a>=1 || i<notes || (i===0 && wind>0)
    token.scale.setScalar(i===0 && notes===0 && a<1 ? Math.max(.01,wind):1)
   }
   const restored=a>=1
   j.sleep.visible=!restored;j.joy.visible=restored
   j.hour.rotation.z=-hour*tau/12;j.minute.rotation.z=-hour*tau
   guest.visible=ending>=0
   j.litReturn.visible=guest.visible && !restored
   j.litReturn.position.set((.88-.51*ending)*(1-w)+.95*S(w*Math.PI),1.04+ending*.63+9.12*w,4.12-3.85*w*w*w)
   j.litReturn.scale.setScalar(1+w*1.48)
   j.litReturn.rotation.z=.08*S(t*2)+tau*w
   j.offering.visible=guest.visible
   if(guest.visible){
    guest.userData.animate(t,0,ending)
    // Set the present down before both mittens lift to send the star home.
    const lower=Math.min(1,w*3.5)
    j.offering.rotation.y=-.58*ending
    j.offering.position.set(-.72+1.69*ending,.66+.10*ending+.105*S(ending*Math.PI)-.565*lower,5.92+.025*ending+.32*lower)
   }
   if(restored) trainAngle+=Math.min(.1,Math.max(0,t-last))*.49
   last=t

   for(let i=0;i<=5;i++)j['lit'+i].visible=i===5?a>=1:a>i*.19
   j.train.rotation.y=trainAngle+1.41
  }
 }else{
  g.userData.animate=(t,w=0,a=0)=>{
   let stride=S(t*12)*w
   j.body.position.y=.014*(1+S(t*3))+Math.abs(stride)*.067
   j.body.rotation.z=.056*stride
   j.head.rotation.z=.039*S(3*t)
   if(j.tail)j.tail.rotation.z=.471*S(t*9)
   for(let i of side){
    let l=j['leg'+i],arm=j['arm'+i]
    if(l)l.rotation.x=i*.692*stride
    if(arm){
     arm.rotation.z=i*(.335+.454*a)
     arm.rotation.x=-.19-i*stride*.515-.926*a
     if(j.globe&&i===-1)j.globe.quaternion.copy(arm.quaternion).invert()
    }
    if(j.tail)for(let k of side)j['paw'+i+':'+k].rotation.x=i*k*.68*stride
   }
  }
 }
 g.userData.animate(0,0,0)
 return g
}


