// ============================================================================
// server.js — WHERE EVERYTHING IS WIRED TOGETHER
//
// This is the entry point of the backend. `npm run dev` runs this file.
// Think of it as the "main switchboard": it plugs three things together:
//
//   1. tracePlugin  (./trace.js)           -> watches every request move
//   2. notesRoutes  (./routes/notes.js)    -> the /api/notes endpoints
//   3. fastifyStatic (the public/ folder)  -> serves index.html, app.js, style.css
//
// Importing './db.js' below is a side effect on purpose: it opens the SQLite
// database file and creates the table BEFORE the server starts listening.
// If you delete the `import './db.js'` line, the routes would crash on the
// first query with "no such table: notes". Try it once — that's a good lesson.
// ============================================================================

import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import { join } from 'node:path';

import { tracePlugin } from './trace.js';
import { notesRoutes } from './routes/notes.js';
import './db.js'; // opens the database + creates the table (no exports needed)

// Fastify is the web framework. `logger: true` makes it print one readable
// JSON line per request with an id, so server logs and browser requests can
// be matched up. Look at the terminal while you click around the app.
const app = Fastify({ logger: true });

// ---- plug the layers in -----------------------------------------------------
// Registration order matters a little: API routes are registered before the
// static-file handler, so /api/* never gets accidentally treated as a file.

await app.register(tracePlugin); // step 1: tracing hooks + /api/trace-stream
await app.register(notesRoutes); // step 2: GET/POST/PATCH/DELETE /api/notes

await app.register(fastifyStatic, {
  root: join(import.meta.dirname, 'public'), // serves the browser layer
});

// ---- start --------------------------------------------------------------

const port = Number(process.env.PORT ?? 3000);

try {
  await app.listen({ port, host: '127.0.0.1' });
  app.log.info(`Flow Lab is up -> http://localhost:${port}`);
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
