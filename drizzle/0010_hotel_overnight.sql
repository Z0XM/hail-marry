-- Hotels used to stay overnight whatever the switch said; now the switch decides.
-- Keep every existing hotel stop sleeping there, in the default plan and in backup plans.
UPDATE "stops" SET "overnight" = true WHERE "kind" = 'hotel';
--> statement-breakpoint
UPDATE "journey_plans" SET "settings" = jsonb_set("settings", '{stops}', (
  SELECT coalesce(jsonb_object_agg(e.k, CASE WHEN s."kind" = 'hotel' AND e.v ? 'overnight' THEN e.v || '{"overnight":true}'::jsonb ELSE e.v END), '{}'::jsonb)
  FROM jsonb_each("settings"->'stops') AS e(k, v)
  LEFT JOIN "stops" s ON s."id"::text = e.k
))
WHERE "settings" ? 'stops';
