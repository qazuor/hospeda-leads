import React from 'react';
import { DEVICES } from '../../config/device.js';

const VIEWPORT = DEVICES.desktop.viewport;
/** Output pixels per CSS pixel of the recorded desktop page. */
export const DESKTOP_UNIT = 1.25;
/** Size of the page area inside the window, in output pixels. */
export const DESKTOP_PAGE = { w: VIEWPORT.width * DESKTOP_UNIT, h: VIEWPORT.height * DESKTOP_UNIT } as const;
/** Height of the window's tab strip plus toolbar. */
export const TOOLBAR_H = 54;
/** Outer size of the browser window. */
export const WINDOW = { w: DESKTOP_PAGE.w, h: DESKTOP_PAGE.h + TOOLBAR_H } as const;

/** A light Chrome-like window (traffic lights, address bar) with `children` drawn in the page area. */
export function Browser({ children, left, top }: { children: React.ReactNode; left: number; top: number }): React.ReactElement {
  return <div style={{ position: 'absolute', left, top, width: WINDOW.w, height: WINDOW.h, borderRadius: 14, overflow: 'hidden', background: '#fff', boxShadow: '0 40px 100px rgba(0,0,0,.55)' }}>
    <div style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: TOOLBAR_H, background: '#eef1f4', borderBottom: '1px solid #d9dde2', display: 'flex', alignItems: 'center', gap: 18, padding: '0 20px', boxSizing: 'border-box', fontFamily: 'Roboto, Arial, sans-serif' }}>
      <div style={{ display: 'flex', gap: 9 }}>{['#ff5f57', '#febc2e', '#28c840'].map((color) => <i key={color} style={{ width: 14, height: 14, borderRadius: '50%', background: color }}/>)}</div>
      <div style={{ display: 'flex', gap: 14, color: '#5f6368', fontSize: 20 }}><span>‹</span><span>›</span><span>↻</span></div>
      <div style={{ flex: 1, height: 34, borderRadius: 17, background: '#fff', border: '1px solid #d9dde2', display: 'flex', alignItems: 'center', padding: '0 18px', color: '#3c4043', fontSize: 17 }}>crm.hospeda.com.ar</div>
    </div>
    <div style={{ position: 'absolute', top: TOOLBAR_H, left: 0, width: DESKTOP_PAGE.w, height: DESKTOP_PAGE.h, overflow: 'hidden', background: '#fff' }}>{children}</div>
  </div>;
}
