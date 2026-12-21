ALTER TABLE `outbox` ADD `failed_rounds` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `outbox` ADD `failed_version` text;