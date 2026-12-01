// ============================================================================
// app.js — THE BROWSER LAYER (everything that runs inside your tab)
//
// This file has two independent jobs:
//
//   JOB 1 — talk to the API with fetch()  (sections 1-3 below)
//     Each fetch() is one real HTTP request:
//       fetch('/api/notes')                -> GET    list
//       fetch('/api/notes', { method: 'POST', ... }) -> create
//       fetch('/api/notes/7', { method: 'PATCH' ... }) -> update
//       fetch('/api/notes/7', { method: 'DELETE' })    -> delete
//     The server answers with JSON. We turn that JSON into DOM elements.
//     This is the whole "backend data appears on my screen" story:
//
//       SQLite -> db.js -> repository -> route -> JSON over HTTP -> fetch()
//       -> renderNotes() -> <ul> on your screen
//
//   JOB 2 — listen to the live trace with EventSource  (section 4)
//     '/api/trace-stream' is a Server-Sent Events endpoint: a response that
//     never closes. The server pushes one JSON message per step, and we draw
//     each message in the right-hand panel as it arrives.
//
// Open DevTools (F12) -> Network while using the app: you will see the same
// requests the trace panel shows, straight from the browser itself.
// ============================================================================

// ---------------------------------------------------------------------------
// 0. Tiny helpers
// ---------------------------------------------------------------------------

// Shorthand: document.querySelector, so `$('#note-list')` means
// "find the element with id note-list".
const $ = (selector) => document.querySelector(selector);

// Browsers treat strings as HTML when you build innerHTML. Users can type
// anything, so we escape < > & " ' before placing text into HTML.
// (Using textContent elsewhere is the even safer alternative.)
function esc(text) {
  return String(text).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[ch]));
}

// One fetch wrapper so every call gets the same treatment:
// JSON headers, error handling, and 204 (empty body) handling.
async function api(path, options = {}) {
  const response = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });

  if (!response.ok) {
    // The server sends { error: "..." } on failures — surface that message.
    const problem = await response.json().catch(() => ({}));
    throw new Error(problem.message || problem.error || `Request failed (${response.status})`);
  }

  if (response.status === 204) return null; // DELETE: success, no body
  return response.json();
}

// Show a short message under the form, then fade it away.
let messageTimer;
function showMessage(text) {
  const el = $('#message');
  el.textContent = text;
  clearTimeout(messageTimer);
  if (text) messageTimer = setTimeout(() => { el.textContent = ''; }, 4000);
}

// ---------------------------------------------------------------------------
// 1. Rendering: JSON -> DOM
// ---------------------------------------------------------------------------

// Takes the array from GET /api/notes and rebuilds the <ul>.
function renderNotes(notes) {
  const list = $('#note-list');
  list.innerHTML = '';

  if (!notes || notes.length === 0) {
    list.innerHTML = '<li class="empty">No notes yet — add one above.</li>';
    return;
  }

  for (const note of notes) {
    // <li class="note"> [checkbox] [title] [Delete] </li>
    const li = document.createElement('li');
    li.className = note.done ? 'note done' : 'note';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = Boolean(note.done);
    checkbox.addEventListener('change', () => setDone(note.id, checkbox.checked));

    const title = document.createElement('span');
    title.textContent = note.title; // textContent = never interpreted as HTML

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'delete';
    del.textContent = 'Delete';
    del.addEventListener('click', () => removeNote(note.id));

    li.append(checkbox, title, del);
    list.append(li);
  }
}

// ---------------------------------------------------------------------------
// 2. The four operations (one per API door)
// ---------------------------------------------------------------------------

// GET /api/notes  — read
async function loadNotes() {
  // The slow-database switch is just a query string: /api/notes?slow=1
  const slow = $('#slow-toggle').checked ? '?slow=1' : '';
  const data = await api(`/api/notes${slow}`);
  renderNotes(data.notes);
}

// POST /api/notes — create
async function addNote(title) {
  await api('/api/notes', {
    method: 'POST',
    body: JSON.stringify({ title }),
  });
  await loadNotes(); // reload so the list reflects the database
}

// PATCH /api/notes/:id — update
async function setDone(id, done) {
  await api(`/api/notes/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ done }),
  });
  await loadNotes();
}

// DELETE /api/notes/:id — delete
async function removeNote(id) {
  await api(`/api/notes/${id}`, { method: 'DELETE' });
  await loadNotes();
}

// ---------------------------------------------------------------------------
// 3. Wire the HTML controls to those operations
// ---------------------------------------------------------------------------

$('#note-form').addEventListener('submit', async (event) => {
  event.preventDefault(); // stop the browser's default full-page reload
  const input = $('#note-input');
  const title = input.value.trim();
  if (!title) return;

  try {
    await addNote(title);
    input.value = '';
    showMessage('');
  } catch (error) {
    showMessage(error.message);
  }
});

$('#slow-toggle').addEventListener('change', () => {
  loadNotes().catch((error) => showMessage(error.message));
});

$('#clear-trace').addEventListener('click', () => {
  $('#trace-log').innerHTML = '';
  traceCards.clear();
});

// ---------------------------------------------------------------------------
// 4. The live trace panel (Server-Sent Events)
// ---------------------------------------------------------------------------
//
// EventSource opens ONE long-lived request to /api/trace-stream and keeps it
// open. Every time the server calls broadcast(), the browser fires
// `stream.onmessage`. Three message types arrive:
//
//   { type: 'start', traceId, method, url }  -> create a new card
//   { type: 'step',  traceId, step }         -> append one line to the card
//   { type: 'end',   traceId, status, totalMs, dbMs } -> finish the card
//
// traceCards remembers which DOM element belongs to which traceId.

const traceLog = $('#trace-log');
const traceCards = new Map(); // traceId -> <article> element

const stream = new EventSource('/api/trace-stream');

// The dot in the panel header shows whether the stream is connected.
stream.onopen = () => $('#stream-dot').classList.add('live');
stream.onerror = () => $('#stream-dot').classList.remove('live');

stream.onmessage = (event) => {
  const msg = JSON.parse(event.data);

  // ---- a request just arrived at the server --------------------------
  if (msg.type === 'start') {
    const card = document.createElement('article');
    card.className = 'trace';
    card.innerHTML = `
      <header>
        <span class="method">${esc(msg.method)}</span>
        <span class="path">${esc(msg.url)}</span>
        <span class="badge">running…</span>
      </header>
      <ul class="steps"></ul>
      <div class="summary"></div>`;

    traceLog.prepend(card); // newest request on top
    traceCards.set(msg.traceId, card);

    // Keep the panel light: forget anything older than the last 40 cards.
    while (traceLog.children.length > 40) traceLog.lastChild.remove();
    return;
  }

  const card = traceCards.get(msg.traceId);
  if (!card) return; // a card we already trimmed — ignore

  // ---- one step of the journey happened --------------------------------
  if (msg.type === 'step') {
    const li = document.createElement('li');
    const extra = Object.keys(msg.step.detail).length
      ? `<code>${esc(JSON.stringify(msg.step.detail))}</code>`
      : '';
    li.innerHTML = `<span class="at">+${msg.step.atMs}ms</span>${esc(msg.step.name)}${extra}`;
    card.querySelector('.steps').append(li);
    return;
  }

  // ---- the response was sent ---------------------------------------------
  if (msg.type === 'end') {
    const badge = card.querySelector('.badge');
    badge.textContent = msg.status;
    badge.className = 'badge ' + (msg.status < 300 ? 'ok' : msg.status < 500 ? 'warn' : 'err');
    card.querySelector('.summary').textContent =
      `total ${msg.totalMs} ms · database ${msg.dbMs} ms`;
    traceCards.delete(msg.traceId);
  }
};

// ---------------------------------------------------------------------------
// 5. Start
// ---------------------------------------------------------------------------

// First load: ask the server for the notes (GET /api/notes) and render them.
loadNotes().catch((error) => showMessage(error.message));
