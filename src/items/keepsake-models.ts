import type * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';
import * as TSL from 'three/tsl';
import type { MeshBasicNodeMaterial } from 'three/webgpu';
import type { NightRender } from '../render/night-material.js';
import { bakedSurface, disposeLoadedScene, loadProjectModel, meshNamed, releaseProjectModel } from '../render/imported-model.js';
import { releaseOnceDrawn } from '../render/memory-budget.js';

/**
 * Each keepsake's own model, in `KEEPSAKES` id order (Oct 14 2026, Ricardo: "optimized models for all collectibles?
 * Instead of the generic looking same model for all of them? And keep the images for the sticker book"): Tripo P2 made
 * each from its own sticker (`keepsake-art.ts`, which the book and the found banner keep), packed small by
 * `scripts/art/compress-keepsakes.mjs`. Quoted literals: the Studio build ships only the paths it finds quoted.
 */
const PATHS: readonly string[] = [
  '@project/assets/models/keepsakes/grannys-thimble.glb',
  '@project/assets/models/keepsakes/lucky-acorn.glb',
  '@project/assets/models/keepsakes/gnomes-red-cap.glb',
  '@project/assets/models/keepsakes/toffee-apple.glb',
  '@project/assets/models/keepsakes/wishbone.glb',
  '@project/assets/models/keepsakes/sextons-key.glb',
  '@project/assets/models/keepsakes/ravens-feather.glb',
  '@project/assets/models/keepsakes/page-of-hymns.glb',
  '@project/assets/models/keepsakes/moth-brooch.glb',
  '@project/assets/models/keepsakes/ginger-star.glb',
  '@project/assets/models/keepsakes/wishing-penny.glb',
  '@project/assets/models/keepsakes/buckets-bell.glb',
  '@project/assets/models/keepsakes/frog-princes-crown.glb',
  '@project/assets/models/keepsakes/silver-spoon.glb',
  '@project/assets/models/keepsakes/glass-marble.glb',
  '@project/assets/models/keepsakes/golden-pear.glb',
  '@project/assets/models/keepsakes/scarecrows-button.glb',
  '@project/assets/models/keepsakes/bee-skep-charm.glb',
  '@project/assets/models/keepsakes/cider-cork.glb',
  '@project/assets/models/keepsakes/mouses-mitten.glb',
  '@project/assets/models/keepsakes/ferry-bell.glb',
  '@project/assets/models/keepsakes/moonstone.glb',
  '@project/assets/models/keepsakes/silk-purse.glb',
  '@project/assets/models/keepsakes/iced-fir.glb',
  '@project/assets/models/keepsakes/hallow-ember.glb',
];

/**
 * What the baked maps cannot say (Tripo's materials are opaque): a glow of its own (`glow` of `tint`, breathing by
 * `pulse`) and a polish (`shine`), by keepsake id. All are uniforms, so every keepsake still shares one shader.
 */
interface Look { glow: number; tint: readonly [number, number, number]; pulse: number; shine: number }
const PLAIN: Look = { glow: 0, tint: [1, 1, 1], pulse: 0, shine: 0 };
const LOOKS: Readonly<Record<number, Look>> = {
  // The glass marble: polished glass catching every light, its swirls faintly lit from within.
  14: { glow: 0.22, tint: [0.75, 0.82, 1], pulse: 0.15, shine: 1.2 },
  // The moonstone: a cold pale shimmer of its own, as in its sticker.
  21: { glow: 0.55, tint: [0.72, 0.84, 1], pulse: 0.35, shine: 0.8 },
  // The Hallow ember: still burning, its cracks breathing.
  24: { glow: 0.9, tint: [1, 0.45, 0.12], pulse: 0.6, shine: 0.2 },
};

/** The baked maps a glTF material carries (a keepsake's own: it owns them once its model leaves the engine's cache). */
const mapsOf = (material: THREE.Material): THREE.Texture[] => {
  const standard = material as THREE.MeshStandardMaterial;
  return [...new Set([standard.map, standard.normalMap, standard.roughnessMap, standard.metalnessMap, standard.aoMap].filter((map): map is THREE.Texture => !!map))];
};

/** A loaded keepsake: its mesh's geometry, material and maps, and how to stand it centred and `size` metres across. */
interface Model { geometry: THREE.BufferGeometry; material: MeshBasicNodeMaterial; maps: THREE.Texture[]; centre: THREE.Vector3; longest: number }

/**
 * The keepsakes' models: one is loaded when it is first wanted (lying free within reach of the Keeper, `get`), kept
 * while it is out in the woods, and let go once found (`release`). Each is a night material on its own baked maps
 * with a warm glow of its own, so a treasure reads in the dark; all share one shader, compiled behind the loading cover
 * on a stand-in (`warm`). Until one has loaded, the golden locket stands in for it (`KeepsakeView`).
 */
export class KeepsakeModels {
  private readonly models = new Map<number, Model>();
  private readonly loading = new Set<number>();
  /** Ones that did not load (a missing file, a dropped connection): their locket stays, and they are not asked for again. */
  private readonly failed = new Set<number>();
  /** Drawn only in the warm-up (`warmed` hides it): the keepsakes' shader compiled on stand-in maps. */
  private readonly warm: THREE.Mesh;
  private readonly warmMaps: THREE.Texture[];
  private disposed = false;

  constructor(private readonly night: NightRender, parent: THREE.Object3D, private readonly world: ENGINE.World | null = null) {
    const pixel = (r: number, g: number, b: number, colour = false): THREE.DataTexture => {
      const texture = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1);
      if (colour) texture.colorSpace = THREE.SRGBColorSpace;
      texture.needsUpdate = true;
      return texture;
    };
    const standIn = new THREE.MeshStandardMaterial({ map: pixel(200, 160, 90, true), normalMap: pixel(128, 128, 255), roughnessMap: pixel(255, 128, 0) });
    this.warmMaps = mapsOf(standIn);
    this.warm = new THREE.Mesh(new THREE.TetrahedronGeometry(0.01), this.material(standIn, 'stand-in', PLAIN));
    this.warm.frustumCulled = false; this.warm.userData.silhouette = false;
    parent.add(this.warm);
  }

  /** The game has drawn everything once behind its cover: the stand-in's work is done. */
  warmed(): void { this.warm.visible = false; }

  /** Keepsake `id`'s model, or null while it loads (asking for it starts the load). */
  get(id: number): Model | null {
    const model = this.models.get(id);
    if (model || this.disposed) return model ?? null;
    if (!this.loading.has(id) && !this.failed.has(id) && PATHS[id]) { this.loading.add(id); void this.load(id); }
    return null;
  }

  /**
   * A copy of keepsake `id` to place, `size` metres across its longest side and centred on its own origin (null until
   * loaded). The caller adds and drops it; the geometry and material stay the models' (never dispose them).
   */
  create(id: number, size: number): THREE.Group | null {
    const model = this.get(id);
    if (!model) return null;
    const pivot = new THREE.Group(), mesh = new THREE.Mesh(model.geometry, model.material), scale = size / model.longest;
    mesh.scale.setScalar(scale);
    mesh.position.copy(model.centre).multiplyScalar(-scale);
    mesh.frustumCulled = false; mesh.userData.silhouette = false;
    releaseOnceDrawn(mesh);
    pivot.add(mesh);
    return pivot;
  }

  /** Found: its model is let go (nothing shows it again). */
  release(id: number): void {
    const model = this.models.get(id);
    if (!model) return;
    this.models.delete(id);
    model.geometry.dispose();
    for (const map of model.maps) map.dispose();
    model.material.dispose();
  }

  private async load(id: number): Promise<void> {
    const path = PATHS[id];
    try {
      const source = await loadProjectModel(path, `Keepsake ${id}`);
      if (this.disposed) { disposeLoadedScene(source); return; }
      const mesh = meshNamed(source, 'Keepsake', `Keepsake ${id}`), geometry = mesh.geometry;
      geometry.computeBoundingBox();
      const box = geometry.boundingBox ?? new THREE.Box3(), size = box.getSize(new THREE.Vector3());
      const baked = mesh.material as THREE.Material;
      const material = this.material(baked, `Keepsake ${id}`, LOOKS[id] ?? PLAIN);
      if (this.world) {
        const proxy = new THREE.Mesh(geometry, material);
        proxy.frustumCulled = false;
        await this.world.precompileForRender(proxy, { wait: true }).catch(() => false);
        if (this.disposed) { material.dispose(); disposeLoadedScene(source); return; }
      }
      this.models.set(id, { geometry, material, maps: mapsOf(baked), centre: box.getCenter(new THREE.Vector3()),
        longest: Math.max(size.x, size.y, size.z, 1e-3) });
    } catch (error) {
      this.failed.add(id);
      console.warn(`Keepsake ${id}'s model did not load; its locket stands in.`, error);
    } finally {
      // (Its geometry and maps live in this view's mesh and material now, or nowhere: the engine's cache lets go.)
      releaseProjectModel(path);
      this.loading.delete(id);
    }
  }

  /**
   * A night material on a keepsake's baked maps: its painted colour, a gloss by how polished and metallic it is, a warm
   * glow so a treasure reads in the dark, and its own `look`.
   */
  private material(source: THREE.Material, what: string, look: Look): MeshBasicNodeMaterial {
    const { albedo, orm, normal } = bakedSurface(source, what);
    const smooth = TSL.float(1).sub(orm.g), metal = orm.b;
    const glow = TSL.uniform(look.glow), tint = TSL.uniform(new THREE.Color(...look.tint)), pulse = TSL.uniform(look.pulse), shine = TSL.uniform(look.shine);
    const breath = TSL.sin(this.night.time.mul(2.3)).mul(pulse).add(1);
    return this.night.createMaterial({ name: `Keepsake ${what}`, albedo: albedo.mul(orm.r.mul(0.35).add(0.65)), normal, roughness:orm.g.clamp(.18,.95), near: true,
      moon: 1.1, candle: 1, rim: 0.45, wrap: 0.3, gloss: smooth.mul(0.9).add(metal.mul(0.6)).add(shine), sharpness: 46,
      emissive: albedo.mul(TSL.float(0.16).add(metal.mul(0.12))).add(albedo.mul(tint).mul(glow).mul(breath)) });
  }

  dispose(): void {
    this.disposed = true;
    for (const id of [...this.models.keys()]) this.release(id);
    this.warm.removeFromParent(); this.warm.geometry.dispose(); (this.warm.material as MeshBasicNodeMaterial).dispose();
    for (const map of this.warmMaps) map.dispose();
  }
}
