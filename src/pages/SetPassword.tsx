import { useState, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { authApi } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { PasswordInput } from "@/components/ui/password-input";
import { translateError } from "@/lib/errorTranslator";

export default function SetPasswordPage() {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);
  const hasSubmitted = useRef(false);
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const { t } = useTranslation("shell");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (hasSubmitted.current) return;
    if (password.length < 8) { toast.error(t("setPassword.tooShort")); return; }
    if (!/[0-9]/.test(password)) { toast.error(t("setPassword.needNumber")); return; }
    if (!/[^a-zA-Z0-9]/.test(password)) { toast.error(t("setPassword.needSpecial")); return; }
    if (password !== confirm) { toast.error(t("setPassword.mismatch")); return; }

    const userId = profile?.id || user?.id;
    if (!userId) { toast.error(t("setPassword.sessionExpired")); navigate("/login", { replace: true }); return; }

    setLoading(true);
    hasSubmitted.current = true;

    try {
      // Mark that we're performing a password set flow so route guards can avoid redirect flashes
      try { localStorage.setItem("_zl_just_set_password", "1"); } catch {}

      await authApi.setPassword(password);

      // Show success and redirect directly to the app (HomeRouter will redirect Client to /projects)
      toast.success(t("setPassword.success"));
      try { localStorage.removeItem("_zl_just_set_password"); } catch {}
      navigate("/", { replace: true });
    } catch (error: any) {
      hasSubmitted.current = false;
      try { localStorage.removeItem("_zl_just_set_password"); } catch {}
      toast.error(translateError(error, "errors:generic") || t("setPassword.failed"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background">
      <Card className="w-full max-w-sm border-border bg-card">
        <CardHeader className="text-center">
          <CardTitle className="text-xl font-bold">{t("setPassword.title")}</CardTitle>
          <p className="text-sm text-muted-foreground mt-1">{t("setPassword.subtitle")}</p>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="password">{t("setPassword.newPassword")}</Label>
              <PasswordInput id="password" dir="ltr" placeholder={t("setPassword.newPasswordPlaceholder")} value={password} onChange={(e) => setPassword(e.target.value)} required showStrength />
            </div>
            <div className="space-y-2">
              <Label htmlFor="confirm">{t("setPassword.confirmPassword")}</Label>
              <PasswordInput id="confirm" dir="ltr" placeholder={t("setPassword.confirmPasswordPlaceholder")} value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
            </div>
            <Button type="submit" disabled={loading} className="w-full rounded-btn bg-primary text-primary-foreground hover:bg-primary/90">
              {loading ? t("setPassword.updating") : t("setPassword.submit")}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
