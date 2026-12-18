import { LogOut, User, Languages } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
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
import { useTenantFeatures } from "@/lib/tenantFeatures";

export function TopBar() {
  const { profile, isSSA, signOut } = useAuth();
  const features = useTenantFeatures();
  const { language, canSwitchLanguage, setLanguage } = useLanguage();
  const { t } = useTranslation(["shell", "common"]);
  const navigate = useNavigate();

  const displayName = profile?.full_name === "Platform Master SSA" ? "Platform Super Admin" : profile?.full_name;
  const initials = getInitials(displayName);

  const handleLogout = async () => {
    await signOut();
    navigate(isSSA ? "/super-admin/login" : "/login", { replace: true });
  };

  const avatarUrl = getAvatarUrl((profile as any)?.avatar_url);

  return (
    <header className="flex h-14 items-center justify-between border-b border-border bg-card px-4">
      <SidebarTrigger className="text-foreground" />
      <div className="flex items-center gap-3">
        {canSwitchLanguage && (
          <div
            className="inline-flex items-center rounded-lg border border-border bg-muted/50 p-0.5 text-xs font-semibold"
            role="group"
            aria-label={language === "ar" ? t("common:language.switchToEnglish") : t("common:language.switchToArabic")}
          >
            <Languages className="h-3.5 w-3.5 text-muted-foreground mx-1.5 hidden sm:block" />
            <button
              type="button"
              onClick={() => setLanguage("en")}
              className={`px-2 py-1 rounded-md transition-colors ${
                language === "en"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => setLanguage("ar")}
              className={`px-2 py-1 rounded-md transition-colors ${
                language === "ar"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              العربية
            </button>
          </div>
        )}
        <span className="text-sm text-muted-foreground hidden sm:inline">
          {displayName}
        </span>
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
