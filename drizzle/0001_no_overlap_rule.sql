-- A hairdresser cannot have two live bookings that overlap in time. Drizzle cannot express an
-- exclusion constraint, so it lives here. The range function is IMMUTABLE (minutes only), so it
-- can be used in the index.
CREATE FUNCTION booking_range(starts_at timestamptz, duration_minutes smallint) RETURNS tstzrange
  LANGUAGE sql IMMUTABLE PARALLEL SAFE
  AS $$ SELECT tstzrange(starts_at, starts_at + duration_minutes * interval '1 minute') $$;--> statement-breakpoint
ALTER TABLE reservations ADD CONSTRAINT reservations_no_overlap
  EXCLUDE USING gist (hairdresser_id WITH =, booking_range(starts_at, duration_minutes) WITH &&)
  WHERE (status IN ('pending', 'accepted', 'rescheduling'));
