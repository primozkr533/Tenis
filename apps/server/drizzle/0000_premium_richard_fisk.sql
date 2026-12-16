CREATE TABLE "match_summaries" (
	"id" serial PRIMARY KEY NOT NULL,
	"room_code" varchar(8) NOT NULL,
	"mode" varchar(16) NOT NULL,
	"court" varchar(16) NOT NULL,
	"player_mode" varchar(8) NOT NULL,
	"ai_difficulty" integer,
	"players" jsonb NOT NULL,
	"winner" integer,
	"score" jsonb NOT NULL,
	"stats" jsonb NOT NULL,
	"duration_ms" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "venues" (
	"id" serial PRIMARY KEY NOT NULL,
	"slug" varchar(64) NOT NULL,
	"name" text NOT NULL,
	"branding" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "venues_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE INDEX "match_summaries_created_idx" ON "match_summaries" USING btree ("created_at");