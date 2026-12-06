export const TEXT_LIMIT = 12000;
export const LANGUAGES = ["kk-KZ", "ru-RU", "en-US"];

// Joining these chunks reproduces the input exactly. Never split a word or a code point.
// A word longer than a provider request must be rejected rather than silently damaged.
export function chunkText(text, max = 2000) {
  if (!Number.isInteger(max) || max < 1) throw new RangeError("Invalid chunk size");
  const out = [];
  let buffer = "", size = 0;
  for (const token of text.match(/\s+|\S+/gu) || []) {
    const points = Array.from(token);
    if (points.length > max && /\S/u.test(token)) {
      throw new RangeError("WORD_TOO_LONG");
    }
    if (size + points.length > max && buffer) {
      out.push(buffer); buffer = ""; size = 0;
    }
    // Very long whitespace is safe to split; it is still retained verbatim.
    for (let i = 0; i < points.length; i += max) {
      const part = points.slice(i, i + max).join("");
      if (i + max < points.length) out.push(part);
      else { buffer += part; size += Array.from(part).length; }
    }
  }
  if (buffer) out.push(buffer);
  return out;
}
