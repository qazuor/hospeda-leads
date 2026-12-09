import React, { useMemo } from 'react';
import { AbsoluteFill, Img, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { DEVICES, type DeviceName, type DeviceProfile } from '../../config/device.js';
import { Browser, DESKTOP_PAGE, DESKTOP_UNIT, TOOLBAR_H, WINDOW } from './Browser.js';
import { PAGE_H, PAGE_TOP, PHONE, Phone, SCREEN_W, UNIT } from './Phone.js';
import { type Box, type Camera, type CaptureFrame, type EditEvent, type Shot, type Size, cameraAt, captionAt, captionSubject, easeInOut, fingerAt, frameAt, navAt, planShots, windowOf } from './timeline.js';

/** Where the device and its page sit on the canvas, and how big captions are. */
type Stage = {
  readonly device: DeviceProfile;
  readonly Frame: (props: { children: React.ReactNode; left: number; top: number }) => React.ReactElement;
  readonly frame: { readonly left: number; readonly top: number };
  /** Page area on the canvas, in output pixels. */
  readonly page: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
  /** Output pixels per CSS pixel at zoom 1. */
  readonly unit: number;
  readonly caption: { readonly width: number; readonly font: number; readonly inset: number };
  readonly pill: { readonly top: number; readonly font: number };
};

const PHONE_LEFT = (DEVICES.mobile.video.width - PHONE.w) / 2, PHONE_TOP = 150;
const WINDOW_LEFT = (DEVICES.desktop.video.width - WINDOW.w) / 2, WINDOW_TOP = 100;
const STAGES: Readonly<Record<DeviceName, Stage>> = {
  mobile: { device: DEVICES.mobile, Frame: Phone, frame: { left: PHONE_LEFT, top: PHONE_TOP }, page: { x: PHONE_LEFT + 16, y: PHONE_TOP + 16 + PAGE_TOP, w: SCREEN_W, h: PAGE_H }, unit: UNIT, caption: { width: 960, font: 44, inset: 36 }, pill: { top: 52, font: 30 } },
  desktop: { device: DEVICES.desktop, Frame: Browser, frame: { left: WINDOW_LEFT, top: WINDOW_TOP }, page: { x: WINDOW_LEFT, y: WINDOW_TOP + TOOLBAR_H, w: DESKTOP_PAGE.w, h: DESKTOP_PAGE.h }, unit: DESKTOP_UNIT, caption: { width: 1240, font: 40, inset: 40 }, pill: { top: 26, font: 26 } },
};

/** Maps a page-pixel box to output pixels inside the page area for a camera. */
function toScreen({ box, camera, stage }: { box: Box; camera: Camera; stage: Stage }): Box {
  const win = windowOf({ camera, viewport: stage.device.viewport });
  const k = camera.z * stage.unit;
  return { x: (box.x - win.x) * k, y: (box.y - win.y) * k, w: box.w * k, h: box.h * k };
}

/** One recorded frame placed through the camera. */
function Capture({ src, camera, stage, opacity = 1 }: { src: string; camera: Camera; stage: Stage; opacity?: number }): React.ReactElement {
  const win = windowOf({ camera, viewport: stage.device.viewport });
  const k = camera.z * stage.unit;
  return <Img src={staticFile(src)} style={{ position: 'absolute', left: 0, top: 0, width: stage.page.w, height: stage.page.h, transformOrigin: '0 0', transform: `translate(${-win.x * k}px, ${-win.y * k}px) scale(${camera.z})`, opacity }}/>;
}

/**
 * The recorded CRM inside the device frame: one continuous eased camera, a finger (phone) or cursor (desktop) that
 * travels to every touch with a ring on the target, captions next to the action, and a soft fade on page changes.
 */
export function Tutorial({ device, events, frames, framesSrc, chapter }: { device: DeviceName; events: readonly EditEvent[]; frames: readonly CaptureFrame[]; framesSrc: string; chapter: string }): React.ReactElement {
  const stage = STAGES[device];
  const viewport: Size = stage.device.viewport;
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const time = frame / fps;
  const shots = useMemo(() => planShots({ events, viewport }), [events, viewport]);
  const camera = cameraAt({ shots, time, viewport });
  const nav = navAt({ events, time });
  const live = frameAt({ frames, time });
  const held = nav ? frameAt({ frames, time: nav.holdAt }) : undefined;
  const finger = fingerAt({ events, time, viewport });
  const caption = captionAt({ events, time });
  const point = toScreen({ box: { x: finger.x, y: finger.y, w: 0, h: 0 }, camera, stage });
  const ring = finger.target && finger.opacity > 0 ? toScreen({ box: finger.target, camera, stage }) : null;
  const placement = caption ? captionPlacement({ events, shots, captionTime: caption.t, stage }) : 'bottom';
  const rise = caption ? (1 - easeInOut(Math.min(1, (time - caption.t) / 0.3))) * 14 : 0;
  const { Frame } = stage;
  const canvasW = stage.device.video.width;
  return <AbsoluteFill style={{ background: 'radial-gradient(ellipse at 50% 40%,#22394a,#0b1524 70%)', fontFamily: 'Roboto, Arial, sans-serif' }}>
    <div style={{ position: 'absolute', top: stage.pill.top, left: 0, width: '100%', display: 'flex', justifyContent: 'center' }}>
      <div style={{ padding: '10px 28px', borderRadius: 40, background: 'rgba(15,23,42,.88)', color: '#fde68a', fontSize: stage.pill.font, fontWeight: 700, letterSpacing: 0.4 }}>{chapter}</div>
    </div>
    <Frame left={stage.frame.left} top={stage.frame.top}>
      {held && <Capture src={`${framesSrc}/${held.file}`} camera={camera} stage={stage}/>}
      {live && <Capture src={`${framesSrc}/${live.file}`} camera={camera} stage={stage} opacity={nav ? nav.reveal : 1}/>}
      {ring && <div style={{ position: 'absolute', left: ring.x - 10, top: ring.y - 10, width: ring.w + 20, height: ring.h + 20, borderRadius: 16, border: '5px solid #f59e0b', boxShadow: '0 0 0 7px rgba(245,158,11,.25)', opacity: finger.opacity * (finger.press > 0 ? 1 - finger.press : 1), boxSizing: 'border-box' }}/>}
      {finger.opacity > 0 && (stage.device.touch ? <Finger x={point.x} y={point.y} opacity={finger.opacity} press={finger.press}/> : <Cursor x={point.x} y={point.y} opacity={finger.opacity} press={finger.press}/>)}
    </Frame>
    {caption && <div style={{ position: 'absolute', left: (canvasW - stage.caption.width) / 2, width: stage.caption.width, ...(placement === 'top' ? { top: stage.page.y + stage.caption.inset + rise } : { top: stage.page.y + stage.page.h - stage.caption.inset - rise, transform: 'translateY(-100%)' }), display: 'flex', justifyContent: 'center', opacity: caption.opacity }}>
      <div style={{ padding: '24px 38px', borderRadius: 26, background: 'rgba(15,23,42,.93)', color: '#fff', fontSize: stage.caption.font, lineHeight: 1.25, fontWeight: 700, textAlign: 'center', boxShadow: '0 18px 50px rgba(0,0,0,.45)' }}>{caption.text}</div>
    </div>}
  </AbsoluteFill>;
}

/** Orange ripple left by a touch or click. */
function Ripple({ x, y, press }: { x: number; y: number; press: number }): React.ReactElement | null {
  if (press <= 0) return null;
  return <div style={{ position: 'absolute', left: x, top: y, width: 70, height: 70, marginLeft: -35, marginTop: -35, borderRadius: '50%', border: '6px solid #f59e0b', transform: `scale(${1 + press * 1.6})`, opacity: 1 - press, boxSizing: 'border-box' }}/>;
}

/** Finger: a soft white touch point that presses down and leaves an orange ripple. */
function Finger({ x, y, opacity, press }: { x: number; y: number; opacity: number; press: number }): React.ReactElement {
  const down = press > 0 ? 1 - 0.18 * Math.sin(Math.PI * Math.min(1, press * 2.5)) : 1;
  return <>
    <Ripple x={x} y={y} press={press}/>
    <div style={{ position: 'absolute', left: x, top: y, width: 64, height: 64, marginLeft: -32, marginTop: -32, borderRadius: '50%', background: 'rgba(255,255,255,.82)', border: '3px solid rgba(15,23,42,.35)', boxShadow: '0 6px 18px rgba(0,0,0,.35)', transform: `scale(${down})`, opacity, boxSizing: 'border-box' }}/>
  </>;
}

/** Mouse cursor: an arrow whose tip is the click point; it dips on click and leaves an orange ripple. */
function Cursor({ x, y, opacity, press }: { x: number; y: number; opacity: number; press: number }): React.ReactElement {
  const down = press > 0 ? 1 - 0.15 * Math.sin(Math.PI * Math.min(1, press * 2.5)) : 1;
  return <>
    <Ripple x={x} y={y} press={press}/>
    <svg width={34} height={44} viewBox="0 0 17 22" style={{ position: 'absolute', left: x - 3, top: y - 2, opacity, transform: `scale(${down})`, transformOrigin: '3px 2px', filter: 'drop-shadow(0 3px 5px rgba(0,0,0,.4))' }} aria-hidden="true">
      <path d="M1.5 1v17l4.6-4.4 3 6.6 2.8-1.3-3-6.4H15L1.5 1z" fill="#fff" stroke="#0f172a" strokeWidth="1.3" strokeLinejoin="round"/>
    </svg>
  </>;
}

/** Puts the caption where it won't cover what it talks about: above when the framed block ends up low, else below. */
function captionPlacement({ events, shots, captionTime, stage }: { events: readonly EditEvent[]; shots: readonly Shot[]; captionTime: number; stage: Stage }): 'top' | 'bottom' {
  const box = captionSubject({ events, captionTime });
  if (!box) return 'bottom';
  const settled = cameraAt({ shots, time: captionTime + 1.2, viewport: stage.device.viewport });
  const screen = toScreen({ box, camera: settled, stage });
  return screen.y + screen.h / 2 > stage.page.h * 0.5 ? 'top' : 'bottom';
}
