import {houseKind} from './house-plan.js';
import type {HouseSpot} from './props.js';
export const winterSize = {cottage:5, timber:8.45, thatch:5.55, chapel:10.4};
export function winterScale(p:HouseSpot){
 const k=houseKind(p);
 return winterSize[k]*p.width/({cottage:4,thatch:4.15,timber:4.5}[k]);
}
export const doorOffset={cottage:-.118,thatch:-.224,timber:-.113};
