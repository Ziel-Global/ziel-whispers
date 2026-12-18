-- Rollback for migrations/20271209000000_late_arrival_deductions.sql
-- Removes everything that migration added. No existing function was modified by it,
-- so nothing needs restoring.
-- WARNING: deletes all late deductions, waivers and on/off history (feature data only).
-- Attendance, leave_requests, system_settings, notifications and audit_logs rows are NOT touched.

DROP TRIGGER IF EXISTS trg_late_deduction_recount ON public.attendance;
DROP TRIGGER IF EXISTS trg_zz_late_leave_guard ON public.leave_requests;

DROP FUNCTION IF EXISTS public.trg_fn_late_deduction_recount();
DROP FUNCTION IF EXISTS public.trg_fn_late_leave_guard();

DROP FUNCTION IF EXISTS public.set_late_deduction_enabled(boolean);
DROP FUNCTION IF EXISTS public.get_late_deduction_settings();
DROP FUNCTION IF EXISTS public.waive_late_attendance(uuid, text, text);
DROP FUNCTION IF EXISTS public.unwaive_late_attendance(uuid, text);
DROP FUNCTION IF EXISTS public.reverse_late_deduction(uuid, text);
DROP FUNCTION IF EXISTS public.get_leave_balance(uuid, integer);
DROP FUNCTION IF EXISTS public.get_late_deduction_summary(uuid, integer);
DROP FUNCTION IF EXISTS public.get_late_deduction_report(integer, date, date, text);

DROP FUNCTION IF EXISTS public._late_recount(uuid, uuid, integer);
DROP FUNCTION IF EXISTS public._late_assert_can_act(public.users, uuid);
DROP FUNCTION IF EXISTS public._late_caller();
DROP FUNCTION IF EXISTS public._late_notify_admins(uuid, uuid, text, text, text);
DROP FUNCTION IF EXISTS public._late_notify(uuid, uuid, text, text, text);
DROP FUNCTION IF EXISTS public._late_leave_balance(uuid, uuid, integer, uuid);
DROP FUNCTION IF EXISTS public._late_counted_minutes(uuid, uuid, integer);
DROP FUNCTION IF EXISTS public._late_leave_year_of(date);
DROP FUNCTION IF EXISTS public._late_pkt_today();

DROP TABLE IF EXISTS public.late_deductions;
DROP TABLE IF EXISTS public.late_waivers;
DROP TABLE IF EXISTS public.late_deduction_periods;
