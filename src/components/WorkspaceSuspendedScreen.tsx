import { Button } from "@/components/ui/button";
import { AlertTriangle, LogOut, Mail } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useAuth } from "@/contexts/AuthContext";

export function WorkspaceSuspendedScreen() {
  const { tenant, signOut } = useAuth();
  const { t } = useTranslation("shell");

  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-[#0F1012] p-4 text-white">
      <div className="max-w-md w-full bg-[#18191C] border border-white/10 rounded-2xl p-8 text-center shadow-2xl space-y-6">
        <div className="w-16 h-16 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-500 flex items-center justify-center mx-auto">
          <AlertTriangle className="w-8 h-8" />
        </div>

        <div className="space-y-2">
          <h1 className="text-2xl font-bold tracking-tight">{t("suspended.title")}</h1>
          <p className="text-sm text-neutral-400">
            {t("suspended.body", { name: tenant?.name || t("suspended.yourOrg") })}
          </p>
        </div>

        <div className="bg-white/[0.03] border border-white/5 rounded-xl p-4 text-xs text-neutral-400 text-start space-y-2">
          <div className="flex items-center gap-2 text-neutral-300 font-medium">
            <Mail className="w-4 h-4 text-amber-500 shrink-0" />
            <span>{t("suspended.needAssistance")}</span>
          </div>
          <p>{t("suspended.contactNote")}</p>
        </div>

        <Button
          onClick={() => void signOut()}
          variant="outline"
          className="w-full border-white/10 text-white hover:bg-white/5 hover:text-white"
        >
          <LogOut className="w-4 h-4 me-2" />
          {t("suspended.signOut")}
        </Button>
      </div>
    </div>
  );
}

