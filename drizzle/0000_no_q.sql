-- No Q starts on a new, empty database. Live rooms belong to Durable Objects.
-- Snapshots are private to each device and survive room expiry.
CREATE TABLE qsolutions (
  device TEXT NOT NULL,
  game_id TEXT NOT NULL,
  layout TEXT NOT NULL,
  letters TEXT NOT NULL,
  solved_at INTEGER NOT NULL,
  detail TEXT NOT NULL,
  participants TEXT,
  PRIMARY KEY (device, game_id, layout)
);
--> statement-breakpoint
-- A challenge outlives both the originating game and any live room.
CREATE TABLE qchallenges (
  code TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  name TEXT NOT NULL,
  detail TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE qattempts (
  code TEXT NOT NULL REFERENCES qchallenges(code) ON DELETE CASCADE,
  device TEXT NOT NULL,
  name TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  detail TEXT,
  show_time INTEGER NOT NULL DEFAULT 1,
  board_id TEXT NOT NULL,
  PRIMARY KEY (code, device)
);
--> statement-breakpoint
-- Opening an invitation saves it without creating a timed attempt.
CREATE TABLE qchallenge_views (
  device TEXT NOT NULL,
  code TEXT NOT NULL REFERENCES qchallenges(code) ON DELETE CASCADE,
  PRIMARY KEY (device, code)
);
--> statement-breakpoint
CREATE INDEX qchallenges_owner ON qchallenges(owner, code);
--> statement-breakpoint
CREATE INDEX qattempts_device ON qattempts(device, code);
--> statement-breakpoint
CREATE UNIQUE INDEX qattempts_board ON qattempts(code,board_id);
--> statement-breakpoint
CREATE TABLE qchallenge_reads (
  device TEXT NOT NULL,
  code TEXT NOT NULL REFERENCES qchallenges(code) ON DELETE CASCADE,
  board_id TEXT NOT NULL,
  PRIMARY KEY (device,code,board_id)
);
--> statement-breakpoint
-- A physical import represents a single confirmed layout. Keep it separate
-- from Solo and Together even if another writer reuses its game ID.
CREATE TRIGGER protect_physical_game BEFORE INSERT ON qsolutions
WHEN EXISTS (
  SELECT 1 FROM qsolutions s
  WHERE s.device=NEW.device AND s.game_id=NEW.game_id
    AND (json_extract(NEW.detail,'$.mode')='physical'
      OR json_extract(s.detail,'$.mode')='physical')
)
BEGIN
  SELECT RAISE(IGNORE);
END;
--> statement-breakpoint
-- Assign a stable order at acceptance, including simultaneous submissions.
CREATE TABLE qcompletions (
  seq INTEGER PRIMARY KEY,
  code TEXT NOT NULL REFERENCES qchallenges(code) ON DELETE CASCADE,
  board_id TEXT NOT NULL,
  UNIQUE(code,board_id)
);
--> statement-breakpoint
CREATE TRIGGER record_challenge_completion AFTER UPDATE OF detail ON qattempts
WHEN OLD.detail IS NULL AND NEW.detail IS NOT NULL
BEGIN
  INSERT INTO qcompletions(code,board_id) VALUES(NEW.code,NEW.board_id);
END;
--> statement-breakpoint
-- Device-scoped rowid order for append-only history.
CREATE INDEX qsolutions_device ON qsolutions(device);
--> statement-breakpoint
CREATE INDEX qattempts_records ON qattempts(device,board_id) WHERE detail IS NOT NULL;
--> statement-breakpoint
CREATE INDEX qattempts_finished ON qattempts(code,json_extract(detail,'$.solvedAt')) WHERE detail IS NOT NULL;
--> statement-breakpoint
CREATE INDEX qcompletions_order ON qcompletions(code,seq);
