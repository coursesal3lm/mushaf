import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'astro/config';
import svelte from '@astrojs/svelte';

function walkFiles(dir, baseDir = dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full, baseDir));
    } else if (entry.isFile() && entry.name !== 'sw.js') {
      out.push(path.relative(baseDir, full).replace(/\\/g, '/'));
    }
  }
  return out.sort();
}

function pwaServiceWorkerIntegration() {
  return {
    name: 'mushaf-pwa-sw',
    hooks: {
      'astro:build:done': ({ dir }) => {
        const outDir = fileURLToPath(dir);
        const files = walkFiles(outDir);
        const hash = crypto
          .createHash('sha1')
          .update(files.map((f) => `${f}:${fs.statSync(path.join(outDir, f)).size}`).join('|'))
          .digest('hex')
          .slice(0, 10);

        const swCode = `const CACHE_NAME = 'mushaf-pwa-${hash}';
const PRECACHE = ${JSON.stringify(['./', ...files])};

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.all(
        PRECACHE.map((u) => {
          const url = new URL(u, self.registration.scope).toString();
          return cache.add(url).catch(() => {});
        })
      )
    )
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const reqUrl = new URL(req.url);
  if (reqUrl.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(new URL('./index.html', self.registration.scope).toString()).then((r) => r || caches.match(req)))
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy));
        }
        return res;
      });
    })
  );
});
`;
        fs.writeFileSync(path.join(outDir, 'sw.js'), swCode, 'utf8');
      },
    },
  };
}

export default defineConfig({
  output: 'static',
  base: process.env.ASTRO_BASE || '/',
  integrations: [svelte(), pwaServiceWorkerIntegration()],
});
