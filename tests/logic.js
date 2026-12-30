// Logic tests: run in Node (node tests/run.mjs) and in the browser (tests.html). They touch no Google data.
import { generateOutfits, pickDiverse } from '../src/engine/generate.js';
import { colourCheck, patternCheck, shoeCheck, beltFor } from '../src/engine/rules.js';
import { computeInsights } from '../src/engine/insights.js';
import { deriveItemState, laundryBasket, laundryReminder, todaysWear } from '../src/state.js';
import { canUndo } from '../src/events.js';
import { parseSettings, SETTINGS, rowsToObjects } from '../src/schema.js';
import { weatherRules, parseForecast } from '../src/weather.js';
import { nextItemId, validateDraft, itemToDraft, applyChange, mergeSuggestion, draftToItem } from '../src/items.js';
import { sanitiseTags } from '../src/ai/gemini.js';
import { cleanReason } from '../src/ai/reasons.js';
import { findUnusedPhotos } from '../src/photo-cleanup.js';
import { dedupeEvents, dedupeFeedback, dedupeItems } from '../src/dedupe.js';
import { isoWithOffset } from '../src/dates.js';
import { wardrobe } from './fixture.js';

export const tests = [];
const test = (id, name, fn) => tests.push({ id, name, fn });
const ok = (cond, message) => { if (!cond) throw new Error(message || 'expected true'); };
const eq = (a, b, message = '') => { const x = JSON.stringify(a); const y = JSON.stringify(b); if (x !== y) throw new Error(`${message} got ${x}, expected ${y}`); };

export const settings = parseSettings(SETTINGS.map((s) => [s.key, s.value])).settings;
const NOW = new Date(2027, 2, 15, 8, 0, 0);
const at = (days, hour = 8, min = 0) => new Date(2027, 2, 15 - days, hour, min, 0);
let seq = 0;
export const ev = (type, when, fields = {}) => { seq += 1; return { event_id: `E-${seq}`, at: isoWithOffset(when), type, occasion: '', top_id: '', bottom_id: '', shoes_id: '', belt: '', fallback: '', batch_rank: '', undone_at: '', ...fields }; };
const wear = (days, top, bottom, shoes = 'SHO-006', extra = {}) => ev('wear', at(days), { top_id: top, bottom_id: bottom, shoes_id: shoes, ...extra });
const mild = { known: true, cold: false, rainy: false, temp7: 23, rainMax: 5 };
export const run = (items, log, occasion, { weather = mild, feedback = [], now = NOW, s = settings } = {}) => {
  const d = deriveItemState(items, log, feedback, now);
  return generateOutfits({ items, states: d.items, pairDislikes: d.pairDislikes, settings: s, occasion, weather, now });
};
const OCC = ['Business Formal', 'Business Casual', 'Pub Dinner', 'Weekend Casual'];
const W = wardrobe();
const st = (log, id, feedback = []) => deriveItemState(W, log, feedback, NOW).items.get(id);

// US-04 / US-05
OCC.forEach((o) => test('US-05', `${o}: 9 outfits, batches 3+2+2+2, no top repeated, no duplicates`, () => {
  const { outfits } = run(W, [], o); eq(outfits.length, 9);
  eq([0, 1, 2, 3].map((b) => outfits.filter((x) => x.batch === b).length), [3, 2, 2, 2]);
  eq(new Set(outfits.map((x) => x.top.id)).size, 9); eq(new Set(outfits.map((x) => x.key)).size, 9);
}));
test('US-04', 'every outfit has top, bottom, shoes, belt and a reason', () => OCC.forEach((o) => run(W, [], o).outfits.forEach((x) => {
  eq([x.top.category, x.bottom.category, x.shoes.category], ['Top', 'Bottom', 'Shoes']); ok(['black', 'brown'].includes(x.belt)); ok(x.reason.length > 10 && !/undefined|null|NaN/.test(x.reason + x.summary));
})));
test('RULE', 'only items tagged for the occasion appear', () => OCC.forEach((o) => run(W, [], o).outfits.forEach((x) => [x.top, x.bottom, x.shoes].forEach((i) => ok(i.formality.split(',').includes(o))))));
test('RULE', 'same day gives the same list (phone and laptop agree)', () => eq(run(W, [], OCC[1]).outfits.map((x) => x.key), run(W, [], OCC[1], { now: at(0, 9) }).outfits.map((x) => x.key)));
test('RULE', 'within a batch a bottom shows at most twice', () => OCC.forEach((o) => { const { outfits } = run(W, [], o); [0, 1, 2, 3].forEach((b) => { const c = {}; outfits.filter((x) => x.batch === b).forEach((x) => { c[x.bottom.id] = (c[x.bottom.id] || 0) + 1; }); ok(Math.max(...Object.values(c)) <= 2); }); }));
const it = (primary_colour, pattern = 'solid', pattern_scale = '') => ({ primary_colour, pattern, pattern_scale, sub_type: 'x' });
test('RULE', 'colour: needs a neutral anchor; far-apart accents clash; close accents pass', () => {
  ok(!colourCheck(it('red'), it('green'), it('black')).ok); ok(colourCheck(it('red'), it('navy'), it('black')).ok);
  ok(!colourCheck(it('red'), it('navy'), it('green')).ok); ok(colourCheck(it('red'), it('navy'), it('maroon')).ok);
});
test('RULE', 'pattern: one patterned, or two subtle; bold only with solids', () => {
  ok(patternCheck(it('navy', 'checks', 'bold'), it('grey'), it('black')).ok); ok(patternCheck(it('navy', 'checks', 'subtle'), it('grey', 'checks', 'subtle'), it('black')).ok);
  ok(!patternCheck(it('navy', 'checks', 'bold'), it('grey', 'checks', 'subtle'), it('black')).ok);
});
test('RULE', 'shoes: black bottoms never with tan; belt brown with brown or tan shoes', () => { ok(!shoeCheck(it('black'), it('tan')).ok); eq(['brown', 'tan', 'black', 'white'].map((c) => beltFor(it(c))), ['brown', 'brown', 'black', 'black']); });
// US-06
test('US-06', 'sweaters only on cold mornings, and preferred then', () => {
  ok(run(W, [], OCC[2]).outfits.every((x) => x.top.sub_type !== 'sweater')); ok(run(W, [], OCC[2], { weather: { ...mild, cold: true, temp7: 16 } }).outfits.slice(0, 3).some((x) => x.top.sub_type === 'sweater'));
});
test('US-06', 'rainy day: no light-tone item in any slot', () => OCC.forEach((o) => run(W, [], o, { weather: { ...mild, rainy: true } }).outfits.forEach((x) => [x.top, x.bottom, x.shoes].forEach((i) => eq(i.tone, 'dark')))));
test('US-06', 'thresholds: 19.9°C is cold, 20°C is not; 60% is rainy, 59% is not', () => {
  eq([19.9, 20].map((t) => weatherRules({ temp7: t, rainMax: 0 }, settings).cold), [true, false]); eq([60, 59].map((r) => weatherRules({ temp7: 25, rainMax: r }, settings).rainy), [true, false]);
});
test('US-06', 'forecast: reads 7 AM and the 8 AM–9 PM rain maximum only', () => {
  const time = Array.from({ length: 24 }, (_, i) => `2027-03-15T${String(i).padStart(2, '0')}:00`);
  eq(parseForecast({ hourly: { time, temperature_2m: time.map((_, i) => 10 + i), precipitation_probability: time.map((_, i) => (i === 7 || i === 22 ? 99 : i === 21 ? 40 : 5)) } }, '2027-03-15'), { date: '2027-03-15', temp7: 17, rainMax: 40 });
});
// US-07 .. US-10, US-12
test('US-07', 'Wear this: top to laundry, trousers lose 1 of 2, jeans 1 of 4, shoes never washed', () => {
  const log = [wear(1, 'TOP-001', 'BOT-001'), wear(0, 'TOP-002', 'BOT-008')];
  eq([st(log, 'TOP-001').status, st(log, 'BOT-001').wearsLeft, st(log, 'BOT-008').wearsLeft, st(log, 'SHO-006').status], ['laundry', 1, 3, 'clean']);
});
test('US-07', 'trousers go to laundry on wear 2, jeans on wear 4', () => {
  eq(st([wear(2, 'TOP-001', 'BOT-001'), wear(1, 'TOP-002', 'BOT-001')], 'BOT-001').status, 'laundry');
  const j = [4, 3, 2, 1].map((d) => wear(d, `TOP-00${d}`, 'BOT-008')); eq([st(j.slice(0, 3), 'BOT-008').status, st(j, 'BOT-008').status], ['rotation', 'laundry']);
});
test('US-08', 'undo restores every count exactly', () => {
  const before = [wear(3, 'TOP-003', 'BOT-008')]; const undone = wear(0, 'TOP-001', 'BOT-008', 'SHO-006', { undone_at: isoWithOffset(NOW) });
  const pick = (l) => ['TOP-001', 'BOT-008', 'SHO-006'].map((id) => st(l, id)); eq(pick([...before, undone]), pick(before));
});
test('US-08', 'undo possible at 2 h 59 min, gone at 3 h', () => { const e = wear(0, 'TOP-001', 'BOT-001'); ok(canUndo(e, at(0, 10, 59))); ok(!canUndo(e, at(0, 11, 0))); });
test('US-08', 'undo stays available past midnight for a late-evening pick', () => { const e = ev('wear', at(1, 23), { top_id: 'TOP-001', bottom_id: 'BOT-008', shoes_id: 'SHO-006' }); const shown = todaysWear([e], at(0, 0, 30)); ok(shown && canUndo(shown, at(0, 0, 30)), 'the card with Undo disappears at midnight'); ok(!todaysWear([e], at(0, 8)), 'next morning it is gone'); });
test('US-09', 'laundry done: basket clean, in-rotation bottoms keep wears', () => {
  const log = [wear(2, 'TOP-001', 'BOT-008'), ev('laundry_done', at(1))]; eq([st(log, 'TOP-001').status, st(log, 'BOT-008').wearsLeft, st(log, 'BOT-008').status], ['clean', 3, 'rotation']);
});
test('US-09', "a washed bottom rests 7 days, then returns", () => {
  const log = (d) => [wear(d + 2, 'TOP-001', 'BOT-001'), wear(d + 1, 'TOP-002', 'BOT-001'), ev('laundry_done', at(d))];
  const only = W.filter((i) => i.category !== 'Bottom' || i.id === 'BOT-001' || i.id === 'BOT-002'); const has = (d) => run(only, log(d), OCC[0]).outfits.some((x) => x.bottom.id === 'BOT-001');
  eq([has(6), has(7)], [false, true]);
});
test('RULE', 'a top is not repeated for 14 days', () => { const has = (d) => { const few = W.filter((i) => i.category !== 'Top' || ['TOP-001', 'TOP-003', 'TOP-005', 'TOP-007'].includes(i.id)); return run(few, [wear(d, 'TOP-001', 'BOT-008'), ev('laundry_done', at(d - 1))], OCC[0]).outfits.some((x) => x.top.id === 'TOP-001'); }; eq([has(13), has(14)], [false, true]); });
test('RULE', 'an in-rotation bottom is preferred', () => eq(run(W, [wear(1, 'TOP-001', 'BOT-008')], OCC[3]).outfits[0].bottom.id, 'BOT-008'));
test('RULE', 'fallback shortens the windows once and says so', () => {
  const few = W.filter((i) => i.category !== 'Top' || ['TOP-001', 'TOP-003', 'TOP-005'].includes(i.id));
  const r = run(few, [wear(10, 'TOP-001', 'BOT-008'), wear(9, 'TOP-003', 'BOT-008'), wear(3, 'TOP-005', 'BOT-008'), ev('laundry_done', at(1))], OCC[0]);
  ok(r.fallback); eq(r.outfits.map((x) => x.top.id).sort(), ['TOP-001', 'TOP-003']);
});
test('RULE', 'an empty result explains itself', () => { const r = run(W.filter((i) => i.sub_type !== 'oxfords' && i.sub_type !== 'derbies' && !i.formality.includes('Business Formal')), [], OCC[0]); ok(/Business Formal/.test(r.emptyReason), r.emptyReason); });
test('US-10', 'reminder: day 3 yes, day 2 no, empty basket no, snooze holds then ends', () => {
  const rem = (d, s = {}, l) => { const log = l || [wear(d, 'TOP-001', 'BOT-008')]; return laundryReminder(deriveItemState(W, log, [], NOW), log, { ...settings, ...s }, NOW).due; };
  eq([rem(3), rem(2), rem(5, {}, [ev('laundry_done', at(5))]), rem(5, { reminder_snooze_until: '2027-03-16' }), rem(5, { reminder_snooze_until: '2027-03-15' })], [true, false, false, false, true]);
});
test('US-12', 'got dirty sends an item to wash with wears left', () => { const log = [wear(1, 'TOP-001', 'BOT-008'), ev('early_wash', at(0), { bottom_id: 'BOT-008' })]; eq(laundryBasket(deriveItemState(W, log, [], NOW)).sort(), ['BOT-008', 'TOP-001']); });
test('SYNC', 'a row saved twice by a network retry counts once', () => { const e = wear(1, 'TOP-001', 'BOT-001'); eq(st(dedupeEvents([e, { ...e, _row: 9 }]), 'BOT-001').wearsLeft, 1, 'trousers wears left:'); });
test('SYNC', 'undoing a wear that was saved twice removes it fully', () => { const e = wear(0, 'TOP-001', 'BOT-001'); eq(st(dedupeEvents([e, { ...e, undone_at: isoWithOffset(NOW) }]), 'TOP-001').status, 'clean'); });
test('SYNC', 'repeated thumbs-down and item rows count once; two garments with one ID raise a warning', () => { const f = { at: 'x', top_id: 'a', bottom_id: 'b', shoes_id: 'c', signal: 'down' }; eq(dedupeFeedback([f, { ...f }, { ...f, at: 'y' }]).length, 2); const r = dedupeItems([{ id: 'A', photo_id: '1' }, { id: 'A', photo_id: '1' }, { id: 'B', photo_id: '2' }, { id: 'B', photo_id: '3' }]); eq([r.items.length, r.warnings.length], [3, 1]); });
// US-11, US-13, US-14
const down = (t, b, s = 'SHO-006') => ({ at: isoWithOffset(at(1)), top_id: t, bottom_id: b, shoes_id: s, signal: 'down' });
test('US-11', 'thumbs-down pushes the pair down; 3 on an item push it down everywhere', () => {
  const first = run(W, [], OCC[3]).outfits[0]; const one = run(W, [], OCC[3], { feedback: [down(first.top.id, first.bottom.id, first.shoes.id)] }).outfits; ok(one[0].key !== first.key);
  const f = ['BOT-005', 'BOT-006', 'BOT-007'].map((b) => down(first.top.id, b)); ok(!run(W, [], OCC[3], { feedback: f }).outfits.slice(0, 3).some((x) => x.top.id === first.top.id));
});
test('US-13', 'insights: Neglected at 45, Declutter at 180 days or 3 dislikes, stranded item flagged', () => {
  const items = W.map((i) => ({ ...i, added_on: '2027-03-14' })); const by = (id) => items.find((x) => x.id === id);
  by('TOP-001').added_on = '2027-01-29'; by('TOP-002').added_on = '2027-01-30'; by('TOP-003').added_on = '2026-09-16'; by('TOP-004').formality = '';
  const feedback = [1, 2, 3].map(() => down('TOP-005', 'BOT-001')); const derived = deriveItemState(items, [], feedback, NOW);
  const r = computeInsights({ items, derived, wearLog: [], settings, now: NOW }); eq(r.neglected.map((x) => x.item.id), ['TOP-003', 'TOP-001']); ok(r.declutter.some((x) => x.item.id === 'TOP-003') && r.declutter.some((x) => x.item.id === 'TOP-005')); eq(r.noGoodMatch.map((x) => x.item.id), ['TOP-004']);
});
test('US-14', 'retired items leave suggestions, laundry and insights; history kept', () => {
  const items = W.map((i) => (i.id === 'TOP-001' ? { ...i, retired_on: '2027-03-01' } : i)); const log = [wear(20, 'TOP-001', 'BOT-008')]; const d = deriveItemState(items, log, [], NOW);
  ok(!laundryBasket(d).includes('TOP-001')); eq(d.items.get('TOP-001').wearTotal, 1); OCC.forEach((o) => ok(!run(items, log, o).outfits.some((x) => x.top.id === 'TOP-001'))); eq(nextItemId([{ id: 'TOP-050', retired_on: 'x' }], 'Top'), 'TOP-051');
});
// US-02 / US-03
test('US-02', "Gemini's out-of-list answers are dropped, never saved", () => { const { tags } = sanitiseTags({ category: 'Bottom', sub_type: 'shirt', primary_colour: 'navy-ish', pattern: 'solid', secondary_colour: 'white', formality: ['Gala', 'Pub Dinner'], tone: 'DARK' }); eq([tags.category, tags.primary_colour, tags.secondary_colour, tags.formality, tags.tone], ['Top', undefined, 'none', ['Pub Dinner'], 'dark']); });
test('US-02', 'Gemini never overwrites a field you tapped', () => eq(mergeSuggestion({ ...itemToDraft({}), primary_colour: 'black' }, { primary_colour: 'navy', category: 'Top' }, new Set(['primary_colour'])).draft.primary_colour, 'black'));
test('US-03', 'manual form: defaults fill in, missing fields block saving', () => { let d = applyChange(itemToDraft({ photo_id: 'x' }), 'category', 'Bottom', new Set()); ok(validateDraft(d).length > 3); d = applyChange(d, 'sub_type', 'jeans', new Set()); d = applyChange(d, 'primary_colour', 'dark denim', new Set()); d = { ...d, pattern: 'solid' }; eq(validateDraft(d), []); eq(draftToItem(d).formality, 'Pub Dinner,Weekend Casual'); });
// Safety nets
test('DATA', 'a broken number in Settings falls back to its default with a warning', () => { const r = parseSettings([['top_repeat_days', 'abc']]); eq([r.settings.top_repeat_days, r.warnings.length], [14, 1]); });
test('DATA', 'empty rows are skipped and row numbers kept', () => eq(rowsToObjects(['a'], [['x'], [''], ['y']]).map((r) => r._row), [2, 4]));
test('DATA', 'unknown items in the log are ignored', () => ok(run(W, [wear(1, 'TOP-999', 'BOT-999')], OCC[1]).outfits.length === 9));
test('DATA', 'unused photos: used, retired-owned and recent ones are never listed', () => eq(findUnusedPhotos([{ id: 'photo-TOP-001', createdTime: '2026-01-01' }, { id: 'orphan', createdTime: '2026-01-01' }, { id: 'recent', createdTime: NOW.toISOString() }], W, NOW).map((f) => f.id), ['orphan']));
test('DATA', 'Gemini sentences are cleaned and capped', () => { eq(cleanReason('"Nice one!!! #ootd"'), 'Nice one!'); ok(cleanReason('word '.repeat(80)).length <= 161); });
test('RULE', 'pickDiverse copes with an empty list', () => eq(pickDiverse([]), []));
test('PERF', 'a full pick takes under 200 ms', () => { const t = Date.now(); run(W, [], OCC[1]); ok(Date.now() - t < 200); });
