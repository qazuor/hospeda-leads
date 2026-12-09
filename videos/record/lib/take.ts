import { copyFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium, type Locator, type Page } from 'playwright';
import { assetPaths } from '../../config/asset-paths.js';
import { DEVICES, type DeviceName } from '../../config/device.js';
import { type Box, type CaptureFrame, type EditEvent, TOUCH_LEAD } from '../../src/edit/timeline.js';
import { CONNECTION_ATTRIBUTE, INSTALLED_ATTRIBUTE, INSTALLED_EVENT, USER_ATTRIBUTE } from '../../../userscript/src/announce.js';
import { USERSCRIPT_VERSION } from '../../../userscript/src/version.js';

/** The seeded seller every take signs in as: the simulated script announces itself connected to this account. */
const SELLER_EMAIL = 'sofia@demo.hospeda.test';

/** What the camera frames: one element, the union of several, or the whole page (`null`). */
export type Region = Locator | readonly Locator[] | null;

/** Reading time of a caption in milliseconds (the owner's rule from the first seller video). */
export function captionDuration(text: string): number { return Math.max(2600, Math.min(4200, 1400 + text.length * 38)); }

/** A recording session: drive the page with these helpers; every helper logs what the edit needs. */
export type Take = {
  readonly page: Page;
  /** Shows a caption and, when `region` is given, frames it; then waits the reading time. */
  say: (text: string, region?: Region) => Promise<void>;
  /** Frames `region` without a caption. */
  look: (region: Region) => Promise<void>;
  /** Touches `target` after giving the camera and finger time to get there; returns the touch time. */
  tap: (target: Locator, options?: { region?: Region; settle?: number }) => Promise<number>;
  /** Touches `target` and types `value` visibly. */
  type: (target: Locator, value: string, options?: { region?: Region }) => Promise<void>;
  /** Changes page by touching `via` (or running it) and waits for `ready`; the edit fades between both pages. */
  go: (via: Locator | (() => Promise<unknown>), ready: () => Promise<unknown>) => Promise<void>;
  /** Hides the current caption. */
  clear: () => Promise<void>;
  /** Keeps the screen as it is. */
  hold: (ms: number) => Promise<void>;
  /** Opens `path`, waits for `ready` and only then starts the capture (the take never opens on a blank page). */
  start: (path: string, ready: () => Promise<unknown>) => Promise<void>;
  /** Stops the capture and writes frames, events and Remotion props. */
  close: () => Promise<void>;
};

/**
 * Starts a guarded local capture (CDP screencast at the device's DPR) and returns the recording helpers. Phones tap,
 * desktops click. `showUserscriptGate` lets the CRM see a regular browser, so the «install the script» screen appears.
 */
export async function recordTake({ video, device = 'mobile', showUserscriptGate = false }: { video: string; device?: DeviceName; showUserscriptGate?: boolean }): Promise<Take> {
  const { viewport: VIEWPORT, dpr: DPR, touch: isTouch } = DEVICES[device];
  const env = process['env'];
  const crmUrl = env.CRM_URL ?? '';
  const url = new URL(crmUrl);
  if (!['localhost', '127.0.0.1'].includes(url.hostname)) throw new Error('Recording is limited to CRM_URL on localhost or 127.0.0.1.');
  const cookie = env.CRM_VIDEO_COOKIE;
  if (!cookie) throw new Error('Set CRM_VIDEO_COOKIE to the cookie printed by the seed.');
  const paths = assetPaths();
  const takeDir = join(paths.recordingsDir, video, new Date().toISOString().replaceAll(':', '-'));
  const framesDir = join(takeDir, 'frames');
  await mkdir(framesDir, { recursive: true });
  const browser = await chromium.launch({ channel: 'chromium', args: [`--force-device-scale-factor=${DPR}`] });
  const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: DPR, isMobile: isTouch, hasTouch: isTouch, locale: 'es-AR', timezoneId: 'America/Argentina/Buenos_Aires' });
  if (showUserscriptGate) await context.addInitScript("Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false })");
  // On a computer the CRM blocks WhatsApp and Instagram until the script announces itself (src/helpers/userscriptGate.ts).
  // Takes after video 8 record with the script installed: set the same <html> attributes the current, connected script sets.
  else if (!isTouch) await context.addInitScript(`(() => { const announce = () => { const html = document.documentElement; if (!html) return; html.setAttribute(${JSON.stringify(INSTALLED_ATTRIBUTE)}, ${JSON.stringify(USERSCRIPT_VERSION)}); html.setAttribute(${JSON.stringify(CONNECTION_ATTRIBUTE)}, 'connected'); html.setAttribute(${JSON.stringify(USER_ATTRIBUTE)}, ${JSON.stringify(SELLER_EMAIL)}); document.dispatchEvent(new Event(${JSON.stringify(INSTALLED_EVENT)})); }; announce(); document.addEventListener('DOMContentLoaded', announce); })()`);
  await context.addCookies([{ name: 'hospeda_leads_session', value: cookie.split('=')[1] ?? cookie, url: crmUrl }]);
  await context.route('**/*', async (route) => {
    const host = new URL(route.request().url()).hostname.toLowerCase();
    if (/(^|\.)wa\.me$|whatsapp|instagram|brevo/i.test(host)) return route.fulfill({ status: 204, body: '' });
    return route.continue();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  let started = Date.now();
  const now = (): number => (Date.now() - started) / 1000;
  const events: EditEvent[] = [];
  const frames: CaptureFrame[] = [];
  const cdp = await context.newCDPSession(page);
  cdp.on('Page.screencastFrame', async ({ data, sessionId }) => {
    const file = `${String(frames.length).padStart(5, '0')}.jpg`;
    const t = now();
    frames.push({ file, t });
    await writeFile(join(framesDir, file), Buffer.from(data, 'base64'));
    await cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => undefined);
  });

  let region: Region = null;
  const rect = async (locator: Locator): Promise<Box | null> => {
    // A region can disappear (a calendar closes after picking a day): don't wait for it, frame the page instead.
    const r = await locator.boundingBox({ timeout: 1500 }).catch(() => null);
    return r ? { x: r.x, y: r.y, w: r.width, h: r.height } : null;
  };
  const measure = async (target: Region): Promise<Box | null> => {
    if (!target) return null;
    const boxes = (await Promise.all((Array.isArray(target) ? target : [target as Locator]).map(rect))).filter((b): b is Box => b !== null);
    if (!boxes.length) return null;
    const x = Math.max(0, Math.min(...boxes.map((b) => b.x))), y = Math.max(0, Math.min(...boxes.map((b) => b.y)));
    const r = Math.min(VIEWPORT.width, Math.max(...boxes.map((b) => b.x + b.w))), bottom = Math.min(VIEWPORT.height, Math.max(...boxes.map((b) => b.y + b.h)));
    return { x, y, w: Math.max(1, r - x), h: Math.max(1, bottom - y) };
  };
  /** Smooth-scrolls `locator` into the comfortable band; when the page moved, re-frames the current region. */
  const reveal = async (locator: Locator): Promise<void> => {
    const before = await rect(locator);
    if (before && before.y >= 80 && before.y + before.h <= VIEWPORT.height - 120) return;
    await locator.evaluate('(el) => el.scrollIntoView({ block: "center", behavior: "smooth" })');
    await page.waitForTimeout(700);
    const after = await rect(locator);
    // Some pages ignore scrollIntoView (the help center does): scroll the window itself, just as smoothly.
    if (before && after && Math.abs(after.y - before.y) < 1) {
      await page.evaluate(`window.scrollBy({ top: ${after.y + after.h / 2 - VIEWPORT.height / 2}, behavior: 'smooth' })`);
      await page.waitForTimeout(800);
    }
    if (region) events.push({ kind: 'shot', t: now(), box: await measure(region) });
  };
  const frameRegion = async (target: Region): Promise<void> => {
    const first = Array.isArray(target) ? target[0] : target;
    if (first) await reveal(first as Locator);
    region = target;
    events.push({ kind: 'shot', t: now(), box: await measure(target) });
  };
  const touch = async (target: Locator, options: { region?: Region } = {}): Promise<Box> => {
    if (options.region !== undefined) await frameRegion(options.region);
    await reveal(target);
    const box = await measure(target);
    if (!box) throw new Error('Touch target is not visible.');
    await page.waitForTimeout(TOUCH_LEAD * 1000);
    return box;
  };

  /**
   * The screencast only sends a frame when the page repaints, and a page that settles quietly may send none: an
   * invisible change forces the current screen into the capture (after a page change and before closing).
   */
  const repaint = async (): Promise<void> => {
    await page.evaluate("document.body.style.opacity = '0.999'");
    await page.waitForTimeout(120);
    await page.evaluate("document.body.style.opacity = ''");
  };

  const take: Take = {
    page,
    start: async (path, ready) => {
      await page.goto(new URL(path, crmUrl).toString(), { waitUntil: 'domcontentloaded' });
      await ready();
      await page.waitForTimeout(400);
      started = Date.now();
      await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: VIEWPORT.width * DPR, maxHeight: VIEWPORT.height * DPR, everyNthFrame: 1 });
      await page.waitForTimeout(300);
    },
    say: async (text, target) => {
      if (target !== undefined) await frameRegion(target);
      events.push({ kind: 'caption', t: now(), text });
      await page.waitForTimeout(captionDuration(text));
    },
    look: async (target) => { await frameRegion(target); await page.waitForTimeout(TOUCH_LEAD * 1000); },
    tap: async (target, options = {}) => {
      const box = await touch(target, options);
      const t = now();
      events.push({ kind: 'tap', t, box });
      await (isTouch ? target.tap() : target.click());
      await page.waitForTimeout(options.settle ?? 700);
      return t;
    },
    type: async (target, value, options = {}) => {
      const box = await touch(target, options);
      const t = now();
      await (isTouch ? target.tap() : target.click());
      await target.press('ControlOrMeta+A');
      await target.pressSequentially(value, { delay: 70 });
      events.push({ kind: 'type', t, end: now(), box });
      await page.waitForTimeout(600);
    },
    go: async (via, ready) => {
      const t = typeof via === 'function' ? (await via(), now()) : await take.tap(via, { settle: 0 });
      await ready();
      await repaint();
      await page.waitForTimeout(230);
      events.push({ kind: 'nav', t, end: now() });
      region = null;
    },
    clear: async () => { events.push({ kind: 'clear', t: now() }); },
    hold: async (ms) => { await page.waitForTimeout(ms); },
    close: async () => {
      await repaint();
      await page.waitForTimeout(800);
      await cdp.send('Page.stopScreencast').catch(() => undefined);
      await context.close();
      await browser.close();
      const record = { viewport: VIEWPORT, dpr: DPR, frames: frames.length, events };
      await writeFile(join(takeDir, 'frames.json'), JSON.stringify(frames));
      await writeFile(join(takeDir, 'events.json'), JSON.stringify(record, null, 2));
      const publicTake = resolve(paths.publicDir, 'crm', video);
      await rm(join(publicTake, 'frames'), { recursive: true, force: true });
      await mkdir(join(publicTake, 'frames'), { recursive: true });
      for (const frame of frames) await copyFile(join(framesDir, frame.file), join(publicTake, 'frames', frame.file));
      await writeFile(join(publicTake, 'remotion-props.json'), JSON.stringify({ events, frames, framesSrc: `crm/${video}/frames` }));
    },
  };
  return take;
}
