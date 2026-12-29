import { useSyncExternalStore } from 'react';

export type Level = 'Beginner' | 'Intermediate' | 'Expert';
export const LEVELS: readonly Level[] = ['Beginner', 'Intermediate', 'Expert'];

export type Design = {
  text: string;
  font: string;
  weight: number;
  size: number;
  tracking: number;
  leading: number;
  align: 'left' | 'center' | 'right';
  casing: 'none' | 'uppercase' | 'lowercase';
  guides: boolean;
};

export type State = {
  version: 1;
  level: Level;
  results: Record<string, { drill: number; quiz: number }>;
  days: string[];
  boards: { id: string; design: Design }[];
};

export function isComplete(result?: State['results'][string]): boolean {
  return Boolean(result && result.drill > 0 && result.quiz > 0);
}

export type StorageAdapter = {
  read(): State;
  write(s: State): void;
  account(): Promise<null | { id: string; subscribed: boolean }>;
};

const KEY = 'typolab.v1';
const MAX_IMPORT_BYTES = 1_048_576;
const LESSON_IDS = new Set([
  'anatomy', 'families', 'emphasis', 'spacing', 'hierarchy', 'alignment',
  'grids', 'optical', 'micro',
]);

export function defaultState(): State {
  return { version: 1, level: 'Beginner', results: {}, days: [], boards: [] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function validateDesign(value: unknown): Design {
  if (!isRecord(value)) throw new TypeError('Invalid board design.');
  const { text, font, weight, size, tracking, leading, align, casing, guides } = value;
  if (typeof text !== 'string' || text.length > 10_000) throw new TypeError('Design text must be 10,000 characters or fewer.');
  if (typeof font !== 'string' || font.length < 1 || font.length > 200 || /^data:/i.test(font)) {
    throw new TypeError('Invalid font reference. Font files cannot be stored in progress JSON.');
  }
  if (typeof weight !== 'number' || !Number.isFinite(weight) || weight < 100 || weight > 900) throw new TypeError('Invalid font weight.');
  if (typeof size !== 'number' || !Number.isFinite(size) || size < 12 || size > 180) throw new TypeError('Invalid type size.');
  if (typeof tracking !== 'number' || !Number.isFinite(tracking) || tracking < -4 || tracking > 24) throw new TypeError('Invalid tracking.');
  if (typeof leading !== 'number' || !Number.isFinite(leading) || leading < 0.8 || leading > 2) throw new TypeError('Invalid leading.');
  if (align !== 'left' && align !== 'center' && align !== 'right') throw new TypeError('Invalid alignment.');
  if (casing !== 'none' && casing !== 'uppercase' && casing !== 'lowercase') throw new TypeError('Invalid casing.');
  if (typeof guides !== 'boolean') throw new TypeError('Invalid guide setting.');
  return { text, font, weight, size, tracking, leading, align, casing, guides };
}

function validateState(value: unknown): State {
  if (!isRecord(value) || value.version !== 1 || !LEVELS.includes(value.level as Level)) {
    throw new TypeError('Unsupported or malformed TypoLab progress file.');
  }
  if (!isRecord(value.results)) throw new TypeError('Invalid lesson results.');
  const results: State['results'] = {};
  for (const [id, score] of Object.entries(value.results)) {
    if (!LESSON_IDS.has(id) || !isRecord(score) ||
      typeof score.drill !== 'number' || !Number.isFinite(score.drill) || score.drill < 0 || score.drill > 100 ||
      typeof score.quiz !== 'number' || !Number.isFinite(score.quiz) || score.quiz < 0 || score.quiz > 100) {
      throw new TypeError(`Invalid results for lesson “${id}”.`);
    }
    results[id] = { drill: score.drill, quiz: score.quiz };
  }
  if (!Array.isArray(value.days) || value.days.some((day) => !isDate(day)) || new Set(value.days).size !== value.days.length) {
    throw new TypeError('Practice dates must be unique valid local dates.');
  }
  if (!Array.isArray(value.boards)) throw new TypeError('Invalid saved boards.');
  const ids = new Set<string>();
  const boards = value.boards.map((board) => {
    if (!isRecord(board) || typeof board.id !== 'string' || !board.id || board.id.length > 100 || ids.has(board.id)) {
      throw new TypeError('Invalid or duplicate board ID.');
    }
    ids.add(board.id);
    return { id: board.id, design: validateDesign(board.design) };
  });
  return { version: 1, level: value.level as Level, results, days: [...value.days] as string[], boards };
}

function browserStorage(): Storage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; }
  catch { return null; }
}

export const storage: StorageAdapter = {
  read(): State {
    const target = browserStorage();
    if (!target) return defaultState();
    try {
      const raw = target.getItem(KEY);
      if (!raw) return defaultState();
      return validateState(JSON.parse(raw));
    }
    catch { return defaultState(); }
  },
  write(state): void {
    const target = browserStorage();
    if (!target) throw new Error('Local storage is unavailable; progress was not saved.');
    try { target.setItem(KEY, JSON.stringify(validateState(state))); }
    catch (error) {
      throw new Error(`Could not save progress: ${error instanceof Error ? error.message : String(error)}`);
    }
  },
  async account() { return null; },
};

function freezeState(value: State): State {
  for (const result of Object.values(value.results)) Object.freeze(result);
  for (const board of value.boards) { Object.freeze(board.design); Object.freeze(board); }
  Object.freeze(value.results);
  Object.freeze(value.days);
  Object.freeze(value.boards);
  return Object.freeze(value);
}

let snapshot = freezeState(storage.read());
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); };
const getSnapshot = () => snapshot;
const notify = () => { for (const listener of listeners) listener(); };

function commit(next: State): void {
  const checked = validateState(next);
  storage.write(checked);
  snapshot = freezeState(checked);
  notify();
}

export function useProgress(): State {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function setLevel(level: Level): void {
  if (!LEVELS.includes(level)) throw new TypeError('Unknown learning level.');
  commit({ ...snapshot, level });
}

function localDay(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function finish(id: string, drill: number, quiz: number): void {
  if (!LESSON_IDS.has(id)) throw new TypeError('Unknown lesson.');
  for (const score of [drill, quiz]) if (!Number.isFinite(score) || score < 0 || score > 100) throw new RangeError('Scores must be finite values from 0 to 100.');
  const previous = snapshot.results[id];
  const today = localDay();
  commit({
    ...snapshot,
    results: { ...snapshot.results, [id]: { drill: Math.max(previous?.drill ?? 0, drill), quiz: Math.max(previous?.quiz ?? 0, quiz) } },
    days: snapshot.days.includes(today) ? [...snapshot.days] : [...snapshot.days, today],
  });
}

function makeId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `board-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function saveBoard(design: Design): string {
  const checked = validateDesign(design);
  const id = makeId();
  commit({ ...snapshot, boards: [...snapshot.boards, { id, design: checked }] });
  return id;
}

export function removeBoard(id: string): void {
  commit({ ...snapshot, boards: snapshot.boards.filter((board) => board.id !== id) });
}

export function streak(state: State): number {
  const days = new Set(state.days.filter(isDate));
  const today = localDay();
  const yesterdayDate = new Date();
  yesterdayDate.setDate(yesterdayDate.getDate() - 1);
  const yesterday = `${yesterdayDate.getFullYear()}-${String(yesterdayDate.getMonth() + 1).padStart(2, '0')}-${String(yesterdayDate.getDate()).padStart(2, '0')}`;
  let cursor = days.has(today) ? today : yesterday;
  if (!days.has(cursor)) return 0;
  let count = 0;
  while (days.has(cursor)) {
    count += 1;
    const [year, month, day] = cursor.split('-').map(Number);
    const date = new Date(year, month - 1, day - 1);
    cursor = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }
  return count;
}

export function exportJSON(): void {
  const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'typolab-progress.json';
  document.body.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export async function importJSON(file: File): Promise<void> {
  if (!file || file.size > MAX_IMPORT_BYTES) throw new RangeError('Progress file is too large (maximum 1 MB).');
  const text = await file.text();
  if (new TextEncoder().encode(text).byteLength > MAX_IMPORT_BYTES) throw new RangeError('Progress file is too large (maximum 1 MB).');
  let parsed: unknown;
  try { parsed = JSON.parse(text); }
  catch { throw new TypeError('Progress file is not valid JSON.'); }
  commit(validateState(parsed));
}

export function reset(): void {
  commit(defaultState());
}
