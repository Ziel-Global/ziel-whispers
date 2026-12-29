-- ============================================================================
-- Double-Lock PostgREST Guard (Preparation Migration — Phase 0)
-- ============================================================================
-- Purpose:
--   Blocks direct browser / external requests to Supabase PostgREST (/rest/v1/*)
--   while allowing authenticated Supabase Edge Functions that present the
--   matching `x-internal-api-secret` header — keeping ALL 211 PostgreSQL RLS
--   policies and AS RESTRICTIVE tenant isolation active as a second lock.
--
-- Zero Hardcoded Secrets:
--   Both the secret value and the activation flag are read dynamically from
--   Supabase Vault (`vault.decrypted_secrets`). Nothing is hardcoded in SQL,
--   source code, or .env files.
--
-- Activation (performed ONLY in Phase 6 after all frontend queries are migrated):
--   1. Generate a 32-byte random hex secret and store it in BOTH:
--        a) Supabase Edge Function Secrets:
--             supabase secrets set INTERNAL_API_SECRET="<generated-secret>"
--        b) Supabase Vault (via Dashboard Vault UI or SQL Editor):
--             SELECT vault.create_secret('<generated-secret>', 'internal_api_secret');
--             SELECT vault.create_secret('true', 'internal_api_secret_enabled');
--   2. Enable the PostgREST pre-request hook:
--        ALTER ROLE authenticator SET pgrst.db_pre_request = 'public.enforce_internal_api_secret';
--        NOTIFY pgrst, 'reload config';
-- ============================================================================

CREATE OR REPLACE FUNCTION public.enforce_internal_api_secret()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, vault
AS $$
DECLARE
  v_enabled text;
  v_expected text;
  v_headers jsonb;
  v_provided text;
BEGIN
  -- Only enforce once the Phase 6 activation flag is explicitly enabled in Vault.
  SELECT decrypted_secret
    INTO v_enabled
    FROM vault.decrypted_secrets
   WHERE name = 'internal_api_secret_enabled'
   LIMIT 1;

  IF COALESCE(lower(v_enabled), 'false') <> 'true' THEN
    RETURN;
  END IF;

  SELECT decrypted_secret
    INTO v_expected
    FROM vault.decrypted_secrets
   WHERE name = 'internal_api_secret'
   LIMIT 1;

  IF v_expected IS NULL OR length(v_expected) < 16 THEN
    RAISE SQLSTATE 'PGRST'
      USING MESSAGE = '{"code":"DIRECT_DB_ACCESS_DISABLED","message":"Direct API access is disabled."}',
            DETAIL = '{"status":403,"headers":{}}';
  END IF;

  v_headers := COALESCE(NULLIF(current_setting('request.headers', true), ''), '{}')::jsonb;
  v_provided := v_headers ->> 'x-internal-api-secret';

  IF v_provided IS NULL OR v_provided <> v_expected THEN
    RAISE SQLSTATE 'PGRST'
      USING MESSAGE = '{"code":"DIRECT_DB_ACCESS_DISABLED","message":"Direct API access is disabled. Use the application REST API."}',
            DETAIL = '{"status":403,"headers":{}}';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_internal_api_secret() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.enforce_internal_api_secret() TO authenticator, anon, authenticated, service_role;
