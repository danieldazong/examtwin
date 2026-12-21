CREATE TABLE `sync_account` (
	`id` integer PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`last_full_at` integer,
	`last_incremental_at` integer,
	`skipped_version` text,
	CONSTRAINT "sync_account_one_row_check" CHECK("sync_account"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE `sync_downloads` (
	`table_name` text PRIMARY KEY NOT NULL,
	`cursor` text,
	`rows` integer NOT NULL,
	`skipped` integer NOT NULL
);
