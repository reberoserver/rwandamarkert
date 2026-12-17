-- Rwanda MarketHub: East African Retail Market-Intelligence & Paid BI Subscriptions (006)
-- Adds business intelligence subscription plans, user/organization BI subscriptions,
-- report export audit history, and performance indexes for timestamped intelligence queries.

BEGIN;

-- 1. Paid Business Intelligence Subscription Plans
CREATE TABLE IF NOT EXISTS business_intelligence_plans (
  id VARCHAR(64) PRIMARY KEY,
  slug VARCHAR(80) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  target_audience TEXT NOT NULL,
  monthly_price_rwf INTEGER NOT NULL DEFAULT 0 CHECK (monthly_price_rwf >= 0),
  monthly_price_usd NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (monthly_price_usd >= 0),
  reports_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  csv_export_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  api_export_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  max_countries INTEGER NOT NULL DEFAULT 1 CHECK (max_countries >= 1),
  history_window_days INTEGER NOT NULL DEFAULT 30 CHECK (history_window_days >= 7),
  features_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. User / Organization Business Intelligence Subscriptions
CREATE TABLE IF NOT EXISTS business_intelligence_subscriptions (
  id SERIAL PRIMARY KEY,
  external_id VARCHAR(120) UNIQUE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_id VARCHAR(64) NOT NULL REFERENCES business_intelligence_plans(id),
  organization_name VARCHAR(200) NOT NULL DEFAULT '',
  status VARCHAR(32) NOT NULL DEFAULT 'active'
    CHECK (status IN ('trialing', 'active', 'past_due', 'canceled', 'pending_payment')),
  billing_cycle VARCHAR(16) NOT NULL DEFAULT 'monthly'
    CHECK (billing_cycle IN ('monthly', 'annual')),
  payment_provider VARCHAR(80) NOT NULL DEFAULT 'MTN MoMo Rwanda',
  payment_reference VARCHAR(160),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ,
  granted_by_admin_email VARCHAR(255),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bi_subs_user_status
  ON business_intelligence_subscriptions(user_id, status, expires_at DESC);

-- 3. Timestamped Intelligence Report Export Log (for compliance, usage metering & audit)
CREATE TABLE IF NOT EXISTS intelligence_report_exports (
  id SERIAL PRIMARY KEY,
  external_id VARCHAR(120) UNIQUE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  actor_email VARCHAR(255) NOT NULL,
  report_type VARCHAR(80) NOT NULL,
  country_code VARCHAR(8) NOT NULL DEFAULT 'ALL',
  currency_code VARCHAR(8) NOT NULL DEFAULT 'RWF',
  date_from TIMESTAMPTZ,
  date_to TIMESTAMPTZ,
  row_count INTEGER NOT NULL DEFAULT 0,
  exported_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_intel_exports_time
  ON intelligence_report_exports(exported_at DESC);

-- 4. Time-window query indexes on existing timestamped market telemetry tables
CREATE INDEX IF NOT EXISTS idx_searches_country_time
  ON searches(country_code, searched_at DESC);

CREATE INDEX IF NOT EXISTS idx_price_history_recorded_at
  ON price_history(recorded_at DESC);

-- 5. Seed default Business Intelligence subscription plans
INSERT INTO business_intelligence_plans (
  id, slug, name, target_audience, monthly_price_rwf, monthly_price_usd,
  reports_enabled, csv_export_enabled, api_export_enabled,
  max_countries, history_window_days, features_json, is_active
) VALUES
  (
    'bi-free-preview',
    'bi-free-preview',
    'Market Explorer',
    'Public market overview & live price comparisons',
    0,
    0,
    FALSE,
    FALSE,
    FALSE,
    1,
    14,
    '["10-pillar market intelligence overview","14-day public trend window","Data quality & freshness badges"]'::jsonb,
    TRUE
  ),
  (
    'bi-analyst-pro',
    'bi-analyst-pro',
    'East Africa Retail Analyst',
    'For brand managers, procurement teams, and market researchers',
    85000,
    62,
    TRUE,
    TRUE,
    FALSE,
    6,
    180,
    '["All 8 executive business reports","Unlimited CSV report downloads","6 East African country comparisons","180-day historical price movement","Import arbitrage & shortage alerts"]'::jsonb,
    TRUE
  ),
  (
    'bi-enterprise-intel',
    'bi-enterprise-intel',
    'Enterprise Market Intelligence',
    'For retail chains, distributors, banks, and regional trade bodies',
    240000,
    175,
    TRUE,
    TRUE,
    TRUE,
    20,
    365,
    '["All 8 executive business reports","Unlimited CSV & structured JSON exports","Full EAC + Great Lakes historical archive","Seller pricing dispersion & rank benchmarks","Dedicated regional analyst support"]'::jsonb,
    TRUE
  )
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  target_audience = EXCLUDED.target_audience,
  monthly_price_rwf = EXCLUDED.monthly_price_rwf,
  monthly_price_usd = EXCLUDED.monthly_price_usd,
  reports_enabled = EXCLUDED.reports_enabled,
  csv_export_enabled = EXCLUDED.csv_export_enabled,
  api_export_enabled = EXCLUDED.api_export_enabled,
  max_countries = EXCLUDED.max_countries,
  history_window_days = EXCLUDED.history_window_days,
  features_json = EXCLUDED.features_json,
  is_active = TRUE,
  updated_at = NOW();

COMMIT;
