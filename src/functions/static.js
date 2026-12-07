'use strict';
// Serves the web app (public/) from the same Function App, behind the same sign-in.

const { app } = require('@azure/functions');
const fs = require('fs/promises');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..', 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8' };

app.http('static', {
  route: '{*path}', methods: ['GET', 'HEAD'], authLevel: 'anonymous',
  handler: async (request) => {
    let rel = decodeURIComponent(request.params.path || '').replace(/^\/+/, '');
    if (rel.startsWith('api/')) return { status: 404, jsonBody: { error: 'Non trovato.' } };
    if (!rel || rel.endsWith('/')) rel += 'index.html';
    const file = path.normalize(path.join(ROOT, rel));
    if (!file.startsWith(ROOT + path.sep)) return { status: 400, body: 'Percorso non valido.' };
    let data;
    let target = file;
    try { data = await fs.readFile(target); } catch {
      if (path.extname(rel)) return { status: 404, body: 'Non trovato.' };
      target = path.join(ROOT, 'index.html');
      data = await fs.readFile(target);
    }
    const ext = path.extname(target);
    const cache = ['.html', '.js', '.css', '.webmanifest'].includes(ext) ? 'no-cache' : 'public, max-age=3600';
    return { status: 200, body: data, headers: { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': cache,
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin' } };
  },
});
