CREATE TABLE `attempts` (
	`id` text PRIMARY KEY NOT NULL,
	`exam_id` text NOT NULL,
	`form_id` text,
	`mode` text NOT NULL,
	`status` text NOT NULL,
	`started_at` integer NOT NULL,
	`ends_at` integer,
	`submitted_at` integer,
	`abandoned_at` integer,
	`score_pct` integer,
	`session_json` text NOT NULL,
	`schema_version` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "attempts_mode_check" CHECK("attempts"."mode" IN ('simulation', 'practice'))
);
--> statement-breakpoint
CREATE INDEX `attempts_exam_status_idx` ON `attempts` (`exam_id`,`status`);--> statement-breakpoint
CREATE INDEX `attempts_exam_started_idx` ON `attempts` (`exam_id`,`started_at`);--> statement-breakpoint
CREATE TABLE `content_versions` (
	`exam_id` text PRIMARY KEY NOT NULL,
	`bank_version` integer NOT NULL,
	`tier` text NOT NULL,
	`installed_at` integer NOT NULL,
	CONSTRAINT "content_versions_tier_check" CHECK("content_versions"."tier" IN ('free', 'premium'))
);
--> statement-breakpoint
CREATE TABLE `exam_form_items` (
	`form_id` text NOT NULL,
	`position` integer NOT NULL,
	`question_id` text NOT NULL,
	`is_pretest` integer NOT NULL,
	PRIMARY KEY(`form_id`, `position`),
	FOREIGN KEY (`form_id`) REFERENCES `exam_forms`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`question_id`) REFERENCES `questions`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "exam_form_items_is_pretest_check" CHECK("exam_form_items"."is_pretest" IN (0, 1))
);
--> statement-breakpoint
CREATE INDEX `exam_form_items_question_idx` ON `exam_form_items` (`question_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `exam_form_items_form_question_unique` ON `exam_form_items` (`form_id`,`question_id`);--> statement-breakpoint
CREATE TABLE `exam_forms` (
	`id` text PRIMARY KEY NOT NULL,
	`exam_id` text NOT NULL,
	`number` integer NOT NULL,
	`is_free` integer NOT NULL,
	CONSTRAINT "exam_forms_is_free_check" CHECK("exam_forms"."is_free" IN (0, 1))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `exam_forms_exam_number_unique` ON `exam_forms` (`exam_id`,`number`);--> statement-breakpoint
CREATE TABLE `outbox` (
	`id` text PRIMARY KEY NOT NULL,
	`entity` text NOT NULL,
	`operation` text NOT NULL,
	`payload_json` text NOT NULL,
	`created_at` integer NOT NULL,
	`attempt_count` integer DEFAULT 0 NOT NULL,
	`last_error` text,
	`status` text DEFAULT 'pending' NOT NULL,
	CONSTRAINT "outbox_status_check" CHECK("outbox"."status" IN ('pending', 'sent', 'failed'))
);
--> statement-breakpoint
CREATE INDEX `outbox_status_created_idx` ON `outbox` (`status`,`created_at`);--> statement-breakpoint
CREATE TABLE `questions` (
	`id` text PRIMARY KEY NOT NULL,
	`exam_id` text NOT NULL,
	`domain` text NOT NULL,
	`subtopic` text NOT NULL,
	`question_type` text NOT NULL,
	`stem` text NOT NULL,
	`options_json` text NOT NULL,
	`correct_index` integer NOT NULL,
	`explanation` text NOT NULL,
	`source_ref` text NOT NULL,
	`flashcard_front` text NOT NULL,
	`flashcard_back` text NOT NULL,
	`difficulty` text NOT NULL,
	`status` text NOT NULL,
	`reviewed_by` text NOT NULL,
	`version` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `questions_exam_idx` ON `questions` (`exam_id`);--> statement-breakpoint
CREATE INDEX `questions_exam_domain_subtopic_idx` ON `questions` (`exam_id`,`domain`,`subtopic`);--> statement-breakpoint
CREATE TABLE `user_exams` (
	`exam_id` text PRIMARY KEY NOT NULL,
	`is_current` integer NOT NULL,
	`exam_date` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "user_exams_is_current_check" CHECK("user_exams"."is_current" IN (0, 1))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `user_exams_one_current_idx` ON `user_exams` (`is_current`) WHERE "user_exams"."is_current" = 1;