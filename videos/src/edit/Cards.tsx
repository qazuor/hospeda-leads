import React from 'react';
import { AbsoluteFill, Img, interpolate, staticFile, useCurrentFrame } from 'remotion';
import { easeInOut } from './timeline.js';

const BACKGROUND = 'radial-gradient(ellipse at 50% 38%,#1d5262,#0b1524 70%)';

/** Opening card: chapter, title and Hospedín, each easing in. Landscape puts Hospedín beside the text. */
export function Cover({ chapter, title, characterSrc, logoSrc, landscape = false }: { chapter: string; title: string; characterSrc: string; logoSrc: string; landscape?: boolean }): React.ReactElement {
  const frame = useCurrentFrame();
  const enter = (from: number) => easeInOut((frame - from) / 14);
  const text = <div style={{ display: 'flex', flexDirection: 'column', alignItems: landscape ? 'flex-start' : 'center', textAlign: landscape ? 'left' : 'center' }}>
    <div style={{ opacity: enter(0), transform: `translateY(${(1 - enter(0)) * 20}px)`, padding: '14px 34px', borderRadius: 40, background: 'rgba(15,23,42,.88)', color: '#fde68a', fontSize: 34, fontWeight: 700 }}>{chapter}</div>
    <div style={{ marginTop: 44, opacity: enter(5), transform: `translateY(${(1 - enter(5)) * 24}px)`, fontSize: landscape ? 92 : 84, lineHeight: 1.1, fontWeight: 800, maxWidth: landscape ? 980 : 900 }}>{title}</div>
    {landscape && <Img src={staticFile(logoSrc)} style={{ marginTop: 56, width: 300, height: 100, objectFit: 'contain', objectPosition: 'left', opacity: enter(14) }}/>}
  </div>;
  const character = <Img src={staticFile(characterSrc)} style={{ width: landscape ? 560 : 520, height: landscape ? 640 : 600, objectFit: 'contain', opacity: enter(10), transform: `scale(${0.9 + 0.1 * enter(10)})` }}/>;
  return <AbsoluteFill style={{ background: BACKGROUND, alignItems: 'center', justifyContent: 'center', fontFamily: 'Roboto, Arial, sans-serif', color: '#fff', padding: 90, flexDirection: landscape ? 'row' : 'column', gap: landscape ? 100 : 0 }}>
    {text}
    {landscape ? character : <><div style={{ marginTop: 60 }}>{character}</div><Img src={staticFile(logoSrc)} style={{ marginTop: 30, width: 260, height: 90, objectFit: 'contain', opacity: enter(14) }}/></>}
  </AbsoluteFill>;
}

/** Closing card: the take-away sentence and the logo. */
export function ClosingCard({ caption, logoSrc, durationInFrames }: { caption: string; logoSrc: string; durationInFrames: number }): React.ReactElement {
  const frame = useCurrentFrame();
  const opacity = Math.min(easeInOut(frame / 12), interpolate(frame, [durationInFrames - 12, durationInFrames], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }));
  return <AbsoluteFill style={{ background: BACKGROUND, alignItems: 'center', justifyContent: 'center', gap: 80, fontFamily: 'Roboto, Arial, sans-serif', opacity }}>
    <div style={{ maxWidth: 1100, padding: '40px 48px', borderRadius: 30, background: 'rgba(15,23,42,.93)', color: '#fff', fontSize: 52, lineHeight: 1.25, fontWeight: 700, textAlign: 'center' }}>{caption}</div>
    <Img src={staticFile(logoSrc)} style={{ width: 420, height: 150, objectFit: 'contain' }}/>
  </AbsoluteFill>;
}
