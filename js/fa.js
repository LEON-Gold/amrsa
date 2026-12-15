// Persian text for search (ADR-013), shared by the server (server/fa.mjs) and the demo mock so both find and show the same.
// normalize(): ي/ی, ك/ک, half-spaces, harakat and Persian digits don't make a search miss. Only the search copy is changed.
// snippet(): the piece of the ORIGINAL text around the first hit, hits between \u0002 and \u0003 — the letter is never shown
// in its normalised form (C-10 review).
const MAP = { "ي": "ی", "ى": "ی", "ئ": "ی", "ك": "ک", "ة": "ه", "ۀ": "ه", "أ": "ا", "إ": "ا", "آ": "ا", "ٱ": "ا", "ؤ": "و" };

export function normalize(s) {
  return String(s ?? "")
    .replace(/[\u0002\u0003]/g, "")                               // our snippet marks never come from text
    .replace(/[يىئكةۀأإآٱؤ]/g, c => MAP[c])
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")                // harakat, small alef, tatweel (not U+0660-0669: digits)
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, " ")   // half-space (ZWNJ) and direction marks → a space
    .replace(/[\u06F0-\u06F9]/g, d => String(d.charCodeAt(0) - 0x06F0))
    .replace(/[\u0660-\u0669]/g, d => String(d.charCodeAt(0) - 0x0660))
    .toLowerCase();
}

// the search copy of a text: normalised, plus — when it has half-spaces — the same text with them removed, so «کتابها»
// (typed without the half-space) finds «کتاب‌ها» too (C-10 QA M-1)
export const searchCopy = s => { const a = normalize(s), b = normalize(String(s ?? "").replace(/\u200C/g, "")); return a === b ? a : a + " \n " + b; };

// a user's search → normalised words (at most 12); every one must match as a word prefix
export const searchWords = q => normalize(q).replace(/[^\p{L}\p{N}]+/gu, " ").split(" ").filter(Boolean).slice(0, 12);

const WORD = /[\p{L}\p{N}]/u, MAX_SCAN = 20000, one = new Map();
const norm1 = ch => { let m = one.get(ch); if (m === undefined) { m = normalize(ch); if (one.size < 5000) one.set(ch, m); } return m; };
const lowSur = (s, i) => { const c = s.charCodeAt(i); return c >= 0xDC00 && c <= 0xDFFF; };   // never cut a surrogate pair
const clean = t => { let s = String((typeof t === "function" ? t() : t) ?? "").replace(/[\u0002\u0003]/g, "");
  if (s.length > MAX_SCAN) { let e = MAX_SCAN; if (lowSur(s, e)) e++; s = s.slice(0, e); } return s; };
// texts: the fields to look in, best first (a function is read only when needed); words: from searchWords().
// Only the first 20 000 characters of a field are scanned (C-10: a search must not hold the server). "" = nothing to show.
export function snippet(texts, words, span = 40) {
  let first = "";
  for (const t of texts) {
    const s = clean(t); if (!s) continue; first ||= s;
    const whole = normalize(s); if (!words.some(w => whole.includes(w))) continue;   // cheap check before the mapping
    let n = ""; const from = [], to = [];   // normalised char i came from s[from[i] .. to[i])
    for (let i = 0; i < s.length;) {
      const ch = String.fromCodePoint(s.codePointAt(i)), m = norm1(ch);
      for (let k = 0; k < m.length; k++) { from.push(i); to.push(i + ch.length); }
      n += m; i += ch.length;
    }
    const hits = [];
    for (const w of words) for (let p = n.indexOf(w); p >= 0; p = n.indexOf(w, p + 1))
      if (p === 0 || !WORD.test(n[p - 1])) {
        let a = from[p], b = to[p + w.length - 1];
        while (b < s.length && (WORD.test(s[b]) || norm1(s[b]) === "")) b++;   // mark the whole word, with its harakat
        hits.push([a, b]);
      }
    if (!hits.length) continue;
    hits.sort((x, y) => x[0] - y[0]);
    const merged = []; for (const h of hits) { const last = merged.at(-1); if (last && h[0] <= last[1]) last[1] = Math.max(last[1], h[1]); else merged.push([...h]); }
    let start = Math.max(0, merged[0][0] - span), end = Math.min(s.length, merged[0][1] + span * 2);
    if (lowSur(s, start)) start++; if (end < s.length && lowSur(s, end)) end++;
    let out = start ? "…" : "", at = start;
    for (const [a, b] of merged) {
      if (a >= end) break;
      out += s.slice(at, a) + "\u0002" + s.slice(a, Math.min(b, end)) + "\u0003"; at = Math.min(b, end);
    }
    return out + s.slice(at, end) + (end < s.length ? "…" : "");
  }
  let e = span * 3; if (first.length <= e) return first; if (lowSur(first, e)) e++;
  return first.slice(0, e) + "…";
}
