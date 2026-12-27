import type { DocumentEdits } from './document';

/**
 * Corrections kept in this browser, so a reload does not lose them. Only the corrections are stored,
 * under a hash of the file's bytes: never the PDF or its name.
 */
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/**
 * Corrections refer to blocks by id, so they only fit the layout they were made on. Raise this when the
 * engine starts dividing pages differently (a test fails as a reminder) and older ones are ignored.
 */
export const LAYOUT_VERSION = 1;
const KEY = 'columnsnap-edits';
/** The least recently used documents are dropped beyond this. */
const MAX_DOCUMENTS = 50;

type Saved = { version: number; documents: [fingerprint: string, edits: DocumentEdits][] };

function browserStore(): Store | null {
  try {
    return window.localStorage;
  } catch {
    // Reading the property itself throws when site data is blocked.
    return null;
  }
}

function read(store: Store): Saved['documents'] {
  try {
    const saved = JSON.parse(store.getItem(KEY) ?? 'null') as Saved | null;
    return saved?.version === LAYOUT_VERSION && Array.isArray(saved.documents) ? saved.documents : [];
  } catch {
    return [];
  }
}

export const loadEdits = (fingerprint: string, store = browserStore()): DocumentEdits =>
  (store && read(store).find(([id]) => id === fingerprint)?.[1]) || {};

/** Returns false when the browser would not store them. */
export function saveEdits(fingerprint: string, edits: DocumentEdits, store = browserStore()): boolean {
  const empty = Object.keys(edits).length === 0;
  if (!store) return empty;
  const all = read(store);
  if (empty && !all.some(([id]) => id === fingerprint)) return true;
  const others = all.filter(([id]) => id !== fingerprint);
  const documents = empty ? others : [[fingerprint, edits] as [string, DocumentEdits], ...others].slice(0, MAX_DOCUMENTS);
  try {
    if (documents.length === 0) store.removeItem(KEY);
    else store.setItem(KEY, JSON.stringify({ version: LAYOUT_VERSION, documents } satisfies Saved));
    return true;
  } catch {
    return false;
  }
}

/** SHA-256 of the file, or null where the browser does not offer it (plain http). */
export async function fingerprintOf(bytes: ArrayBuffer): Promise<string | null> {
  if (!globalThis.crypto?.subtle) return null;
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('');
}
