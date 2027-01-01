import {safeGraphics} from './render/device-tier.js';
import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';
import { CandleCrewGame } from './candle-crew.js';
import { BootScreen } from './ui/boot-screen.js';
import { ensureObservedRendererSize } from './render/engine-guards.js';
import { fulfilFrame } from './ui/capture.js';

@ENGINE.GameClass()
class CandleCrewGameMode extends ENGINE.GameMode {
  override initialize(options?: ENGINE.GameModeOptions): void {
    // The base controller passes every key and button on: the game's own input handler drives the Keeper. No
    // pointer lock: the cursor is the aim, and a locked pointer would freeze it after the first click.
    super.initialize({ ...options, playerControllerFactory: async () => ENGINE.PlayerController.create({ noPointerLock: true }) });
  }
}

class CandleCrewGameLoop extends ENGINE.BaseGameLoop {
  constructor(container: HTMLElement, options: Partial<ENGINE.BaseGameLoopOptions>) {
    super(container, options);
    // The loading cover paints now, before the World or any UI exists, and lifts once the title is ready.
    if (!this.headless && typeof document !== 'undefined') new BootScreen(container);
  }

  protected override setupWorldAfterCreation(): void {
    super.setupWorldAfterCreation();
    const world = this.getWorld();
    if (!world) return;
    ensureObservedRendererSize(world);
    // The night does its own lighting in every material: no tone mapping, sRGB out. Post-processing starts off here and
    // `installFinish` (render/finish.ts) turns it on with the candle finish once the pipeline exists.
    world.setPostProcessingEnabled(false);
    const renderer = world.getRenderer();
    if (renderer) {
      renderer.toneMapping = THREE.NoToneMapping;
      renderer.toneMappingExposure = 1;
      (renderer as typeof renderer & { outputColorSpace: THREE.ColorSpace }).outputColorSpace = THREE.SRGBColorSpace;
      renderer.shadowMap.enabled = false;
    }
    if (!world.getNode(CandleCrewGame)) world.add(CandleCrewGame.create({ name: 'Kottar' }));
  }

  protected override tick(tickTime: ENGINE.TickTime): void {
    super.tick(tickTime);
    // The share card's photo: copied in the same task that rendered it, before the canvas is presented.
    fulfilFrame(this.getWorld()?.getRenderer()?.domElement);
  }
}

export function main(container: HTMLElement, options?: Partial<ENGINE.BaseGameLoopOptions>): ENGINE.IGameLoop {
  return new CandleCrewGameLoop(container, {
    ...options,
    // Kottar runs its own resolution governor (`QualityGovernor`), so keep Genesys's tier watchdog off unless asked.
    qualityWatchdog: options?.qualityWatchdog ?? false,
    defaultGameModeClass: CandleCrewGameMode,
    backgroundColor: new THREE.Color('#05060a'),
    gravity: new THREE.Vector3(0, -9.81, 0),
    debugUIMode: 'none',
    // WebGPU draws the scene through the finish pipeline, whose scene pass is never multisampled (the finish smooths
    // edges itself), so a multisampled canvas would only cost memory and resolve bandwidth. Keep Three's standard
    // drawing pipeline: static buffers are released from JS RAM once uploaded (render/memory-budget.ts) to fit iOS
    // Safari's tab budget without meshlet storage-buffer duplication. The classic WebGL renderer runs without
    // post-processing and needs its own multisampled edges.
    rendererOptions: {
      ...options?.rendererOptions,
      rendererType: 'auto',
      webgpu: {
        ...options?.rendererOptions?.webgpu,
        forceWebGL: safeGraphics || options?.rendererOptions?.webgpu?.forceWebGL,
        antialias: false,
        asyncPipelines: options?.rendererOptions?.webgpu?.asyncPipelines ?? true,
        drawingPipeline: options?.rendererOptions?.webgpu?.drawingPipeline ?? 'standard',
      },
      webgl: { ...options?.rendererOptions?.webgl, antialias: true },
    },
    // Touch controls are the game's own (a floating stick and throw taps), not the engine's joysticks.
    virtualJoystickOptions: { enabled: false },
  });
}
