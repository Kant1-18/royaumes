CREATE SCHEMA "games";
--> statement-breakpoint
CREATE TABLE "games"."games" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"seed" integer NOT NULL,
	"max_players" integer NOT NULL,
	"created_by" text NOT NULL,
	"created_at" bigint NOT NULL,
	"ends_at" bigint NOT NULL,
	"victories" jsonb NOT NULL,
	"ended_at" bigint,
	"outcome" jsonb
);
--> statement-breakpoint
CREATE TABLE "games"."seats" (
	"game_id" text NOT NULL,
	"user_id" text NOT NULL,
	"seat_id" text NOT NULL,
	"village_name" text NOT NULL,
	"lifestyle" text,
	"joined_at" bigint NOT NULL,
	CONSTRAINT "seats_game_id_user_id_pk" PRIMARY KEY("game_id","user_id"),
	CONSTRAINT "seats_seat_id_unique" UNIQUE("seat_id")
);
