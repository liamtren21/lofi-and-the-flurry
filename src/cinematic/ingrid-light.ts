import type { Actors } from './actors.js';
import type { NightWorld } from '../game/night-world.js';
import { splatAt } from '../light/light-field.js';

function light(world: NightWorld, x: number, y: number, z: number, radius: number, intensity: number): void {
    if (intensity <= 0.01) return;
    const splat = splatAt(world.glows, world.glowCount);
    // (Its height above the ground, as every light's: a world height lifted it metres too high on the hills.)
    splat.x = x; splat.y = Math.max(0.05, y - world.map.ground(x, z)); splat.z = z; splat.radius = radius; splat.intensity = intensity;
    world.glowCount++;
  }

export function lightIngrid(actors: Actors, world: NightWorld, time: number): void {
    world.glowCount = 0;
    const pose=actors.granny, door=pose.door;
    if(pose.shown && pose.lantern>0){
      const flicker=.88+Math.sin(time*11)*.06+Math.sin(time*23)*.04;
      light(world,pose.x,world.map.ground(pose.x,pose.z)+1.1,pose.z,4.2,pose.lantern*.65*flicker);
    }
    if(door.shown)light(world,door.x+Math.sin(door.yaw)*.8,world.map.ground(door.x,door.z)+1.1,door.z+Math.cos(door.yaw)*.8,4.5,door.glow*.7);
  }

