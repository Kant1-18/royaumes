CREATE TABLE "diplomacy"."claims" (
	"id" text PRIMARY KEY NOT NULL,
	"game_id" text NOT NULL,
	"seat" text NOT NULL,
	"target" text NOT NULL,
	"site" text NOT NULL,
	"site_name" text NOT NULL,
	"ready_at" bigint NOT NULL,
	"used" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "diplomacy"."demands" (
	"id" text PRIMARY KEY NOT NULL,
	"game_id" text NOT NULL,
	"from_seat" text NOT NULL,
	"to_seat" text NOT NULL,
	"at" bigint NOT NULL,
	"expires_at" bigint NOT NULL,
	"status" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "diplomacy"."wars" (
	"id" text PRIMARY KEY NOT NULL,
	"game_id" text NOT NULL,
	"goal" text NOT NULL,
	"attacker" text NOT NULL,
	"defender" text NOT NULL,
	"attackers" jsonb NOT NULL,
	"defenders" jsonb NOT NULL,
	"site" text,
	"site_name" text,
	"claim_id" text,
	"treaty_id" text,
	"score" integer DEFAULT 0 NOT NULL,
	"battles" jsonb NOT NULL,
	"peace_offer" text,
	"started_at" bigint NOT NULL,
	"ended_at" bigint,
	"outcome" text
);
--> statement-breakpoint
ALTER TABLE "diplomacy"."treaties" ADD COLUMN "terms" jsonb;--> statement-breakpoint
CREATE INDEX "claims_seat_idx" ON "diplomacy"."claims" USING btree ("seat");--> statement-breakpoint
CREATE INDEX "claims_target_idx" ON "diplomacy"."claims" USING btree ("target");--> statement-breakpoint
CREATE INDEX "demands_from_idx" ON "diplomacy"."demands" USING btree ("from_seat");--> statement-breakpoint
CREATE INDEX "demands_to_idx" ON "diplomacy"."demands" USING btree ("to_seat");--> statement-breakpoint
CREATE INDEX "wars_game_idx" ON "diplomacy"."wars" USING btree ("game_id");