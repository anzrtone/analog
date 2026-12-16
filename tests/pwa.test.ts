// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 The Analog contributors
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { precacheList, pwaPlugin } from '../vite.config';
import { allowedLink, PRIVACY_URL, SITE_URL } from '@/config';
import { SHARE_WEB } from '@/engine/programs/share';

const manifest = JSON.parse(readFileSync('public/manifest.webmanifest', 'utf8')) as {
  start_url: string;
  scope: string;
  display: string;
  icons: { src: string; sizes: string; purpose: string }[];
};
const page = readFileSync('index.html', 'utf8');
const sw = readFileSync('pwa/sw.js', 'utf8');

/** PNG width and height from the IHDR chunk. */
function pngSize(path: string): [number, number] {
  const b = readFileSync(path);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

describe('web app manifest', () => {
  it('is installable: standalone, relative scope, 192 and 512 icons for any and maskable', () => {
    expect(manifest.display).toBe('standalone');
    // Relative, so the app works from any sub-path (GitHub Pages serves it under /<repo>/).
    expect(manifest.start_url).toBe('./');
    expect(manifest.scope).toBe('./');
    for (const purpose of ['any', 'maskable']) {
      for (const size of ['192x192', '512x512']) expect(manifest.icons.some((i) => i.purpose === purpose && i.sizes === size), `${purpose} ${size}`).toBe(true);
    }
  });

  it('points at icons that exist at the sizes it claims', () => {
    for (const icon of manifest.icons) {
      const path = `public/${icon.src}`;
      expect(existsSync(path), path).toBe(true);
      const [w, h] = pngSize(path);
      expect(`${w}x${h}`).toBe(icon.sizes);
    }
    expect(pngSize('public/icons/apple-touch-icon.png')).toEqual([180, 180]);
  });

  it('is linked from the page with the iOS home-screen tags', () => {
    expect(page).toContain('rel="manifest" href="./manifest.webmanifest"');
    expect(page).toContain('rel="apple-touch-icon" href="./icons/apple-touch-icon.png"');
    expect(page).toContain('name="apple-mobile-web-app-capable" content="yes"');
    expect(page).toContain('viewport-fit=cover');
  });
});

describe('service worker', () => {
  it('precaches the page, every built file and public/, but not itself or source maps', () => {
    const list = precacheList(['assets/index-abc.js', 'assets/index-abc.js.map', 'index.html', 'sw.js'], ['manifest.webmanifest', 'icons/icon-192.png']);
    expect(list).toEqual(['./', 'assets/index-abc.js', 'icons/icon-192.png', 'index.html', 'manifest.webmanifest']);
  });

  it('is emitted by the build only, after the page', () => {
    const p = pwaPlugin();
    expect(p.apply).toBe('build');
    expect(p.enforce).toBe('post');
  });

  it('opens the same database and stores as the page (src/platform/webStore.ts)', () => {
    const store = readFileSync('src/platform/webStore.ts', 'utf8');
    expect(store).toContain("WEB_DB = 'analog-web'");
    expect(sw).toContain("const DB = 'analog-web'");
    const version = /WEB_DB_VERSION = (\d+)/.exec(store)![1];
    expect(sw).toContain(`const DB_VERSION = ${version};`);
    expect(store).toContain("STORES = ['backups', 'kv', 'actions']");
    expect(sw).toContain("const STORES = ['backups', 'kv', 'actions'];");
  });

  it('handles every notification button the page offers', () => {
    const web = readFileSync('src/platform/web.ts', 'utf8');
    for (const action of ['minus15', 'plus15', 'skip', 'stop', 'over15', 'over30']) {
      expect(web).toContain(`action: '${action}'`);
    }
    expect(sw).toContain("type: 'analog-action'");
  });

  it('ships the privacy page the app links to, and serves it as itself rather than the app', () => {
    expect(PRIVACY_URL.startsWith(`${SITE_URL}/`)).toBe(true);
    const page = PRIVACY_URL.slice(SITE_URL.length + 1);
    expect(existsSync(`public/${page}index.html`)).toBe(true);
    expect(sw).toContain('PRECACHE.includes(`${path}/index.html`)');
    expect(allowedLink(PRIVACY_URL)).toBe(true);
  });

  it('shares program links that open the web app itself', () => {
    expect(SHARE_WEB).toBe(`${SITE_URL}/#d=`);
  });

  it('never intercepts other hosts (the relay, GitHub)', () => {
    expect(sw).toContain('if (url.origin !== self.location.origin');
  });
});
