-- Device-scoped rowid order for append-only history.
CREATE INDEX qsolutions_device ON qsolutions(device);
--> statement-breakpoint
CREATE INDEX qattempts_records ON qattempts(device,board_id) WHERE detail IS NOT NULL;
--> statement-breakpoint
CREATE INDEX qattempts_finished ON qattempts(code,json_extract(detail,'$.solvedAt')) WHERE detail IS NOT NULL;
--> statement-breakpoint
CREATE INDEX qcompletions_order ON qcompletions(code,seq);
