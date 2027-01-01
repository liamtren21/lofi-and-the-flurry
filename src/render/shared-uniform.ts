import * as TSL from 'three/tsl';

/**
 * A uniform (or uniform array) every object drawn with it reads the same: put in the shared render group, it is written
 * once per render pass, and only when its value changed. In three's default per-object group every drawn object carried
 * its own copy, checked and written again each pass of every frame (Oct 16 2026 perf review: over 300 of a phone's 510
 * buffer writes a frame). Never for a value that differs from one object to the next (`onObjectUpdate`, per mesh). Only
 * for a set many materials read: each mix of shared uniforms a material reads is a buffer of its own, so sharing a small
 * system's few (the thorns', the Keeper's, the mask's) split the render group and wrote more, not less.
 */
export function shared<T extends { setGroup(group: typeof TSL.renderGroup): unknown }>(node: T): T {
  node.setGroup(TSL.renderGroup);
  return node;
}
