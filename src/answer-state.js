/**
 * Collects indexed controls belonging to one answer (e.g. matching rows or
 * cloze blanks) into a stable, ordered array.
 *
 * `dataKey` is the DOMStringMap key, such as `matchIndex` or `blankIndex`.
 * The caller is responsible for scoping `inputs` to one question and one key.
 */
export function collectIndexedAnswer(inputs, dataKey) {
  if (!['matchIndex', 'blankIndex'].includes(dataKey)) {
    throw new TypeError(`Unsupported indexed answer key: ${dataKey}`);
  }

  const entries = [];
  const seen = new Set();
  for (const input of inputs) {
    const rawIndex = input?.dataset?.[dataKey];
    if (rawIndex === undefined) continue;
    const index = Number(rawIndex);
    if (!Number.isSafeInteger(index) || index < 0 || index > 9999) {
      throw new RangeError(`Invalid ${dataKey} value: ${rawIndex}`);
    }
    if (seen.has(index)) throw new Error(`Duplicate ${dataKey} value: ${index}`);
    seen.add(index);
    entries.push({ index, value: String(input.value ?? '') });
  }

  if (!entries.length) return [];
  const values = Array(Math.max(...entries.map(entry => entry.index)) + 1).fill('');
  for (const entry of entries) values[entry.index] = entry.value;
  return values;
}

export function isBlankAnswer(value) {
  return value === undefined || value === null || value === '' ||
    (Array.isArray(value) && value.every(item => item === '' || item === null || item === undefined));
}
