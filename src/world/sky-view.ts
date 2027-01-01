import * as THREE from 'three';
import * as TSL from 'three/tsl';
import { MeshBasicNodeMaterial, type Node } from 'three/webgpu';
import { MOON_DIRECTION, type NightRender } from '../render/night-material.js';

import { finish } from '../render/finish.js';

const MOON_RADIUS = 0.043;
const RADIUS = 200;

/**
 * The night sky on a dome that follows the camera: deep blue overhead, paler toward the horizon, a big full moon
 * with a halo, moonlit clouds, stars, and a dark ragged treeline all round. At dawn it warms to rose and gold and
 * the stars and moon fade. The horizon meets the fog colour, so the far woods melt into it.
 */
export class SkyView {
  readonly mesh: THREE.Mesh;
  private readonly material: MeshBasicNodeMaterial;
  

  constructor(private readonly night: NightRender, parent: THREE.Object3D) {
    
    const geometry = new THREE.SphereGeometry(RADIUS, 48, 24);
    this.material = new MeshBasicNodeMaterial({ name: 'Night sky', side: THREE.BackSide, depthWrite: false });
    this.material.toneMapped = false; this.material.fog = false;
    this.material.colorNode = this.skyColor(night);
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.name = 'Night sky';
    this.mesh.frustumCulled = false;
    // Drawn after the scene, behind its depth: only the sky that shows between the trees is shaded (drawn first, its
    // clouds and stars were worked out for every pixel and then painted over).
    this.mesh.renderOrder = 2;
    parent.add(this.mesh);
  }

  private skyColor(night: NightRender): Node<'vec3'> {
    return TSL.Fn(() => {
      const direction = TSL.normalize(TSL.positionLocal).toVar('skyDirection');
      const up = direction.y;
      const dawn = night.dawn;
      // Gradient: the fog colour at the horizon (so the woods fade into it), deep blue overhead.
      const zenith = TSL.mix(TSL.vec3(0.028, 0.026, 0.105), TSL.vec3(0.25, 0.3, 0.5), dawn);
      const horizon = TSL.mix(TSL.vec3(0.165, 0.116, 0.245), TSL.vec3(0.95, 0.55, 0.42), dawn);
      let color: Node<'vec3'> = TSL.mix(horizon, zenith, TSL.pow(up.max(0), 0.55));
      // The moon: an ivory disc with amber seas, a tight halo and a wide hazy glow.
      const moon = TSL.vec3(MOON_DIRECTION.x, MOON_DIRECTION.y, MOON_DIRECTION.z);
      const facing = TSL.dot(direction, moon).toVar('skyMoonFacing');
      const disc = TSL.smoothstep(Math.cos(MOON_RADIUS * 1.04), Math.cos(MOON_RADIUS * 0.96), facing);
      const across = direction.sub(moon.mul(facing)).mul(1 / MOON_RADIUS);
      const seas = TSL.mx_noise_float(across.mul(1.6).add(3.1)).mul(0.5).add(0.5);
      const moonLight = TSL.float(1).sub(dawn.mul(0.75));
      const moonFace = TSL.mix(TSL.vec3(1.24, .91, .52), TSL.vec3(.94, .63, .35), TSL.smoothstep(0.45, 0.75, seas));
      const halo = TSL.pow(facing.max(0), 700).mul(0.7).add(TSL.pow(facing.max(0), 50).mul(0.16));
      // Clouds: soft drifting banks low in the sky, lit silver on the moon's side.
      const flat = direction.xz.div(up.max(0.04).add(0.12));
      const drift = TSL.vec2(night.time.mul(0.004), night.time.mul(0.0015));
      const billow = TSL.mx_fractal_noise_float(TSL.vec3(flat.mul(0.9).add(drift), 1.7), 4, 2, 0.5);
      const cloud = TSL.smoothstep(0.02, 0.38, billow).mul(TSL.smoothstep(0.02, 0.12, up)).mul(TSL.float(1).sub(TSL.smoothstep(0.35, 0.75, up)));
      const silver = TSL.pow(facing.max(0), 6).mul(0.3).add(0.08);
      const cloudColor = TSL.mix(TSL.vec3(.06,.048,.13).add(TSL.vec3(.5,.225,.21).mul(silver)), TSL.vec3(0.9, 0.62, 0.62), dawn);
      // Stars: one per cell at most, twinkling, gone near the horizon, behind clouds and at dawn.
      const grid = TSL.vec2(TSL.atan(direction.x, direction.z).mul(70), up.mul(140));
      const cell = grid.floor(), seed = TSL.hash(cell.x.add(cell.y.mul(331)));
      const spot = grid.fract().sub(TSL.vec2(seed, TSL.hash(seed.mul(37.1))).mul(0.6).add(0.2)).length();
      const twinkle = TSL.sin(night.time.mul(TSL.float(1.5).add(seed.mul(3))).add(seed.mul(40))).mul(0.35).add(0.65);
      const star = TSL.step(0.93, seed).mul(TSL.float(1).sub(TSL.smoothstep(0.02, 0.09, spot))).mul(twinkle)
        .mul(TSL.smoothstep(0.08, 0.3, up)).mul(TSL.float(1).sub(cloud)).mul(TSL.float(1).sub(dawn));
      color = color.add(TSL.vec3(1,.85,.63).mul(star.mul(0.9)));
      color = color.add(TSL.vec3(1.0, .54, .22).mul(halo).mul(moonLight));
      color = TSL.mix(color, cloudColor, cloud.mul(0.85));
      color = TSL.mix(color, moonFace.mul(moonLight), disc.mul(TSL.float(1).sub(cloud.mul(0.3))));
      // A slow curtain of northern light behind the ridge, strongest to the north.
      const driftAngle = night.time.mul(.032);
      const wave = direction.x.mul(6).add(direction.z.mul(2.8)).add(driftAngle);
      const ribbon = up.sub(.26).sub(TSL.sin(wave).mul(.062)).sub(TSL.sin(wave.mul(2.7)).mul(.027));
      const band = TSL.smoothstep(-.036,.018,ribbon).mul(TSL.float(1).sub(TSL.smoothstep(.018,.23,ribbon)));
      const shimmer = TSL.sin(wave.mul(17).add(driftAngle)).mul(.048).add(.95);
      const tint = TSL.mix(TSL.vec3(.22,.095,.055),TSL.vec3(.124,.054,.158),TSL.smoothstep(.015,.18,ribbon));
      color = color.add(tint.mul(band).add(TSL.vec3(.105,.066,.028).mul(TSL.smoothstep(0,.034,ribbon.abs()).oneMinus())).mul(shimmer).mul(direction.z.negate().mul(.34).add(.56)).mul(dawn.oneMinus()).mul(disc.oneMinus()));
      // Snow line above the three wooded ridges, uninterrupted across the dome seam.
      const axis=TSL.vec2(direction.x,direction.z).normalize();
      const granite=TSL.mx_noise_float(TSL.vec3(axis.mul(7),1.7));
      const cirque=TSL.mx_noise_float(TSL.vec3(axis.mul(23),5.2)).abs();
      const summit=granite.mul(.094).sub(cirque.mul(.132)).add(.233);
      const depth=summit.sub(up);
      const facet=TSL.sin(axis.x.mul(29).add(axis.y.mul(22)).add(up.mul(9))).mul(.5).add(.5);
      const snowLine=TSL.smoothstep(.007,.085,depth.add(cirque.mul(.094)).sub(facet.mul(.037))).oneMinus();
      const peak=TSL.mix(TSL.vec3(.146,.124,.226),TSL.vec3(.44,.416,.527),snowLine.mul(facet.mul(.55).add(.45)));
      color=TSL.mix(color,peak,TSL.smoothstep(-.008,.009,depth).mul(.78).mul(disc.oneMinus()));
      // Three overlapping distances: hazy violet hills, a lower wooded ridge and a dark broken treeline. They are far
      // beyond the focus, so their edges go as soft as the far woods do (the depth of field cannot read them: the sky
      // writes no depth); the farthest the softest.
      const around = TSL.atan(direction.x, direction.z), defocus = finish.blur.mul(finish.farBlur.z);
      // Twilight haze catches the moon on the high passes, fading down into spruce shadows.
      const moonHaze = TSL.pow(facing.max(0), 28).mul(dawn.oneMinus());
      for (const [frequency, height, amplitude, red, green, blue, soften, haze] of [
        [3, 0.115, 0.09, 0.126, 0.081, 0.177, 0.055, 1],
        [6, 0.073, 0.065, 0.067, 0.050, 0.112, 0.045, 0.48],
        [10, 0.035, 0.038, 0.027, 0.028, 0.056, 0.036, 0.14],
      ]) {
        const hills = TSL.mx_noise_float(TSL.vec3(TSL.cos(around).mul(frequency), TSL.sin(around).mul(frequency), frequency)).mul(amplitude).add(height);
        // Narrow fir tips interrupt the ridge instead of one smooth strip along the horizon.
        const spacing = around.mul(frequency * 13).add(TSL.sin(around.mul(7)).mul(2.4));
        const stature = TSL.mx_noise_float(TSL.vec3(TSL.cos(around).mul(frequency * 6), TSL.sin(around).mul(frequency * 6), 3)).mul(0.012).add(0.021);
        // (Out of focus, the fir tips melt into the ridge instead of standing out as sharp spikes.)
        const firs = TSL.pow(TSL.abs(TSL.sin(spacing)), TSL.float(11).sub(defocus.mul(7))).mul(stature).mul(TSL.float(1).sub(defocus.mul(0.45)));
        const edge = defocus.mul(soften).add(0.0015);
        const line = hills.add(firs), coverage = TSL.float(1).sub(TSL.smoothstep(line.sub(edge), line.add(edge.mul(0.6)), up));
        const crest = TSL.smoothstep(0, 0.064, hills.sub(up)).oneMinus();
        const dusk = TSL.vec3(red, green, blue)
          .add(TSL.vec3(.041, .029, .044).mul(crest.mul(haze)))
          .add(TSL.vec3(.135, .062, .027).mul(moonHaze.mul(haze).mul(crest.mul(.65).add(.35))));
        const silhouette = TSL.mix(dusk, TSL.vec3(.22, .14, .20).mul(.55 + .45 * haze), dawn);
        color = TSL.mix(color, silhouette, coverage);
      }
      return color;
    })() as Node<'vec3'>;
  }

  /** Keep the dome centred on the eye. */
  update(camera: THREE.Camera): void { this.mesh.position.copy(camera.position);  }

  dispose(): void { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.material.dispose();  }
}
