CREATE TABLE "service_proposals" (
	"id" uuid PRIMARY KEY NOT NULL,
	"hairdresser_id" uuid NOT NULL,
	"hairstyle_id" uuid NOT NULL,
	"price" bigint NOT NULL,
	"duration_minutes" smallint NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "service_proposals_hairdresser_id_hairstyle_id_key" UNIQUE("hairdresser_id","hairstyle_id"),
	CONSTRAINT "service_proposals_values" CHECK ((price >= 0) AND (duration_minutes > 0))
);
--> statement-breakpoint
ALTER TABLE "service_proposals" ADD CONSTRAINT "service_proposals_hairdresser_id_salon_members_hairdresser_id_fk" FOREIGN KEY ("hairdresser_id") REFERENCES "public"."salon_members"("hairdresser_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_proposals" ADD CONSTRAINT "service_proposals_hairstyle_id_hairstyles_id_fk" FOREIGN KEY ("hairstyle_id") REFERENCES "public"."hairstyles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
COMMENT ON TABLE public.service_proposals IS 'The salon member hairdresser_id asks to do the hairstyle hairstyle_id at their salon for price, taking duration_minutes, with a note for the owner. The row is deleted when the owner answers.';
