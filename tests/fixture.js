// Made-up wardrobe for the tests: same shape and size as a real one, no personal data.
const O = { F: 'Business Formal', C: 'Business Casual', P: 'Pub Dinner', W: 'Weekend Casual' };
const occ = (s) => [...s].map((c) => O[c]).join(',');
let n;
const make = (prefix, category) => (sub_type, primary_colour, occasions, extra = {}) => {
  n[prefix] += 1;
  const id = `${prefix}-${String(n[prefix]).padStart(3, '0')}`;
  const light = ['white', 'cream', 'light blue', 'grey', 'beige', 'khaki', 'tan', 'light denim', 'mustard', 'lavender', 'pink'];
  return {
    id, photo_id: `photo-${id}`, category, sub_type, primary_colour, secondary_colour: 'none', pattern: 'solid', pattern_scale: '',
    fabric: 'cotton', formality: occ(occasions), season: 'all-season', tone: light.includes(primary_colour) ? 'light' : 'dark',
    fit: '', sleeve: '', notes: '', added_on: '2026-10-01', retired_on: '', ai_tags_json: '', ...extra,
  };
};
export function wardrobe() {
  n = { TOP: 0, BOT: 0, SHO: 0 };
  const top = make('TOP', 'Top'); const bot = make('BOT', 'Bottom'); const sho = make('SHO', 'Shoes');
  const subtle = { pattern: 'checks', pattern_scale: 'subtle', secondary_colour: 'white' };
  const bold = { pattern: 'stripes', pattern_scale: 'bold', secondary_colour: 'white' };
  const items = [];
  ['white', 'light blue', 'navy', 'grey', 'black', 'charcoal', 'pink', 'lavender', 'maroon', 'teal', 'olive', 'cream'].forEach((c, i) => {
    items.push(top('shirt', c, 'FC')); items.push(top('shirt', c, 'CP', i % 2 ? subtle : bold));
  });
  ['navy', 'white', 'black', 'green', 'maroon', 'mustard'].forEach((c) => items.push(top('polo', c, 'CPW')));
  ['black', 'white', 'grey', 'navy', 'rust', 'olive', 'red', 'royal blue'].forEach((c) => items.push(top('t-shirt', c, 'PW')));
  ['navy', 'grey', 'maroon'].forEach((c) => items.push(top('sweater', c, 'CPW', { fabric: 'knit', season: 'cool' })));
  ['black', 'charcoal', 'navy', 'grey'].forEach((c) => items.push(bot('trousers', c, 'FC')));
  ['beige', 'olive', 'navy'].forEach((c) => items.push(bot('chinos', c, 'CPW')));
  ['dark denim', 'mid denim', 'light denim', 'black', 'dark denim'].forEach((c) => items.push(bot('jeans', c, 'CPW')));
  items.push(sho('oxfords', 'black', 'F'), sho('derbies', 'brown', 'FC'), sho('loafers', 'black', 'FCP'), sho('loafers', 'brown', 'CP'),
    sho('boots', 'tan', 'PW'), sho('sneakers', 'white', 'CPW'), sho('sneakers', 'black', 'PW'), sho('sneakers', 'navy', 'W'));
  return items;
}
