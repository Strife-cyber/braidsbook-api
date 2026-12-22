-- The United States becomes a supported country (decided 2026-12-22).
INSERT INTO countries (code, dial_code, currency_code) VALUES ('US', '+1', 'USD')
ON CONFLICT DO NOTHING;
