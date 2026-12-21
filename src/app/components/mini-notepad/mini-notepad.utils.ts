export const NOTEPAD_STORAGE_KEY = 'geniusstocks_notepad_v1';

export type NotepadTab = 'symbol' | 'general';

export interface NotepadState {
  general: string;
  bySymbol: Record<string, string>;
}

export function emptyNotepadState(): NotepadState {
  return {
    general: '',
    bySymbol: {},
  };
}

export function normalizeNotepadSymbol(symbol: string): string {
  return symbol.trim().toUpperCase();
}

export function loadNotepadState(storage: Pick<Storage, 'getItem'> | null | undefined = globalThis.localStorage): NotepadState {
  if (!storage) return emptyNotepadState();
  try {
    const raw = storage.getItem(NOTEPAD_STORAGE_KEY);
    if (!raw) return emptyNotepadState();
    const parsed = JSON.parse(raw) as Partial<NotepadState> | null;
    if (!parsed || typeof parsed !== 'object') return emptyNotepadState();

    const general = typeof parsed.general === 'string' ? parsed.general : '';
    const bySymbol: Record<string, string> = {};
    if (parsed.bySymbol && typeof parsed.bySymbol === 'object') {
      for (const [key, val] of Object.entries(parsed.bySymbol)) {
        const sym = normalizeNotepadSymbol(key);
        if (sym && typeof val === 'string' && val.length > 0) {
          bySymbol[sym] = val;
        }
      }
    }
    return { general, bySymbol };
  } catch {
    return emptyNotepadState();
  }
}

export function saveNotepadState(
  state: NotepadState,
  storage: Pick<Storage, 'setItem'> | null | undefined = globalThis.localStorage
): boolean {
  if (!storage) return false;
  try {
    const cleanedBySymbol: Record<string, string> = {};
    for (const [key, val] of Object.entries(state.bySymbol)) {
      const sym = normalizeNotepadSymbol(key);
      if (sym && val.length > 0) {
        cleanedBySymbol[sym] = val;
      }
    }
    storage.setItem(
      NOTEPAD_STORAGE_KEY,
      JSON.stringify({
        general: state.general,
        bySymbol: cleanedBySymbol,
      })
    );
    return true;
  } catch {
    return false;
  }
}

export function getNoteText(state: NotepadState, tab: NotepadTab, symbol: string): string {
  if (tab === 'general') return state.general;
  const sym = normalizeNotepadSymbol(symbol);
  return sym ? (state.bySymbol[sym] ?? '') : '';
}

export function setNoteText(
  state: NotepadState,
  tab: NotepadTab,
  symbol: string,
  text: string
): NotepadState {
  if (tab === 'general') {
    return {
      ...state,
      general: text,
    };
  }
  const sym = normalizeNotepadSymbol(symbol);
  if (!sym) return state;
  const nextBySymbol = { ...state.bySymbol };
  if (text.length === 0) {
    delete nextBySymbol[sym];
  } else {
    nextBySymbol[sym] = text;
  }
  return {
    ...state,
    bySymbol: nextBySymbol,
  };
}
