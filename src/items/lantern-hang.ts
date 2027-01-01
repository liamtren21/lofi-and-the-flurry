/** The imported post's base and pane centre, shared with the light field and particle targets. */
const size=2.55;
export const LANTERN_HANG = { size, origin:.49*size-.032, out:0, flame:.725*size-.032, floor:.65*size-.032, floorHalf:.26 } as const;

/** The turn of a post (and its lantern), a little different for each. */
export const postYaw = (id: number): number => ((id * 0.37) % 0.6) - 0.3;
