CREATE TABLE `practice_answers` (
	`id` text PRIMARY KEY NOT NULL,
	`exam_id` text NOT NULL,
	`question_id` text NOT NULL,
	`selected_index` integer NOT NULL,
	`is_correct` integer NOT NULL,
	`answered_at` integer NOT NULL,
	`source` text NOT NULL,
	CONSTRAINT "practice_answers_is_correct_check" CHECK("practice_answers"."is_correct" IN (0, 1)),
	CONSTRAINT "practice_answers_selected_check" CHECK("practice_answers"."selected_index" >= 0),
	CONSTRAINT "practice_answers_source_check" CHECK("practice_answers"."source" IN ('practice', 'qotd', 'retake', 'domain'))
);
--> statement-breakpoint
CREATE INDEX `practice_answers_exam_answered_idx` ON `practice_answers` (`exam_id`,`answered_at`);--> statement-breakpoint
CREATE INDEX `practice_answers_question_idx` ON `practice_answers` (`question_id`);