ALTER TABLE `outbox` ADD `dedupe_key` text;--> statement-breakpoint
ALTER TABLE `outbox` ADD `next_attempt_at` integer;--> statement-breakpoint
ALTER TABLE `outbox` ADD `sent_at` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `outbox_pending_dedupe_idx` ON `outbox` (`dedupe_key`) WHERE "outbox"."status" = 'pending';