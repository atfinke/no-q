-- Reports group play by start date and completed boards by solve date.
-- The existing completion index starts with the invitation code.
CREATE INDEX qattempts_started ON qattempts(started_at);
--> statement-breakpoint
CREATE INDEX qattempts_solved ON qattempts(json_extract(detail,'$.solvedAt'))
  WHERE detail IS NOT NULL;
