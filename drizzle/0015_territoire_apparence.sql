CREATE SCHEMA "territory";
--> statement-breakpoint
CREATE TABLE "territory"."tiles" (
	"tile_id" text PRIMARY KEY NOT NULL,
	"owner_id" text NOT NULL,
	"owner_name" text NOT NULL,
	"garrison" integer DEFAULT 0 NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "map"."villages" ADD COLUMN "banner" text DEFAULT 'gold' NOT NULL;--> statement-breakpoint
ALTER TABLE "map"."villages" ADD COLUMN "emblem" text DEFAULT 'castle' NOT NULL;