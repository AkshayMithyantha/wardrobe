// How often the owner kept Gemini's tags. Each item saved after AI tagging stores Gemini's suggestion
// in ai_tags_json; comparing it with the saved values shows which fields Gemini gets wrong.

const COMPARED = [
  'category', 'sub_type', 'primary_colour', 'secondary_colour', 'pattern', 'pattern_scale',
  'fabric', 'formality', 'season', 'tone', 'sleeve',
];

const normalise = (field, value) => {
  if (field === 'formality') {
    const list = Array.isArray(value) ? value : String(value || '').split(',');
    return list.map((v) => String(v).trim()).filter(Boolean).sort().join(',');
  }
  return String(value ?? '').trim().toLowerCase();
};

/**
 * Returns { items, suggested, kept, rate, perField: { field: { suggested, kept } }, worstField }.
 * rate is null when no item has AI tags yet.
 */
export function aiAccuracy(items) {
  const perField = {};
  let suggested = 0;
  let kept = 0;
  let counted = 0;
  for (const item of items) {
    if (!item.ai_tags_json) continue;
    let parsed;
    try {
      parsed = JSON.parse(item.ai_tags_json);
    } catch {
      continue;
    }
    const tags = parsed && parsed.tags;
    if (!tags || typeof tags !== 'object') continue;
    counted += 1;
    for (const field of COMPARED) {
      if (!(field in tags)) continue;
      perField[field] = perField[field] || { suggested: 0, kept: 0 };
      perField[field].suggested += 1;
      suggested += 1;
      if (normalise(field, tags[field]) === normalise(field, item[field])) {
        perField[field].kept += 1;
        kept += 1;
      }
    }
  }
  let worstField = null;
  let worstRate = 1;
  Object.entries(perField).forEach(([field, s]) => {
    const r = s.kept / s.suggested;
    if (r < worstRate) {
      worstRate = r;
      worstField = field;
    }
  });
  return { items: counted, suggested, kept, rate: suggested ? kept / suggested : null, perField, worstField };
}
