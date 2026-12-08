import { VIEWPORT } from '../../config/device.js';

/** Rectangle in CSS pixels of the recorded page (412 × 750 viewport). */
export type Box = { readonly x: number; readonly y: number; readonly w: number; readonly h: number };

/**
 * One entry of a take's edit log. Times are seconds since the capture started (same origin as the frames).
 * - `shot`: what the camera should frame from `t` on (`null` = the whole page).
 * - `caption`/`clear`: the explanatory text shown from `t` until the next caption, clear or navigation.
 * - `tap`/`type`: the moment the finger touches `box` (`type` keeps typing until `end`).
 * - `nav`: a page change; the last frame before `t` is held until `end`, then the new page fades in.
 */
export type EditEvent =
  | { readonly kind: 'shot'; readonly t: number; readonly box: Box | null }
  | { readonly kind: 'caption'; readonly t: number; readonly text: string }
  | { readonly kind: 'clear'; readonly t: number }
  | { readonly kind: 'tap'; readonly t: number; readonly box: Box }
  | { readonly kind: 'type'; readonly t: number; readonly end: number; readonly box: Box }
  | { readonly kind: 'nav'; readonly t: number; readonly end: number };

/** Camera state: centre of the visible window in page pixels and zoom (1 = whole page). */
export type Camera = { readonly cx: number; readonly cy: number; readonly z: number };

/** Seconds the finger needs to travel to a touch; the recorder waits `TOUCH_LEAD` before every touch. */
export const TOUCH_LEAD = 1.2;
const FINGER_SETTLE = 0.15;
/** Finger travel time: longer for longer trips, always within the touch lead. */
const fingerMove = (distance: number): number => clamp(0.45 + distance / 600, 0.5, TOUCH_LEAD - FINGER_SETTLE - 0.05);
const MAX_ZOOM = 1.55;
const MARGIN = 16;
const FADE = 0.3;
/** Size of the recorded page in CSS pixels; every camera function defaults to the mobile reference device. */
export type Size = { readonly width: number; readonly height: number };
const MOBILE: Size = VIEWPORT;

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
/** Smooth start and stop (ease-in-out cubic). */
export const easeInOut = (x: number): number => { const p = clamp(x, 0, 1); return p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2; };

/** Camera that frames `box` whole, with margin, zooming at most `MAX_ZOOM`. */
export function framing({ box, viewport = MOBILE }: { box: Box | null; viewport?: Size }): Camera {
  const { width: W, height: H } = viewport;
  if (!box) return { cx: W / 2, cy: H / 2, z: 1 };
  const z = clamp(Math.min(W / (box.w + 2 * MARGIN), H / (box.h + 2 * MARGIN)), 1, MAX_ZOOM);
  return clampCamera({ camera: { cx: box.x + box.w / 2, cy: box.y + box.h / 2, z }, viewport });
}

/** Keeps the visible window inside the page. */
export function clampCamera({ camera, viewport = MOBILE }: { camera: Camera; viewport?: Size }): Camera {
  const { width: W, height: H } = viewport;
  const halfW = W / (2 * camera.z), halfH = H / (2 * camera.z);
  return { cx: clamp(camera.cx, halfW, W - halfW), cy: clamp(camera.cy, halfH, H - halfH), z: camera.z };
}

/** Visible window of a camera, in page pixels. */
export function windowOf({ camera, viewport = MOBILE }: { camera: Camera; viewport?: Size }): Box {
  const { width: W, height: H } = viewport;
  const w = W / camera.z, h = H / camera.z;
  return { x: camera.cx - w / 2, y: camera.cy - h / 2, w, h };
}

const inside = (inner: Box, outer: Box, pad = 6): boolean => inner.x >= outer.x + pad && inner.y >= outer.y + pad && inner.x + inner.w <= outer.x + outer.w - pad && inner.y + inner.h <= outer.y + outer.h - pad;
/** A camera target that starts at `t`. */
export type Shot = { readonly t: number; readonly target: Camera };

/**
 * Builds the camera plan: explicit shots, a full-page shot at every navigation, and an extra shot before a touch whose
 * target would fall outside the current window (it frames the target's full-width row so nothing gets cut).
 */
export function planShots({ events, viewport = MOBILE }: { events: readonly EditEvent[]; viewport?: Size }): Shot[] {
  const W = viewport.width;
  const sorted = [...events].sort((a, b) => a.t - b.t);
  const shots: Shot[] = [{ t: -10, target: framing({ box: null, viewport }) }];
  for (const event of sorted) {
    const current = shots[shots.length - 1]!.target;
    if (event.kind === 'shot') shots.push({ t: event.t, target: framing({ box: event.box, viewport }) });
    else if (event.kind === 'nav') shots.push({ t: event.t, target: framing({ box: null, viewport }) });
    else if ((event.kind === 'tap' || event.kind === 'type') && !inside(event.box, windowOf({ camera: current, viewport }))) {
      const row: Box = { x: 0, y: event.box.y - 40, w: W, h: event.box.h + 80 };
      shots.push({ t: event.t - TOUCH_LEAD, target: framing({ box: row, viewport }) });
    }
    // A tap usually changes what is on screen (a dialog opens, a list updates): back off to the whole page right
    // away instead of keeping a close-up of content that is no longer there.
    if (event.kind === 'tap' && shots[shots.length - 1]!.target.z > 1.15) shots.push({ t: event.t + 0.05, target: framing({ box: null, viewport }) });
  }
  return shots.sort((a, b) => a.t - b.t);
}

/** Camera at `time`: eased from the previous target, backing off (zooming out) mid-way when the move is long. */
export function cameraAt({ shots, time, viewport = MOBILE }: { shots: readonly Shot[]; time: number; viewport?: Size }): Camera {
  const H = viewport.height;
  let index = 0;
  for (let i = 0; i < shots.length; i++) if (shots[i]!.t <= time) index = i;
  const shot = shots[index]!;
  if (index === 0) return shot.target;
  const from = cameraAtStart({ shots, index, viewport });
  const to = shot.target;
  const distance = Math.hypot(to.cx - from.cx, to.cy - from.cy);
  const far = !inside({ x: to.cx - 1, y: to.cy - 1, w: 2, h: 2 }, windowOf({ camera: from, viewport }), 0);
  // Backing off and coming back in is two moves in one: it gets extra time so neither half feels rushed.
  const duration = clamp(0.7 + (distance / H) * 0.6 + Math.abs(to.z - from.z) * 1.2 + (far ? 0.5 : 0), 0.8, 1.8);
  const p = easeInOut((time - shot.t) / duration);
  const dip = far ? (Math.min(from.z, to.z) - 1) * 0.85 * Math.sin(Math.PI * p) : 0;
  return clampCamera({ camera: { cx: from.cx + (to.cx - from.cx) * p, cy: from.cy + (to.cy - from.cy) * p, z: Math.max(1, from.z + (to.z - from.z) * p - dip) }, viewport });
}

/** Where the camera actually was when shot `index` started (the previous move may not have finished). */
function cameraAtStart({ shots, index, viewport }: { shots: readonly Shot[]; index: number; viewport: Size }): Camera {
  if (index <= 1) return shots[0]!.target;
  return cameraAt({ shots: shots.slice(0, index), time: shots[index]!.t, viewport });
}

/** Finger state in page pixels; `press` runs 0→1 during the half second after a touch, `opacity` 0 when hidden. */
export type Finger = { readonly x: number; readonly y: number; readonly opacity: number; readonly press: number; readonly target: Box | null };

/** Finger at `time`: travels to each touch over the lead, presses, lingers and fades when nothing follows. */
export function fingerAt({ events, time, viewport = MOBILE }: { events: readonly EditEvent[]; time: number; viewport?: Size }): Finger {
  const touches = events.filter((e): e is Extract<EditEvent, { kind: 'tap' | 'type' }> => e.kind === 'tap' || e.kind === 'type').sort((a, b) => a.t - b.t);
  const point = (box: Box) => ({ x: box.x + box.w / 2, y: box.y + box.h / 2 });
  const nextIndex = touches.findIndex((touch) => touch.t > time);
  const next = nextIndex === -1 ? undefined : touches[nextIndex];
  const prev = nextIndex === -1 ? touches[touches.length - 1] : touches[nextIndex - 1];
  const end = next ? point(next.box) : undefined;
  const linked = Boolean(prev && next && next.t - prev.t < 3.2);
  const start = end ? (linked && prev ? point(prev.box) : { x: end.x + 70, y: end.y + 150 }) : undefined;
  const move = start && end ? fingerMove(Math.hypot(end.x - start.x, end.y - start.y)) : 0;
  if (next && end && start && time >= next.t - move - FINGER_SETTLE) {
    const p = easeInOut((time - (next.t - move - FINGER_SETTLE)) / move);
    const opacity = linked ? 1 : clamp((time - (next.t - move - FINGER_SETTLE)) / 0.25, 0, 1);
    return { x: start.x + (end.x - start.x) * p, y: start.y + (end.y - start.y) * p, opacity, press: 0, target: next.box };
  }
  if (!prev) return { x: viewport.width / 2, y: viewport.height / 2, opacity: 0, press: 0, target: null };
  const since = time - prev.t;
  const linger = next && next.t - prev.t < 3.2 ? Infinity : 1.4;
  const opacity = since < linger ? 1 : clamp(1 - (since - linger) / 0.35, 0, 1);
  return { ...point(prev.box), opacity, press: since < 0.5 ? since / 0.5 : 0, target: since < 0.5 ? prev.box : null };
}

/** The caption visible at `time`, with its fade opacity and the time it started. */
export function captionAt({ events, time }: { events: readonly EditEvent[]; time: number }): { text: string; t: number; opacity: number } | null {
  const sorted = [...events].sort((a, b) => a.t - b.t);
  let current: Extract<EditEvent, { kind: 'caption' }> | undefined;
  let endAt = Infinity;
  for (const event of sorted) {
    if (event.t > time) { if (current && (event.kind === 'caption' || event.kind === 'clear' || event.kind === 'nav')) { endAt = event.t; break; } continue; }
    if (event.kind === 'caption') current = event;
    else if (event.kind === 'clear' || event.kind === 'nav') current = undefined;
  }
  if (!current) return null;
  const opacity = Math.min(clamp((time - current.t) / FADE, 0, 1), clamp((endAt - time) / FADE, 0, 1));
  return { text: current.text, t: current.t, opacity };
}

/**
 * What a caption talks about: the latest framing logged with it (a re-frame of the previous block can land a few ms
 * earlier) or, when there is none or it frames the whole page, the next touch. The caption is placed so it never covers this box.
 */
export function captionSubject({ events, captionTime }: { events: readonly EditEvent[]; captionTime: number }): Box | null {
  const shot = events.filter((e): e is Extract<EditEvent, { kind: 'shot' }> => e.kind === 'shot' && e.t <= captionTime + 0.05 && captionTime - e.t < 0.5).at(-1);
  if (shot?.box) return shot.box;
  const touch = events.filter((e): e is Extract<EditEvent, { kind: 'tap' | 'type' }> => (e.kind === 'tap' || e.kind === 'type') && e.t > captionTime).sort((a, b) => a.t - b.t)[0];
  return touch?.box ?? null;
}

/** Capture frame timestamps. */
export type CaptureFrame = { readonly file: string; readonly t: number };

/** Latest frame at or before `time`. */
export function frameAt({ frames, time }: { frames: readonly CaptureFrame[]; time: number }): CaptureFrame | undefined {
  let lo = 0, hi = frames.length - 1, found: CaptureFrame | undefined;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (frames[mid]!.t <= time) { found = frames[mid]; lo = mid + 1; } else hi = mid - 1; }
  return found ?? frames[0];
}

/** During a navigation: the held frame time and how much of the new page shows (0 → 1 over the fade after `end`). */
export function navAt({ events, time }: { events: readonly EditEvent[]; time: number }): { holdAt: number; reveal: number } | null {
  for (const event of events) if (event.kind === 'nav' && time >= event.t && time < event.end + FADE) return { holdAt: event.t - 0.05, reveal: clamp((time - event.end) / FADE, 0, 1) };
  return null;
}

/** Last moment of the take worth showing. */
export function takeEnd({ events, frames }: { events: readonly EditEvent[]; frames: readonly CaptureFrame[] }): number {
  return Math.max(...events.map((e) => ('end' in e ? e.end : e.t)), frames.length ? frames[frames.length - 1]!.t : 0);
}
