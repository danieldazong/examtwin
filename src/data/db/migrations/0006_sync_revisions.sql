CREATE TABLE `sync_profile` (
	`id` integer PRIMARY KEY NOT NULL,
	`revision` integer NOT NULL,
	CONSTRAINT "sync_profile_one_row_check" CHECK("sync_profile"."id" = 1),
	CONSTRAINT "sync_profile_revision_check" CHECK("sync_profile"."revision" >= 1)
);
--> statement-breakpoint
ALTER TABLE `attempts` ADD `revision` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `outbox` ADD `revision` integer DEFAULT 1 NOT NULL;