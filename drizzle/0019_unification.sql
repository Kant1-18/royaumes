ALTER TABLE "map"."colonies" ADD COLUMN "borough" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "map"."villages" ADD COLUMN "rank" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "territory"."tiles" ADD COLUMN "unified" boolean DEFAULT false NOT NULL;