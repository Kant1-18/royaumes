DROP TABLE "dungeon"."open_games" CASCADE;--> statement-breakpoint
DROP TABLE "ranking"."game_players" CASCADE;--> statement-breakpoint
DROP TABLE "tavern"."messages" CASCADE;--> statement-breakpoint
DROP TABLE "tavern"."presence" CASCADE;--> statement-breakpoint
ALTER TABLE "ranking"."players" ADD COLUMN "nobility" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "ranking"."players" ADD COLUMN "raids_won" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "ranking"."players" DROP COLUMN "name";--> statement-breakpoint
ALTER TABLE "ranking"."players" DROP COLUMN "games_played";--> statement-breakpoint
ALTER TABLE "ranking"."players" DROP COLUMN "games_won";--> statement-breakpoint
ALTER TABLE "ranking"."players" DROP COLUMN "gold";--> statement-breakpoint
ALTER TABLE "ranking"."players" DROP COLUMN "best_loot";--> statement-breakpoint
DROP SCHEMA "dungeon";
--> statement-breakpoint
DROP SCHEMA "tavern";
