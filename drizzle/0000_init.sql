CREATE TYPE "public"."fuel" AS ENUM('petrol', 'diesel', 'cng', 'ev');--> statement-breakpoint
CREATE TYPE "public"."priority" AS ENUM('primary', 'secondary');--> statement-breakpoint
CREATE TYPE "public"."role" AS ENUM('admin', 'member');--> statement-breakpoint
CREATE TYPE "public"."sharing" AS ENUM('on', 'paused', 'fuzzed');--> statement-breakpoint
CREATE TYPE "public"."stop_kind" AS ENUM('anchor', 'visit', 'hotel', 'meal', 'fuel', 'rest', 'custom');--> statement-breakpoint
CREATE TYPE "public"."stop_source" AS ENUM('manual', 'ai');--> statement-breakpoint
CREATE TYPE "public"."stop_state" AS ENUM('suggested', 'accepted');--> statement-breakpoint
CREATE TYPE "public"."trip_status" AS ENUM('planning', 'live', 'done');--> statement-breakpoint
CREATE TABLE "ai_usage" (
	"user_id" integer NOT NULL,
	"day" text NOT NULL,
	"model" text NOT NULL,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"cache_read_tokens" integer DEFAULT 0 NOT NULL,
	"cost_micro_usd" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "api_usage" (
	"day" text NOT NULL,
	"sku" text NOT NULL,
	"calls" integer DEFAULT 0 NOT NULL,
	"cache_hits" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "api_usage_day_sku_pk" PRIMARY KEY("day","sku")
);
--> statement-breakpoint
CREATE TABLE "cars" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"fuel" "fuel" DEFAULT 'petrol' NOT NULL,
	"tank_litres" double precision DEFAULT 45 NOT NULL,
	"mileage_kmpl" double precision DEFAULT 14 NOT NULL,
	"reserve_pct" integer DEFAULT 20 NOT NULL,
	"fuel_price_per_litre" double precision DEFAULT 105 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "changes" (
	"id" serial PRIMARY KEY NOT NULL,
	"trip_id" integer NOT NULL,
	"user_id" integer,
	"via_ai" boolean DEFAULT false NOT NULL,
	"action" text NOT NULL,
	"summary" text NOT NULL,
	"before" jsonb,
	"after" jsonb,
	"undone" boolean DEFAULT false NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "geo_cache" (
	"key" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "locations" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"lat" double precision NOT NULL,
	"lng" double precision NOT NULL,
	"accuracy" double precision,
	"speed" double precision,
	"heading" double precision,
	"battery" double precision,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stops" (
	"id" serial PRIMARY KEY NOT NULL,
	"trip_id" integer NOT NULL,
	"name" text NOT NULL,
	"address" text,
	"lat" double precision NOT NULL,
	"lng" double precision NOT NULL,
	"place_id" text,
	"kind" "stop_kind" DEFAULT 'visit' NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"priority" "priority" DEFAULT 'primary' NOT NULL,
	"order" integer DEFAULT 0 NOT NULL,
	"order_locked" boolean DEFAULT false NOT NULL,
	"dwell_min" integer DEFAULT 30 NOT NULL,
	"fixed_depart_at" timestamp with time zone,
	"overnight" boolean DEFAULT false NOT NULL,
	"notes" text,
	"details" jsonb,
	"source" "stop_source" DEFAULT 'manual' NOT NULL,
	"state" "stop_state" DEFAULT 'accepted' NOT NULL,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "trips" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"departure_at" timestamp with time zone,
	"car_id" integer,
	"status" "trip_status" DEFAULT 'planning' NOT NULL,
	"active" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"username" text NOT NULL,
	"name" text NOT NULL,
	"password_hash" text,
	"role" "role" DEFAULT 'member' NOT NULL,
	"color" text DEFAULT '#FF6A00' NOT NULL,
	"sharing" "sharing" DEFAULT 'on' NOT NULL,
	"session_version" integer DEFAULT 1 NOT NULL,
	"disabled" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone,
	CONSTRAINT "users_username_unique" UNIQUE("username")
);
--> statement-breakpoint
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "changes" ADD CONSTRAINT "changes_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "changes" ADD CONSTRAINT "changes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "locations" ADD CONSTRAINT "locations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stops" ADD CONSTRAINT "stops_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stops" ADD CONSTRAINT "stops_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trips" ADD CONSTRAINT "trips_car_id_cars_id_fk" FOREIGN KEY ("car_id") REFERENCES "public"."cars"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ai_usage_user_day_model" ON "ai_usage" USING btree ("user_id","day","model");--> statement-breakpoint
CREATE INDEX "changes_trip_idx" ON "changes" USING btree ("trip_id","at");--> statement-breakpoint
CREATE INDEX "geo_cache_expires_idx" ON "geo_cache" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "locations_user_time_idx" ON "locations" USING btree ("user_id","recorded_at");--> statement-breakpoint
CREATE INDEX "stops_trip_idx" ON "stops" USING btree ("trip_id");