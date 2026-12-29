// The controlled colour list. Every item's primary and secondary colour must be one of these names,
// so the matching rules (Milestone 5) and Gemini's answers (Milestone 4) speak the same language.
//
// family: neutral (can anchor any outfit) or accent (at most one accent family per outfit).
// hue: position on the colour wheel in degrees, used to judge tonal / analogous accent pairs.
// tone: light or dark, the default for the item's tone field (light items are skipped on rainy days).
// hex: swatch colour shown in the app only.
//
// To correct a colour: edit its line here. Adding a new name is safe; renaming one breaks items that use it.

export const COLOURS = [
  // Neutrals
  { name: 'white', family: 'neutral', tone: 'light', hex: '#f4f4f2' },
  { name: 'cream', family: 'neutral', tone: 'light', hex: '#ece3cf' },
  { name: 'light blue', family: 'neutral', tone: 'light', hex: '#b9cfe8' },
  { name: 'grey', family: 'neutral', tone: 'light', hex: '#9a9ca0' },
  { name: 'charcoal', family: 'neutral', tone: 'dark', hex: '#45474b' },
  { name: 'black', family: 'neutral', tone: 'dark', hex: '#151515' },
  { name: 'navy', family: 'neutral', tone: 'dark', hex: '#1f2c4c' },
  { name: 'beige', family: 'neutral', tone: 'light', hex: '#d8c6a5' },
  { name: 'khaki', family: 'neutral', tone: 'light', hex: '#b9a77c' },
  { name: 'olive', family: 'neutral', tone: 'dark', hex: '#5f6338' },
  { name: 'brown', family: 'neutral', tone: 'dark', hex: '#5b3b26' },
  { name: 'tan', family: 'neutral', tone: 'light', hex: '#b58a5a' },
  { name: 'light denim', family: 'neutral', tone: 'light', hex: '#8fa9c7' },
  { name: 'mid denim', family: 'neutral', tone: 'dark', hex: '#4f6d95' },
  { name: 'dark denim', family: 'neutral', tone: 'dark', hex: '#26344f' },
  // Accents
  { name: 'maroon', family: 'accent', hue: 345, tone: 'dark', hex: '#6b1f2e' },
  { name: 'red', family: 'accent', hue: 0, tone: 'dark', hex: '#b3262e' },
  { name: 'rust', family: 'accent', hue: 20, tone: 'dark', hex: '#a2512b' },
  { name: 'mustard', family: 'accent', hue: 45, tone: 'light', hex: '#c9a227' },
  { name: 'green', family: 'accent', hue: 120, tone: 'dark', hex: '#2f6b3f' },
  { name: 'teal', family: 'accent', hue: 175, tone: 'dark', hex: '#1f6e6b' },
  { name: 'royal blue', family: 'accent', hue: 220, tone: 'dark', hex: '#2c4fb0' },
  { name: 'lavender', family: 'accent', hue: 265, tone: 'light', hex: '#b7a7d6' },
  { name: 'pink', family: 'accent', hue: 330, tone: 'light', hex: '#e3a6be' },
];

export const COLOUR_NAMES = COLOURS.map((c) => c.name);

const BY_NAME = new Map(COLOURS.map((c) => [c.name, c]));

/** The colour entry for a name (case-insensitive), or null. */
export function colour(name) {
  return BY_NAME.get(String(name || '').trim().toLowerCase()) || null;
}
