import type * as ENGINE from '@gnsx/genesys.js';

interface Backend {
  device?: { queue: { onSubmittedWorkDone(): Promise<void> } };
  gl?: WebGL2RenderingContext;
}

/** Polls a fence each frame instead of blocking: WebGL has no promise for "the GPU caught up". */
function fence(gl: WebGL2RenderingContext): Promise<void> {
  const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!sync) return Promise.resolve();
  gl.flush();
  return new Promise(resolve => {
    const poll = (): void => {
      const status = gl.isContextLost() ? gl.WAIT_FAILED : gl.clientWaitSync(sync, 0, 0);
      if (status === gl.TIMEOUT_EXPIRED) { setTimeout(poll, 16); return; }
      if (!gl.isContextLost()) gl.deleteSync(sync);
      resolve();
    };
    poll();
  });
}

/** True when the world's renderer is running on a WebGPU device (supporting `StorageInstancedBufferAttribute` in vertex shaders). */
export function hasWebGPUStorage(world: ENGINE.World | null | undefined): boolean {
  const backend = (world?.getRenderer()?.asWebGPU() as { backend?: Backend } | null)?.backend;
  return Boolean(backend?.device);
}

/**
 * Resolves once the GPU has really finished everything drawn so far. On a first visit the shaders
 * compile in the GPU process while the page keeps queuing frames, so counting frames is not enough.
 */
export async function gpuSettled(world: ENGINE.World, limit: number): Promise<void> {
  const backend = (world.getRenderer()?.asWebGPU() as { backend?: Backend } | null)?.backend;
  const done = backend?.device ? backend.device.queue.onSubmittedWorkDone() : backend?.gl ? fence(backend.gl) : Promise.resolve();
  await Promise.race([done.catch(() => undefined), new Promise(resolve => setTimeout(resolve, limit))]);
}
