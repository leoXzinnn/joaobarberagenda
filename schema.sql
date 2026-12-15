CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,            -- YYYY-MM-DD
  start_min INTEGER NOT NULL,    -- minutos desde 00:00
  end_min INTEGER NOT NULL,
  label TEXT NOT NULL,           -- nome do serviço
  price REAL NOT NULL DEFAULT 0,
  client_name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'site',     -- site | barbeiro
  status TEXT NOT NULL DEFAULT 'active',   -- active | cancelled | noshow
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_bookings_day ON bookings(date, status);
