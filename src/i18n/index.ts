import i18n from "i18next";
import { initReactI18next } from "react-i18next";

import enCommon from "./locales/en/common.json";
import arCommon from "./locales/ar/common.json";
import frCommon from "./locales/fr/common.json";
import enShell from "./locales/en/shell.json";
import arShell from "./locales/ar/shell.json";
import frShell from "./locales/fr/shell.json";
import enErrors from "./locales/en/errors.json";
import arErrors from "./locales/ar/errors.json";
import frErrors from "./locales/fr/errors.json";
import enDashboard from "./locales/en/dashboard.json";
import arDashboard from "./locales/ar/dashboard.json";
import frDashboard from "./locales/fr/dashboard.json";
import enProfile from "./locales/en/profile.json";
import arProfile from "./locales/ar/profile.json";
import frProfile from "./locales/fr/profile.json";
import enAttendance from "./locales/en/attendance.json";
import arAttendance from "./locales/ar/attendance.json";
import frAttendance from "./locales/fr/attendance.json";
import enEmployees from "./locales/en/employees.json";
import arEmployees from "./locales/ar/employees.json";
import frEmployees from "./locales/fr/employees.json";
import enLogs from "./locales/en/logs.json";
import arLogs from "./locales/ar/logs.json";
import frLogs from "./locales/fr/logs.json";
import enLeave from "./locales/en/leave.json";
import arLeave from "./locales/ar/leave.json";
import frLeave from "./locales/fr/leave.json";
import enProjects from "./locales/en/projects.json";
import arProjects from "./locales/ar/projects.json";
import frProjects from "./locales/fr/projects.json";
import enProjectDetail from "./locales/en/projectDetail.json";
import arProjectDetail from "./locales/ar/projectDetail.json";
import frProjectDetail from "./locales/fr/projectDetail.json";
import enProjectModals from "./locales/en/projectModals.json";
import arProjectModals from "./locales/ar/projectModals.json";
import frProjectModals from "./locales/fr/projectModals.json";
import enCommunication from "./locales/en/communication.json";
import arCommunication from "./locales/ar/communication.json";
import frCommunication from "./locales/fr/communication.json";
import enSettings from "./locales/en/settings.json";
import arSettings from "./locales/ar/settings.json";
import frSettings from "./locales/fr/settings.json";
import enReports from "./locales/en/reports.json";
import arReports from "./locales/ar/reports.json";
import frReports from "./locales/fr/reports.json";
import enAnalytics from "./locales/en/analytics.json";
import arAnalytics from "./locales/ar/analytics.json";
import frAnalytics from "./locales/fr/analytics.json";
import enExecutive from "./locales/en/executive.json";
import enAdmin from "./locales/en/admin.json";
import arExecutive from "./locales/ar/executive.json";
import arAdmin from "./locales/ar/admin.json";
import frExecutive from "./locales/fr/executive.json";
import frAdmin from "./locales/fr/admin.json";

export type SupportedLanguage = "en" | "ar" | "fr";

export const resources = {
  en: {
    common: enCommon,
    shell: enShell,
    errors: enErrors,
    dashboard: enDashboard,
    profile: enProfile,
    attendance: enAttendance,
    employees: enEmployees,
    logs: enLogs,
    leave: enLeave,
    projects: enProjects,
    projectDetail: enProjectDetail,
    projectModals: enProjectModals,
    communication: enCommunication,
    settings: enSettings,
    reports: enReports,
    analytics: enAnalytics,
    executive: enExecutive,
    admin: enAdmin,
  },
  ar: {
    common: arCommon,
    shell: arShell,
    errors: arErrors,
    dashboard: arDashboard,
    profile: arProfile,
    attendance: arAttendance,
    employees: arEmployees,
    logs: arLogs,
    leave: arLeave,
    projects: arProjects,
    projectDetail: arProjectDetail,
    projectModals: arProjectModals,
    communication: arCommunication,
    settings: arSettings,
    reports: arReports,
    analytics: arAnalytics,
    executive: arExecutive,
    admin: arAdmin,
  },
  fr: {
    common: frCommon,
    shell: frShell,
    errors: frErrors,
    dashboard: frDashboard,
    profile: frProfile,
    attendance: frAttendance,
    employees: frEmployees,
    logs: frLogs,
    leave: frLeave,
    projects: frProjects,
    projectDetail: frProjectDetail,
    projectModals: frProjectModals,
    communication: frCommunication,
    settings: frSettings,
    reports: frReports,
    analytics: frAnalytics,
    executive: frExecutive,
    admin: frAdmin,
  },
} as const;

i18n.use(initReactI18next).init({
  resources,
  lng: "en",
  fallbackLng: "en",
  defaultNS: "common",
  ns: [
    "common",
    "shell",
    "errors",
    "dashboard",
    "profile",
    "attendance",
    "employees",
    "logs",
    "leave",
    "projects",
    "projectDetail",
    "projectModals",
    "communication",
    "settings",
    "reports",
    "analytics",
    "executive",
    "admin",
  ],
  interpolation: {
    escapeValue: false,
  },
  returnEmptyString: false,
});

export default i18n;
