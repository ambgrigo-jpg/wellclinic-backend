-- ============================================================
-- WellClinic - схема базы данных для self-hosted PostgreSQL
-- Адаптировано из Supabase: убраны RLS, auth.uid(),
-- gen_random_uuid заменён на pgcrypto
-- ============================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;

-- ----- ENUMS -----
DO $$ BEGIN
  CREATE TYPE app_role AS ENUM ('admin', 'moderator', 'user');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ----- USERS (заменяет auth.users) -----
CREATE TABLE IF NOT EXISTS users (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email         CITEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  display_name  TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_login_at TIMESTAMPTZ
);

-- ----- USER ROLES -----
CREATE TABLE IF NOT EXISTS user_roles (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role       app_role NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(user_id, role)
);

-- ----- PROFILES -----
CREATE TABLE IF NOT EXISTS profiles (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  display_name TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----- APPOINTMENTS -----
CREATE TABLE IF NOT EXISTS appointments (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name              TEXT NOT NULL,
  phone             TEXT NOT NULL,
  service           TEXT,
  doctor            TEXT,
  appointment_date  DATE NOT NULL,
  appointment_time  TEXT NOT NULL,
  status            TEXT NOT NULL DEFAULT 'pending',
  reminder_sent     BOOLEAN DEFAULT false,
  push_endpoint     TEXT,
  push_p256dh       TEXT,
  push_auth         TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_appointments_date ON appointments(appointment_date DESC);
CREATE INDEX IF NOT EXISTS idx_appointments_status ON appointments(status);
CREATE INDEX IF NOT EXISTS idx_appointments_created ON appointments(created_at DESC);

-- ----- PUSH SUBSCRIPTIONS -----
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint   TEXT NOT NULL UNIQUE,
  p256dh     TEXT NOT NULL,
  auth       TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----- VISITORS -----
CREATE TABLE IF NOT EXISTS visitors (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  visitor_hash  TEXT NOT NULL UNIQUE,
  visit_count   INTEGER NOT NULL DEFAULT 1,
  first_visit   TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_visit    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_visitors_hash ON visitors(visitor_hash);

-- ----- SITE STATS -----
CREATE TABLE IF NOT EXISTS site_stats (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stat_key   TEXT NOT NULL UNIQUE,
  stat_value BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO site_stats (stat_key, stat_value) VALUES
  ('total_visits', 0),
  ('unique_visitors', 0)
ON CONFLICT (stat_key) DO NOTHING;

-- ----- FUNCTIONS -----
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS appointments_updated_at ON appointments;
CREATE TRIGGER appointments_updated_at BEFORE UPDATE ON appointments
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS profiles_updated_at ON profiles;
CREATE TRIGGER profiles_updated_at BEFORE UPDATE ON profiles
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS users_updated_at ON users;
CREATE TRIGGER users_updated_at BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- Validate appointment data on insert/update
CREATE OR REPLACE FUNCTION validate_appointment_data()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.name IS NULL OR length(trim(NEW.name)) < 1 OR length(NEW.name) > 100 THEN
    RAISE EXCEPTION 'Invalid name: must be 1-100 characters';
  END IF;
  IF NEW.name ~* '<script|javascript:|on\w+=' THEN
    RAISE EXCEPTION 'Invalid name: contains prohibited content';
  END IF;
  IF NEW.phone IS NULL OR length(regexp_replace(NEW.phone, '[^0-9]', '', 'g')) < 10
     OR length(regexp_replace(NEW.phone, '[^0-9]', '', 'g')) > 15 THEN
    RAISE EXCEPTION 'Invalid phone';
  END IF;
  IF NEW.appointment_time !~ '^\d{1,2}:\d{2}$' THEN
    RAISE EXCEPTION 'Invalid time format';
  END IF;
  IF TG_OP = 'INSERT' AND NEW.appointment_date < CURRENT_DATE THEN
    RAISE EXCEPTION 'Appointment date cannot be in the past';
  END IF;
  NEW.name := trim(NEW.name);
  NEW.phone := trim(NEW.phone);
  NEW.service := NULLIF(trim(COALESCE(NEW.service, '')), '');
  NEW.doctor := NULLIF(trim(COALESCE(NEW.doctor, '')), '');
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS appointments_validate ON appointments;
CREATE TRIGGER appointments_validate BEFORE INSERT OR UPDATE ON appointments
  FOR EACH ROW EXECUTE FUNCTION validate_appointment_data();

-- Visit counter
CREATE OR REPLACE FUNCTION increment_visit(p_visitor_hash TEXT)
RETURNS TABLE(total_visits BIGINT, unique_visitors BIGINT) AS $$
DECLARE
  v_is_new BOOLEAN := false;
  v_last TIMESTAMPTZ;
BEGIN
  IF p_visitor_hash IS NULL OR length(p_visitor_hash) < 1 OR length(p_visitor_hash) > 20 THEN
    RAISE EXCEPTION 'Invalid visitor hash';
  END IF;
  IF p_visitor_hash !~ '^[a-zA-Z0-9]+$' THEN
    RAISE EXCEPTION 'Invalid visitor hash: alphanumeric only';
  END IF;

  SELECT v.last_visit INTO v_last FROM visitors v WHERE v.visitor_hash = p_visitor_hash;
  IF v_last IS NOT NULL AND (now() - v_last) < interval '5 seconds' THEN
    RETURN QUERY
      SELECT (SELECT stat_value FROM site_stats WHERE stat_key='total_visits'),
             (SELECT stat_value FROM site_stats WHERE stat_key='unique_visitors');
    RETURN;
  END IF;

  INSERT INTO visitors (visitor_hash, visit_count) VALUES (p_visitor_hash, 1)
  ON CONFLICT (visitor_hash) DO UPDATE
    SET last_visit = now(), visit_count = visitors.visit_count + 1;

  SELECT (v.visit_count = 1) INTO v_is_new FROM visitors v WHERE v.visitor_hash = p_visitor_hash;

  UPDATE site_stats SET stat_value = stat_value + 1, updated_at = now() WHERE stat_key='total_visits';
  IF v_is_new THEN
    UPDATE site_stats SET stat_value = stat_value + 1, updated_at = now() WHERE stat_key='unique_visitors';
  END IF;

  RETURN QUERY
    SELECT (SELECT stat_value FROM site_stats WHERE stat_key='total_visits'),
           (SELECT stat_value FROM site_stats WHERE stat_key='unique_visitors');
END;
$$ LANGUAGE plpgsql;
