CREATE TABLE calls (
  id INTEGER PRIMARY KEY,
  recipient TEXT NOT NULL,
  due INTEGER NOT NULL,
  zone TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled',
  sid TEXT,
  name TEXT NOT NULL DEFAULT '',
  purpose TEXT NOT NULL DEFAULT '',
  repeat_unit TEXT,
  repeat_every INTEGER,
  repeat_start TEXT,
  occurrence INTEGER NOT NULL DEFAULT 0,
  demo INTEGER NOT NULL,
  claim_token TEXT
);

CREATE INDEX calls_due ON calls (demo, status, due, id);
