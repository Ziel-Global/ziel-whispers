import { LogOut, User, Bell } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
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
              <User className="mr-2 h-4 w-4" />
              My Profile
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={handleLogout} className="text-destructive cursor-pointer">
              <LogOut className="mr-2 h-4 w-4" />
              Sign Out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
