import type { Sound } from './sounds.js';
import type { CombatClip } from './combat-clips.js';
import type { cuts } from './varco-cuts.js';

export type Take=keyof typeof cuts;
type Mix=readonly [Take,number,number,number]; // sample, gain, rate, minimum gap
export const villageSounds:Record<Sound,Mix>={
  chirp:['pip',.41,1,.26], join:['pip',.55,1.14,.26], throw:['throw',.68,1,.08],
  land:['snow',.61,1.16,.07],snuff:['puff',.55,1,.11],relight:['flame',.46,1.25,.16],
  pickup:['parcel',.64,1,.1],deliver:['parcel',.7,.9,.14],hatch:['spring',.48,1.15,.13],
  taken:['loose',.55,1,.12],step:['cobble',.62,1,.09],hiss:['puff',.42,1.1,.24],
  chitter:['ratchet',.39,1.08,.25],shriek:['magpie',.28,1.12,.75],
  toll:['chapel',.53,.86,.55],ui:['click',.24,1,.055],nothrow:['block',.38,1.2,.24],
  cling:['loose',.5,1.22,.1],howl:['whirl',.44,.73,1],gust:['brush',.58,.67,.31],
  crackle:['crackle',.5,.95,.18],kindled:['flame',.48,1,.15],splash:['water',.67,.89,.1],
  sizzle:['brush',.43,1.31,.22],beacon:['flame',.66,.71,.38],click:['clock',.63,1,.065],
  tread:['snow',.72,1,.095],rustle:['brush',.35,1.43,.25],swish:['wing',.39,1.15,.17],
  plank:['plank',.59,1,.1],wade:['water',.58,1.15,.11],patter:['snow',.35,1.8,.11],
  pop:['loose',.49,1.21,.08],zip:['throw',.51,1.28,.09],swoop:['wing',.65,1.05,.15],
  suck:['whirl',.39,1.2,.2],stinger:['block',.52,.74,.4],boing:['spring',.54,1,.15],
  fanfare:['star',.35,.66,.7],chime:['magic',.56,1,.04],triad:['star',.39,.75,.3],
  caw:['magpie',.35,1,.55],flap:['wing',.48,1,.15],thud:['straw',.61,.9,.12],
  inhale:['whirl',.45,.86,.42],vortex:['whirl',.5,.79,.44],puff:['puff',.62,1,.12],
  squawk:['magpie',.32,.93,.58],dive:['throw',.58,.73,.14]
};
export const combatFoley:Partial<Record<CombatClip,Mix>>={
  'straw-hit':['straw',.85,1.1,.09],'straw-sweep':['brush',.7,.8,.18],
  'straw-slam':['straw',.86,.71,.35],'smoke-repel':['whirl',.62,1,.16],
  'brood-pop':['loose',.85,1.21,.12]
};

