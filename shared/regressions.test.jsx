import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Learn from '../features/learn/Learn.jsx';
import { lessons } from '../features/learn/lessons.ts';
import Profile from '../features/profile/Profile.jsx';
import Studio from '../features/studio/Studio.jsx';
import { paint } from '../features/studio/render.ts';
import { loadFont } from './fonts';
import * as entitlements from './entitlements';
import { chooseLevel } from './levels';
import { exportJSON, isComplete, reset, saveBoard } from './storage';

vi.mock('./fonts', async (original) => ({ ...await original(), loadFont: vi.fn() }));

const design = { text: 'Type', font: 'Inter', size: 40, weight: 700, tracking: 0,
  leading: 1.2, casing: 'none', align: 'left', guides: false };
let root, ctx;
const find = (selector) => document.querySelector(selector);
const render = (view) => act(async () => { root.render(view); });

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('localStorage', { setItem: vi.fn(), getItem: vi.fn() });
  reset();
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(find('#root'));
  loadFont.mockResolvedValue({ family: 'typolab-test' });
  ctx = { measureText: text => ({ width: text.length }), fillText: vi.fn() };
  for (const name of ['save','restore','beginPath','rect','clip','setTransform','fillRect']) ctx[name] = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx);
});
afterEach(() => {
  act(() => root.unmount());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('keeps drill feedback out of the quiz and links to the correct level', async () => {
  await render(<Learn id="hierarchy" />);
  expect(document.querySelectorAll('.drill-pair > span')).toHaveLength(6);
  expect(find('.lesson-back').hash).toBe('#learn/intermediate');
  const drill = lessons.find(item => item.id === 'hierarchy').drill;
  act(() => document.querySelectorAll('.drill-option')[drill.answer].click());
  act(() => find('.lesson-card .btn').click());
  expect(find('#quiz-title')).toBeTruthy();
  expect(find('.lesson-feedback')).toBeNull();
  await render(<Learn id="intermediate" />);
  expect(find('a[href="#learn/hierarchy"]')).toBeTruthy();
});

it('gates expert selection and direct routes', async () => {
  vi.spyOn(entitlements, 'checkEntitlement').mockReturnValue(false);
  expect(chooseLevel('Expert', vi.fn())).toBe(false);
  await render(<Learn id="grids" />);
  expect(find('#drill-title')).toBeNull();
});

it('requires both scores for completion', () => {
  expect([{ drill: 0, quiz: 100 }, { drill: 50, quiz: 0 }, { drill: 50, quiz: 50 }].filter(isComplete)).toHaveLength(1);
});

it('uses the loaded family in saved previews and glyphs and caps insertion', async () => {
  const id = saveBoard({ ...design, text: 'x'.repeat(10000) });
  await render(<Profile />);
  expect(find('.profile-board-sample').style.fontFamily).toBe('typolab-test');
  await render(<Studio boardId={id} />);
  act(() => find('.studio-control-tabs button:last-child').click());
  expect(find('.studio-glyph-grid').style.fontFamily).toBe('typolab-test');
  act(() => find('.studio-glyph-grid button').click());
  expect(find('#studio-text').value.length).toBe(10000);
  expect(find('.studio-feedback').textContent).toContain('10,000');
});

it('keeps the file picker available on the glyph tab', async () => {
  const id = saveBoard({ ...design, font: 'local-missing' });
  await render(<Studio boardId={id} />);
  act(() => find('.studio-control-tabs button:last-child').click());
  const click = vi.spyOn(find('.studio-upload input'), 'click');
  act(() => find('.studio-missing-font button').click());
  expect(click).toHaveBeenCalled();
});

it('draws text even if the font request fails', async () => {
  loadFont.mockRejectedValueOnce(new Error('offline'));
  await paint(document.createElement('canvas'), design);
  expect(ctx.fillText).toHaveBeenCalled();
  expect(ctx.font).toContain('Arial');
});

it('keeps the backup URL live during the attached download click', () => {
  vi.useFakeTimers();
  vi.stubGlobal('URL', { createObjectURL: () => 'blob:test', revokeObjectURL: vi.fn() });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () {
    expect(this.isConnected).toBe(true);
  });
  exportJSON();
  expect(URL.revokeObjectURL).not.toHaveBeenCalled();
  vi.runAllTimers();
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test');
});
