// Allowed values for every item field, plus sensible defaults per sub-type so tagging takes fewer taps.

export const CATEGORIES = ['Top', 'Bottom', 'Shoes'];

export const SUB_TYPES = {
  Top: ['t-shirt', 'polo', 'shirt', 'sweater'],
  Bottom: ['jeans', 'trousers', 'chinos'],
  Shoes: ['sneakers', 'loafers', 'derbies', 'oxfords', 'boots'],
};

export const OCCASIONS = ['Business Formal', 'Business Casual', 'Pub Dinner', 'Weekend Casual'];
export const PATTERNS = ['solid', 'checks', 'stripes', 'print', 'graphic'];
export const PATTERN_SCALES = ['subtle', 'bold'];
export const FABRICS = ['cotton', 'linen', 'denim', 'wool', 'knit', 'blend', 'leather', 'suede', 'canvas'];
export const SEASONS = ['all-season', 'warm', 'cool'];
export const TONES = ['light', 'dark'];
export const FITS = ['regular', 'relaxed', 'slim'];
export const SLEEVES = ['short', 'long'];

/** Wears before the item goes to the laundry basket (shoes never do). */
export const WEARS_BEFORE_WASH = {
  't-shirt': 1, polo: 1, shirt: 1, sweater: 1,
  jeans: 4, trousers: 2, chinos: 2,
  sneakers: Infinity, loafers: Infinity, derbies: Infinity, oxfords: Infinity, boots: Infinity,
};

/** Filled into empty fields when a sub-type is picked; every value stays editable. */
export const SUB_TYPE_DEFAULTS = {
  't-shirt': { fabric: 'cotton', sleeve: 'short', season: 'all-season', formality: ['Pub Dinner', 'Weekend Casual'] },
  polo: { fabric: 'cotton', sleeve: 'short', season: 'all-season', formality: ['Business Casual', 'Pub Dinner', 'Weekend Casual'] },
  shirt: { fabric: 'cotton', sleeve: 'long', season: 'all-season', formality: ['Business Formal', 'Business Casual'] },
  sweater: { fabric: 'knit', sleeve: 'long', season: 'cool', formality: ['Business Casual', 'Pub Dinner', 'Weekend Casual'] },
  jeans: { fabric: 'denim', season: 'all-season', formality: ['Pub Dinner', 'Weekend Casual'] },
  trousers: { fabric: 'blend', season: 'all-season', formality: ['Business Formal', 'Business Casual'] },
  chinos: { fabric: 'cotton', season: 'all-season', formality: ['Business Casual', 'Pub Dinner', 'Weekend Casual'] },
  sneakers: { fabric: 'leather', season: 'all-season', formality: ['Business Casual', 'Pub Dinner', 'Weekend Casual'] },
  loafers: { fabric: 'leather', season: 'all-season', formality: ['Business Casual', 'Pub Dinner'] },
  derbies: { fabric: 'leather', season: 'all-season', formality: ['Business Formal', 'Business Casual'] },
  oxfords: { fabric: 'leather', season: 'all-season', formality: ['Business Formal'] },
  boots: { fabric: 'leather', season: 'all-season', formality: ['Pub Dinner', 'Weekend Casual'] },
};

/** Phase 1 counts, used for the cataloguing progress on Home. */
export const WARDROBE_TARGETS = { Top: 50, Bottom: 12, Shoes: 8 };
