import React from 'react';
import { AbsoluteFill, Audio, Sequence, staticFile } from 'remotion';
import { VIDEO } from '../config/device.js';
import { ClosingCard, Cover } from './edit/Cards.js';
import { MobileTutorial } from './edit/MobileTutorial.js';
import { type CaptureFrame, type EditEvent, takeEnd } from './edit/timeline.js';

/** Props of video 10, produced by `record:v10` and passed in by `render:v10`. */
export type V10Props = { events: readonly EditEvent[]; frames: readonly CaptureFrame[]; framesSrc?: string; musicSrc?: string; logoSrc?: string; characterSrc?: string };

/** Frames of the cover, the hold after the take and the closing card. */
export const V10_TIMING = { cover: 90, tail: 20, close: 105 } as const;
const CHAPTER = 'Capítulo 10';

/** Total frames of video 10 for a take. */
export function v10Duration({ events, frames }: { events: readonly EditEvent[]; frames: readonly CaptureFrame[] }): number {
  return V10_TIMING.cover + Math.ceil(takeEnd({ events, frames }) * VIDEO.fps) + V10_TIMING.tail + V10_TIMING.close;
}

/** Video 10 «Registrar una comunicación desde el celular»: cover, the recorded take, closing card. */
export function V10({ events, frames, framesSrc = 'crm/v10/frames', musicSrc = 'audio/music.wav', logoSrc = 'brand/logo.png', characterSrc = 'hospedin/hd/main.png' }: V10Props): React.ReactElement {
  const take = Math.ceil(takeEnd({ events, frames }) * VIDEO.fps) + V10_TIMING.tail;
  const closeAt = V10_TIMING.cover + take;
  return <AbsoluteFill style={{ background: '#0b1524' }}>
    <Audio src={staticFile(musicSrc)} volume={0.16}/>
    {events.map((event, i) => event.kind === 'tap' || event.kind === 'type'
      ? <Sequence key={i} from={V10_TIMING.cover + Math.round(event.t * VIDEO.fps)} durationInFrames={20}><Audio src={staticFile('audio/tap.wav')} volume={0.45}/></Sequence>
      : null)}
    <Sequence durationInFrames={V10_TIMING.cover}><Cover chapter={CHAPTER} title="Registrar una comunicación desde el celular" characterSrc={characterSrc} logoSrc={logoSrc}/></Sequence>
    <Sequence from={V10_TIMING.cover} durationInFrames={take}><MobileTutorial events={events} frames={frames} framesSrc={framesSrc} chapter={CHAPTER}/></Sequence>
    <Sequence from={closeAt} durationInFrames={V10_TIMING.close}><ClosingCard caption="Registrá cada contacto apenas termina. Si no está registrado, para el CRM no pasó." logoSrc={logoSrc} durationInFrames={V10_TIMING.close}/></Sequence>
  </AbsoluteFill>;
}
