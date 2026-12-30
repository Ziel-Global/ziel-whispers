import { LogOut, User, Languages, ChevronDown, Check } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useAuth } from "@/contexts/AuthContext";
import { useWorkSession } from "@/contexts/WorkSessionContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { getLocalizedText } from "@/lib/localizedContent";
import { SupportedLanguage } from "@/i18n";
import { useNavigate } from "react-router-dom";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { SidebarTrigger } from "@/components/ui/sidebar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import { getAvatarUrl, getInitials } from "@/lib/utils";
import { NotificationBell } from "@/components/NotificationBell";
import { ActiveTimersPopover } from "@/components/task-timer/ActiveTimersPopover";
import { WorkSessionHeaderPill } from "@/components/session/WorkSessionSlots";
import { useTenantFeatures } from "@/lib/tenantFeatures";

const LANGUAGE_META: Record<SupportedLanguage, { short: string; native: string }> = {
  en: { short: "EN", native: "English" },
  ar: { short: "العربية", native: "العربية" },
  fr: { short: "FR", native: "Français" },
};

export function TopBar() {
  const { profile, isSSA, signOut } = useAuth();
  const { requestSignOutWithGuard } = useWorkSession();
  const features = useTenantFeatures();
  const { language, availableLanguages, canSwitchLanguage, setLanguage } = useLanguage();
  const { t } = useTranslation(["shell", "common"]);
  const navigate = useNavigate();

  const displayName =
    profile?.full_name === "Platform Master SSA"
      ? "Platform Super Admin"
      : getLocalizedText(profile?.full_name, (profile as any)?.translations, "full_name", language);
  const initials = getInitials(displayName);

  const handleLogout = async () => {
    await requestSignOutWithGuard(async () => {
      await signOut();
      navigate(isSSA ? "/super-admin/login" : "/login", { replace: true });
    });
  };

  const avatarUrl = getAvatarUrl((profile as any)?.avatar_url);
  const currentLangMeta = LANGUAGE_META[language] ?? LANGUAGE_META.en;

  return (
    <header className="flex h-14 items-center justify-between border-b border-border bg-card px-4">
      <SidebarTrigger className="text-foreground" />
      <div className="flex items-center gap-3">
        {canSwitchLanguage && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-muted/50 hover:bg-muted px-2.5 py-1.5 text-xs font-semibold text-foreground transition-colors focus:outline-none"
                aria-label={t("common:language.label")}
              >
                <Languages className="h-3.5 w-3.5 text-muted-foreground" />
                <span>{currentLangMeta.short}</span>
                <ChevronDown className="h-3 w-3 text-muted-foreground" />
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
        <span className="text-sm text-muted-foreground hidden sm:inline">
          {displayName}
        </span>
        {!isSSA && <WorkSessionHeaderPill />}
        {!isSSA && <ActiveTimersPopover />}
        {!isSSA && features.notifications && <NotificationBell />}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="focus:outline-none">
              <Avatar className="h-8 w-8 cursor-pointer">
                <AvatarImage src={avatarUrl} />
                <AvatarFallback className="text-xs font-semibold">
                  {initials}
                </AvatarFallback>
              </Avatar>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuItem onClick={() => navigate("/profile")} className="cursor-pointer">
              <User className="me-2 h-4 w-4" />
              {t("shell:topbar.myProfile")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={handleLogout} className="text-destructive cursor-pointer">
              <LogOut className="me-2 h-4 w-4" />
              {t("shell:topbar.signOut")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
