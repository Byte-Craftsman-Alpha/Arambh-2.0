import { useSyncExternalStore } from 'react';

const preference = 'aarambh-motion';

export const reduceMotionQuery = () =>
  typeof window !== 'undefined'
    ? matchMedia('(prefers-reduced-motion: reduce)')
    : ({
        matches: false,
        addEventListener() {},
        removeEventListener() {},
      } as unknown as MediaQueryList);

export function motionEnabled() {
  try {
    return !reduceMotionQuery().matches && localStorage.getItem(preference) !== 'off';
  } catch {
    return !reduceMotionQuery().matches;
  }
}

export function setMotionPreference(enabled: boolean) {
  try {
    localStorage.setItem(preference, enabled ? 'on' : 'off');
  } catch {
    return;
  }
  window.dispatchEvent(new Event('ar-motion-change'));
}

function subscribe(fn: () => void) {
  const query = reduceMotionQuery();
  query.addEventListener('change', fn);
  window.addEventListener('ar-motion-change', fn);
  window.addEventListener('storage', fn);
  return () => {
    query.removeEventListener('change', fn);
    window.removeEventListener('ar-motion-change', fn);
    window.removeEventListener('storage', fn);
  };
}

export const useMotion = () => useSyncExternalStore(subscribe, motionEnabled, () => false);

let lastZoomOrigin: DOMRect | null = null;
let lastZoomTimestamp = 0;

export function captureZoomOrigin(el: Element | null | undefined) {
  if (!el) {
    lastZoomOrigin = null;
    return;
  }
  lastZoomOrigin = el.getBoundingClientRect();
  lastZoomTimestamp = performance.now();
}

export function consumeZoomOrigin(): DOMRect | null {
  if (!lastZoomOrigin || performance.now() - lastZoomTimestamp > 600) {
    lastZoomOrigin = null;
    return null;
  }
  const rect = lastZoomOrigin;
  lastZoomOrigin = null;
  return rect;
}

/** Coordinates native View Transitions or CSS rift fallback when navigating routes. */
export function runRiftNavigation(navigate: () => void) {
  if (!motionEnabled()) {
    navigate();
    return;
  }
  const doc = document as Document & {
    startViewTransition?: (cb: () => void) => { finished: Promise<void> };
  };
  if (typeof doc.startViewTransition === 'function') {
    doc.startViewTransition(navigate);
  } else {
    navigate();
  }
}
