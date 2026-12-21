import { describe, expect, it } from 'vitest';
import {
  NOTEPAD_STORAGE_KEY,
  emptyNotepadState,
  getNoteText,
  loadNotepadState,
  saveNotepadState,
  setNoteText,
} from './mini-notepad.utils';

function createMemoryStorage(initial?: Record<string, string>): Storage {
  const map = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

describe('Mini Notepad utilities', () => {
  it('returns empty state when storage is empty or corrupted', () => {
    const empty = createMemoryStorage();
    expect(loadNotepadState(empty)).toEqual(emptyNotepadState());

    const corrupted = createMemoryStorage({ [NOTEPAD_STORAGE_KEY]: '{bad-json' });
    expect(loadNotepadState(corrupted)).toEqual(emptyNotepadState());
  });

  it('stores and retrieves general and per-symbol notes cleanly', () => {
    let state = emptyNotepadState();
    state = setNoteText(state, 'symbol', 'reliance', 'Watch 44 MA bounce');
    state = setNoteText(state, 'general', 'RELIANCE', 'Max 1% risk per trade');

    expect(getNoteText(state, 'symbol', 'RELIANCE')).toBe('Watch 44 MA bounce');
    expect(getNoteText(state, 'general', 'TCS')).toBe('Max 1% risk per trade');

    const storage = createMemoryStorage();
    expect(saveNotepadState(state, storage)).toBe(true);

    const reloaded = loadNotepadState(storage);
    expect(reloaded).toEqual({
      general: 'Max 1% risk per trade',
      bySymbol: { RELIANCE: 'Watch 44 MA bounce' },
    });
  });

  it('removes empty symbol entries instead of bloating storage', () => {
    let state = setNoteText(emptyNotepadState(), 'symbol', 'TCS', 'Breakout above 4000');
    state = setNoteText(state, 'symbol', 'TCS', '');

    expect(state.bySymbol).toEqual({});
    expect(getNoteText(state, 'symbol', 'TCS')).toBe('');

    const storage = createMemoryStorage();
    saveNotepadState(state, storage);
    expect(loadNotepadState(storage).bySymbol).toEqual({});
  });
});
