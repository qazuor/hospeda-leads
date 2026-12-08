import React from 'react';
import { Composition } from 'remotion';
import { DEVICES } from '../config/device.js';
import { VIDEOS } from '../config/videos.js';
import { SellerVideo, type SellerVideoProps, videoDuration } from './SellerVideo.js';

/** Remotion composition registry: one composition per video of the catalog. */
export function Root(): React.ReactElement {
  return <>
    {VIDEOS.map((spec) => {
      const { video } = DEVICES[spec.device];
      const props: SellerVideoProps = { spec, events: [], frames: [], framesSrc: `crm/${spec.id.toLowerCase()}/frames` };
      return <Composition key={spec.id} id={spec.id} component={SellerVideo} durationInFrames={video.fps * 60} fps={video.fps} width={video.width} height={video.height} defaultProps={props}
        calculateMetadata={({ props: input }) => ({ durationInFrames: videoDuration({ events: input.events, frames: input.frames, fps: video.fps }), props: { ...input, spec } })}/>;
    })}
  </>;
}
