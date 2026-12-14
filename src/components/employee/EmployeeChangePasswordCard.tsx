import React from "react";
import { useTranslation } from "react-i18next";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";

export interface EmployeeChangePasswordCardProps {
  adminNewPassword: string;
  setAdminNewPassword: (v: string) => void;
  adminConfirmPassword: string;
  setAdminConfirmPassword: (v: string) => void;
  adminPwError: string;
  settingPassword: boolean;
  handleUpdatePassword: () => Promise<void>;
}

export function EmployeeChangePasswordCard({
  adminNewPassword,
  setAdminNewPassword,
  adminConfirmPassword,
  setAdminConfirmPassword,
  adminPwError,
  settingPassword,
  handleUpdatePassword,
}: EmployeeChangePasswordCardProps) {
  const { t } = useTranslation("employees");
  return (
    <Card className="p-6 space-y-4">
      <div>
        <h3 className="font-semibold">{t("detail.changePasswordCard.title")}</h3>
        <p className="text-sm text-muted-foreground mt-1">{t("detail.changePasswordCard.subtitle")}</p>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label>{t("detail.changePasswordCard.newPassword")} <span className="text-destructive">*</span></Label>
          <PasswordInput placeholder={t("detail.profileTab.newPasswordPlaceholder")} value={adminNewPassword} onChange={(e) => setAdminNewPassword(e.target.value)} showStrength />
        </div>
        <div className="space-y-2">
          <Label>{t("detail.changePasswordCard.confirmNewPassword")} <span className="text-destructive">*</span></Label>
          <PasswordInput placeholder={t("detail.profileTab.confirmPasswordPlaceholder")} value={adminConfirmPassword} onChange={(e) => setAdminConfirmPassword(e.target.value)} />
        </div>
      </div>
      {adminPwError && <p className="text-sm text-destructive">{adminPwError}</p>}
      <div className="flex justify-end">
        <Button
          variant="outline"
          disabled={settingPassword}
          onClick={handleUpdatePassword}
        >
          {settingPassword ? t("detail.profileTab.updating") : t("detail.changePasswordCard.updatePassword")}
        </Button>
      </div>
    </Card>
  );
}
