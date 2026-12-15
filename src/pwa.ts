// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 The Analog contributors
/**
 * The web PWA's service worker (pwa/sw.js): offline, updates and notification buttons. Production web builds only;
 * the Android and Windows shells load the same files from disk and never register it, and the dev server has HMR.
 */

let reloadWhenHidden = false;

function reloadSoon() {
  if (document.visibilityState === 'hidden') return location.reload();
  if (reloadWhenHidden) return;
  reloadWhenHidden = true;
  // A new version took over. Swap it in the next time the app goes to the background, so nothing on screen jumps
  // mid-set; everything is already saved, and an open workout resumes where it was.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') location.reload();
  });
}

export async function registerServiceWorker(): Promise<void> {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV || location.protocol === 'file:') return;
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // The very first install also takes control: nothing old to replace then.
    if (hadController) reloadSoon();
  });
  try {
    const reg = await navigator.serviceWorker.register('./sw.js', { scope: './' });
    // Installed apps can stay open for days: look for a new version whenever the app comes back to the front.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void reg.update().catch(() => undefined);
    });
  } catch (err) {
    console.warn('[pwa] service worker not registered', err);
  }
}

/** "Get it" for a new version on the web: fetch it now and reload into it. */
export async function updateWebApp(): Promise<void> {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    await reg?.update();
  } catch {
    /* offline: the reload below still shows whatever is cached */
  }
  location.reload();
}

/** True when running as an installed app (home screen, dock, app list), not in a browser tab. */
export function isStandalone(): boolean {
  return matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}
