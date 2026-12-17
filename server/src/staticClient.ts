import fs from 'node:fs';
import path from 'node:path';
import express, { type Express } from 'express';

/**
 * Serves the built React app from the API server (single-origin deployment).
 * - /assets/* are content-hashed by Vite, so they are cached for a year.
 * - index.html is never cached, so a new deploy is picked up on the next load.
 * - Any other GET that is not /api or /socket.io returns index.html (client-side routing).
 */
export function serveClient(app: Express, clientDir: string): void {
  const indexFile = path.join(clientDir, 'index.html');
  if (!fs.existsSync(indexFile)) {
    throw new Error(`SERVE_CLIENT_DIR is set but ${indexFile} does not exist. Build the client first (npm run build in client/).`);
  }
  app.use(
    express.static(clientDir, {
      index: false,
      setHeaders(res, filePath) {
        if (filePath.includes(`${path.sep}assets${path.sep}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        else res.setHeader('Cache-Control', 'no-cache');
      },
    }),
  );
  app.get(/^\/(?!api(\/|$)|socket\.io(\/|$)).*/, (req, res, next) => {
    if (!req.accepts('html')) return next();
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(indexFile);
  });
}
