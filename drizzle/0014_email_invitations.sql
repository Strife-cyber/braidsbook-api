CREATE TABLE "email_invitations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"salon_id" uuid NOT NULL,
	"email" "citext" NOT NULL,
	"code_hash" text NOT NULL,
	"invited_by" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "email_invitations_code_hash_unique" UNIQUE("code_hash"),
	CONSTRAINT "email_invitations_salon_id_email_key" UNIQUE("salon_id","email")
);
--> statement-breakpoint
ALTER TABLE "email_invitations" ADD CONSTRAINT "email_invitations_salon_id_salons_id_fk" FOREIGN KEY ("salon_id") REFERENCES "public"."salons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_invitations" ADD CONSTRAINT "email_invitations_invited_by_users_id_fk" FOREIGN KEY ("invited_by") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
COMMENT ON TABLE public.email_invitations IS 'The owner invited_by of the salon salon_id invited whoever reads the mail of email to join the team, until expires_at. code_hash is the keyed hash of the code in that mail. The row is deleted when the person joins or the owner withdraws it.';
