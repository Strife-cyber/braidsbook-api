CREATE TABLE "articles" (
	"id" uuid PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"language" "language" NOT NULL,
	"title" text NOT NULL,
	"summary" text NOT NULL,
	"body" text NOT NULL,
	"cover_file_id" uuid,
	"author_id" uuid NOT NULL,
	"published_at" timestamp with time zone,
	CONSTRAINT "articles_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "cities" (
	"id" uuid PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"region" text DEFAULT '' NOT NULL,
	"country_code" char(2) NOT NULL,
	"location" geography(Point,4326) NOT NULL,
	"radius_km" smallint NOT NULL,
	"hero_file_id" uuid,
	"published" boolean DEFAULT false NOT NULL,
	CONSTRAINT "cities_slug_unique" UNIQUE("slug"),
	CONSTRAINT "cities_radius" CHECK (radius_km > 0)
);
--> statement-breakpoint
CREATE TABLE "city_intros" (
	"city_id" uuid NOT NULL,
	"language" "language" NOT NULL,
	"body" text NOT NULL,
	CONSTRAINT "city_intros_pkey" PRIMARY KEY("city_id","language")
);
--> statement-breakpoint
ALTER TABLE "articles" ADD CONSTRAINT "articles_cover_file_id_files_id_fk" FOREIGN KEY ("cover_file_id") REFERENCES "public"."files"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "articles" ADD CONSTRAINT "articles_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cities" ADD CONSTRAINT "cities_country_code_countries_code_fk" FOREIGN KEY ("country_code") REFERENCES "public"."countries"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cities" ADD CONSTRAINT "cities_hero_file_id_files_id_fk" FOREIGN KEY ("hero_file_id") REFERENCES "public"."files"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "city_intros" ADD CONSTRAINT "city_intros_city_id_cities_id_fk" FOREIGN KEY ("city_id") REFERENCES "public"."cities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "articles_language_published_at_idx" ON "articles" USING btree ("language","published_at" DESC NULLS FIRST);--> statement-breakpoint
COMMENT ON TABLE public.articles IS 'The article slug, in language, is called title, is summed up by summary, says body, was written by author_id and is public since published_at.';--> statement-breakpoint
COMMENT ON COLUMN public.articles.published_at IS 'empty means a draft';--> statement-breakpoint
COMMENT ON COLUMN public.articles.cover_file_id IS 'empty means no picture';--> statement-breakpoint
COMMENT ON TABLE public.cities IS 'The page of the city slug, called name, in region of country_code, shows the hairdressers within radius_km of location, and is published or not.';--> statement-breakpoint
COMMENT ON COLUMN public.cities.slug IS 'its name in the address of the page';--> statement-breakpoint
COMMENT ON COLUMN public.cities.region IS 'province or state, such as QC; empty where it is not used';--> statement-breakpoint
COMMENT ON COLUMN public.cities.hero_file_id IS 'empty means no picture';--> statement-breakpoint
COMMENT ON TABLE public.city_intros IS 'The page of the city city_id is introduced in language by body.';
