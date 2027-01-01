import * as T from 'three';

const tau=Math.PI*2;
type Pen=CanvasRenderingContext2D;
function paper(w:number,h:number){
  const c=document.createElement('canvas');c.width=w;c.height=h;
  const p=c.getContext('2d')!;
  p.lineCap=p.lineJoin='round';
  return p;
}
function ink(p:Pen){
  const t=new T.CanvasTexture(p.canvas);
  t.colorSpace=T.SRGBColorSpace;t.anisotropy=4;
  return t;
}
function note(p:Pen,x:number,y:number,paired=false){
  p.save();p.translate(x,y);
  p.beginPath();p.ellipse(0,0,17,11,-.38,0,tau);p.fill();
  p.lineWidth=5;
  p.beginPath();p.moveTo(14,-4);p.lineTo(14,-76);p.stroke();
  if(paired){
    p.beginPath();p.ellipse(61,-13,17,11,-.38,0,tau);p.fill();
    p.beginPath();p.moveTo(75,-17);p.lineTo(75,-89);p.stroke();
    p.lineWidth=12;p.beginPath();p.moveTo(17,-74);p.lineTo(72,-86);p.stroke();
  }else{
    p.fill(new Path2D('M12 -78 Q44 -59 38 -31 Q33 -53 12 -55Z'));
  }
  p.restore();
}
function spark(p:Pen,x:number,y:number,r:number){
  p.beginPath();
  for(let i=0;i<8;i++){
    const a=i*tau/8,d=i%2?r*.28:r;
    p.lineTo(x+Math.cos(a)*d,y+Math.sin(a)*d);
  }
  p.closePath();p.fill();
}

export function frostCircle(){
  const p=paper(1536,1536);p.translate(768,768);
  const wash=p.createRadialGradient(0,0,0,0,0,766);
  for(const [r,a] of [[0,.04],[.69,.12],[.88,.22],[.972,.42],[1,.09]])
    wash.addColorStop(r,'rgba(255,167,49,'+a+')');
  p.fillStyle=wash;p.fillRect(-768,-768,1536,1536);
  p.strokeStyle='#ffdf81';p.fillStyle='#fff1b5';
  p.shadowColor='#ff9524';p.shadowBlur=14;
  for(const [radius,width] of [[762,7],[733,2.5],[633,2]]){
    p.beginPath();p.arc(0,0,radius,0,tau);p.lineWidth=width;p.stroke();
  }
  for(let i=0;i<48;i++){
    p.save();p.rotate(tau*i/48);p.translate(0,-682);
    if(i%6===0){
      p.lineWidth=5;
      for(let j=0;j<6;j++){
        p.rotate(tau/6);p.beginPath();p.moveTo(0,0);p.lineTo(0,-40);
        p.moveTo(-11,-28);p.lineTo(0,-18);p.lineTo(11,-28);p.stroke();
      }
    }else if(i%6===3){p.save();p.scale(.68,.68);note(p,-9,24,true);p.restore();}
    else spark(p,0,0,i%2?7:14);
    p.restore();
  }
  return ink(p);
}
