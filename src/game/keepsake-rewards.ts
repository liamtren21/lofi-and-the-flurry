
import { KEEPSAKES } from '../items/keepsake-plan.js';
import { Durable } from '../util/store.js';

/** Region-completion cosmetics only: these never change combat or crew strength. */
export const KEEPSAKE_REWARDS = [
  { name: 'Hearth amber', color: '#ffb74f' },
  { name: 'Moonlit amethyst', color: '#c194ff' },
  { name: 'Wishing jade', color: '#72dfb3' },
  { name: 'Harvest ruby', color: '#ff7381' },
  { name: 'Glacier opal', color: '#8acfff' },
] as const;

export function regionComplete(found: ReadonlySet<number>, area: number): boolean {
  const spots = KEEPSAKES.filter(spot => spot.area === area);
  return spots.length > 0 && spots.every(spot => found.has(spot.id));
}

/** The charm worn (its part of the woods; null: none). A blocked store keeps this visit's choice. */
const store = new Durable<number | null>('lofi.valley.pin.1');

export function loadCharm(found: ReadonlySet<number>): number | null {
  const area = store.load(value => typeof value === 'number' && Number.isInteger(value) ? value : null);
  return area !== null && regionComplete(found, area) ? area : null;
}

export function saveCharm(area: number | null, found: ReadonlySet<number>): void {
  store.save(area !== null && regionComplete(found, area) ? area : null);
}
