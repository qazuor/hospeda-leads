import React from 'react';
import { AbsoluteFill, Audio, Sequence, staticFile } from 'remotion';
import { DEVICES } from '../config/device.js';
import type { VideoSpec } from '../config/videos.js';
import { ClosingCard, Cover } from './edit/Cards.js';
import { Tutorial } from './edit/Tutorial.js';
import { type CaptureFrame, type EditEvent, takeEnd } from './edit/timeline.js';

/** Props of a seller video: its catalog entry plus the take written by `record:<id>`. */
export type SellerVideoProps = { spec: VideoSpec; events: readonly EditEvent[]; frames: readonly CaptureFrame[]; framesSrc: string; musicSrc?: string; logoSrc?: string; characterSrc?: string };

/** Frames of the cover, the hold after the take and the closing card. */
export const TIMING = { cover: 90, tail: 20, close: 105 } as const;

/** Total frames of a video for a take. */
export function videoDuration({ events, frames, fps }: { events: readonly EditEvent[]; frames: readonly CaptureFrame[]; fps: number }): number {
  return TIMING.cover + Math.ceil(takeEnd({ events, frames }) * fps) + TIMING.tail + TIMING.close;
}

/** A seller video: cover with Hospedín, the recorded take inside its device, closing card; music and a click per touch. */
export function SellerVideo({ spec, events, frames, framesSrc, musicSrc = 'audio/music.wav', logoSrc = 'brand/logo.png', characterSrc = 'hospedin/hd/main.png' }: SellerVideoProps): React.ReactElement {
  const { fps } = DEVICES[spec.device].video;
  const take = Math.ceil(takeEnd({ events, frames }) * fps) + TIMING.tail;
  return <AbsoluteFill style={{ background: '#0b1524' }}>
    <Audio src={staticFile(musicSrc)} volume={0.16}/>
    {events.map((event, i) => event.kind === 'tap' || event.kind === 'type'
      ? <Sequence key={i} from={TIMING.cover + Math.round(event.t * fps)} durationInFrames={20}><Audio src={staticFile('audio/tap.wav')} volume={0.45}/></Sequence>
      : null)}
    <Sequence durationInFrames={TIMING.cover}><Cover chapter={spec.chapter} title={spec.title} characterSrc={characterSrc} logoSrc={logoSrc} landscape={spec.device === 'desktop'}/></Sequence>
    <Sequence from={TIMING.cover} durationInFrames={take}><Tutorial device={spec.device} events={events} frames={frames} framesSrc={framesSrc} chapter={spec.chapter}/></Sequence>
    <Sequence from={TIMING.cover + take} durationInFrames={TIMING.close}><ClosingCard caption={spec.closing} logoSrc={logoSrc} durationInFrames={TIMING.close}/></Sequence>
  </AbsoluteFill>;
}
