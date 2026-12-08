CREATE TABLE "journeys" (
	"id" serial PRIMARY KEY NOT NULL,
	"trip_id" integer NOT NULL,
	"name" text NOT NULL,
	"order" integer DEFAULT 0 NOT NULL,
	"departure_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "stops" ADD COLUMN "journey_id" integer;--> statement-breakpoint
-- Existing trips: put everything into a single journey; the crew can split it in Trip Setup.
INSERT INTO "journeys" ("trip_id", "name", "order", "departure_at") SELECT "id", 'Going', 0, "departure_at" FROM "trips";--> statement-breakpoint
UPDATE "stops" SET "journey_id" = j."id" FROM "journeys" j WHERE j."trip_id" = "stops"."trip_id";--> statement-breakpoint
ALTER TABLE "stops" ALTER COLUMN "journey_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "journeys" ADD CONSTRAINT "journeys_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "journeys_trip_idx" ON "journeys" USING btree ("trip_id");--> statement-breakpoint
ALTER TABLE "stops" ADD CONSTRAINT "stops_journey_id_journeys_id_fk" FOREIGN KEY ("journey_id") REFERENCES "public"."journeys"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "stops_journey_idx" ON "stops" USING btree ("journey_id");