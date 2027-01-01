type Mode='walk'|'mini'|'carry'
interface Gait {stance:number;stride:number;lean:number;elbowDelay:number;wristDelay:number;arm:number;run:number}
export function gaitSpec(leg:number, mode:Mode, pace?:number):Gait
export function movingGait(leg:number, mode:Mode, speed:number,rate?:number):Gait & {hz:number}
export function gaitFrame(u:number,g:Gait,thigh:number,shin:number,width:number,rot:Record<string,number[]>):number
