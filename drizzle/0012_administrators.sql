CREATE TYPE "public"."admin_level" AS ENUM('admin', 'super_admin');--> statement-breakpoint
CREATE TABLE "administrators" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"level" "admin_level" NOT NULL,
	"granted_by" uuid,
	"granted_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "role_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "administrators" ADD CONSTRAINT "administrators_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "administrators" ADD CONSTRAINT "administrators_granted_by_users_id_fk" FOREIGN KEY ("granted_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Administrators were a role. They become a grant on top of an account, which then has no app role.
INSERT INTO administrators (user_id, level, granted_at)
  SELECT u.id, r.name::admin_level, u.created_at FROM users u JOIN roles r ON r.id = u.role_id
  WHERE r.name IN ('admin', 'super_admin');--> statement-breakpoint
UPDATE users SET role_id = NULL WHERE id IN (SELECT user_id FROM administrators);--> statement-breakpoint
DELETE FROM roles WHERE name IN ('admin', 'super_admin');--> statement-breakpoint
COMMENT ON TABLE public.administrators IS 'The user user_id may administer the platform at level, as granted by granted_by at granted_at.';--> statement-breakpoint
COMMENT ON COLUMN public.administrators.granted_by IS 'empty for the first one, an imported one, or when that account is gone';--> statement-breakpoint
COMMENT ON TABLE public.users IS 'The user identified by id has the app role role_id if any, signs in with email (verified or not) and password_hash, is active, suspended (until suspended_until) or blocked, and registered at created_at. Who blocked whom and why goes to the audit log in module 13.';--> statement-breakpoint
COMMENT ON COLUMN public.users.role_id IS 'at most one app role; empty for a staff account, which only administers';--> statement-breakpoint
COMMENT ON COLUMN public.roles.name IS 'client, hairdresser, salon_owner';
