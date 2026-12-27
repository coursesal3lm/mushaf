import type { MistakeEntry } from './types';

const KEY_LAST_PAGE = 'standalone_mushaf_lastPage';
const KEY_MISTAKES = 'standalone_mushaf_mistakes';

export function loadLastPage(): number {
  try {
    const p = parseInt(localStorage.getItem(KEY_LAST_PAGE) || '1', 10);
    if (Number.isFinite(p) && p >= 1 && p <= 604) return p;
  } catch {
    // ignore storage errors
  }
  return 1;
}

export function saveLastPage(page: number): void {
  const n = Math.max(1, Math.min(604, Math.floor(page)));
  try {
    localStorage.setItem(KEY_LAST_PAGE, String(n));
  } catch {
    // ignore storage errors
  }
}

export function loadMistakes(): MistakeEntry[] {
  try {
    const raw = localStorage.getItem(KEY_MISTAKES);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function saveMistakes(list: MistakeEntry[]): void {
  try {
    localStorage.setItem(KEY_MISTAKES, JSON.stringify(list));
  } catch {
    // ignore storage errors
  }
}
