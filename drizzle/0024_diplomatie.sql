CREATE SCHEMA "diplomacy";
--> statement-breakpoint
CREATE TABLE "diplomacy"."treaties" (
	"id" text PRIMARY KEY NOT NULL,
	"game_id" text NOT NULL,
	"kind" text NOT NULL,
	"from_seat" text NOT NULL,
	"to_seat" text NOT NULL,
	"status" text NOT NULL,
	"proposed_at" bigint NOT NULL,
	"started_at" bigint,
	"ended_at" bigint,
	"broken_by" text,
	"perjury" boolean DEFAULT false NOT NULL,
	"last_tribute_at" bigint
);
--> statement-breakpoint
CREATE INDEX "treaties_from_idx" ON "diplomacy"."treaties" USING btree ("from_seat");--> statement-breakpoint
CREATE INDEX "treaties_to_idx" ON "diplomacy"."treaties" USING btree ("to_seat");