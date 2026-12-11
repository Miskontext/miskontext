-- Small site-wide settings the owner changes from the app, e.g. which run the
-- home page shows as its finished example.
CREATE TABLE site_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
