export const names={Fir:'Old Fir',Kyrkskatan:'Kyrkskatan',Nystan:'Nystan',Julbocken:'Julbocken',Britta:'Britta',Gunnar:'Gunnar',Ekorre:'Ekorre',MorMus:'Mor Mus',Ingrid:'Ingrid'} as const;
export type SpeakerId=keyof typeof names;
// Ingrid tells the story through the globe. Quoted replies have their own cue.
const cast:Record<string,SpeakerId[]>={
  'night.start.3':['Britta'],
  'night.start.4':['Britta'],
  'night.start.5':['Britta'],
  'night.start.2':['Britta'],
  'night.start.2.solved':['Britta'],
  'night.start.4.solved':['Britta'],
  'story.reunion':['Ingrid'],
  'story.reunion.where':['Ingrid'],
  'story.mimic.1':['Ingrid']
};
export function dialogueRows(id:string,rows:readonly string[],channel:string){
  let current:SpeakerId=channel==='snuffer'||channel==='afar'||id.startsWith('snuffer.')?'Gunnar':'Ingrid';
  return rows.map((text,i)=>{
    const prefix=text.match(/^(Fir|Nystan|Kyrkskatan|Julbocken|Britta|Ekorre|Mor Mus|Gunnar|Ingrid):\s*/);
    current=prefix?prefix[1].replace(' ','') as SpeakerId:cast[id]?.[i]??current;
    return {speaker:current,text:text.slice(prefix?.[0].length??0)};
  });
}
