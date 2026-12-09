import { describe, expect, it } from 'vitest';
import { VIEWPORT } from '../../config/device.js';
import { type EditEvent, TOUCH_LEAD, cameraAt, captionAt, captionSubject, clampCamera, fingerAt, frameAt, framing, navAt, planShots, windowOf } from './timeline.js';

const W = VIEWPORT.width;
const H = VIEWPORT.height;

describe('framing', () => {
  it('shows the whole page without a box', () => {
    expect(framing({ box: null })).toEqual({ cx: W / 2, cy: H / 2, z: 1 });
  });

  it('caps the zoom and keeps the window inside the page', () => {
    const camera = framing({ box: { x: 0, y: 0, w: 40, h: 20 } });
    const win = windowOf({ camera });
    expect(camera.z).toBe(1.55);
    expect(win.x).toBeCloseTo(0);
    expect(win.y).toBeCloseTo(0);
  });

  it('does not zoom on a full-width block', () => {
    expect(framing({ box: { x: 0, y: 300, w: W, h: 80 } }).z).toBe(1);
  });
});

describe('clampCamera', () => {
  it('pulls a window that leaves the page back inside', () => {
    const win = windowOf({ camera: clampCamera({ camera: { cx: W, cy: H, z: 2 } }) });
    expect(win.x + win.w).toBeCloseTo(W);
    expect(win.y + win.h).toBeCloseTo(H);
  });
});

describe('planShots and cameraAt', () => {
  const events: EditEvent[] = [
    { kind: 'shot', t: 1, box: { x: 20, y: 600, w: 200, h: 60 } },
    { kind: 'tap', t: 3, box: { x: 40, y: 610, w: 80, h: 40 } },
    { kind: 'shot', t: 5, box: { x: 20, y: 100, w: 200, h: 60 } },
  ];

  it('backs off to the whole page right after a tap on a close-up', () => {
    const shots = planShots({ events });
    expect(shots.some((shot) => shot.t === 3.05 && shot.target.z === 1)).toBe(true);
  });

  it('frames the row of a touch that falls outside the current window', () => {
    const shots = planShots({ events: [{ kind: 'shot', t: 1, box: { x: 20, y: 40, w: 200, h: 60 } }, { kind: 'tap', t: 4, box: { x: 30, y: 700, w: 60, h: 30 } }] });
    expect(shots.some((shot) => shot.t === 4 - TOUCH_LEAD)).toBe(true);
  });

  it('moves without jumps between frames', () => {
    const shots = planShots({ events });
    let previous = cameraAt({ shots, time: 0 });
    for (let frame = 1; frame < 8 * 30; frame++) {
      const camera = cameraAt({ shots, time: frame / 30 });
      expect(Math.hypot(camera.cx - previous.cx, camera.cy - previous.cy)).toBeLessThan(25);
      expect(Math.abs(camera.z - previous.z)).toBeLessThan(0.05);
      previous = camera;
    }
  });
});

describe('fingerAt', () => {
  const box = { x: 100, y: 100, w: 40, h: 40 };

  it('arrives at the target exactly at the touch', () => {
    const finger = fingerAt({ events: [{ kind: 'tap', t: 2, box }], time: 2 });
    expect(finger).toMatchObject({ x: 120, y: 120, opacity: 1 });
  });

  it('is hidden long before the first touch and fades after the last', () => {
    expect(fingerAt({ events: [{ kind: 'tap', t: 5, box }], time: 1 }).opacity).toBe(0);
    expect(fingerAt({ events: [{ kind: 'tap', t: 1, box }], time: 4 }).opacity).toBe(0);
  });
});

describe('captionAt', () => {
  const events: EditEvent[] = [{ kind: 'caption', t: 1, text: 'Hola' }, { kind: 'nav', t: 4, end: 5 }];

  it('fades in, holds and ends at the next page change', () => {
    expect(captionAt({ events, time: 1.15 })?.opacity).toBeCloseTo(0.5);
    expect(captionAt({ events, time: 2 })?.opacity).toBe(1);
    expect(captionAt({ events, time: 4.1 })).toBeNull();
  });
});

describe('captionSubject', () => {
  it('uses the latest framing logged with the caption, not a stale re-frame a few ms earlier', () => {
    const nav = { x: 0, y: 687, w: W, h: 63 };
    const events: EditEvent[] = [
      { kind: 'shot', t: 57.351, box: { x: 16, y: 128, w: 294, h: 211 } },
      { kind: 'shot', t: 57.358, box: nav },
      { kind: 'caption', t: 57.361, text: 'La tarea nueva la ves en «Mis tareas».' },
    ];
    expect(captionSubject({ events, captionTime: 57.361 })).toEqual(nav);
  });

  it('falls back to the next touch when the caption frames the whole page', () => {
    const touch = { x: 84, y: 692, w: 80, h: 52 };
    const events: EditEvent[] = [{ kind: 'shot', t: 1, box: null }, { kind: 'caption', t: 1, text: 'Hola' }, { kind: 'tap', t: 5, box: touch }];
    expect(captionSubject({ events, captionTime: 1 })).toEqual(touch);
  });
});

describe('frameAt and navAt', () => {
  it('picks the latest frame at or before a time', () => {
    const frames = [{ file: 'a', t: 0 }, { file: 'b', t: 1 }, { file: 'c', t: 2 }];
    expect(frameAt({ frames, time: 1.5 })?.file).toBe('b');
    expect(frameAt({ frames, time: -1 })?.file).toBe('a');
  });

  it('holds the old page during a navigation and reveals the new one after it', () => {
    const events: EditEvent[] = [{ kind: 'nav', t: 2, end: 3 }];
    expect(navAt({ events, time: 2.5 })).toMatchObject({ reveal: 0 });
    expect(navAt({ events, time: 3.15 })?.reveal).toBeCloseTo(0.5);
    expect(navAt({ events, time: 3.5 })).toBeNull();
  });
});
