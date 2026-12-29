import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  defaultState, finish, importJSON, removeBoard, reset, saveBoard, setLevel,
  storage, streak, useProgress,
} from './storage';
import { checkEntitlement, FEATURES } from './entitlements';

const design = {
  text: 'TypoLab', font: 'Inter', weight: 500, size: 48, tracking: 1,
  leading: 1.2, align: 'left' as const, casing: 'none' as const, guides: true,
};
const jsonFile = (text: string) => ({ size: new TextEncoder().encode(text).byteLength, text: async () => text }) as File;

describe('local progress', () => {
  let mockStorage: { getItem: ReturnType<typeof vi.fn>; setItem: ReturnType<typeof vi.fn>; removeItem: ReturnType<typeof vi.fn> };
  beforeEach(() => {
    const values = new Map<string, string>();
    mockStorage = {
      getItem: vi.fn((key: string) => values.get(key) ?? null),
      setItem: vi.fn((key: string, value: string) => { values.set(key, value); }),
      removeItem: vi.fn((key: string) => { values.delete(key); }),
    };
    vi.stubGlobal('localStorage', mockStorage);
    vi.useRealTimers();
    reset();
  });
  afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

  it('starts fresh and stores the default versioned state', () => {
    expect(storage.read()).toEqual(defaultState());
    expect(JSON.parse(mockStorage.getItem('typolab.v1')!)).toEqual(defaultState());
  });

  it('keeps best scores, records a day once, and counts today and yesterday', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 5, 10, 12));
    finish('anatomy', 80, 90);
    finish('anatomy', 70, 95);
    expect(storage.read().results.anatomy).toEqual({ drill: 80, quiz: 95 });
    expect(storage.read().days).toEqual(['2026-06-10']);
    vi.setSystemTime(new Date(2026, 5, 11, 12));
    finish('families', 60, 70);
    expect(streak(storage.read())).toBe(2);
  });

  it('saves and removes boards with validated design fields', () => {
    const id = saveBoard(design);
    expect(storage.read().boards).toEqual([{ id, design }]);
    removeBoard(id);
    expect(storage.read().boards).toEqual([]);
  });

  it('reloads persisted state and restores an exact valid import after reset', async () => {
    setLevel('Intermediate');
    finish('micro', 88, 91);
    const saved = storage.read();
    const json = JSON.stringify(saved);
    reset();
    expect(storage.read()).toEqual(defaultState());
    await importJSON(jsonFile(json));
    expect(storage.read()).toEqual(saved);
  });

  it('rejects malformed or oversized imports atomically', async () => {
    const before = storage.read();
    await expect(importJSON(jsonFile('{"version":2}'))).rejects.toThrow();
    await expect(importJSON(jsonFile('x'.repeat(1_048_577)))).rejects.toThrow(/too large/);
    await expect(importJSON(jsonFile(JSON.stringify({ ...before, results: { nope: { drill: 1, quiz: 2 } } })))).rejects.toThrow();
    expect(storage.read()).toEqual(before);
  });

  it('reports write failures without changing the visible snapshot', () => {
    const before = storage.read();
    mockStorage.setItem.mockImplementation(() => { throw new Error('quota exceeded'); });
    expect(() => setLevel('Expert')).toThrow(/Could not save progress.*quota exceeded/);
    expect(storage.read()).toEqual(before);
  });

  it('keeps all launch features free and the account adapter isolated', async () => {
    expect(Object.keys(FEATURES)).toEqual(['studio.export', 'studio.uploadFont', 'learn.expert', 'gallery.all']);
    expect(Object.keys(FEATURES).every((key) => checkEntitlement(key as keyof typeof FEATURES))).toBe(true);
    await expect(storage.account()).resolves.toBeNull();
  });
});
