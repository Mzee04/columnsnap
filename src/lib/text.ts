/** Text repair: ligatures, line joining and hyphenation. Pure functions, no geometry. */

const LIGATURES: Record<string, string> = {
  '\uFB00': 'ff', '\uFB01': 'fi', '\uFB02': 'fl', '\uFB03': 'ffi', '\uFB04': 'ffl', '\uFB05': 'st', '\uFB06': 'st',
};

export const normalizeText = (s: string): string =>
  s.replace(/[\uFB00-\uFB06]/g, (c) => LIGATURES[c])
    // Contextual Arabic letter shapes, and the italic and bold alphabets used in formulas.
    .replace(/[\uFB50-\uFDFF\uFE70-\uFEFC\u{1D400}-\u{1D7FF}]+/gu, (c) => c.normalize('NFKC'))
    .replace(/[\u2010\u2011]/g, '-')
    .replace(/[\u00A0\u2000-\u200A\t\r\n]/g, ' ');

// Left out on purpose: "multi", "pre", "co" and similar, which are far more often a hyphenation
// point ("mul-tiple", "pre-sent", "co-herent") than half of a compound.
const COMPOUND_PREFIXES = new Set(
  ('backwards cross fine five four full half high left long low non open real right self ' +
    'short single six small state three top two ultra well wide zero').split(' '),
);
/** Words that usually close up ("backdrop", "endorse") and keep a hyphen only in these phrases. */
const COMPOUND_PAIRS = /^(?:back-(?:to|end|ends|off|up|and|propagat\p{L}*)|end-(?:to|user|users|of|point|points)|best-(?:fit|known|performing|case|effort|in|of)|hard-(?:to|coded))$/iu;
/** Starts of ordinary words that look like participles: "ingred-ient", "proced-ure", "knowled-ge". */
const NOT_PARTICIPLE = /(?:knowled|ingred|exped|proced|remed|hered|hundred|intermed|premed|depred|discred|med|cred|pred|reded|rebened)$/i;
/** Openings of closed compounds, so two known words around a hyphen do not prove it belongs there. */
const CLOSED = /^(?:under|over|inter|super|some|every|there|where|here|down|with|out|through|short|back|hand|time|work|data|photo|micro|text|type|name)$/i;
const COMPOUND_SUFFIXES = new Set(
  'agnostic aware based bit column compatible controlled dependent dimensional driven escaped free friendly grained independent intensive invariant length level like only oriented scale sensitive separated shot specific style supervised tuned wise'.split(' '),
);

/** Word endings that show the hyphen was only a line break: "state-ment", "open-ing", "real-ity". */
const WORD_ENDING =
  /^(?:d?ings?|ments?|mental|ness|(?:al)?ity|ities|i[sz](?:e[drs]?|ing|ation|ations|ms?|ts?)|istic|est|er|ers|en|ens|ened|ening|ed|ly|ish|age|ages|eous|ward|wards|grounds?|ways?|lights?|[ai]?tive(?:ly|s)?|[st]ions?|teens?|tional|ble|bly|tures?|y)$/i;

const TRAILING = /(\p{L}+(?:-\p{L}+)*)-$/u;
export const RTL = /[\p{Script=Hebrew}\p{Script=Arabic}]/gu;
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u303F\uFF00-\uFFEF]/u;
const LEADING = /^(\p{L}+)/u;

export interface JoinResult {
  text: string;
  /** The repaired word, when a soft hyphen was removed. */
  repaired?: string;
}

/**
 * Joins two wrapped lines. A trailing hyphen is removed only when the evidence says it is a soft one:
 * the unbroken word appearing elsewhere on the page wins, then the hyphenated form, then a short list
 * of common compounds. Anything else followed by a lower-case letter is treated as a soft hyphen.
 */
export function joinWrapped(a: string, b: string, vocabulary: ReadonlySet<string> = new Set()): JoinResult {
  if (!a) return { text: b };
  if (!b) return { text: a };
  if (a.endsWith('\u00AD')) {
    const stem = a.slice(0, -1);
    return { text: stem + b, repaired: (stem.match(/\p{L}+$/u)?.[0] ?? '') + (b.match(LEADING)?.[1] ?? '') };
  }
  const tail = a.match(TRAILING);
  const head = b.match(LEADING);
  if (tail && head) {
    const first = tail[1];
    const second = head[1];
    const keep = { text: a + b };
    if (/^\p{Ll}/u.test(second) && (first.length === 1 || (first.includes('-') && !WORD_ENDING.test(second)))) return keep;
    const drop = { text: a.slice(0, -1) + b, repaired: first + second };
    if (vocabulary.has((first + second).toLowerCase()) && (first.length > 1 || !/^\p{Lu}/u.test(second))) return drop;
    if (!/^\p{Ll}/u.test(second)) return keep;
    if (vocabulary.has(`${first}-${second}`.toLowerCase())) return keep;
    // "fully-connected", "rectified-linear": adverbs and participles rarely end mid-word.
    if (WORD_ENDING.test(second) || (/^(?:other|like)$/i.test(first) && /^wise$/i.test(second))) return drop;
    const modifier = /(?:ly|ed)$/i.test(first) && first.length >= 5 && !/eed$/i.test(first) && !NOT_PARTICIPLE.test(first) && second.length >= 4;
    const twoWords = first.length >= 4 && second.length >= 5 && !CLOSED.test(first) && vocabulary.has(first.toLowerCase()) && vocabulary.has(second.toLowerCase());
    if (twoWords || COMPOUND_PAIRS.test(`${first}-${second}`) || modifier || COMPOUND_PREFIXES.has(first.toLowerCase()) || COMPOUND_SUFFIXES.has(second.toLowerCase())) return keep;
    return drop;
  }
  if (/[\p{L}\p{N}]-$/u.test(a) && /^[\p{L}\p{N}]/u.test(b)) return { text: a + b };
  if (/[\p{L}\p{N}][/\u2014]$/u.test(a)) return { text: a + b };
  // Chinese and Japanese do not put spaces between words.
  if (CJK.test(a.at(-1)!) && CJK.test(b[0])) return { text: a + b };
  return { text: `${a} ${b}` };
}

/** Words seen intact. Both halves of a word broken at a line end are left out. */
export function buildVocabulary(lines: string[]): Set<string> {
  const words = new Set<string>();
  let broken = false;
  for (const line of lines) {
    const resumes = broken;
    broken = /[-\u00AD]$/.test(line);
    for (const m of line.matchAll(/\p{L}+(?:-\p{L}+)*/gu)) {
      const end = m.index + m[0].length;
      if ((broken && end >= line.length - 1) || (resumes && m.index === 0)) continue;
      words.add(m[0].toLowerCase());
    }
  }
  return words;
}

export const endsSentence = (s: string): boolean => /[.!?:;\u061F\u06D4]["'\u201D\u2019)\]]*$/.test(s.trim());
