import React, { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import { AvatarUpload } from "@/components/employee/AvatarUpload";
import { EmployeeSkillsTab } from "@/components/employee/tabs/EmployeeSkillsTab";
import { formatShiftTimeLocal } from "@/hooks/useWorkSettings";
import { formatDate, toArabicDigits } from "@/lib/formatters";

export interface EmployeeProfileViewProps {
  userId: string;
  employee: any;
  avatarUrl: string | undefined;
  onFileChange: (file: File | null) => void;
  roleLabel: string;
  shiftStart: string;
  shiftEnd: string;
  isAttendanceOnly: boolean;
  phone: string;
  setPhone: (v: string) => void;
  phoneError: string;
  saving: boolean;
  onSave: () => void;
  currentPassword: string;
  setCurrentPassword: (v: string) => void;
  newPassword: string;
  setNewPassword: (v: string) => void;
  confirmPassword: string;
  setConfirmPassword: (v: string) => void;
  pwErrors: Record<string, string>;
  changingPw: boolean;
  onChangePassword: () => void;
}

export function EmployeeProfileView({
  userId,
  employee,
  avatarUrl,
  onFileChange,
  roleLabel,
  shiftStart,
  shiftEnd,
  isAttendanceOnly,
  phone,
  setPhone,
  phoneError,
  saving,
  onSave,
  currentPassword,
  setCurrentPassword,
  newPassword,
  setNewPassword,
  confirmPassword,
  setConfirmPassword,
  pwErrors,
  changingPw,
  onChangePassword,
}: EmployeeProfileViewProps) {
  const { t } = useTranslation(["profile", "common"]);
  const [activeTab, setActiveTab] = useState<"details" | "skills">("details");
  const phoneRef = useRef<HTMLInputElement>(null);
  const currentPwRef = useRef<HTMLDivElement>(null);

  const fields: [string, string][] = [
    [t("profile:fields.fullName"), employee.full_name || "—"],
    [t("profile:fields.email"), employee.email || "—"],
    [t("profile:fields.role"), roleLabel],
    [t("profile:fields.department"), employee.department || "—"],
    [t("profile:fields.designation"), employee.designation || "—"],
    [t("profile:fields.employmentType"), employee.employment_type || "—"],
    [
      t("profile:fields.joinDate"),
      employee.join_date ? formatDate(new Date(employee.join_date + "T00:00:00"), "MMM d, yyyy") : "—",
    ],
    [t("profile:fields.shiftStart"), toArabicDigits(formatShiftTimeLocal(shiftStart))],
    [t("profile:fields.shiftEnd"), toArabicDigits(formatShiftTimeLocal(shiftEnd))],
  ];

  const focusPhone = () => {
    setActiveTab("details");
    setTimeout(() => phoneRef.current?.focus(), 0);
  };

  const focusPassword = () => {
    setActiveTab("details");
    setTimeout(() => {
      const input = currentPwRef.current?.querySelector("input");
      input?.focus();
    }, 0);
  };

  return (
    <div className="space-y-5">
      {/* Header + Shortcuts */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[clamp(24px,2.4vw,30px)] font-semibold tracking-[-0.03em] leading-[1.18]">
            {t("profile:title")}
          </h1>
          <p className="text-[13px] text-[#66666d] dark:text-muted-foreground mt-1">
            {employee.designation} · {employee.department}
          </p>
        </div>

        {activeTab === "details" && (
          <div className="flex flex-wrap items-center gap-4 text-[12.5px] font-medium">
            <button
              type="button"
              onClick={focusPhone}
              className="text-primary hover:underline"
            >
              Edit phone number
            </button>
            <button
              type="button"
              onClick={focusPassword}
              className="text-primary hover:underline"
            >
              Go to password settings
            </button>
          </div>
        )}
      </div>

      {/* Segmented Switcher */}
      {!isAttendanceOnly && (
        <div
          role="tablist"
          aria-label="Profile sections"
          className="inline-flex items-center gap-1 p-1 rounded-[10px] bg-[#f6f5f3] dark:bg-muted/70 border border-[#ebebeb] dark:border-border"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "details"}
            onClick={() => setActiveTab("details")}
            className={`px-3.5 py-1.5 rounded-[7px] text-[12.5px] font-medium transition-all ${
              activeTab === "details"
                ? "bg-white dark:bg-card text-[#17171a] dark:text-foreground shadow-xs font-semibold"
                : "text-[#66666d] hover:text-[#17171a] dark:text-muted-foreground dark:hover:text-foreground"
            }`}
          >
            {t("profile:tabs.profile")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "skills"}
            onClick={() => setActiveTab("skills")}
            className={`px-3.5 py-1.5 rounded-[7px] text-[12.5px] font-medium transition-all ${
              activeTab === "skills"
                ? "bg-white dark:bg-card text-[#17171a] dark:text-foreground shadow-xs font-semibold"
                : "text-[#66666d] hover:text-[#17171a] dark:text-muted-foreground dark:hover:text-foreground"
            }`}
          >
            {t("profile:tabs.skills")}
          </button>
        </div>
      )}

      {activeTab === "skills" && !isAttendanceOnly ? (
        <section className="rounded-[14px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card p-5">
          <EmployeeSkillsTab userId={userId} isAdmin={false} isOwnProfile={true} />
        </section>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] gap-4 items-start">
          {/* Left Card: Profile Details */}
          <section className="rounded-[14px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card p-5 space-y-5 min-w-0">
            <h2 className="text-[16px] font-semibold tracking-[-0.02em]">
              {t("profile:tabs.profile")}
            </h2>

            <AvatarUpload currentUrl={avatarUrl} onFileChange={onFileChange} />

            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {fields.map(([label, value]) => (
                <div key={label} className="min-w-0">
                  <dt className="text-[11.5px] text-[#66666d] dark:text-muted-foreground">
                    {label}
                  </dt>
                  <dd className="text-[13.5px] font-medium text-[#17171a] dark:text-foreground mt-0.5 break-words capitalize">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>

            <p className="text-[12px] text-[#66666d] dark:text-muted-foreground bg-[#f9f9f8] dark:bg-muted/40 border border-[#ebebeb] dark:border-border rounded-[10px] p-3 leading-[1.5]">
              {t("profile:fields.contactAdminNote")}
            </p>
          </section>

          {/* Right Column: Contact Details + Change Password */}
          <div className="space-y-4 min-w-0">
            {/* Contact Details Card */}
            <section className="rounded-[14px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card p-5 space-y-4">
              <h2 className="text-[16px] font-semibold tracking-[-0.02em]">
                {t("profile:editable.heading")}
              </h2>

              <div className="space-y-1.5">
                <Label htmlFor="emp-phone" className="text-[12px] font-medium text-[#17171a] dark:text-foreground">
                  {t("profile:editable.phone")}
                </Label>
                <Input
                  ref={phoneRef}
                  id="emp-phone"
                  dir="ltr"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder={t("profile:editable.phonePlaceholder")}
                  className="h-[41px] rounded-[9px] border-[#d9d9dd] dark:border-border bg-white dark:bg-background text-[13px]"
                />
                {phoneError && <p className="text-[12px] text-destructive">{phoneError}</p>}
              </div>

              <div className="flex justify-end">
                <Button
                  type="button"
                  onClick={onSave}
                  disabled={saving}
                  className="h-[38px] rounded-[10px] px-4 text-[12.5px] font-semibold bg-primary hover:bg-primary/90 text-primary-foreground"
                >
                  {saving ? t("profile:editable.saving") : t("profile:editable.saveChanges")}
                </Button>
              </div>
            </section>

            {/* Change Password Card */}
            <section className="rounded-[14px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card p-5 space-y-4">
              <h2 className="text-[16px] font-semibold tracking-[-0.02em]">
                {t("profile:password.heading")}
              </h2>

              <div className="space-y-3.5">
                <div className="space-y-1.5" ref={currentPwRef}>
                  <Label htmlFor="emp_current_password" className="text-[12px] font-medium text-[#17171a] dark:text-foreground">
                    {t("profile:password.currentPassword")} <span className="text-primary">*</span>
                  </Label>
                  <PasswordInput
                    id="emp_current_password"
                    dir="ltr"
                    placeholder={t("profile:password.currentPasswordPlaceholder")}
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="h-[41px] rounded-[9px] border-[#d9d9dd] dark:border-border"
                  />
                  {pwErrors.current_password && (
                    <p className="text-[12px] text-destructive">{pwErrors.current_password}</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="emp_new_password" className="text-[12px] font-medium text-[#17171a] dark:text-foreground">
                    {t("profile:password.newPassword")} <span className="text-primary">*</span>
                  </Label>
                  <PasswordInput
                    id="emp_new_password"
                    dir="ltr"
                    placeholder={t("profile:password.newPasswordPlaceholder")}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    showStrength
                    className="h-[41px] rounded-[9px] border-[#d9d9dd] dark:border-border"
                  />
                  {pwErrors.new_password && (
                    <p className="text-[12px] text-destructive">{pwErrors.new_password}</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="emp_confirm_password" className="text-[12px] font-medium text-[#17171a] dark:text-foreground">
                    {t("profile:password.confirmPassword")} <span className="text-primary">*</span>
                  </Label>
                  <PasswordInput
                    id="emp_confirm_password"
                    dir="ltr"
                    placeholder={t("profile:password.confirmPasswordPlaceholder")}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="h-[41px] rounded-[9px] border-[#d9d9dd] dark:border-border"
                  />
                  {pwErrors.confirm_password && (
                    <p className="text-[12px] text-destructive">{pwErrors.confirm_password}</p>
                  )}
                </div>
              </div>

              <div className="flex justify-end">
                <Button
                  type="button"
                  onClick={onChangePassword}
                  disabled={changingPw}
                  variant="outline"
                  className="h-[38px] rounded-[10px] px-4 text-[12.5px] font-medium border-[#d9d9dd] dark:border-border hover:bg-[#f9f9f8]"
                >
                  {changingPw ? t("profile:password.changing") : t("profile:password.submit")}
                </Button>
              </div>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
