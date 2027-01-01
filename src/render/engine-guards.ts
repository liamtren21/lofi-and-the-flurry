import type * as ENGINE from '@gnsx/genesys.js';
import type * as THREE from 'three';


const observedRenderers = new WeakSet<ENGINE.Renderer>();

/**
 * Caches Genesys viewport CSS dimensions behind a `ResizeObserver` so `ENGINE.Renderer.getWindowSize()`
 * never triggers per-frame `clientWidth` / `clientHeight` layout reads during `GameLoop.tick`.
 */
export function ensureObservedRendererSize(world: ENGINE.World): void {
  const renderer = world.gameLoop?.renderer;
  const container = world.gameContainer;
  if (!renderer || !container || observedRenderers.has(renderer) || typeof ResizeObserver === 'undefined') return;

  const getWindowSize = renderer.getWindowSize;
  const destroy = renderer.destroy;
  const hadOwnSize = Object.prototype.hasOwnProperty.call(renderer, 'getWindowSize');
  const hadOwnDestroy = Object.prototype.hasOwnProperty.call(renderer, 'destroy');
  let size = getWindowSize.call(renderer);
  let disposed = false;
  const refresh = (): void => {
    if (!disposed) size = getWindowSize.call(renderer);
  };
  const observer = new ResizeObserver(refresh);
  observer.observe(container, { box: 'border-box' });

  if (typeof window !== 'undefined') {
    window.addEventListener('resize', refresh, true);
    window.addEventListener('pageshow', refresh);
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', refresh);
  }
  renderer.getWindowSize = () => ({ width: size.width, height: size.height });
  renderer.destroy = function (): void {
    if (disposed) return;
    disposed = true;
    observer.disconnect();
    if (typeof window !== 'undefined') {
      window.removeEventListener('resize', refresh, true);
      window.removeEventListener('pageshow', refresh);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', refresh);
    }
    if (hadOwnSize) this.getWindowSize = getWindowSize;
    else delete (this as Partial<ENGINE.Renderer>).getWindowSize;
    if (hadOwnDestroy) this.destroy = destroy;
    else delete (this as Partial<ENGINE.Renderer>).destroy;
    destroy.call(this);
  };
  observedRenderers.add(renderer);
}

/**
 * Installs a `sleeping` `WeakSet` guard on `root.updateMatrixWorld` so hidden direct children (`!child.visible`, such
 * as inactive LOD meshes) are skipped each frame and force-updated (`force || woke`) the frame they become visible.
 */
export function installVisibleChildMatrixWalk(root: THREE.Object3D): void {
  const sleeping = new WeakSet<THREE.Object3D>();
  root.updateMatrixWorld = function updateVisibleChildren(this: THREE.Object3D, force?: boolean): void {
    if (this.matrixAutoUpdate) this.updateMatrix();
    let childForce = Boolean(force);
    if (this.matrixWorldNeedsUpdate || childForce) {
      if (this.matrixWorldAutoUpdate) {
        if (this.parent === null) this.matrixWorld.copy(this.matrix);
        else this.matrixWorld.multiplyMatrices(this.parent.matrixWorld, this.matrix);
      }
      this.matrixWorldNeedsUpdate = false;
      childForce = true;
    }
    for (const child of this.children) {
      if (!child.visible) {
        sleeping.add(child);
        continue;
      }
      const woke = sleeping.delete(child);
      if (child.matrixWorldAutoUpdate || childForce || woke) child.updateMatrixWorld(childForce || woke);
    }
  };
}
