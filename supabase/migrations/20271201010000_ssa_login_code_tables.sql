-- Super Admin login code, part 1 of 2: two private tables. Safe on its own (nothing reads them yet).
-- ssa_login_codes:       the pending code per Super Admin (only a hash is stored), written by ssa-send-code.
-- ssa_verified_sessions: login sessions that passed the code, written by ssa-verify-code.
-- RLS on with no policies + no grants: only the service role (edge functions) can touch them.

CREATE TABLE IF NOT EXISTS public.ssa_login_codes (
  user_id    uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  code_hash  text NOT NULL,
  expires_at timestamptz NOT NULL,
  attempts   int NOT NULL DEFAULT 0,
  sent_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ssa_verified_sessions (
  session_id  uuid PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  verified_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.ssa_login_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ssa_verified_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ssa_login_codes FROM anon, authenticated;
REVOKE ALL ON public.ssa_verified_sessions FROM anon, authenticated;
