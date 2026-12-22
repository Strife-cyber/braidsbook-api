CREATE TABLE "hairdresser_favorites" (
	"user_id" uuid NOT NULL,
	"hairdresser_id" uuid NOT NULL,
	CONSTRAINT "hairdresser_favorites_pkey" PRIMARY KEY("user_id","hairdresser_id")
);
--> statement-breakpoint
ALTER TABLE "hairdresser_favorites" ADD CONSTRAINT "hairdresser_favorites_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hairdresser_favorites" ADD CONSTRAINT "hairdresser_favorites_hairdresser_id_hairdressers_user_id_fk" FOREIGN KEY ("hairdresser_id") REFERENCES "public"."hairdressers"("user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
COMMENT ON TABLE public.hairdresser_favorites IS 'The client user_id saved the hairdresser hairdresser_id as a favorite.';
