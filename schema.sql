CREATE TABLE IF NOT EXISTS lists (
  id        TEXT PRIMARY KEY,
  edit_hash TEXT NOT NULL,          -- SHA-256 of the edit key; the key itself is never stored
  data      TEXT NOT NULL,          -- the list as JSON
  created   TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated   TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS claims (
  list_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  viewer  TEXT NOT NULL,            -- hash of a random token in the shopper's browser
  name    TEXT NOT NULL,
  PRIMARY KEY (list_id, item_id, viewer)
);

-- Daily counters that stop one visitor flooding the site. Old days are deleted.
CREATE TABLE IF NOT EXISTS limits (
  who TEXT NOT NULL,                -- hash of the action and the visitor's address
  day TEXT NOT NULL,
  n   INTEGER NOT NULL,
  PRIMARY KEY (who, day)
);

-- Photos people upload. list_id is empty until a saved list uses the photo.
CREATE TABLE IF NOT EXISTS images (
  id      TEXT PRIMARY KEY,
  list_id TEXT,
  type    TEXT NOT NULL,
  bytes   BLOB NOT NULL,
  created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Prices and photo links from Amazon's API, reused for an hour.
CREATE TABLE IF NOT EXISTS amazon (
  asin    TEXT PRIMARY KEY,
  data    TEXT NOT NULL,
  fetched INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS feedback (
  message TEXT NOT NULL,
  contact TEXT NOT NULL,            -- optional email, if the sender wants a reply
  page    TEXT NOT NULL,            -- where they came from
  created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS reports (
  list_id TEXT NOT NULL,
  reason  TEXT NOT NULL,
  created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Page views and key actions, counted per day. See src/stats.js.
CREATE TABLE IF NOT EXISTS hits (
  day  TEXT NOT NULL,
  page TEXT NOT NULL,               -- home, edit, demo, list, feedback, or event:<name>
  ref  TEXT NOT NULL,               -- referring site's name, or empty
  n    INTEGER NOT NULL,
  PRIMARY KEY (day, page, ref)
);
