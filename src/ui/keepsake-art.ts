/** Illustrated keepsakes, in KEEPSAKES id order. Image paths live in the engine-resolved shared theme. */
const stickers = [
  'grannys-thimble',
  'lucky-acorn',
  'gnomes-red-cap',
  'toffee-apple',
  'wishbone',
  'sextons-key',
  'ravens-feather',
  'page-of-hymns',
  'moth-brooch',
  'ginger-star',
  'wishing-penny',
  'buckets-bell',
  'frog-princes-crown',
  'silver-spoon',
  'glass-marble',
  'golden-pear',
  'scarecrows-button',
  'bee-skep-charm',
  'cider-cork',
  'mouses-mitten',
  'ferry-bell',
  'moonstone',
  'silk-purse',
  'iced-fir',
  'hallow-ember',
] as const;

/** Trusted markup shared by the sticker book and pickup announcement; captions carry the accessible name. */
export const KEEPSAKE_ART: readonly string[] = stickers.map(name =>
  `<span class="cc-keepsake-picture cc-keepsake-${name}" aria-hidden="true"></span>`);

/** A keepsake still to find. */
export const KEEPSAKE_UNKNOWN = '<span class="winter-mystery" aria-hidden="true"></span>';
