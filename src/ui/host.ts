import { HOST_ID, HOST_TAG, LOADED_FLAG } from '../config';
import type { HostElement } from '../types';

const ISOLATED_EVENTS = [
  'touchstart',
  'touchmove',
  'touchend',
  'touchcancel',
  'wheel',
  'pointerdown',
  'pointermove',
  'pointerup',
  'mousedown',
  'mousemove',
  'mouseup',
  'keydown',
  'keyup',
  'keypress',
  'contextmenu',
  'selectstart',
] as const;

const CAPTURE_GUARD_EVENTS = new Set<string>([
  'touchstart',
  'touchmove',
  'touchend',
  'wheel',
  'pointerdown',
  'pointermove',
  'mousedown',
  'keydown',
  'contextmenu',
  'selectstart',
  'dragstart',
]);

export interface MountedHost {
  host: HostElement;
  shadow: ShadowRoot;
  cleanup: () => void;
}

/**
 * Mounts <x-live-editor> with open Shadow DOM directly under <html>.
 * Provides double-layer isolation against web apps/games that disable scroll/touch/keys:
 * 1) Bubble-phase stopPropagation (passive: true) on the host element.
 * 2) Capture-phase Event.prototype.preventDefault guard that blocks parent-page
 *    window/document/html/body capture listeners from cancelling events targeted inside
 *    our editor, while leaving CodeMirror/Shadow DOM preventDefault calls untouched.
 * 3) visualViewport tracking so mobile soft keyboard never covers the editor or toolbars.
 */
export function mountEditorHost(): MountedHost {
  const host = document.createElement(HOST_TAG) as HostElement;
  host.id = HOST_ID;
  host.style.cssText = [
    'all:initial!important',
    'position:fixed!important',
    'top:0!important',
    'left:0!important',
    'width:100vw!important',
    'height:100dvh!important',
    'z-index:2147483647!important',
    'display:block!important',
    'pointer-events:auto!important',
    'touch-action:auto!important',
    'user-select:text!important',
    '-webkit-user-select:text!important',
    'overscroll-behavior:contain!important',
    'contain:layout style!important',
  ].join(';');

  // If the underlying page sets pointer-events: none on <html>, temporarily override and restore on exit
  const docEl = document.documentElement;
  const prevHtmlPointerEvents = docEl.style.pointerEvents;
  const computedHtmlPE = getComputedStyle(docEl).pointerEvents;
  let restoredHtmlPointerEvents = false;
  if (computedHtmlPE === 'none') {
    docEl.style.setProperty('pointer-events', 'auto', 'important');
    restoredHtmlPointerEvents = true;
  }

  // Layer 1: Bubble-phase event isolation
  const stopProp = (e: Event) => {
    e.stopPropagation();
  };
  for (const evt of ISOLATED_EVENTS) {
    host.addEventListener(evt, stopProp, { passive: true });
  }

  // Layer 2: Neutralize capture-phase preventDefault from parent page window/document/html/body
  const originalPreventDefault = Event.prototype.preventDefault;
  const guardedPreventDefault = function (this: Event) {
    try {
      if (CAPTURE_GUARD_EVENTS.has(this.type)) {
        const ct = this.currentTarget;
        const isOuterHostTarget =
          ct === window ||
          ct === document ||
          ct === document.documentElement ||
          ct === document.body;

        if (isOuterHostTarget && typeof this.composedPath === 'function') {
          const path = this.composedPath();
          if (path.includes(host)) {
            // Allow our own preview iframe interactions to behave normally; block only if targeting editor chrome/code
            // Wait: events inside cross-document iframe don't bubble into outer window anyway,
            // so anything whose composedPath includes `host` is targeting our Shadow DOM UI or iframe border!
            return;
          }
        }
      }
    } catch {
      // Fall through to native preventDefault on any unexpected error
    }
    return originalPreventDefault.call(this);
  };
  Event.prototype.preventDefault = guardedPreventDefault;

  // Layer 3: Mobile visualViewport sync for virtual keyboard
  const syncViewport = () => {
    const vv = window.visualViewport;
    if (!vv) return;
    // Only adjust height/top when visualViewport differs noticeably (e.g. mobile soft keyboard open)
    if (vv.scale <= 1.05) {
      host.style.setProperty('height', `${Math.round(vv.height)}px`, 'important');
      host.style.setProperty('top', `${Math.round(vv.offsetTop)}px`, 'important');
      host.style.setProperty('left', `${Math.round(vv.offsetLeft)}px`, 'important');
      host.style.setProperty('width', `${Math.round(vv.width)}px`, 'important');
    }
  };

  const vv = window.visualViewport;
  if (vv) {
    vv.addEventListener('resize', syncViewport);
    vv.addEventListener('scroll', syncViewport);
    syncViewport();
  }

  docEl.appendChild(host);
  const shadow = host.attachShadow({ mode: 'open' });

  const cleanup = () => {
    for (const evt of ISOLATED_EVENTS) {
      host.removeEventListener(evt, stopProp);
    }
    if (Event.prototype.preventDefault === guardedPreventDefault) {
      Event.prototype.preventDefault = originalPreventDefault;
    }
    if (vv) {
      vv.removeEventListener('resize', syncViewport);
      vv.removeEventListener('scroll', syncViewport);
    }
    if (restoredHtmlPointerEvents) {
      if (prevHtmlPointerEvents) {
        docEl.style.pointerEvents = prevHtmlPointerEvents;
      } else {
        docEl.style.removeProperty('pointer-events');
      }
    }
    host.remove();
    try {
      delete (window as unknown as Record<string, unknown>)[LOADED_FLAG];
    } catch {
      (window as unknown as Record<string, unknown>)[LOADED_FLAG] = false;
    }
  };

  return { host, shadow, cleanup };
}
