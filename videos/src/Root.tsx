import React from 'react';
import { Composition } from 'remotion';
import { VIDEO } from '../config/device.js';
import { V10, type V10Props, v10Duration } from './V10.js';

/** Remotion composition registry for the seller video series. */
export function Root(): React.ReactElement {
  const props: V10Props = { events: [], frames: [] };
  return <Composition id="V10" component={V10} durationInFrames={30 * 60} fps={VIDEO.fps} width={VIDEO.width} height={VIDEO.height} defaultProps={props}
    calculateMetadata={({ props: input }) => ({ durationInFrames: v10Duration({ events: input.events, frames: input.frames }) })}/>;
}
