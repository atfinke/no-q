-- Challenge-local reactions. The caller and target must be completed
-- boards in this challenge (validated by challengeApi). The host uses
-- the same "host" identifier as Compare; no device credentials are stored.
CREATE TABLE qchallenge_likes (
  code TEXT NOT NULL REFERENCES qchallenges(code) ON DELETE CASCADE,
  board_id TEXT NOT NULL,
  liker_id TEXT NOT NULL,
  CHECK (board_id<>liker_id),
  PRIMARY KEY (code,board_id,liker_id)
) WITHOUT ROWID;
