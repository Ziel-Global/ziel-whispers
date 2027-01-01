-- ============================================================================
-- Baseline Schema (Idempotent Pre-Migration Foundation)
-- ============================================================================
-- Creates the original 17 core tables and helper function that pre-dated the
-- first tracked migration (20260410065254) so a fresh empty database can run
-- the full migration chain from scratch without manual table setup (QA #23).
--
-- SAFETY FOR EXISTING DATABASES (DEV / PROD):
-- Every statement uses IF NOT EXISTS or guards against existing objects, so
-- running this migration on an existing database is a safe no-op.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- 1. Core identity directory
CREATE TABLE IF NOT EXISTS public.users (
  id uuid PRIMARY KEY,
  email text NOT NULL UNIQUE,
  full_name text NOT NULL,
  role text NOT NULL DEFAULT 'employee',
  department text NOT NULL DEFAULT 'General',
  designation text NOT NULL DEFAULT 'Member',
  employment_type text NOT NULL DEFAULT 'full-time',
  join_date date NOT NULL DEFAULT CURRENT_DATE,
  must_change_password boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'active',
  avatar_url text,
  phone text,
  shift_start text NOT NULL DEFAULT '09:00',
  shift_end text NOT NULL DEFAULT '18:00',
  working_days integer DEFAULT 5,
  reminder_offset_minutes integer NOT NULL DEFAULT 30,
  remote_site_access boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Clients
CREATE TABLE IF NOT EXISTS public.clients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  industry text,
  contact_name text,
  contact_email text,
  contact_phone text,
  status text NOT NULL DEFAULT 'active',
  created_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Projects
CREATE TABLE IF NOT EXISTS public.projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  description text,
  client_id uuid REFERENCES public.clients(id) ON DELETE SET NULL,
  start_date date NOT NULL DEFAULT CURRENT_DATE,
  end_date date,
  status text NOT NULL DEFAULT 'active',
  status_note text,
  created_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 4. Project roles
CREATE TABLE IF NOT EXISTS public.project_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid REFERENCES public.projects(id) ON DELETE CASCADE,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 5. Project members
CREATE TABLE IF NOT EXISTS public.project_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid REFERENCES public.projects(id) ON DELETE CASCADE,
  user_id uuid REFERENCES public.users(id) ON DELETE CASCADE,
  project_role_id uuid REFERENCES public.project_roles(id) ON DELETE SET NULL,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  removed_at timestamptz
);

-- 6. Attendance
CREATE TABLE IF NOT EXISTS public.attendance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES public.users(id) ON DELETE CASCADE,
  date date NOT NULL DEFAULT CURRENT_DATE,
  clock_in timestamptz,
  clock_out timestamptz,
  work_mode text DEFAULT 'onsite',
  notes text,
  edited_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 7. Daily work logs
CREATE TABLE IF NOT EXISTS public.daily_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES public.users(id) ON DELETE CASCADE,
  project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  log_date date NOT NULL DEFAULT CURRENT_DATE,
  category text NOT NULL DEFAULT 'development',
  hours numeric(6,4) NOT NULL DEFAULT 0,
  description text NOT NULL DEFAULT '',
  is_late boolean NOT NULL DEFAULT false,
  is_locked boolean NOT NULL DEFAULT false,
  is_missed boolean NOT NULL DEFAULT false,
  admin_flagged boolean NOT NULL DEFAULT false,
  admin_comment text,
  submitted_at timestamptz DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 8. Missed logs
CREATE TABLE IF NOT EXISTS public.missed_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES public.users(id) ON DELETE CASCADE,
  log_date date NOT NULL,
  detected_at timestamptz NOT NULL DEFAULT now()
);

-- 9. Leave types
CREATE TABLE IF NOT EXISTS public.leave_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  days_per_year integer NOT NULL DEFAULT 12,
  is_paid boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 10. Leave balances
CREATE TABLE IF NOT EXISTS public.leave_balances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES public.users(id) ON DELETE CASCADE,
  leave_type_id uuid REFERENCES public.leave_types(id) ON DELETE CASCADE,
  year integer NOT NULL,
  total_days numeric(6,2) NOT NULL DEFAULT 0,
  used_days numeric(6,2) NOT NULL DEFAULT 0,
  UNIQUE (user_id, leave_type_id, year)
);

-- 11. Leave requests
CREATE TABLE IF NOT EXISTS public.leave_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES public.users(id) ON DELETE CASCADE,
  leave_type_id uuid REFERENCES public.leave_types(id) ON DELETE SET NULL,
  start_date date NOT NULL,
  end_date date NOT NULL,
  days_count numeric(6,2) NOT NULL DEFAULT 1,
  reason text,
  status text NOT NULL DEFAULT 'pending',
  reviewed_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  admin_comment text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 12. Remote work requests
CREATE TABLE IF NOT EXISTS public.remote_work_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  start_date date NOT NULL,
  end_date date NOT NULL,
  days_count numeric(6,2) NOT NULL DEFAULT 1,
  reason text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending',
  reviewed_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 13. Announcements
CREATE TABLE IF NOT EXISTS public.announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  body text NOT NULL,
  audience text NOT NULL DEFAULT 'all',
  priority text NOT NULL DEFAULT 'normal',
  publish_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 14. Announcement reads
CREATE TABLE IF NOT EXISTS public.announcement_reads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  announcement_id uuid REFERENCES public.announcements(id) ON DELETE CASCADE,
  user_id uuid REFERENCES public.users(id) ON DELETE CASCADE,
  read_at timestamptz NOT NULL DEFAULT now(),
  dismissed boolean NOT NULL DEFAULT false,
  UNIQUE (announcement_id, user_id)
);

-- 15. Notifications
CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES public.users(id) ON DELETE CASCADE,
  type text NOT NULL,
  channel text NOT NULL DEFAULT 'in_app',
  status text NOT NULL DEFAULT 'pending',
  metadata jsonb,
  retry_count integer NOT NULL DEFAULT 0,
  triggered_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz
);

-- 16. Audit logs
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  action text NOT NULL,
  target_entity text,
  target_id uuid,
  metadata jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 17. System settings (initially single-tenant PK on key; converted to (tenant_id, key) in 20271109030000)
CREATE TABLE IF NOT EXISTS public.system_settings (
  key text PRIMARY KEY,
  value text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES public.users(id) ON DELETE SET NULL
);

-- Enable RLS on core tables (matches initial schema state before 20260410065629)
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.missed_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leave_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leave_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.remote_work_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcement_reads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Baseline helper functions expected by early migrations (20260410065629, 20260417045218)
-- Guarded with to_regprocedure so existing databases keep their newer definitions untouched.
DO $$
BEGIN
  IF to_regprocedure('public.get_my_role()') IS NULL THEN
    EXECUTE $fn$
      CREATE FUNCTION public.get_my_role()
      RETURNS text
      LANGUAGE sql
      STABLE
      SECURITY DEFINER
      SET search_path = public
      AS $body$
        SELECT role FROM public.users WHERE id = auth.uid();
      $body$;
    $fn$;
  END IF;

  IF to_regprocedure('public.handle_new_user()') IS NULL THEN
    EXECUTE $fn$
      CREATE FUNCTION public.handle_new_user()
      RETURNS trigger
      LANGUAGE plpgsql
      SECURITY DEFINER
      SET search_path = public
      AS $body$
      BEGIN
        INSERT INTO public.users (id, email, full_name, role, status, designation, department, employment_type, join_date)
        VALUES (
          NEW.id,
          NEW.email,
          COALESCE(NEW.raw_user_meta_data->>'full_name', 'User'),
          COALESCE(NEW.raw_user_meta_data->>'role', 'employee'),
          'active',
          COALESCE(NEW.raw_user_meta_data->>'designation', 'Member'),
          COALESCE(NEW.raw_user_meta_data->>'department', 'General'),
          COALESCE(NEW.raw_user_meta_data->>'employment_type', 'full-time'),
          COALESCE((NEW.raw_user_meta_data->>'join_date')::date, CURRENT_DATE)
        )
        ON CONFLICT (id) DO NOTHING;
        RETURN NEW;
      EXCEPTION WHEN OTHERS THEN
        RAISE LOG 'handle_new_user baseline error for user %: %', NEW.id, SQLERRM;
        RETURN NEW;
      END;
      $body$;
    $fn$;
  END IF;
END $$;
