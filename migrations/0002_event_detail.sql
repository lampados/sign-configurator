-- Usage events (SPEC §14bis): a `detail` column next to the type, and no closed list of types in the
-- table (the list is checked in src/api/statsStore.ts, so a new type needs no migration).
-- SQLite cannot drop a CHECK: the table is rebuilt, keeping every row. Run once in the console of the
-- D1 database bound to Pages with the name STATS, one statement at a time, BEFORE deploying the code
-- that writes `detail` (the previous code keeps working on the new table).
CREATE TABLE events_new (
  id INTEGER PRIMARY KEY,
  type TEXT NOT NULL,
  detail TEXT,
  ts TEXT NOT NULL
);
INSERT INTO events_new (id, type, ts) SELECT id, type, ts FROM events;
DROP TABLE events;
ALTER TABLE events_new RENAME TO events;
CREATE INDEX IF NOT EXISTS events_type ON events (type);
