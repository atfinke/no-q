-- Assign a stable order at acceptance, including simultaneous submissions.
-- Existing solves are still visible in Challenges but do not cause new alerts.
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
