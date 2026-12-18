CREATE TABLE `flashcard_reviews` (
	`id` text PRIMARY KEY NOT NULL,
	`exam_id` text NOT NULL,
	`card_id` text NOT NULL,
	`rating` text NOT NULL,
	`reviewed_at` integer NOT NULL,
	`source` text NOT NULL,
	CONSTRAINT "flashcard_reviews_rating_check" CHECK("flashcard_reviews"."rating" IN ('again', 'good', 'easy')),
	CONSTRAINT "flashcard_reviews_source_check" CHECK("flashcard_reviews"."source" IN ('deck', 'my-cards'))
);
--> statement-breakpoint
CREATE INDEX `flashcard_reviews_exam_reviewed_idx` ON `flashcard_reviews` (`exam_id`,`reviewed_at`);--> statement-breakpoint
CREATE INDEX `flashcard_reviews_card_idx` ON `flashcard_reviews` (`card_id`);--> statement-breakpoint
CREATE TABLE `flashcards` (
	`id` text PRIMARY KEY NOT NULL,
	`exam_id` text NOT NULL,
	`domain` text NOT NULL,
	`subtopic` text,
	`front` text NOT NULL,
	`back` text NOT NULL,
	`hint` text,
	`status` text NOT NULL,
	`position` integer NOT NULL,
	CONSTRAINT "flashcards_status_check" CHECK("flashcards"."status" IN ('draft', 'approved')),
	CONSTRAINT "flashcards_position_check" CHECK("flashcards"."position" >= 0)
);
--> statement-breakpoint
CREATE INDEX `flashcards_exam_domain_position_idx` ON `flashcards` (`exam_id`,`domain`,`position`);--> statement-breakpoint
CREATE TABLE `personal_cards` (
	`id` text PRIMARY KEY NOT NULL,
	`exam_id` text NOT NULL,
	`question_id` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `personal_cards_exam_question_unique` ON `personal_cards` (`exam_id`,`question_id`);