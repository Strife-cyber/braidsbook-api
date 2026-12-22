CREATE UNIQUE INDEX "calls_one_open_per_conversation" ON "calls" USING btree ("conversation_id") WHERE ended_at IS NULL;--> statement-breakpoint
COMMENT ON COLUMN public.calls.answered_at IS 'empty while it rings; still empty once ended_at is set: a missed call';--> statement-breakpoint
COMMENT ON COLUMN public.calls.ended_at IS 'empty while the call rings or is going on; set when it stops, whatever the reason';
