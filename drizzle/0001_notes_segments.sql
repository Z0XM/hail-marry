CREATE TYPE "public"."note_target" AS ENUM('stop', 'place', 'point', 'day', 'trip');--> statement-breakpoint
CREATE TYPE "public"."visibility" AS ENUM('private', 'crew', 'public');--> statement-breakpoint
CREATE TABLE "user_notes" (
	"id" serial PRIMARY KEY NOT NULL,
	"trip_id" integer NOT NULL,
	"author_id" integer NOT NULL,
	"target" "note_target" NOT NULL,
	"stop_id" integer,
	"place_id" text,
	"place_name" text,
	"lat" double precision,
	"lng" double precision,
	"day" integer,
	"body" text NOT NULL,
	"visibility" "visibility" DEFAULT 'crew' NOT NULL,
	"pinned" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "stops" ADD COLUMN "segment" integer;--> statement-breakpoint
ALTER TABLE "user_notes" ADD CONSTRAINT "user_notes_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_notes" ADD CONSTRAINT "user_notes_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_notes" ADD CONSTRAINT "user_notes_stop_id_stops_id_fk" FOREIGN KEY ("stop_id") REFERENCES "public"."stops"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "user_notes_trip_idx" ON "user_notes" USING btree ("trip_id");