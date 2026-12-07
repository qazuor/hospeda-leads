import React, { useMemo } from 'react';
import { AbsoluteFill, Img, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { VIDEO, VIEWPORT } from '../../config/device.js';
import { PAGE_H, PAGE_TOP, PHONE, Phone, SCREEN_W, UNIT } from './Phone.js';
import { type Box, type Camera, type CaptureFrame, type EditEvent, cameraAt, captionAt, captionSubject, easeInOut, fingerAt, frameAt, navAt, planShots, windowOf } from './timeline.js';

const PHONE_LEFT = (VIDEO.width - PHONE.w) / 2;
const PHONE_TOP = 150;
/** Top of the page area in output pixels. */
const PAGE_Y = PHONE_TOP + 16 + PAGE_TOP;
const PAGE_X = PHONE_LEFT + 16;

/** Maps a page-pixel box to output pixels inside the page area for a camera. */
function toScreen({ box, camera }: { box: Box; camera: Camera }): Box {
  const win = windowOf({ camera });
  const k = camera.z * UNIT;
  return { x: (box.x - win.x) * k, y: (box.y - win.y) * k, w: box.w * k, h: box.h * k };
}

/** One recorded frame placed through the camera. */
function Shot({ src, camera, opacity = 1 }: { src: string; camera: Camera; opacity?: number }): React.ReactElement {
  const win = windowOf({ camera });
  const k = camera.z * UNIT;
  return <Img src={staticFile(src)} style={{ position: 'absolute', left: 0, top: 0, width: VIEWPORT.width * UNIT, height: PAGE_H, transformOrigin: '0 0', transform: `translate(${-win.x * k}px, ${-win.y * k}px) scale(${camera.z})`, opacity }}/>;
}

/**
 * The recorded CRM inside the phone: one continuous eased camera, a finger that travels to every touch with a ring on
 * the target, captions in the seller-video style next to the action, and a soft fade on page changes.
 */
export function MobileTutorial({ events, frames, framesSrc, chapter }: { events: readonly EditEvent[]; frames: readonly CaptureFrame[]; framesSrc: string; chapter: string }): React.ReactElement {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const time = frame / fps;
  const shots = useMemo(() => planShots({ events }), [events]);
  const camera = cameraAt({ shots, time });
  const nav = navAt({ events, time });
  const live = frameAt({ frames, time });
  const held = nav ? frameAt({ frames, time: nav.holdAt }) : undefined;
  const finger = fingerAt({ events, time });
  const caption = captionAt({ events, time });
  const fingerScreen = toScreen({ box: { x: finger.x, y: finger.y, w: 0, h: 0 }, camera });
  const ring = finger.target && finger.opacity > 0 ? toScreen({ box: finger.target, camera }) : null;
  const placement = caption ? captionPlacement({ events, shots, captionTime: caption.t }) : 'bottom';
  const rise = caption ? (1 - easeInOut(Math.min(1, (time - caption.t) / 0.3))) * 14 : 0;
  return <AbsoluteFill style={{ background: 'radial-gradient(ellipse at 50% 40%,#22394a,#0b1524 70%)', fontFamily: 'Roboto, Arial, sans-serif' }}>
    <div style={{ position: 'absolute', top: 52, left: 0, width: '100%', display: 'flex', justifyContent: 'center' }}>
      <div style={{ padding: '12px 30px', borderRadius: 40, background: 'rgba(15,23,42,.88)', color: '#fde68a', fontSize: 30, fontWeight: 700, letterSpacing: 0.4 }}>{chapter}</div>
    </div>
    <Phone left={PHONE_LEFT} top={PHONE_TOP}>
      {held && <Shot src={`${framesSrc}/${held.file}`} camera={camera}/>}
      {live && <Shot src={`${framesSrc}/${live.file}`} camera={camera} opacity={nav ? nav.reveal : 1}/>}
      {ring && <div style={{ position: 'absolute', left: ring.x - 10, top: ring.y - 10, width: ring.w + 20, height: ring.h + 20, borderRadius: 16, border: '5px solid #f59e0b', boxShadow: '0 0 0 7px rgba(245,158,11,.25)', opacity: finger.opacity * (finger.press > 0 ? 1 - finger.press : 1), boxSizing: 'border-box' }}/>}
      {finger.opacity > 0 && <Finger x={fingerScreen.x} y={fingerScreen.y} opacity={finger.opacity} press={finger.press}/>}
    </Phone>
    {caption && <div style={{ position: 'absolute', left: (VIDEO.width - 960) / 2, width: 960, ...(placement === 'top' ? { top: PAGE_Y + 36 + rise } : { top: PAGE_Y + PAGE_H - 36 - rise, transform: 'translateY(-100%)' }), display: 'flex', justifyContent: 'center', opacity: caption.opacity }}>
      <div style={{ padding: '26px 38px', borderRadius: 26, background: 'rgba(15,23,42,.93)', color: '#fff', fontSize: 44, lineHeight: 1.25, fontWeight: 700, textAlign: 'center', boxShadow: '0 18px 50px rgba(0,0,0,.45)' }}>{caption.text}</div>
    </div>}
  </AbsoluteFill>;
}

/** Finger: a soft white touch point that presses down and leaves an orange ripple. */
function Finger({ x, y, opacity, press }: { x: number; y: number; opacity: number; press: number }): React.ReactElement {
  const down = press > 0 ? 1 - 0.18 * Math.sin(Math.PI * Math.min(1, press * 2.5)) : 1;
  return <>
    {press > 0 && <div style={{ position: 'absolute', left: x, top: y, width: 70, height: 70, marginLeft: -35, marginTop: -35, borderRadius: '50%', border: '6px solid #f59e0b', transform: `scale(${1 + press * 1.6})`, opacity: 1 - press, boxSizing: 'border-box' }}/>}
    <div style={{ position: 'absolute', left: x, top: y, width: 64, height: 64, marginLeft: -32, marginTop: -32, borderRadius: '50%', background: 'rgba(255,255,255,.82)', border: '3px solid rgba(15,23,42,.35)', boxShadow: '0 6px 18px rgba(0,0,0,.35)', transform: `scale(${down})`, opacity, boxSizing: 'border-box' }}/>
  </>;
}

/** Puts the caption where it won't cover what it talks about: above when the framed block ends up low, else below. */
function captionPlacement({ events, shots, captionTime }: { events: readonly EditEvent[]; shots: ReturnType<typeof planShots>; captionTime: number }): 'top' | 'bottom' {
  const box = captionSubject({ events, captionTime });
  if (!box) return 'bottom';
  const settled = cameraAt({ shots, time: captionTime + 1.2 });
  const screen = toScreen({ box, camera: settled });
  return screen.y + screen.h / 2 > PAGE_H * 0.5 ? 'top' : 'bottom';
}

/** Output width of the page area (exported for layout checks). */
export const PAGE_W = SCREEN_W;
/** Page area origin on the canvas. */
export const PAGE_ORIGIN = { x: PAGE_X, y: PAGE_Y } as const;
