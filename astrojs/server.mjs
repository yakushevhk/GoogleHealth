/**
 * Production launcher for the standalone Astro node handler.
 *
 * Astro serves immutable `/_astro/*` files before SSR middleware by design, so
 * middleware cannot compress them. This thin launcher wraps the complete
 * handler (static files + SSR) in the battle-tested `compression` middleware.
 */
import compression from 'compression';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';

process.env.ASTRO_NODE_AUTOSTART = 'disabled';

const { handler, options } = await import('./dist/server/entry.mjs');

const port = process.env.PORT ? Number(process.env.PORT) : options.port ?? 4321;
const configuredHost = process.env.HOST ?? options.host ?? '127.0.0.1';
const host =
  configuredHost === true ? '0.0.0.0' : configuredHost === false ? 'localhost' : configuredHost;

const compress = compression({ threshold: 1024 });
const listener = (req, res) => {
  compress(req, res, () => handler(req, res));
};

const server =
  process.env.SERVER_CERT_PATH && process.env.SERVER_KEY_PATH
    ? https.createServer(
        {
          key: fs.readFileSync(process.env.SERVER_KEY_PATH),
          cert: fs.readFileSync(process.env.SERVER_CERT_PATH),
        },
        listener,
      )
    : http.createServer(listener);

server.listen(port, host, () => {
  const shown = host === '0.0.0.0' ? '127.0.0.1' : host;
  console.log(`[gh] dashboard listening on http${process.env.SERVER_CERT_PATH ? 's' : ''}://${shown}:${port}`);
});
