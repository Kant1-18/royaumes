CREATE TABLE "ranking"."holdings" (
	"player_id" text NOT NULL,
	"tile_id" text NOT NULL,
	CONSTRAINT "holdings_player_id_tile_id_pk" PRIMARY KEY("player_id","tile_id")
);
--> statement-breakpoint
ALTER TABLE "ranking"."players" ADD COLUMN "tiles" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "ranking"."players" ADD COLUMN "colonies" integer DEFAULT 0 NOT NULL;