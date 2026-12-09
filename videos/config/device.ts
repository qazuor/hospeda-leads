/** CSS viewport size of the reference Galaxy S24 Ultra capture. */
export const VIEWPORT = { width: 412, height: 750 } as const;
/** Oversampling factor used to preserve detail through edit zooms. */
export const DPR = 3;
/** Output dimensions and frame rate for mobile training videos. */
export const VIDEO = { width: 1080, height: 1920, fps: 30 } as const;

/** Device a video is recorded on. */
export type DeviceName = 'mobile' | 'desktop';

/** Capture and output settings of one device. */
export type DeviceProfile = {
  readonly name: DeviceName;
  /** CSS viewport of the capture. */
  readonly viewport: { readonly width: number; readonly height: number };
  /** Capture oversampling, so edit zooms stay sharp. */
  readonly dpr: number;
  /** Output canvas. */
  readonly video: { readonly width: number; readonly height: number; readonly fps: number };
  /** Touch device (taps, finger) or mouse (clicks, cursor). */
  readonly touch: boolean;
};

/** The two devices of the series: the S24 Ultra phone and a 1280 × 720 desktop browser. */
export const DEVICES: Readonly<Record<DeviceName, DeviceProfile>> = {
  mobile: { name: 'mobile', viewport: VIEWPORT, dpr: DPR, video: VIDEO, touch: true },
  desktop: { name: 'desktop', viewport: { width: 1280, height: 720 }, dpr: 2, video: { width: 1920, height: 1080, fps: 30 }, touch: false },
};
