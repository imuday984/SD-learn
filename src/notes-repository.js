// ============================================================================
// notes-repository.js — THE DATA-ACCESS LAYER ("what we know about notes")
//
// The repository is a small idea with a big payoff:
//
//   HTTP layer (routes/notes.js)  ->  asks in APP words:  "insertNote(title)"
//   Data layer   (this file)      ->  knows the SQL:      INSERT INTO notes ...
//   Database layer (db.js)        ->  actually talks to SQLite
//
// Why the extra layer? So that SQL only lives in one place. If you ever move
// from SQLite to Postgres, you rewrite THIS file and nothing else. When you
// debug, you can point at exactly one file and say "the queries are here".
//
// One translation detail: SQLite has no boolean type, so we store done as
// 0 or 1 (an INTEGER). The functions below convert it to true/false before
// handing data to the routes, because the API should speak JavaScript.
// ============================================================================

import { all, get, run } from './db.js';

/** Turn a raw database row (done: 0|1) into an API-friendly object (done: boolean). */
function toApi(row) {
  return row && { ...row, done: row.done === 1 };
}

/** All notes, newest first. Backs GET /api/notes. */
export function listNotes() {
  const rows = all(`
    SELECT id, title, done, created_at
    FROM notes
    ORDER BY id DESC
  `);
  return rows.map(toApi);
}

/** One note by id, or undefined. Backs the "return the updated note" part of PATCH. */
export function findNote(id) {
  return toApi(get(
    `SELECT id, title, done, created_at FROM notes WHERE id = ?`,
    [id],
  ));
}

/** Insert a new note and return it (with the id SQLite generated). */
export function insertNote(title) {
  const result = run(
    `INSERT INTO notes (title) VALUES (?)`,
    [title],
  );
  // lastInsertRowid is the AUTOINCREMENT id SQLite just assigned.
  // Convert to Number because the driver may hand it over as a BigInt.
  return findNote(Number(result.lastInsertRowid));
}

/** Set the done flag. Returns { changes }, where 0 means "no such note". */
export function updateDone(id, done) {
  return run(
    `UPDATE notes SET done = ? WHERE id = ?`,
    [done ? 1 : 0, id],
  );
}

/** Delete a note. Returns { changes }, where 0 means "no such note". */
export function removeNote(id) {
  return run(
    `DELETE FROM notes WHERE id = ?`,
    [id],
  );
}
