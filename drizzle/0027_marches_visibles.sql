CREATE TABLE "territory"."marches" (
	"expedition_id" text PRIMARY KEY NOT NULL,
	"player_id" text NOT NULL,
	"player_name" text NOT NULL,
	"path" jsonb NOT NULL,
	"step_ms" integer NOT NULL,
	"started_at" bigint NOT NULL,
	"index" integer DEFAULT -1 NOT NULL,
	"status" text NOT NULL,
	"units" integer NOT NULL,
	"returns_at" bigint,
	"raid" boolean DEFAULT false NOT NULL,
	"settle" boolean DEFAULT false NOT NULL
);
