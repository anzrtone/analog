// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 The Analog contributors
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

// One build, three shells: Tauri (Windows), Capacitor (Android) and the web PWA (iPhone, iPad, any browser).
const host = process.env.TAURI_DEV_HOST;

const CHARSET = '<meta charset="UTF-8" />';

/** Puts the policy first in the page, so it covers every script after it. Fails rather than shipping without one. */
export function withCsp(html: string, csp: string): string {
  if (!html.includes(CHARSET)) throw new Error('index.html: nowhere to put the Content-Security-Policy');
  return html.replace(CHARSET, `${CHARSET}\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`);
}

/**
 * Tauri sends the policy in tauri.conf.json as a header, but Capacitor serves the page with none. Both shells load this
 * same build, so the page carries the same policy, `ipc:` included: on desktop a page's policy and the header both apply,
 * so leaving it out would cut off Tauri's IPC. Build only, because the dev server relies on inline scripts and a websocket.
 */
export const cspPlugin = (): Plugin => ({
  name: 'analog-csp',
  apply: 'build',
  transformIndexHtml: {
    order: 'pre',
    handler: (html) => {
      const tauri = JSON.parse(readFileSync(new URL('./src-tauri/tauri.conf.json', import.meta.url), 'utf8')) as { app: { security: { csp: string } } };
      return withCsp(html, tauri.app.security.csp);
    },
  },
});

/** Every file under `dir`, as paths relative to it with forward slashes. */
function filesIn(dir: string): string[] {
  let out: string[] = [];
  try {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      out = statSync(full).isDirectory() ? out.concat(filesIn(full).map((f) => `${name}/${f}`)) : out.concat(name);
    }
  } catch {
    /* no public folder */
  }
  return out;
}

/** The service worker's file list: everything the build wrote and everything in public/, so the app opens offline. */
export function precacheList(bundleFiles: string[], publicFiles: string[]): string[] {
  const all = new Set(['./', 'index.html', ...bundleFiles, ...publicFiles].filter((f) => f !== 'sw.js' && !f.endsWith('.map')));
  return [...all].sort();
}

/**
 * The web PWA: emits sw.js from pwa/sw.js with the precache list and a version hash of the build in front, so every
 * release is a new service worker and an old one is never left serving stale files. Build only.
 */
export const pwaPlugin = (): Plugin => ({
  name: 'analog-pwa',
  apply: 'build',
  // After Vite has written index.html into the bundle.
  enforce: 'post',
  generateBundle(_options, bundle) {
    const root = fileURLToPath(new URL('.', import.meta.url));
    const publicFiles = filesIn(join(root, 'public'));
    const files = precacheList(Object.keys(bundle), publicFiles);
    const hash = createHash('sha256');
    for (const name of Object.keys(bundle).sort()) {
      const item = bundle[name]!;
      hash.update(name);
      hash.update(item.type === 'chunk' ? item.code : typeof item.source === 'string' ? item.source : Buffer.from(item.source));
    }
    for (const f of publicFiles) hash.update(f).update(readFileSync(join(root, 'public', f)));
    const body = readFileSync(join(root, 'pwa', 'sw.js'), 'utf8');
    hash.update(body);
    const version = `${pkg.version}-${hash.digest('hex').slice(0, 12)}`;
    this.emitFile({ type: 'asset', fileName: 'sw.js', source: `const VERSION = ${JSON.stringify(version)};\nconst PRECACHE = ${JSON.stringify(files)};\n${body}` });
  },
});

export default defineConfig({
  plugins: [react(), cspPlugin(), pwaPlugin()],
  base: './',
  define: { __APP_VERSION__: JSON.stringify(pkg.version), __DEV_BUILD__: JSON.stringify(process.env.NODE_ENV !== 'production') },
  clearScreen: false,
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: 'ws', host, port: 1421 } : undefined,
    watch: { ignored: ['**/src-tauri/**', '**/android/**'] },
  },
  preview: {
    port: 4173,
    strictPort: true,
  },
  envPrefix: ['VITE_', 'TAURI_ENV_'],
  build: {
    // WebView2 (Windows) and Android System WebView are evergreen Chromium; the PWA also runs in Safari on iOS 16.4+
    // (the first with notifications for Home Screen apps) and current Firefox.
    target: ['chrome105', 'safari16', 'firefox115'],
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 1500,
  },
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
    setupFiles: ['tests/setup.ts'],
    testTimeout: 30000,
  },
} as never);
