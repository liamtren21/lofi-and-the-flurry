import * as T from 'three';

// UVs follow one continuous strip, including the two curved folds over the presents.
export function makeScarf(){
  const cloth=document.createElement('canvas');
  cloth.width=384;cloth.height=1536;
  const ctx=cloth.getContext('2d')!;
  ctx.fillStyle='#96122a';ctx.fillRect(0,0,384,1536);
  for(let j=0;j<128;j++)for(let i=0;i<32;i++){
    const x=i*12,y=j*12;
    ctx.lineCap='round';ctx.lineWidth=5;
    ctx.strokeStyle=[7,10,117,120].includes(j)?'#ffe6b5':(j+i)%3?'#c8343e':'#bc2537';
    ctx.beginPath();ctx.moveTo(x+1,y);ctx.lineTo(x+6,y+9);ctx.lineTo(x+11,y);ctx.stroke();
  }
  ctx.fillStyle='#ffe6b5';ctx.textAlign='center';ctx.font='bold 79px Georgia';
  ctx.fillText('Gunnar',192,1355,338);
  
  const map=new T.CanvasTexture(cloth);map.colorSpace=T.SRGBColorSpace;
  const path=new T.CatmullRomCurve3([[-.56,.63],[-.56,.87],[-.48,.93],[0,1.059],[.48,.93],[.56,.87],[.56,.63]].map(([x,y])=>new T.Vector3(x,y,0)));
  const g=new T.PlaneGeometry(1,1,16,64),p=g.getAttribute('position'),rgb:number[]=[];
  for(let j=0;j<=64;j++){
    const a=path.getPointAt(j/64),d=path.getTangentAt(j/64);
    for(let i=0;i<=16;i++){
      const fold=.009*Math.cos(i*1.17);
      p.setXYZ(j*17+i,a.x-fold*d.y,a.y+fold*d.x,.05+(8-i)*.027);
      const v=.64+.27*d.x+fold*8;
      rgb.push(v,v,v);
    }
  }
  g.setAttribute('color',new T.Float32BufferAttribute(rgb,3));g.computeVertexNormals();
  return new T.Mesh(g,new T.MeshBasicMaterial({map,vertexColors:true,side:T.DoubleSide}));
}
