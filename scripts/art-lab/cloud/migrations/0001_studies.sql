CREATE TABLE revisions (
  seq INTEGER PRIMARY KEY,
  study TEXT NOT NULL,
  revision TEXT NOT NULL,
  parent TEXT NOT NULL,
  manifest TEXT NOT NULL,
  actor TEXT NOT NULL,
  UNIQUE(study, revision),
  UNIQUE(study, parent)
);
CREATE INDEX latest_revision ON revisions(study, seq DESC);
CREATE TABLE feedback (
  seq INTEGER PRIMARY KEY,
  study TEXT NOT NULL,
  entry_id TEXT NOT NULL,
  entry TEXT NOT NULL,
  revision TEXT NOT NULL,
  actor TEXT NOT NULL,
  UNIQUE(study, entry_id)
);
