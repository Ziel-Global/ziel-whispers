import { isArabicActive, toArabicDigits } from "@/lib/formatters";

const EXACT_TITLE_MAP: Record<string, string> = {
  "New Leave Request": "طلب إجازة جديد",
  "Leave Request Approved": "تمت الموافقة على طلب الإجازة",
  "Leave Request Rejected": "تم رفض طلب الإجازة",
  "Leave Balance Exhausted": "نفاد رصيد الإجازات",
  "New Remote Work Request": "طلب عمل عن بُعد جديد",
  "Remote Work Request Updated": "تم تحديث طلب العمل عن بُعد",
  "Remote Work Request Approved": "تمت الموافقة على طلب العمل عن بُعد",
  "Remote Work Request Rejected": "تم رفض طلب العمل عن بُعد",
  "New Project Update": "تحديث جديد للمشروع",
  "Task Assigned": "تم تعيين مهمة",
  "Task Created": "تم إنشاء مهمة",
  "Task Updated": "تم تحديث مهمة",
  "Task Deleted": "تم حذف مهمة",
  "Task Completed": "اكتملت المهمة",
  "Task Returned": "تمت إعادة المهمة",
  "Blocker Reported": "تم الإبلاغ عن عائق",
  "Blocker Resolved": "تم حل العائق",
  "Action Item Created": "تم إنشاء بند عمل",
  "Action Item Completed": "اكتمل بند العمل",
  "Daily Work Log Reminder": "تذكير بالسجل اليومي",
  "Missed daily log reminder": "تذكير بسجل يومي مفقود",
  "Late Arrival Waived": "تم الإعفاء من التأخير",
  "Late Arrival Waiver Removed": "تم إلغاء الإعفاء من التأخير",
  "Leave Day Restored": "تم استرداد يوم الإجازة",
  "Leave Day Deducted": "تم خصم يوم إجازة",
  "Late Arrival Deduction": "خصم بسبب التأخير",
  "Late Arrival Leave Deduction": "خصم إجازة بسبب التأخير",
  "Uncovered Late Deduction": "خصم تأخير غير مغطى",
  "Automation Notification": "إشعار أتمتة",
};

const TYPE_TITLE_FALLBACK_AR: Record<string, string> = {
  leave_request: "طلب إجازة جديد",
  "leave.approved": "تمت الموافقة على طلب الإجازة",
  "leave.rejected": "تم رفض طلب الإجازة",
  "leave.balance_exhausted": "نفاد رصيد الإجازات",
  remote_work_request: "طلب عمل عن بُعد جديد",
  "remote_work.approved": "تمت الموافقة على طلب العمل عن بُعد",
  "remote_work.rejected": "تم رفض طلب العمل عن بُعد",
  project_update: "تحديث جديد للمشروع",
  task_assigned: "تم تعيين مهمة",
  task_created: "تم إنشاء مهمة",
  task_created_bulk: "تم إنشاء مهام",
  task_edited: "تم تحديث مهمة",
  task_deleted: "تم حذف مهمة",
  task_completed: "اكتملت المهمة",
  task_returned: "تمت إعادة المهمة",
  blocker_created: "تم الإبلاغ عن عائق",
  blocker_resolved: "تم حل العائق",
  action_item_created: "تم إنشاء بند عمل",
  action_item_completed: "اكتمل بند العمل",
  action_item_linked: "تم ربط بند عمل",
  action_item_auto_completed: "اكتمل بند العمل تلقائياً",
  "late.waived": "تم الإعفاء من التأخير",
  "late.unwaived": "تم إلغاء الإعفاء من التأخير",
  "late_deduction.restored": "تم استرداد يوم الإجازة",
  "late_deduction.deducted": "تم خصم يوم إجازة",
  "late_deduction.uncovered": "خصم تأخير غير مغطى",
};

const SEVERITY_MAP_AR: Record<string, string> = {
  CRITICAL: "حرج",
  HIGH: "عالي",
  MEDIUM: "متوسط",
  LOW: "منخفض",
  INFO: "معلومات",
  WARNING: "تحذير",
};

function translateActor(actor: string): string {
  const trimmed = actor.trim();
  if (trimmed === "A user") return "مستخدم";
  if (trimmed === "A team member") return "أحد أعضاء الفريق";
  if (trimmed === "HR/Admin") return "الموارد البشرية/الإدارة";
  return trimmed;
}

/**
 * Translates stored English notification titles into Arabic when Arabic mode is active.
 */
export function translateNotificationTitle(
  rawTitle: string | null | undefined,
  type?: string,
  lang?: string
): string {
  const title = (rawTitle || "").trim();
  if (!isArabicActive(lang)) {
    return title || type || "";
  }

  if (title && EXACT_TITLE_MAP[title]) {
    return EXACT_TITLE_MAP[title];
  }

  // [CRITICAL] Alert title
  const sevMatch = title.match(/^\[(CRITICAL|HIGH|MEDIUM|LOW|INFO|WARNING)\]\s+(.+)$/i);
  if (sevMatch) {
    const sevAr = SEVERITY_MAP_AR[sevMatch[1].toUpperCase()] || sevMatch[1];
    return `[${sevAr}] ${toArabicDigits(sevMatch[2], "ar")}`;
  }

  // Case-insensitive exact match fallback
  const lower = title.toLowerCase();
  for (const [en, ar] of Object.entries(EXACT_TITLE_MAP)) {
    if (en.toLowerCase() === lower) return ar;
  }

  if (!title && type && TYPE_TITLE_FALLBACK_AR[type]) {
    return TYPE_TITLE_FALLBACK_AR[type];
  }

  return toArabicDigits(title || (type && TYPE_TITLE_FALLBACK_AR[type]) || type || "", "ar");
}

/**
 * Translates stored English notification messages into Arabic when Arabic mode is active.
 */
export function translateNotificationMessage(
  rawMessage: string | null | undefined,
  lang?: string
): string {
  const msg = (rawMessage || "").trim();
  if (!msg || !isArabicActive(lang)) return msg;

  let m: RegExpMatchArray | null;

  // 1. Leave request submitted
  m = msg.match(/^(.+?)\s+submitted a leave request from\s+(\S+)\s+to\s+(\S+)\.?$/i);
  if (m) {
    return `قدّم ${translateActor(m[1])} طلب إجازة من ${toArabicDigits(m[2], "ar")} إلى ${toArabicDigits(m[3], "ar")}`;
  }

  // 2. Remote work request submitted
  m = msg.match(/^(.+?)\s+submitted a remote work request from\s+(\S+)\s+to\s+(\S+)\.?$/i);
  if (m) {
    return `قدّم ${translateActor(m[1])} طلب عمل عن بُعد من ${toArabicDigits(m[2], "ar")} إلى ${toArabicDigits(m[3], "ar")}`;
  }

  // 3. Remote work request approved/rejected (to employee)
  m = msg.match(/^Your remote work request was (approved|rejected)\.?$/i);
  if (m) {
    return m[1].toLowerCase() === "approved"
      ? "تمت الموافقة على طلب العمل عن بُعد الخاص بك"
      : "تم رفض طلب العمل عن بُعد الخاص بك";
  }

  // 4. Remote work request approved/rejected (to admins)
  m = msg.match(/^(.+?)\s+(approved|rejected)\s+a remote work request\.?$/i);
  if (m) {
    return m[2].toLowerCase() === "approved"
      ? `وافق ${translateActor(m[1])} على طلب عمل عن بُعد`
      : `رفض ${translateActor(m[1])} طلب عمل عن بُعد`;
  }

  // 5. Leave request approved/rejected (stored message form)
  m = msg.match(/^Your\s+(.+?)\s+request(?:\s+\((\d+(?:\.\d+)?)\s+days?\))?\s+was\s+(approved|rejected)\.?$/i);
  if (m) {
    const daysPart = m[2] ? ` (${toArabicDigits(m[2], "ar")} ${Number(m[2]) === 1 ? "يوم" : "أيام"})` : "";
    const outcome = m[3].toLowerCase() === "approved" ? "الموافقة على" : "رفض";
    const typeLabel = m[1].toLowerCase() === "leave" ? "الإجازة" : m[1];
    return `تم ${outcome} طلب ${typeLabel} الخاص بك${daysPart}`;
  }

  // 6. Project update posted
  m = msg.match(/^(.+?)\s+posted a project update\.?$/i);
  if (m) {
    return `نشر ${translateActor(m[1])} تحديثاً جديداً للمشروع`;
  }

  // 7. Task assigned
  m = msg.match(/^You have been assigned to task "(.+?)" in project "(.+?)"\.?$/i);
  if (m) {
    return `تم تعيينك للمهمة "${m[1]}" في المشروع "${m[2]}"`;
  }

  // 8. Task created in project
  m = msg.match(/^(.+?)\s+created task "(.+?)" in project "(.+?)"\.?$/i);
  if (m) {
    return `أنشأ ${translateActor(m[1])} المهمة "${m[2]}" في المشروع "${m[3]}"`;
  }

  // 9. Task updated in project
  m = msg.match(/^(.+?)\s+updated task "(.+?)" in project "(.+?)"\.?$/i);
  if (m) {
    return `حدّث ${translateActor(m[1])} المهمة "${m[2]}" في المشروع "${m[3]}"`;
  }

  // 10. Task deleted in project
  m = msg.match(/^(.+?)\s+deleted task "(.+?)" in project "(.+?)"\.?$/i);
  if (m) {
    return `حذف ${translateActor(m[1])} المهمة "${m[2]}" في المشروع "${m[3]}"`;
  }

  // 11. Task completed
  m = msg.match(/^(.+?)\s+completed task "(.+?)"\.?$/i);
  if (m) {
    return `أكمل ${translateActor(m[1])} المهمة "${m[2]}"`;
  }

  // 12. Task returned from completed (with or without project)
  m = msg.match(/^(.+?)\s+moved task "(.+?)" back from completed in project "(.+?)"\.?$/i);
  if (m) {
    return `أعاد ${translateActor(m[1])} المهمة "${m[2]}" من حالة مكتمل في المشروع "${m[3]}"`;
  }
  m = msg.match(/^(.+?)\s+moved task "(.+?)" back from completed\.?$/i);
  if (m) {
    return `أعاد ${translateActor(m[1])} المهمة "${m[2]}" من حالة مكتمل`;
  }

  // 13. Blocker reported
  m = msg.match(/^(.+?)\s+reported a blocker on task "(.+?)":\s*"(.+)"$/i);
  if (m) {
    return `أبلغ ${translateActor(m[1])} عن عائق في المهمة "${m[2]}": "${m[3]}"`;
  }

  // 14. Blocker resolved (with or without task)
  m = msg.match(/^(.+?)\s+resolved blocker "(.+?)" on task "(.+?)"\.?$/i);
  if (m) {
    return `حلّ ${translateActor(m[1])} العائق "${m[2]}" في المهمة "${m[3]}"`;
  }
  m = msg.match(/^(.+?)\s+resolved blocker "(.+?)"\.?$/i);
  if (m) {
    return `حلّ ${translateActor(m[1])} العائق "${m[2]}"`;
  }

  // 15. Action item created / completed
  m = msg.match(/^(.+?)\s+created action item "(.+?)"\.?$/i);
  if (m) {
    return `أنشأ ${translateActor(m[1])} بند العمل "${m[2]}"`;
  }
  m = msg.match(/^(.+?)\s+completed action item "(.+?)"\.?$/i);
  if (m) {
    return `أكمل ${translateActor(m[1])} بند العمل "${m[2]}"`;
  }

  // 16. Daily work log reminders
  m = msg.match(/^Hi (.+?), your team lead noticed your work log for yesterday \((.+?)\) is missing\. Please submit your daily log\.?$/i);
  if (m) {
    return `مرحباً ${m[1]}، لاحظ قائد فريقك أن سجل عملك ليوم أمس (${toArabicDigits(m[2], "ar")}) مفقود. يرجى إرسال سجلك اليومي.`;
  }
  m = msg.match(/^Hi (.+?), your daily work log for yesterday \((.+?)\) is pending\. Please log your hours to keep sprint velocity accurate\.?$/i);
  if (m) {
    return `مرحباً ${m[1]}، سجل عملك اليومي ليوم أمس (${toArabicDigits(m[2], "ar")}) لا يزال معلقاً. يرجى تسجيل ساعاتك للحفاظ على دقة سرعة السبرنت.`;
  }
  m = msg.match(/^Please submit your daily log for (.+?)\.?$/i);
  if (m) {
    return `يرجى إرسال سجلك اليومي لتاريخ ${toArabicDigits(m[1], "ar")}.`;
  }

  // Fallback: at least convert any digits to Eastern Arabic numerals
  return toArabicDigits(msg, "ar");
}
