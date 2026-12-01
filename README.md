# Flow Lab

A tiny notes app built specifically so you can **watch a request travel**:

```
you click Add
   │  fetch('/api/notes')            ← browser  (public/app.js)
   ▼
Fastify server                       ← HTTP layer (routes/notes.js)
   ├─ schema validation              ← Fastify checks the body first
   ├─ repository                     ← data layer (notes-repository.js)
   └─ SQLite query                   ← database layer (db.js)
   ▼
JSON travels back to the browser     ← fetch() resolves
   ▼
renderNotes() redraws the screen     ← public/app.js
```

Every stage above is commented in the source, and every stage is **streamed
live to the right-hand panel** of the page while it happens.

## Run it

Requires Node 22.5+ (you have Node 24).

```bash
npm install
npm run dev        # restarts automatically when you edit a file
```

Open http://localhost:3000

You may see a line like `ExperimentalWarning: SQLite is an experimental
feature`. That is Node's built-in `node:sqlite` module announcing itself —
it is harmless and it means you need **zero native installs**.

## File map — and what each file teaches

| File | Layer | Concept you learn |
|---|---|---|
| `src/server.js` | wiring | how a server is assembled from plugins and routes |
| `src/routes/notes.js` | HTTP | routes, status codes (200/201/204/400/404), schema validation |
| `src/notes-repository.js` | data access | why SQL lives in one place; SQLite has no booleans (0/1) |
| `src/db.js` | database | SQL, schema, seeding, and how rows come back as JS objects |
| `src/trace.js` | observability | hooks, plugin encapsulation (`fastify-plugin`), `AsyncLocalStorage`, Server-Sent Events |
| `src/public/app.js` | browser | `fetch`, JSON → DOM, `EventSource` |
| `src/public/index.html` | browser | the page shell (the server never sends HTML for data) |

Read them in that order — `server.js` first, `app.js` last.

## What happens when you click "Add" (follow along in the code)

1. **`app.js`** — the form's `submit` handler runs `addNote(title)`.
2. **`app.js`** — `fetch('/api/notes', { method: 'POST', body: '...' })` sends
   a real HTTP request. (DevTools → Network shows it.)
3. **`trace.js`** — the `onRequest` hook creates a traceId and broadcasts a
   `start` event, so a new card appears in the right panel.
4. **Fastify** — the `schema` on the POST route validates the body *before*
   your handler runs. Try posting `{ "typo": 1 }` — you get a 400 for free.
5. **`routes/notes.js`** — the handler calls `insertNote(title)`.
6. **`notes-repository.js`** — builds `INSERT INTO notes (title) VALUES (?)`
   and calls `run()`.
7. **`db.js`** — SQLite executes; `recordStep()` sends "DB wrote 1 row
   change(s)" to the panel; the new id comes back.
8. **The route** returns `{ note }` with status 201; Fastify serializes it.
9. **`app.js`** — `fetch` resolves, `loadNotes()` runs a GET, and
   `renderNotes()` redraws the list.
10. **`trace.js`** — the `onResponse` hook broadcasts `end` with status and
    timing, and the card shows `total … ms · database … ms`.

## How the live trace works (the one "magic" trick)

The database layer and routes never receive the `request` object, yet their
steps appear inside the right request's card. The glue is
`AsyncLocalStorage` in `src/trace.js`: `onRequest` puts the trace into a
context that Node carries along through every `await`, and `recordStep()`
reads it back. This is the same trick real-world tracing libraries
(OpenTelemetry etc.) use — worth understanding.

## Deliberately weak points (so you can fix them later)

- Every write triggers a full reload — fine for learning, wasteful in real apps.
- `node:sqlite` is synchronous; a production database call is usually `await`ed over the network.
- No auth, no pagination, one table.

## Exercises, in increasing difficulty

1. Open DevTools → Network. Click Add. Match the request you see with the
   trace card. Notice the status code is 201, not 200.
2. Uncomment the "simulate slow database" checkbox behaviour: it just adds
   `?slow=1` in `loadNotes()`. Watch where the 900 ms appears in the trace.
3. Break the SQL on purpose in `notes-repository.js` (write `SELEC`). Read
   the error, then fix it. Do the same with a bad JSON body in the form fetch.
4. Add a `priority` column: schema in `db.js` → repository → route validation
   → one more `<select>` in `renderNotes()`. Follow the same path data takes.
5. Add a filter: `GET /api/notes?only=open` (add a `WHERE done = 0`).
6. Add `PUT /api/notes/:id` that renames a note (compare with PATCH).
7. Change the trace to also show page-load requests (one-line change in
   `trace.js`, commented there).
8. Add a second table `tags` and a JOIN — first relational step.
9. Log a warning when any SQL takes longer than 10 ms (add it in `db.js`).
10. Swap SQLite for Postgres with the `pg` package — only `db.js` should
    need to change. That's the point of the repository layer.

## Reset the data

Delete `data/notes.db` and restart. The seed rows come back.
