import { Sequence } from './sequence.js';
import { breathe, easeInOut, track, type Vec } from './shot.js';
import { fader, graded, nearestHeading, type SceneKit } from './cutscene.js';
import { dawnAtHome, sleepersAtJack } from './story-scenes.js';
import { LOOKS } from './grade.js';
import type { ForestMap } from '../world/forest-map.js';



/** A lens heading round (x, z) from which a lens `distance` out stands clear and sees it (nearest `prefer`). */
function openHeading(map: ForestMap, x: number, z: number, distance: number, prefer: number): number {
  return nearestHeading(prefer, 12, a => {
    const lx = x + Math.sin(a) * distance, lz = z + Math.cos(a) * distance;
    return map.isClear(lx, lz, 1.1) && !map.inRiver(lx, lz, 0.8) && map.lineClear(lx, lz, x, z, 0.5);
  });
}

export function creditsScene(kit:SceneKit, _photos:readonly string[]=[]):Sequence {
  const seq=Object.assign(new Sequence(),{name:'credits'});
  graded(seq,kit);
  const {world,stage,cinema}=kit,map=world.map;
  const jack=map.hearth,jackY=map.ground(jack.x,jack.z);
  const end=7;
  seq.cue({at:.62,start:()=>{if(!seq.skipping)kit.sfx?.detail('star',.15,.83);}});
  seq.cue({at:0,start:()=>{
    kit.grade.to(LOOKS.sunrise,.01);
    dawnAtHome(stage);sleepersAtJack(stage);
  }});
  fader(seq,kit,1,0,1);
  seq.cue({at:.45,length:end-.45,start:()=>cinema?.setGreeting(true),end:()=>cinema?.setGreeting(false)});
  const front = openHeading(map, jack.x, jack.z, 13, 0.2), rise: Vec[] = [0, 1].map(k => {
    const d = 13 + k * 4;
    return [jack.x + Math.sin(front) * d, jackY + 2.2 + k * 5.5, jack.z + Math.cos(front) * d];
  });
  seq.shot(0, end, breathe(track(rise, [[jack.x, jackY + 2.6, jack.z], [jack.x, jackY + 4.2, jack.z]], [0.9, 1.02], easeInOut), 0.02));
  // (The report comes up over this last frame, held: no fade to black between, or the morning would pop back behind it.)
  seq.cue({ at: end, start: () => { kit.grade.landing = LOOKS.sunrise; } });
  return seq;
}
