-- Lookup values the application needs to exist.
INSERT INTO roles (id, name) VALUES
  (1, 'client'), (2, 'hairdresser'), (3, 'salon_owner'), (4, 'admin'), (5, 'super_admin');--> statement-breakpoint
INSERT INTO countries (code, dial_code, currency_code) VALUES
  ('CM', '+237', 'XAF'), ('CA', '+1', 'CAD'), ('FR', '+33', 'EUR');--> statement-breakpoint
-- Roles of a hairdresser inside a salon.
INSERT INTO staff_roles (id, name) VALUES
  (1, 'apprentice'), (2, 'junior_stylist'), (3, 'stylist'), (4, 'senior_stylist');
