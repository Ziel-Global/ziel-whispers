import React, { useMemo } from "react";
import { useLocation, Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  LayoutDashboard,
  Clock,
  PenLine,
  CalendarCheck,
  FolderKanban,
  Megaphone,
  Languages,
  ChevronDown,
  Check,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { SupportedLanguage } from "@/i18n";
import { useTenantFeatures } from "@/lib/tenantFeatures";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EmployeeNotificationBell } from "@/components/portal/EmployeeNotificationBell";
import { ActiveTimersPopover } from "@/components/task-timer/ActiveTimersPopover";
import { WorkSessionHeaderPill } from "@/components/session/WorkSessionSlots";
import { ExpandableNavPill } from "./ExpandableNavPill";
import { PortalAccountMenu } from "./PortalAccountMenu";

const LANGUAGE_META: Record<SupportedLanguage, { short: string; native: string }> = {
  en: { short: "EN", native: "English" },
  ar: { short: "العربية", native: "العربية" },
  fr: { short: "FR", native: "Français" },
};

interface PortalNavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  isActive: (pathname: string) => boolean;
}

export function EmployeePortalTopBar() {
  const { tenant, branding } = useAuth();
  const features = useTenantFeatures();
  const { language, availableLanguages, canSwitchLanguage, setLanguage } = useLanguage();
  const { t } = useTranslation(["shell", "common"]);
  const { pathname } = useLocation();

  const brandName = branding?.appName || tenant?.name || "Ziel";
  const brandLogo = branding?.logoUrl;
  const brandInitials = brandName
    .split(/\s+/)
    .map((part) => part[0] || "")
    .join("")
    .slice(0, 2)
    .toUpperCase() || "Zi";

  const navItems = useMemo<PortalNavItem[]>(() => {
    const items: PortalNavItem[] = [
      {
        to: "/dashboard",
        label: t("shell:sidebar.items.dashboard"),
        icon: LayoutDashboard,
        isActive: (p) => p === "/" || p === "/dashboard",
      },
      {
        to: "/attendance/my",
        label: t("shell:sidebar.items.myAttendance"),
        icon: Clock,
        isActive: (p) => p.startsWith("/attendance"),
      },
    ];

    if (!features.isAttendanceOnly) {
      if (features.logs) {
        items.push({
          to: "/logs/submit",
          label: t("shell:sidebar.items.logWork", { defaultValue: "Log Work" }),
          icon: PenLine,
          isActive: (p) => p.startsWith("/logs/"),
        });
      }

      if (features.announcements) {
        items.push({
          to: "/announcements",
          label: t("shell:sidebar.items.announcements"),
          icon: Megaphone,
          isActive: (p) => p.startsWith("/announcements"),
        });
      }

      if (features.leave) {
        items.push({
          to: "/leave/my",
          label: t("shell:sidebar.items.requests", { defaultValue: "Requests" }),
          icon: CalendarCheck,
          isActive: (p) => p.startsWith("/leave"),
        });
      }

      if (features.projects) {
        items.push({
          to: "/my-projects",
          label: t("shell:sidebar.items.myProjects"),
          icon: FolderKanban,
          isActive: (p) => p.startsWith("/my-projects") || p.startsWith("/projects"),
        });
      }
    }

    return items;
  }, [features, t]);

  return (
    <header className="sticky top-0 z-20 bg-white dark:bg-card border-b border-[#ebebeb] dark:border-border px-3 sm:px-4 md:px-8 py-2.5 min-h-[74px] grid grid-cols-[minmax(0,1fr)_auto] lg:grid-cols-[minmax(132px,1fr)_auto_minmax(132px,1fr)] items-center gap-x-2 sm:gap-x-4 gap-y-2.5">
      {/* Left: Brand */}
      <Link
        to="/dashboard"
        className="flex items-center gap-2 sm:gap-[9px] min-w-0 max-w-full overflow-hidden focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2 rounded-lg"
      >
        {brandLogo ? (
          <img
            src={brandLogo}
            alt={brandName}
            className="h-9 w-9 sm:h-10 sm:w-10 rounded-[10px] object-contain border border-[#ebebeb] bg-white p-1 shrink-0"
          />
        ) : (
          <span
            className="grid place-items-center w-9 h-9 sm:w-10 sm:h-10 rounded-[10px] bg-[#17171a] text-primary text-[16px] sm:text-[17px] font-extrabold tracking-[-0.055em] shrink-0"
            aria-hidden="true"
          >
            {brandInitials}
          </span>
        )}
        <div className="min-w-0">
          <strong className="block font-semibold text-[14.5px] sm:text-[16px] leading-[1.25] tracking-[-0.025em] text-[#17171a] dark:text-foreground truncate">
            {brandName}
          </strong>
          <small className="block text-[11px] sm:text-[11.5px] font-medium text-[#66666d] dark:text-muted-foreground tracking-[0.01em] truncate">
            {t("shell:sidebar.portals.employee")}
          </small>
        </div>
      </Link>

      {/* Center: Expand-on-Hover Segmented Pill Navigation */}
      <nav
        aria-label="Employee navigation"
        className="row-start-2 col-span-2 lg:row-start-1 lg:col-span-1 lg:col-start-2 justify-self-stretch lg:justify-self-center flex items-center justify-center flex-wrap sm:flex-nowrap gap-1 p-1 rounded-[11px] bg-[#f6f5f3] dark:bg-muted/70 border border-transparent overflow-x-auto"
      >
        {navItems.map((item) => (
          <ExpandableNavPill
            key={item.to}
            to={item.to}
            label={item.label}
            icon={item.icon}
            active={item.isActive(pathname)}
          />
        ))}
      </nav>

      {/* Right: Language Switcher + Notification Bell + Account Menu */}
      <div className="row-start-1 col-start-2 lg:col-start-3 justify-self-end flex items-center gap-1.5 sm:gap-2 shrink-0">
        {canSwitchLanguage && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="inline-flex items-center gap-1 sm:gap-1.5 rounded-[10px] border border-[#ebebeb] dark:border-border bg-[#f6f5f3] dark:bg-muted/60 hover:bg-[#eceae6] dark:hover:bg-muted px-2 sm:px-2.5 text-xs font-semibold text-[#17171a] dark:text-foreground h-[38px] sm:h-[42px] transition-colors focus:outline-none shrink-0"
                aria-label={t("common:language.label")}
              >
                <Languages className="h-3.5 w-3.5 text-[#66666d] dark:text-muted-foreground" />
                <span>{(LANGUAGE_META[language] ?? LANGUAGE_META.en).short}</span>
                <ChevronDown className="hidden sm:block h-3 w-3 text-[#66666d] dark:text-muted-foreground" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-40">
              {availableLanguages.map((langCode) => {
                const meta = LANGUAGE_META[langCode];
                const isSelected = language === langCode;
                return (
                  <DropdownMenuItem
                    key={langCode}
                    onClick={() => setLanguage(langCode)}
                    className="flex items-center justify-between cursor-pointer"
                  >
                    <span className={isSelected ? "font-semibold" : ""}>{meta.native}</span>
                    {isSelected && <Check className="h-3.5 w-3.5 text-primary" />}
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        )}

        <WorkSessionHeaderPill />
        <ActiveTimersPopover />

        {features.notifications && <EmployeeNotificationBell />}

        <PortalAccountMenu />
      </div>
    </header>
  );
}
