ALTER TABLE `sync_account` ADD `outbox_cleaned_at` integer;--> statement-breakpoint
ALTER TABLE `sync_account` ADD `deletion_requested_at` integer;