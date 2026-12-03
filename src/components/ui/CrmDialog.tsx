import {useDialogLayer} from '../../helpers/useDialogLayer';
import React, { useEffect, useId, useRef } from 'react';
import { Drawer, Modal } from '@mantine/core';
import type { DrawerProps } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { pickerOpen } from '../Dialog';
import styles from './CrmControls.module.css';

type Props = {
  opened: boolean; onClose: () => void; title: string;
  description?: React.ReactNode; children: React.ReactNode; busy?: boolean;
  returnFocusTo?: HTMLElement | null;
  /** Phones only: the sheet takes the whole screen (Registrar comunicación, M5) instead of 90% of it. */
  fullScreen?: boolean;
};

export function CrmDialog({ opened, onClose, title, description, children, busy = false, returnFocusTo, fullScreen = false }: Props) {
  const mobile = useMediaQuery('(max-width: 600px)', false, { getInitialValueInEffect: false });
  const descriptionId = useId();
  const layer=useDialogLayer(opened);
  // These callers unmount dialogs instead of toggling `opened` to false.
  // Capture the opener before autofocus and defer restoration until removal.
  const opener = useRef(returnFocusTo ?? (typeof document === 'undefined' ? null : document.activeElement as HTMLElement));
  useEffect(() => () => {
    window.setTimeout(() => {
      // The timer outlives the unmount on purpose (focus returns after removal); it must not run once the document is gone (test teardown, navigation).
      if (typeof document === 'undefined') return;
      if (opener.current?.isConnected && document.activeElement === document.body
        && !document.querySelector('[role="dialog"][aria-modal="true"]')) {
        opener.current.focus({ preventScroll: true });
      }
    }, 10);
  }, []);
  // Escape closes an open picker or dropdown first (Mantine handles it), so what was typed is not lost; the dialog only reacts once nothing floats above it.
  const dismissible = layer.active && !busy;
  const closeRef = useRef(onClose); closeRef.current = onClose;
  useEffect(() => {
    if (!opened || !dismissible) return;
    const listener = (event: KeyboardEvent) => { if (event.key !== 'Escape' || event.isComposing || pickerOpen(event)) return; event.stopImmediatePropagation(); closeRef.current(); };
    document.addEventListener('keydown', listener, true);
    return () => document.removeEventListener('keydown', listener, true);
  }, [opened, dismissible]);
  const shared = {
    opened, onClose: () => { if (!busy) onClose(); }, title,
    withOverlay: true, overlayProps: { backgroundOpacity: 0.62, blur: 2, className: 'crm-dialog-overlay' },
    closeOnClickOutside: layer.active&&!busy, closeOnEscape: false, withCloseButton: !busy,
    closeButtonProps: { 'aria-label': 'Cerrar' },
    zIndex: layer.zIndex, trapFocus: layer.active, returnFocus: true,
    'aria-describedby': description ? descriptionId : undefined,
  };
  const content = <>
    {description && <p id={descriptionId} className={styles.description}>{description}</p>}
    {children}
  </>;
  const classNames = { content: styles.content, header: styles.header,
    title: styles.title, body: styles.body, close: styles.close };
  return mobile
    ? <Drawer {...shared} position="bottom" size={fullScreen ? "100dvh" : "90dvh"}
        classNames={{ ...classNames, content: `${styles.content} ${styles.drawerContent}${fullScreen ? ` ${styles.drawerFull}` : ''}`,
          body: `${styles.body} ${styles.drawerBody}` }}>{content}</Drawer>
    : <Modal {...shared} centered size={640}
        classNames={{ ...classNames, content: `${styles.content} ${styles.modalContent}` }}>{content}</Modal>;
}

/**
 * Mantine `Drawer` for side panels and sheets that are not a {@link CrmDialog} (business and management previews, the phone «Más» menu).
 * It registers the open panel as a dialog layer, so toasts move to the top centre instead of covering its footer and dialogs opened
 * from it stack above. The z-index stays Mantine's own: what the panel already shows (tooltips, menus) keeps painting above it.
 */
export function CrmDrawer(props: DrawerProps) {
  useDialogLayer(props.opened);
  return <Drawer {...props}/>;
}
