import React from 'react';
import { VIEWPORT } from '../../config/device.js';

/** Screen width of the phone in output pixels; every other measure derives from the 412-px-wide reference device. */
export const SCREEN_W = 740;
/** Output pixels per CSS pixel of the recorded page. */
export const UNIT = SCREEN_W / VIEWPORT.width;
const STATUS_H = Math.round(38 * UNIT), ADDRESS_H = Math.round(56 * UNIT), NAV_H = Math.round(48 * UNIT);
/** Height of the recorded page area inside the screen. */
export const PAGE_H = Math.round(VIEWPORT.height * UNIT);
/** Distance from the top of the screen to the page area. */
export const PAGE_TOP = STATUS_H + ADDRESS_H;
const SCREEN_H = PAGE_TOP + PAGE_H + NAV_H;
const BEZEL = 12;
/** Outer size of the phone body. */
export const PHONE = { w: SCREEN_W + 2 * BEZEL + 8, h: SCREEN_H + 2 * BEZEL + 8 } as const;

/**
 * Galaxy S24 Ultra–style phone (flat titanium frame, centred punch-hole, Android status bar, Chrome address bar and
 * three-button navigation) with `children` drawn in the page area.
 */
export function Phone({ children, left, top }: { children: React.ReactNode; left: number; top: number }): React.ReactElement {
  const icon = 13 * UNIT;
  return <div style={{ position: 'absolute', left, top, width: PHONE.w, height: PHONE.h }}>
    <div style={{ position: 'absolute', inset: 0, borderRadius: 34, background: 'linear-gradient(90deg,#9aa0a4,#6c7377 6%,#80878b 50%,#6c7377 94%,#9aa0a4)', boxShadow: '0 50px 110px rgba(0,0,0,.55)' }}/>
    <div style={{ position: 'absolute', inset: 4, borderRadius: 30, padding: BEZEL, background: '#050607', boxSizing: 'border-box' }}>
      <div style={{ position: 'relative', width: SCREEN_W, height: SCREEN_H, overflow: 'hidden', borderRadius: 20, background: '#fff' }}>
        <div style={{ position: 'absolute', top: PAGE_TOP, left: 0, width: SCREEN_W, height: PAGE_H, overflow: 'hidden', background: '#fff' }}>{children}</div>
        <div style={{ position: 'absolute', top: 0, width: '100%', height: STATUS_H, background: '#fff', color: '#1b1b1f', fontSize: icon, fontFamily: 'Roboto, Arial, sans-serif', display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: `0 ${18 * UNIT}px`, boxSizing: 'border-box' }}>
          <span>10:30</span>
          <i style={{ position: 'absolute', left: '50%', width: icon, height: icon, borderRadius: '50%', background: '#050607', transform: 'translateX(-50%)' }}/>
          <svg width={57 * UNIT} height={14 * UNIT} viewBox="0 0 57 14" fill="#1b1b1f" aria-hidden="true"><path d="M1 4.2Q7 0 13 4.2L7 11Z"/><path d="M18 12V6l7-5v11Z"/><rect x="31" y="1.5" width="20" height="11" rx="2" fill="none" stroke="#1b1b1f" strokeWidth="1.5"/><rect x="33" y="3.5" width="14" height="7" rx="1"/><rect x="52" y="4.5" width="3" height="5" rx="1"/></svg>
        </div>
        <div style={{ position: 'absolute', top: STATUS_H, width: '100%', height: ADDRESS_H, background: '#fff', borderBottom: '1px solid #e3e3e3', display: 'flex', alignItems: 'center', padding: `0 ${12 * UNIT}px`, boxSizing: 'border-box', color: '#5f6368', fontSize: 14 * UNIT, fontFamily: 'Roboto, Arial, sans-serif' }}>
          <span style={{ flex: 1, borderRadius: 22 * UNIT, background: '#f1f3f4', padding: `${7 * UNIT}px ${14 * UNIT}px` }}>crm.hospeda.com.ar</span>
          <span style={{ marginLeft: 12 * UNIT, letterSpacing: 4 }}>⋮</span>
        </div>
        <div style={{ position: 'absolute', bottom: 0, width: '100%', height: NAV_H, background: '#fff', display: 'flex', justifyContent: 'space-evenly', alignItems: 'center' }}>
          <svg width={18 * UNIT} height={18 * UNIT} viewBox="0 0 18 18" fill="none" stroke="#3c4043" strokeWidth="1.6" aria-hidden="true"><path d="M3 4h2M3 9h2M3 14h2M8 4h7M8 9h7M8 14h7"/></svg>
          <svg width={18 * UNIT} height={18 * UNIT} viewBox="0 0 18 18" fill="none" stroke="#3c4043" strokeWidth="1.6" aria-hidden="true"><rect x="3" y="3" width="12" height="12" rx="3"/></svg>
          <svg width={18 * UNIT} height={18 * UNIT} viewBox="0 0 18 18" fill="none" stroke="#3c4043" strokeWidth="1.6" aria-hidden="true"><path d="M11 3 5 9l6 6"/></svg>
        </div>
      </div>
    </div>
  </div>;
}
