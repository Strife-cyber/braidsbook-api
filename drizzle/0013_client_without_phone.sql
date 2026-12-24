ALTER TABLE "user_profiles" ALTER COLUMN "phone" DROP NOT NULL;--> statement-breakpoint
-- An empty text meant the same until now.
UPDATE "user_profiles" SET "phone" = NULL WHERE "phone" = '';
