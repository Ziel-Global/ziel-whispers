import React from "react";
import { ChevronDown, LogOut, User } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "@/contexts/AuthContext";
import { useWorkSession } from "@/contexts/WorkSessionContext";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { getAvatarUrl, getInitials } from "@/lib/utils";

export function PortalAccountMenu() {
  const { profile, signOut } = useAuth();
  const { requestSignOutWithGuard } = useWorkSession();
  const navigate = useNavigate();
  const { t } = useTranslation("shell");

  const displayName = profile?.full_name || "";
  const initials = getInitials(displayName);
  const avatarUrl = getAvatarUrl((profile as any)?.avatar_url);

  const handleLogout = async () => {
    await requestSignOutWithGuard(async () => {
      await signOut();
      navigate("/login", { replace: true });
    });
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Account menu"
          className="inline-flex items-center gap-[9px] rounded-[10px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card p-[4px] pe-2.5 hover:bg-[#f9f9f8] dark:hover:bg-muted transition-colors focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
        >
          <Avatar className="h-[34px] w-[34px] shrink-0 border border-primary/20 dark:border-border">
            <AvatarImage src={avatarUrl} alt="" />
            <AvatarFallback className="bg-primary/10 text-primary text-[11px] font-medium">
              {initials}
            </AvatarFallback>
          </Avatar>
          <span className="hidden sm:inline text-[12px] font-medium text-[#17171a] dark:text-foreground max-w-[140px] truncate">
            {displayName}
          </span>
          <ChevronDown className="h-3.5 w-3.5 text-[#66666d] shrink-0" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        sideOffset={6}
        className="min-w-[190px] rounded-[14px] border-[#ebebeb] p-1.5 shadow-[0_2px_6px_rgba(0,0,0,0.04),0_16px_46px_-18px_rgba(0,0,0,0.26)]"
      >
        <DropdownMenuItem
          onClick={() => navigate("/profile")}
          className="rounded-[7px] px-2.5 py-2 text-[12px] cursor-pointer"
        >
          <User className="me-2 h-4 w-4 text-[#66666d]" />
          {t("topbar.myProfile")}
        </DropdownMenuItem>
        <DropdownMenuSeparator className="my-1 bg-[#ebebeb] dark:bg-border" />
        <DropdownMenuItem
          onClick={handleLogout}
          className="rounded-[7px] px-2.5 py-2 text-[12px] text-[#17171a] dark:text-foreground cursor-pointer"
        >
          <LogOut className="me-2 h-4 w-4 text-[#66666d]" />
          {t("topbar.signOut")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
