import * as THREE from 'three';
import { KEEPSAKE_REWARDS } from '../game/keepsake-rewards.js';

// One pair of geometry/material resources per view, shared by all its animated hats.
export class KeeperCharm {
  private readonly geometry: THREE.ExtrudeGeometry;
  private readonly enamel = new THREE.MeshBasicMaterial();
  private readonly gold = new THREE.MeshBasicMaterial({color:0xffcd68});
  private area:number|null = null;

  constructor() {
    const outline = new THREE.Shape();
    for (let k=0;k<10;k++) {
      const a=k*Math.PI/5, r=k%2 ? .49 : 1;
      const x=Math.sin(a)*r, y=Math.cos(a)*r;
      if (!k) outline.moveTo(x,y);
      else outline.lineTo(x,y);
    }
    outline.closePath();
    this.geometry = new THREE.ExtrudeGeometry(outline,{depth:.09,bevelThickness:.05,bevelSize:.065,bevelSegments:2});
  }

  attach(model:THREE.Group, small:boolean):void {
    const head=model.getObjectByName('Head');
    if (!head) return;
    const pin=new THREE.Mesh(this.geometry,this.gold);
    const inset=new THREE.Mesh(this.geometry,this.enamel);
    inset.scale.setScalar(.77); inset.position.z=.15;
    pin.add(inset);
    pin.name='Christmas star pin';
    pin.userData.silhouette=inset.userData.silhouette=false;
    pin.visible=this.area!==null;
    model.updateMatrixWorld(true);
    // Convert the hat brim point from bind space to bone space before the first pose.
    const local=new THREE.Matrix4().copy(head.matrixWorld).invert().multiply(model.matrixWorld);
    const scale=small ? .022 : .039;
    pin.scale.setScalar(scale);
    if (small) pin.position.set(.055,.42,.091);
    else pin.position.set(.12,.72,.131);
    pin.rotation.y=.45;
    pin.applyMatrix4(local);
    head.add(pin);
  }

  setArea(area:number|null):void {
    this.area=area;
    if (area!==null) this.enamel.color.set(KEEPSAKE_REWARDS[area].color);
  }
  sync(model:THREE.Group):void {
    const pin=model.getObjectByName('Christmas star pin');
    if(pin) pin.visible=this.area!==null;
  }
  dispose():void { this.geometry.dispose(); this.gold.dispose(); this.enamel.dispose(); }
}
