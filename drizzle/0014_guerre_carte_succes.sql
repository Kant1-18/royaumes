CREATE SCHEMA "achievements";
--> statement-breakpoint
CREATE SCHEMA "map";
--> statement-breakpoint
CREATE TABLE "achievements"."pending_trades" (
	"offer_id" text PRIMARY KEY NOT NULL,
	"seller_id" text NOT NULL,
	"buyer_id" text
);
--> statement-breakpoint
CREATE TABLE "achievements"."progress" (
	"player_id" text NOT NULL,
	"metric" text NOT NULL,
	"value" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "progress_player_id_metric_pk" PRIMARY KEY("player_id","metric")
);
--> statement-breakpoint
CREATE TABLE "achievements"."unlocked" (
	"player_id" text NOT NULL,
	"achievement_id" text NOT NULL,
	"unlocked_at" bigint NOT NULL,
	CONSTRAINT "unlocked_player_id_achievement_id_pk" PRIMARY KEY("player_id","achievement_id")
);
--> statement-breakpoint
CREATE TABLE "map"."presence" (
	"player_id" text PRIMARY KEY NOT NULL,
	"last_seen" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "map"."villages" (
	"player_id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"levels" integer DEFAULT 0 NOT NULL
);
