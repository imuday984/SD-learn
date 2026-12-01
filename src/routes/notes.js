// ============================================================================
// routes/notes.js — THE HTTP LAYER (the "front desk" of the server)
//
// Each route below is one door of the API:
//
//   GET    /api/notes       -> list all notes
//   POST   /api/notes       -> create a note
//   PATCH  /api/notes/:id   -> flip the done flag
//   DELETE /api/notes/:id   -> remove a note
//
// A route handler has one job: translate HTTP into a repository call, then
// translate the result back into an HTTP response (status code + JSON).
// It never writes SQL. That belongs to notes-repository.js.
//
// The `schema` blocks are Fastify's request validation. Before your handler
// runs, Fastify checks the incoming data against the rules (type, required
// fields) and automatically answers 400 Bad Request if it doesn't match.
// That is why the handler can assume request.body.title is a real string.
// ============================================================================

import { recordStep } from '../trace.js';
import {
  listNotes,
  findNote,
  insertNote,
  updateDone,
  removeNote,
} from '../notes-repository.js';

// Tiny helper so we can pretend the database is slow (see GET below).
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// "/api/notes/:id" -> a small rule that :id must be a positive whole number.
// Fastify converts the text "7" from the URL into the number 7 for us.
const idParams = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'integer', minimum: 1 } },
};

export async function notesRoutes(app) {
  // ==========================================================================
  // READ — GET /api/notes  (optionally ?slow=1 to fake a slow database)
  // ==========================================================================
  app.get('/api/notes', async (request) => {
    // The "simulate a slow database" checkbox in the UI appends ?slow=1.
    // Adding artificial latency is the easiest way to SEE why the frontend
    // needs loading states and why `await fetch(...)` blocks the UI code.
    if (request.query.slow === '1') {
      recordStep('Pretending the database is slow', { ms: 900 });
      await sleep(900); // <-- 900ms of real waiting, shown in the trace panel
    }

    recordStep('Route handler asks the repository for all notes');
    const notes = listNotes();

    // Returning an object makes Fastify send it as JSON with status 200.
    return { notes };
  });

  // ==========================================================================
  // CREATE — POST /api/notes   body: { "title": "..." }
  // ==========================================================================
  app.post('/api/notes', {
    schema: {
      body: {
        type: 'object',
        required: ['title'],
        additionalProperties: false, // reject unknown fields like { "typo": 1 }
        properties: {
          title: { type: 'string', minLength: 1, maxLength: 200 },
        },
      },
    },
  }, async (request, reply) => {
    // If we are here, Fastify already validated the body (see `schema` above).
    recordStep('Body passed schema validation', { title: request.body.title });

    const title = request.body.title.trim();
    if (!title) {
      reply.code(400);
      return { error: 'Title cannot be empty.' };
    }

    const note = insertNote(title);

    reply.code(201); // 201 = "Created" — more precise than a generic 200
    return { note };
  });

  // ==========================================================================
  // UPDATE — PATCH /api/notes/:id   body: { "done": true }
  // ==========================================================================
  app.patch('/api/notes/:id', {
    schema: {
      params: idParams,
      body: {
        type: 'object',
        required: ['done'],
        additionalProperties: false,
        properties: { done: { type: 'boolean' } },
      },
    },
  }, async (request, reply) => {
    const { id } = request.params; // already converted to a real number
    recordStep('Route handler updates the done flag', { id, done: request.body.done });

    const result = updateDone(id, request.body.done);

    if (result.changes === 0) {
      // Nothing was updated -> the id doesn't exist -> honest status code.
      reply.code(404);
      return { error: 'Note not found.' };
    }

    return { note: findNote(id) };
  });

  // ==========================================================================
  // DELETE — DELETE /api/notes/:id
  // ==========================================================================
  app.delete('/api/notes/:id', { schema: { params: idParams } }, async (request, reply) => {
    const { id } = request.params;
    recordStep('Route handler deletes the note', { id });

    const result = removeNote(id);

    if (result.changes === 0) {
      reply.code(404);
      return { error: 'Note not found.' };
    }

    reply.code(204); // 204 = "No Content" -> success, and there is no body
    return null;
  });
}
