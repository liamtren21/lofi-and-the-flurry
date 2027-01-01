// One note per medallion. The fifth hour plays the full phrase.
export const noteRates = [1, 1.12246, 1.25992, 1.49831] as const;
export const chapters = [
  {name:'The Missing Star', clue:'A bell answers from the chapel', report:'With her cart safe and her little ones back, Mor Mus points west. A magpie flew that way with three bell clappers.'},
  {name:'Bells in the Snow', clue:'Follow the tune to Well Lane', report:'When the chapel bells fall silent, someone whistles the next note from the well. Britta knows that whistle. It’s Ingrid.'},
  {name:'Whistle at the Well', clue:'Gunnar has never had a gift', report:'Gunnar took the star to light his window. It woke Julbocken too soon. Ingrid casts on a red scarf with Nystan’s yarn.'},
  {name:'Gunnar’s First Gift', clue:'The sleigh is packed', report:'The Kottar tuck Gunnar’s scarf into the sleigh. As the fourth note rings out, Britta hears a bell racing away across the river.'},
  {name:'A Path Across the River', clue:'', report:''}
] as const;
export class Melody {
  notes=0;
  parcel=false;
  winding=0;
  listening=false;
  begin(hour:number,savedParcel=false){
    this.notes=Math.min(4,Math.max(0,hour-1));
    this.parcel=hour>=5 || (hour===4 && savedParcel);
    this.winding=0;this.listening=false;
  }
  nearTree(keeper:{x:number,z:number}, tree:{x:number,z:number}){
    return Math.hypot(keeper.x-tree.x,keeper.z-tree.z)<=8;
  }
  step(dt:number,playing:boolean,near:boolean){
    if(!this.listening || this.winding>=1)return;
    if(near && playing)this.winding=Math.min(1,this.winding+dt/1.6);
    else this.winding=Math.max(0,this.winding-dt*.35);
  }
}
