// ============================================================================
// db.js — THE DATABASE LAYER
//
// This is the ONLY file that opens the database and runs raw SQL, apart from
// the repository (which holds our named queries). Everything a beginner
// usually wonders about lives here:
//
//   - Where is the database?          -> a file: data/notes.db (open it with
//                                      DB Browser for SQLite if you like).
//   - How does Node talk to it?       -> the built-in `node:sqlite` module.
//                                      No server process, no install — the
//                                      database is just a file in this folder
//                                      and the SQL engine runs inside Node.
//   - How does data come back?        -> functions all()/get()/run() below.
//                                      They return plain JavaScript objects
//                                      and arrays. That IS the "database
//                                      throwing data to the server".
//
// Every helper also reports to the trace (recordStep), so each SQL statement
// shows up in the browser's live panel with its text and its duration.
// ============================================================================

import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { recordStep } from './trace.js';

// ---- open (or create) the database file -------------------------------------

// ".." climbs from src/ to the project root, so the file lands in
// <project>/data/notes.db. Delete that file and restart the server if you
// ever want a completely fresh database.
const dataDir = join(import.meta.dirname, '..', 'data');
mkdirSync(dataDir, { recursive: true }); // create data/ if it doesn't exist

export const db = new DatabaseSync(join(dataDir, 'notes.db'));

// ---- schema -----------------------------------------------------------------
// Like a spreadsheet: one table, four columns. `IF NOT EXISTS` means
// "only create it the first time" — it is safe to run on every boot.

db.exec(`
  CREATE TABLE IF NOT EXISTS notes (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    title      TEXT    NOT NULL,
    done       INTEGER NOT NULL DEFAULT 0,
    created_at TEXT    NOT NULL DEFAULT (datetime('now'))
  )
`);

// ---- first-run seed data -------------------------------------------------
// So the app isn't empty the first time you open it.

const { n } = db.prepare('SELECT COUNT(*) AS n FROM notes').get();
if (n === 0) {
  const insert = db.prepare('INSERT INTO notes (title, done) VALUES (?, ?)');
  insert.run('Read the README "what happens when you click Add" section', 0);
  insert.run('Add a note from the form and watch the trace panel', 0);
  insert.run('Toggle the slow-database checkbox and feel the difference', 1);
}

// ---- the three query helpers -----------------------------------------------
// Each helper does the same story in miniature:
//   1. remember the start time
//   2. hand the SQL to SQLite (this executes inside Node, fast and synchronous)
//   3. tell the trace "the database answered, here's what it said and how long"
//   4. return the result as plain JS data
//
// NOTE: node:sqlite is synchronous. Real production databases (Postgres,
// MySQL) are usually reached over the network and awaited. The layers around
// this file do not care — the repository just calls these functions.

/** Run a SELECT that returns MANY rows -> an array of objects. */
export function all(sql, params = []) {
  const started = performance.now();
  const rows = db.prepare(sql).all(...params);
  recordStep(`DB answered with ${rows.length} row(s)`, {
    sql,
    params,
    ms: Math.round(performance.now() - started),
  });
  return rows;
}

/** Run a SELECT that returns AT MOST one row -> an object, or undefined. */
export function get(sql, params = []) {
  const started = performance.now();
  const row = db.prepare(sql).get(...params);
  recordStep(row ? 'DB answered with 1 row' : 'DB answered with nothing', {
    sql,
    params,
    ms: Math.round(performance.now() - started),
  });
  return row;
}

/** Run an INSERT / UPDATE / DELETE -> { changes, lastInsertRowid }. */
export function run(sql, params = []) {
  const started = performance.now();
  const result = db.prepare(sql).run(...params);
  recordStep(`DB wrote ${result.changes} row change(s)`, {
    sql,
    params,
    ms: Math.round(performance.now() - started),
  });
  return result;
}
