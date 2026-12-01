// ============================================================================
// trace.js — THE OBSERVABILITY LAYER ("watch the pipeline while it works")
//
// This file answers one question: "while this request runs, which layers did
// it touch, in what order, and how long did each take?"
//
// It has three pieces:
//
//   1. onRequest hook
//      Every /api/* request that arrives gets a unique trace id. We notify
//      all open browser panels: { type: 'start', traceId, method, url }.
//
//   2. recordStep(name, detail)
//      ANY layer can call this to say "I just did something" — the route
//      handler, the repository, the database helper. It broadcasts a
//      { type: 'step', ... } event so the browser panel can draw it live.
//
//      But how does recordStep() know WHICH request it is serving? We never
//      pass the request object around by hand. Instead we use
//      AsyncLocalStorage: imagine a backpack Node.js carries along with a
//      request through every `await`. onRequest puts the trace into the
//      backpack; recordStep() opens the backpack with getStore().
//
//   3. /api/trace-stream  (Server-Sent Events)
//      A long-lived HTTP response that stays open. Every value in
//      `sseClients` is one open browser tab. broadcast() writes one text
//      frame to each tab; the browser's EventSource receives it instantly.
//      This is how the right-hand panel updates WITHOUT polling.
//
// onResponse closes the loop with { type: 'end', status, totalMs, dbMs }.
// ============================================================================

import { AsyncLocalStorage } from 'node:async_hooks';
import fp from 'fastify-plugin';

// The "backpack": maps the currently-running request to its trace object.
const requestContext = new AsyncLocalStorage();

// Every connected browser tab's raw response stream lives in this set.
const sseClients = new Set();

let nextTraceId = 1;

// ---------------------------------------------------------------- broadcast

function broadcast(event) {
  // Server-Sent Events wire format: the literal text "data: " + JSON + BLANK LINE.
  // The blank line is what tells the browser "this message is complete".
  const frame = `data: ${JSON.stringify(event)}\n\n`;
  for (const client of sseClients) {
    if (client.destroyed) {
      sseClients.delete(client); // tab vanished between events: drop it
      continue;
    }
    client.write(frame);
  }
}

// ------------------------------------------------------------- recordStep

/**
 * Record one step of the current request's journey and push it to the browser.
 * If no request is running right now (e.g. the seed code in db.js calls it),
 * we silently do nothing — there is nothing to attach the step to.
 */
export function recordStep(name, detail = {}) {
  const trace = requestContext.getStore();
  if (!trace) return;

  // Accumulate the time spent inside the database, for the end summary.
  if (typeof detail.ms === 'number') trace.dbMs += detail.ms;

  const step = {
    name,
    detail,
    atMs: Math.round(performance.now() - trace.startedAt), // ms since request arrived
  };

  trace.steps.push(step); // keep it on the server too
  broadcast({ type: 'step', traceId: trace.id, step }); // and show it live
}

// ------------------------------------------------------------ fastify plugin

// WHY fp() ... ? Fastify plugins are ENCAPSULATED by default: hooks added
// inside a plugin apply only to routes registered inside that same plugin.
// Our notes routes are registered in server.js (root scope), so without
// fp() these two hooks would only ever see /api/trace-stream — and the
// browser panel would stay empty forever. fastify-plugin() opts this plugin
// out of encapsulation, so its hooks apply to EVERY route in the app.
// (This exact gotcha is the #1 reason people think "my Fastify hook doesn't
// run". Remember it.)
export const tracePlugin = fp(async (app) => {
  // ---- 1. a request arrives ----------------------------------------------
  app.addHook('onRequest', (request, reply, done) => {
    const isApiCall = request.url.startsWith('/api/');
    const isTheStreamItself = request.url.startsWith('/api/trace-stream');

    // We only trace API calls, and never the trace stream itself (it would
    // never "end" while the page is open, so its card would spin forever).
    // Change the line below to `if (isTheStreamItself) return done();` and you
    // will also see the page-load requests for index.html / app.js / style.css.
    if (!isApiCall || isTheStreamItself) return done();

    const trace = {
      id: nextTraceId++,
      method: request.method,
      url: request.url,
      startedAt: performance.now(),
      dbMs: 0,
      steps: [],
    };

    // Attach it to the request object so onResponse can find it later.
    request.trace = trace;

    broadcast({
      type: 'start',
      traceId: trace.id,
      method: trace.method,
      url: trace.url,
    });

    // Run the REST of the request lifecycle inside the AsyncLocalStorage
    // context, so recordStep() calls anywhere in the chain can find `trace`.
    requestContext.run(trace, () => done());
  });

  // ---- 2. everything is done ---------------------------------------------
  app.addHook('onResponse', async (request, reply) => {
    const trace = request.trace;
    if (!trace) return;

    broadcast({
      type: 'end',
      traceId: trace.id,
      status: reply.statusCode,
      totalMs: Math.round(performance.now() - trace.startedAt),
      dbMs: Math.round(trace.dbMs),
    });
  });

  // ---- 3. the live stream the browser listens to ---------------------------
  app.get('/api/trace-stream', (request, reply) => {
    // hijack() tells Fastify: "stop managing this response — I'll write the
    // raw stream myself from now on." That's exactly what SSE needs.
    reply.hijack();

    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });

    // A comment line (starts with ':') opens the stream immediately so the
    // browser knows the connection succeeded.
    reply.raw.write(': connected\n\n');

    sseClients.add(reply.raw);

    // When the tab closes or reloads, drop its stream (otherwise we leak).
    // The TCP socket's 'close' fires exactly when the browser goes away —
    // a truthful signal that the ServerResponse object itself does not give
    // us reliably once Fastify has handed the response over with hijack().
    request.raw.socket.once('close', () => sseClients.delete(reply.raw));

    // A write into a vanished connection must never crash the server.
    reply.raw.on('error', () => sseClients.delete(reply.raw));
  });
});
