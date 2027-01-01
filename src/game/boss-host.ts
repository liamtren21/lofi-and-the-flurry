import type {NightWorld} from './night-world.js';
import type {Hud} from '../ui/hud.js';
import type {FollowCamera} from '../camera/follow-camera.js';
import type {Narrator} from '../story/narrator.js';
import type {Cutscene,SceneKit} from '../cinematic/cutscene.js';
export interface BossHost{
  world:NightWorld;
  view:FollowCamera;
  hud:Hud;
  narrator:Narrator;
  kit():SceneKit;
  play(scene:Cutscene):void;
  hitStop(seconds:number,scale:number,ease?:boolean):void;
  resetTime():void;
}
