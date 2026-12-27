-- One replaceable, versioned summary per roll or room. No access tokens.
CREATE TABLE qmetrics (
 mode TEXT NOT NULL,
 id TEXT NOT NULL,
 started INTEGER NOT NULL,
 rev INTEGER NOT NULL,
 detail TEXT NOT NULL,
 PRIMARY KEY(mode,id)
) WITHOUT ROWID;
--> statement-breakpoint
CREATE INDEX qmetrics_started ON qmetrics(started);
--> statement-breakpoint
-- Old views have no known open time.
ALTER TABLE qchallenge_views ADD COLUMN opened_at INTEGER;
--> statement-breakpoint
ALTER TABLE qattempts ADD COLUMN compared_at INTEGER;
--> statement-breakpoint
CREATE INDEX qchallenge_views_code ON qchallenge_views(code,opened_at);
--> statement-breakpoint
CREATE INDEX qchallenges_created ON qchallenges(json_extract(detail,'$.solvedAt'));
--> statement-breakpoint
CREATE INDEX qsolutions_solved ON qsolutions(solved_at);
