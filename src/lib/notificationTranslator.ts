import { getActiveLanguage, toArabicDigits } from "@/lib/formatters";

const EXACT_TITLE_MAP_AR: Record<string, string> = {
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

const EXACT_TITLE_MAP_FR: Record<string, string> = {
  "New Leave Request": "Nouvelle demande de congé",
  "Leave Request Approved": "Demande de congé approuvée",
  "Leave Request Rejected": "Demande de congé refusée",
  "Leave Balance Exhausted": "Solde de congés épuisé",
  "New Remote Work Request": "Nouvelle demande de télétravail",
  "Remote Work Request Updated": "Demande de télétravail mise à jour",
  "Remote Work Request Approved": "Demande de télétravail approuvée",
  "Remote Work Request Rejected": "Demande de télétravail refusée",
  "New Project Update": "Nouvelle mise à jour du projet",
  "Task Assigned": "Tâche assignée",
  "Task Created": "Tâche créée",
  "Task Updated": "Tâche mise à jour",
  "Task Deleted": "Tâche supprimée",
  "Task Completed": "Tâche terminée",
  "Task Returned": "Tâche renvoyée",
  "Blocker Reported": "Blocage signalé",
  "Blocker Resolved": "Blocage résolu",
  "Action Item Created": "Action créée",
  "Action Item Completed": "Action terminée",
  "Daily Work Log Reminder": "Rappel du journal de travail quotidien",
  "Missed daily log reminder": "Rappel de journal quotidien manquant",
  "Late Arrival Waived": "Retard annulé",
  "Late Arrival Waiver Removed": "Annulation de retard retirée",
  "Leave Day Restored": "Jour de congé restauré",
  "Leave Day Deducted": "Jour de congé déduit",
  "Late Arrival Deduction": "Déduction pour retard",
  "Late Arrival Leave Deduction": "Déduction de congé pour retard",
  "Uncovered Late Deduction": "Déduction pour retard non couverte",
  "Automation Notification": "Notification d'automatisation",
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

const TYPE_TITLE_FALLBACK_FR: Record<string, string> = {
  leave_request: "Nouvelle demande de congé",
  "leave.approved": "Demande de congé approuvée",
  "leave.rejected": "Demande de congé refusée",
  "leave.balance_exhausted": "Solde de congés épuisé",
  remote_work_request: "Nouvelle demande de télétravail",
  "remote_work.approved": "Demande de télétravail approuvée",
  "remote_work.rejected": "Demande de télétravail refusée",
  project_update: "Nouvelle mise à jour du projet",
  task_assigned: "Tâche assignée",
  task_created: "Tâche créée",
  task_created_bulk: "Tâches créées",
  task_edited: "Tâche mise à jour",
  task_deleted: "Tâche supprimée",
  task_completed: "Tâche terminée",
  task_returned: "Tâche renvoyée",
  blocker_created: "Blocage signalé",
  blocker_resolved: "Blocage résolu",
  action_item_created: "Action créée",
  action_item_completed: "Action terminée",
  action_item_linked: "Action liée",
  action_item_auto_completed: "Action terminée automatiquement",
  "late.waived": "Retard annulé",
  "late.unwaived": "Annulation de retard retirée",
  "late_deduction.restored": "Jour de congé restauré",
  "late_deduction.deducted": "Jour de congé déduit",
  "late_deduction.uncovered": "Déduction pour retard non couverte",
};

const SEVERITY_MAP_AR: Record<string, string> = {
  CRITICAL: "حرج",
  HIGH: "عالي",
  MEDIUM: "متوسط",
  LOW: "منخفض",
  INFO: "معلومات",
  WARNING: "تحذير",
};

const SEVERITY_MAP_FR: Record<string, string> = {
  CRITICAL: "CRITIQUE",
  HIGH: "ÉLEVÉ",
  MEDIUM: "MOYEN",
  LOW: "FAIBLE",
  INFO: "INFO",
  WARNING: "AVERTISSEMENT",
};

function translateActor(actor: string, lang: "ar" | "fr"): string {
  const trimmed = actor.trim();
  if (lang === "ar") {
    if (trimmed === "A user") return "مستخدم";
    if (trimmed === "A team member") return "أحد أعضاء الفريق";
    if (trimmed === "HR/Admin") return "الموارد البشرية/الإدارة";
    return trimmed;
  }
  if (trimmed === "A user") return "Un utilisateur";
  if (trimmed === "A team member") return "Un membre de l'équipe";
  if (trimmed === "HR/Admin") return "RH/Admin";
  return trimmed;
}

/**
 * Translates stored English notification titles into Arabic or French when active.
 */
export function translateNotificationTitle(
  rawTitle: string | null | undefined,
  type?: string,
  lang?: string
): string {
  const title = (rawTitle || "").trim();
  const active = getActiveLanguage(lang);
  if (active === "en") {
    return title || type || "";
  }

  const exactMap = active === "ar" ? EXACT_TITLE_MAP_AR : EXACT_TITLE_MAP_FR;
  const typeFallback = active === "ar" ? TYPE_TITLE_FALLBACK_AR : TYPE_TITLE_FALLBACK_FR;
  const sevMap = active === "ar" ? SEVERITY_MAP_AR : SEVERITY_MAP_FR;

  if (title && exactMap[title]) {
    return exactMap[title];
  }

  // [CRITICAL] Alert title
  const sevMatch = title.match(/^\[(CRITICAL|HIGH|MEDIUM|LOW|INFO|WARNING)\]\s+(.+)$/i);
  if (sevMatch) {
    const sevLocalized = sevMap[sevMatch[1].toUpperCase()] || sevMatch[1];
    const body = active === "ar" ? toArabicDigits(sevMatch[2], "ar") : sevMatch[2];
    return `[${sevLocalized}] ${body}`;
  }

  // Case-insensitive exact match fallback
  const lower = title.toLowerCase();
  for (const [en, localized] of Object.entries(exactMap)) {
    if (en.toLowerCase() === lower) return localized;
  }

  if (!title && type && typeFallback[type]) {
    return typeFallback[type];
  }

  const result = title || (type && typeFallback[type]) || type || "";
  return active === "ar" ? toArabicDigits(result, "ar") : result;
}

/**
 * Translates stored English notification messages into Arabic or French when active.
 */
export function translateNotificationMessage(
  rawMessage: string | null | undefined,
  lang?: string
): string {
  const msg = (rawMessage || "").trim();
  const active = getActiveLanguage(lang);
  if (!msg || active === "en") return msg;

  let m: RegExpMatchArray | null;

  // 1. Leave request submitted
  m = msg.match(/^(.+?)\s+submitted a leave request from\s+(\S+)\s+to\s+(\S+)\.?$/i);
  if (m) {
    return active === "ar"
      ? `قدّم ${translateActor(m[1], "ar")} طلب إجازة من ${toArabicDigits(m[2], "ar")} إلى ${toArabicDigits(m[3], "ar")}`
      : `${translateActor(m[1], "fr")} a soumis une demande de congé du ${m[2]} au ${m[3]}.`;
  }

  // 2. Remote work request submitted
  m = msg.match(/^(.+?)\s+submitted a remote work request from\s+(\S+)\s+to\s+(\S+)\.?$/i);
  if (m) {
    return active === "ar"
      ? `قدّم ${translateActor(m[1], "ar")} طلب عمل عن بُعد من ${toArabicDigits(m[2], "ar")} إلى ${toArabicDigits(m[3], "ar")}`
      : `${translateActor(m[1], "fr")} a soumis une demande de télétravail du ${m[2]} au ${m[3]}.`;
  }

  // 3. Remote work request approved/rejected (to employee)
  m = msg.match(/^Your remote work request was (approved|rejected)\.?$/i);
  if (m) {
    const approved = m[1].toLowerCase() === "approved";
    if (active === "ar") {
      return approved
        ? "تمت الموافقة على طلب العمل عن بُعد الخاص بك"
        : "تم رفض طلب العمل عن بُعد الخاص بك";
    }
    return approved
      ? "Votre demande de télétravail a été approuvée."
      : "Votre demande de télétravail a été refusée.";
  }

  // 4. Remote work request approved/rejected (to admins)
  m = msg.match(/^(.+?)\s+(approved|rejected)\s+a remote work request\.?$/i);
  if (m) {
    const approved = m[2].toLowerCase() === "approved";
    if (active === "ar") {
      return approved
        ? `وافق ${translateActor(m[1], "ar")} على طلب عمل عن بُعد`
        : `رفض ${translateActor(m[1], "ar")} طلب عمل عن بُعد`;
    }
    return approved
      ? `${translateActor(m[1], "fr")} a approuvé une demande de télétravail.`
      : `${translateActor(m[1], "fr")} a refusé une demande de télétravail.`;
  }

  // 5. Leave request approved/rejected (stored message form)
  m = msg.match(/^Your\s+(.+?)\s+request(?:\s+\((\d+(?:\.\d+)?)\s+days?\))?\s+was\s+(approved|rejected)\.?$/i);
  if (m) {
    const approved = m[3].toLowerCase() === "approved";
    if (active === "ar") {
      const daysPart = m[2] ? ` (${toArabicDigits(m[2], "ar")} ${Number(m[2]) === 1 ? "يوم" : "أيام"})` : "";
      const outcome = approved ? "الموافقة على" : "رفض";
      const typeLabel = m[1].toLowerCase() === "leave" ? "الإجازة" : m[1];
      return `تم ${outcome} طلب ${typeLabel} الخاص بك${daysPart}`;
    }
    const daysPart = m[2] ? ` (${m[2]} ${Number(m[2]) === 1 ? "jour" : "jours"})` : "";
    const outcome = approved ? "approuvée" : "refusée";
    const typeLabel = m[1].toLowerCase() === "leave" ? "congé" : m[1];
    return `Votre demande de ${typeLabel}${daysPart} a été ${outcome}.`;
  }

  // 6. Project update posted
  m = msg.match(/^(.+?)\s+posted a project update\.?$/i);
  if (m) {
    return active === "ar"
      ? `نشر ${translateActor(m[1], "ar")} تحديثاً جديداً للمشروع`
      : `${translateActor(m[1], "fr")} a publié une mise à jour du projet.`;
  }

  // 7. Task assigned
  m = msg.match(/^You have been assigned to task "(.+?)" in project "(.+?)"\.?$/i);
  if (m) {
    return active === "ar"
      ? `تم تعيينك للمهمة "${m[1]}" في المشروع "${m[2]}"`
      : `Vous avez été assigné(e) à la tâche « ${m[1]} » dans le projet « ${m[2]} ».`;
  }

  // 8. Task created in project
  m = msg.match(/^(.+?)\s+created task "(.+?)" in project "(.+?)"\.?$/i);
  if (m) {
    return active === "ar"
      ? `أنشأ ${translateActor(m[1], "ar")} المهمة "${m[2]}" في المشروع "${m[3]}"`
      : `${translateActor(m[1], "fr")} a créé la tâche « ${m[2]} » dans le projet « ${m[3]} ».`;
  }

  // 9. Task updated in project
  m = msg.match(/^(.+?)\s+updated task "(.+?)" in project "(.+?)"\.?$/i);
  if (m) {
    return active === "ar"
      ? `حدّث ${translateActor(m[1], "ar")} المهمة "${m[2]}" في المشروع "${m[3]}"`
      : `${translateActor(m[1], "fr")} a mis à jour la tâche « ${m[2]} » dans le projet « ${m[3]} ».`;
  }

  // 10. Task deleted in project
  m = msg.match(/^(.+?)\s+deleted task "(.+?)" in project "(.+?)"\.?$/i);
  if (m) {
    return active === "ar"
      ? `حذف ${translateActor(m[1], "ar")} المهمة "${m[2]}" في المشروع "${m[3]}"`
      : `${translateActor(m[1], "fr")} a supprimé la tâche « ${m[2]} » dans le projet « ${m[3]} ».`;
  }

  // 11. Task completed
  m = msg.match(/^(.+?)\s+completed task "(.+?)"\.?$/i);
  if (m) {
    return active === "ar"
      ? `أكمل ${translateActor(m[1], "ar")} المهمة "${m[2]}"`
      : `${translateActor(m[1], "fr")} a terminé la tâche « ${m[2]} ».`;
  }

  // 12. Task returned from completed (with or without project)
  m = msg.match(/^(.+?)\s+moved task "(.+?)" back from completed in project "(.+?)"\.?$/i);
  if (m) {
    return active === "ar"
      ? `أعاد ${translateActor(m[1], "ar")} المهمة "${m[2]}" من حالة مكتمل في المشروع "${m[3]}"`
      : `${translateActor(m[1], "fr")} a rouvert la tâche terminée « ${m[2]} » dans le projet « ${m[3]} ».`;
  }
  m = msg.match(/^(.+?)\s+moved task "(.+?)" back from completed\.?$/i);
  if (m) {
    return active === "ar"
      ? `أعاد ${translateActor(m[1], "ar")} المهمة "${m[2]}" من حالة مكتمل`
      : `${translateActor(m[1], "fr")} a rouvert la tâche terminée « ${m[2]} ».`;
  }

  // 13. Blocker reported
  m = msg.match(/^(.+?)\s+reported a blocker on task "(.+?)":\s*"(.+)"$/i);
  if (m) {
    return active === "ar"
      ? `أبلغ ${translateActor(m[1], "ar")} عن عائق في المهمة "${m[2]}": "${m[3]}"`
      : `${translateActor(m[1], "fr")} a signalé un blocage sur la tâche « ${m[2]} » : « ${m[3]} »`;
  }

  // 14. Blocker resolved (with or without task)
  m = msg.match(/^(.+?)\s+resolved blocker "(.+?)" on task "(.+?)"\.?$/i);
  if (m) {
    return active === "ar"
      ? `حلّ ${translateActor(m[1], "ar")} العائق "${m[2]}" في المهمة "${m[3]}"`
      : `${translateActor(m[1], "fr")} a résolu le blocage « ${m[2]} » sur la tâche « ${m[3]} ».`;
  }
  m = msg.match(/^(.+?)\s+resolved blocker "(.+?)"\.?$/i);
  if (m) {
    return active === "ar"
      ? `حلّ ${translateActor(m[1], "ar")} العائق "${m[2]}"`
      : `${translateActor(m[1], "fr")} a résolu le blocage « ${m[2]} ».`;
  }

  // 15. Action item created / completed
  m = msg.match(/^(.+?)\s+created action item "(.+?)"\.?$/i);
  if (m) {
    return active === "ar"
      ? `أنشأ ${translateActor(m[1], "ar")} بند العمل "${m[2]}"`
      : `${translateActor(m[1], "fr")} a créé l'action « ${m[2]} ».`;
  }
  m = msg.match(/^(.+?)\s+completed action item "(.+?)"\.?$/i);
  if (m) {
    return active === "ar"
      ? `أكمل ${translateActor(m[1], "ar")} بند العمل "${m[2]}"`
      : `${translateActor(m[1], "fr")} a terminé l'action « ${m[2]} ».`;
  }

  // 16. Daily work log reminders
  m = msg.match(/^Hi (.+?), your team lead noticed your work log for yesterday \((.+?)\) is missing\. Please submit your daily log\.?$/i);
  if (m) {
    return active === "ar"
      ? `مرحباً ${m[1]}، لاحظ قائد فريقك أن سجل عملك ليوم أمس (${toArabicDigits(m[2], "ar")}) مفقود. يرجى إرسال سجلك اليومي.`
      : `Bonjour ${m[1]}, votre chef d'équipe a remarqué que votre journal de travail d'hier (${m[2]}) est manquant. Veuillez soumettre votre journal quotidien.`;
  }
  m = msg.match(/^Hi (.+?), your daily work log for yesterday \((.+?)\) is pending\. Please log your hours to keep sprint velocity accurate\.?$/i);
  if (m) {
    return active === "ar"
      ? `مرحباً ${m[1]}، سجل عملك اليومي ليوم أمس (${toArabicDigits(m[2], "ar")}) لا يزال معلقاً. يرجى تسجيل ساعاتك للحفاظ على دقة سرعة السبرنت.`
      : `Bonjour ${m[1]}, votre journal de travail quotidien d'hier (${m[2]}) est en attente. Veuillez enregistrer vos heures pour maintenir la vélocité du sprint à jour.`;
  }
  m = msg.match(/^Please submit your daily log for (.+?)\.?$/i);
  if (m) {
    return active === "ar"
      ? `يرجى إرسال سجلك اليومي لتاريخ ${toArabicDigits(m[1], "ar")}.`
      : `Veuillez soumettre votre journal quotidien pour le ${m[1]}.`;
  }

  // Fallback
  return active === "ar" ? toArabicDigits(msg, "ar") : msg;
}
