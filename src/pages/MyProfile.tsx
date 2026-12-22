import { useState, useEffect, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useTenantFeatures } from "@/lib/tenantFeatures";
import { useWorkSettings, formatShiftTimeLocal } from "@/hooks/useWorkSettings";
import { useDepartments } from "@/hooks/useDepartments";
import { getLocalizedText } from "@/lib/localizedContent";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { AvatarUpload } from "@/components/employee/AvatarUpload";
import { PasswordInput } from "@/components/ui/password-input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmployeeSkillsTab } from "@/components/employee/tabs/EmployeeSkillsTab";
import { getAvatarUrl } from "@/lib/utils";
import { formatDate, toArabicDigits, toWesternDigits } from "@/lib/formatters";
import { translateError } from "@/lib/errorTranslator";
import { EmployeeProfileView } from "@/components/employee/profile/EmployeeProfileView";

export default function MyProfilePage() {
  const { user, profile: myProfile, isSSA } = useAuth();
  const { language } = useLanguage();
  const { getDepartmentLabel } = useDepartments();
  const features = useTenantFeatures();
  const { t } = useTranslation(["profile", "common"]);
  const queryClient = useQueryClient();
  const { shiftStart, shiftEnd } = useWorkSettings();
  const [saving, setSaving] = useState(false);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [changingPw, setChangingPw] = useState(false);
  const [phone, setPhone] = useState("");
  const [phoneError, setPhoneError] = useState("");

  const profileSchema = useMemo(
    () =>
      z.object({
        phone: z
          .string()
          .optional()
          .refine((v) => !v || /^03\d{9}$/.test(toWesternDigits(v)), t("profile:editable.invalidPhone")),
      }),
    [t]
  );

  const passwordSchema = useMemo(
    () =>
      z
        .object({
          current_password: z.string().min(1, t("profile:password.currentRequired")),
          new_password: z
            .string()
            .min(8, t("profile:password.minChars"))
            .regex(/[0-9]/, t("profile:password.needNumber"))
            .regex(/[^a-zA-Z0-9]/, t("profile:password.needSpecial")),
          confirm_password: z.string(),
        })
        .refine((d) => d.new_password === d.confirm_password, {
          message: t("profile:password.mismatch"),
          path: ["confirm_password"],
        }),
    [t]
  );

  const { data: employee } = useQuery({
    queryKey: ["employee", user?.id],
    queryFn: async () => {
      const { data, error } = await supabase.from("users").select("*").eq("id", user!.id).single();
      if (error) throw error;
      return data;
    },
    enabled: !!user?.id,
  });

  useEffect(() => {
    if (employee?.phone) setPhone(employee.phone);
  }, [employee?.phone]);

  const avatarUrl = getAvatarUrl(employee?.avatar_url);

  const onSave = async () => {
    if (!employee) return;
    const normalizedPhone = toWesternDigits(phone);
    const parsed = isSSA
      ? z.object({ phone: z.string().optional() }).safeParse({ phone: normalizedPhone })
      : profileSchema.safeParse({ phone: normalizedPhone });

    if (!parsed.success) {
      setPhoneError(parsed.error.errors[0]?.message || t("profile:editable.invalidPhone"));
      return;
    }
    setPhoneError("");
    setSaving(true);
    try {
      const { error } = await supabase.from("users").update({
        phone: normalizedPhone || null,
      }).eq("id", employee.id);
      if (error) throw error;
      if (avatarFile) {
        const ext = avatarFile.name.split(".").pop();
        const path = `${employee.id}/avatar.${ext}`;
        await supabase.storage.from("avatars").upload(path, avatarFile, { upsert: true });
        await supabase.from("users").update({ avatar_url: path }).eq("id", employee.id);
      }
      await supabase.from("audit_logs").insert({ actor_id: user!.id, action: "user.profile_updated", target_entity: "users", target_id: employee.id });
      toast.success(t("profile:editable.profileUpdated"));
      queryClient.invalidateQueries({ queryKey: ["employee", user?.id] });
    } catch (err: any) { toast.error(translateError(err)); }
    finally { setSaving(false); }
  };

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwErrors, setPwErrors] = useState<Record<string, string>>({});

  const onChangePassword = async () => {
    const parsed = passwordSchema.safeParse({ current_password: currentPassword, new_password: newPassword, confirm_password: confirmPassword });
    if (!parsed.success) {
      const errs: Record<string, string> = {};
      parsed.error.errors.forEach(e => { errs[e.path[0] as string] = e.message; });
      setPwErrors(errs);
      return;
    }
    setPwErrors({});
    setChangingPw(true);
    try {
      const { error: signInError } = await supabase.auth.signInWithPassword({ email: employee!.email, password: currentPassword });
      if (signInError) { toast.error(t("profile:password.currentIncorrect")); setChangingPw(false); return; }
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
      await supabase.from("users").update({ must_change_password: false }).eq("id", employee!.id);
      await supabase.from("audit_logs").insert({ actor_id: user!.id, action: "user.password_changed", target_entity: "users", target_id: employee!.id });
      toast.success(t("profile:password.changedSuccess"));
      setCurrentPassword(""); setNewPassword(""); setConfirmPassword("");
    } catch (err: any) { toast.error(translateError(err)); }
    finally { setChangingPw(false); }
  };

  if (!employee || !user) return <div className="flex items-center justify-center py-12 text-muted-foreground">{t("common:loading")}</div>;

  const isAdmin = myProfile?.role === "admin";
  const isEmployeePortal = !isSSA && myProfile?.role === "employee";
  const roleLabel = isSSA
    ? "Platform Super Admin"
    : t(`common:roles.${employee.role}` as any, { defaultValue: employee.role });
  const localizedFullName =
    employee.full_name === "Platform Master SSA"
      ? "Platform Super Admin"
      : getLocalizedText(employee.full_name, (employee as any).translations, "full_name", language);
  const localizedDesignation = getLocalizedText(
    employee.designation,
    (employee as any).translations,
    "designation",
    language
  );
  const localizedDepartment = getDepartmentLabel(employee.department, language);

  if (isEmployeePortal) {
    return (
      <EmployeeProfileView
        userId={user.id}
        employee={{
          ...employee,
          full_name: localizedFullName,
          designation: localizedDesignation,
          department: localizedDepartment,
        }}
        avatarUrl={avatarUrl}
        onFileChange={setAvatarFile}
        roleLabel={roleLabel}
        shiftStart={shiftStart}
        shiftEnd={shiftEnd}
        isAttendanceOnly={features.isAttendanceOnly}
        phone={phone}
        setPhone={setPhone}
        phoneError={phoneError}
        saving={saving}
        onSave={onSave}
        currentPassword={currentPassword}
        setCurrentPassword={setCurrentPassword}
        newPassword={newPassword}
        setNewPassword={setNewPassword}
        confirmPassword={confirmPassword}
        setConfirmPassword={setConfirmPassword}
        pwErrors={pwErrors}
        changingPw={changingPw}
        onChangePassword={onChangePassword}
      />
    );
  }

  const profileDetailsContent = (
    <div className="space-y-6">
      <Card className="p-6 space-y-6">
        <AvatarUpload currentUrl={avatarUrl} onFileChange={setAvatarFile} />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div><Label className="text-muted-foreground text-xs">{t("profile:fields.fullName")}</Label><p className="font-medium">{localizedFullName}</p></div>
          <div><Label className="text-muted-foreground text-xs">{t("profile:fields.email")}</Label><p className="font-medium" dir="ltr">{employee.email}</p></div>
          <div><Label className="text-muted-foreground text-xs">{t("profile:fields.role")}</Label><p className="font-medium capitalize">{roleLabel}</p></div>
          {!isSSA && (
            <>
              <div><Label className="text-muted-foreground text-xs">{t("profile:fields.department")}</Label><p className="font-medium">{localizedDepartment}</p></div>
              <div><Label className="text-muted-foreground text-xs">{t("profile:fields.designation")}</Label><p className="font-medium">{localizedDesignation}</p></div>
              <div><Label className="text-muted-foreground text-xs">{t("profile:fields.employmentType")}</Label><p className="font-medium">{employee.employment_type}</p></div>
              <div><Label className="text-muted-foreground text-xs">{t("profile:fields.joinDate")}</Label><p className="font-medium">{employee.join_date ? formatDate(new Date(employee.join_date + "T00:00:00"), "MMM d, yyyy") : "—"}</p></div>
              <div><Label className="text-muted-foreground text-xs">{t("profile:fields.shiftStart")}</Label><p className="font-medium">{toArabicDigits(formatShiftTimeLocal(shiftStart))}</p></div>
              <div><Label className="text-muted-foreground text-xs">{t("profile:fields.shiftEnd")}</Label><p className="font-medium">{toArabicDigits(formatShiftTimeLocal(shiftEnd))}</p></div>
            </>
          )}
        </div>
        {!isSSA && (
          <p className="text-sm text-muted-foreground bg-muted p-3 rounded-md">{t("profile:fields.contactAdminNote")}</p>
        )}
        <Separator />
        <div className="space-y-4">
          <h3 className="font-semibold">{t("profile:editable.heading")}</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1">
              <Label>{t("profile:editable.phone")}</Label>
              <Input dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={t("profile:editable.phonePlaceholder")} />
              {phoneError && <p className="text-sm text-destructive">{phoneError}</p>}
            </div>
          </div>
          <div className="flex justify-end">
            <Button onClick={onSave} disabled={saving} className="rounded-button">{saving ? t("profile:editable.saving") : t("profile:editable.saveChanges")}</Button>
          </div>
        </div>
      </Card>

      <Card className="p-6 space-y-4">
        <h3 className="font-semibold">{t("profile:password.heading")}</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="current_password">{t("profile:password.currentPassword")} <span className="text-destructive">*</span></Label>
            <PasswordInput id="current_password" dir="ltr" placeholder={t("profile:password.currentPasswordPlaceholder")} value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />
            {pwErrors.current_password && <p className="text-sm text-destructive">{pwErrors.current_password}</p>}
          </div>
          <div />
          <div className="space-y-2">
            <Label htmlFor="new_password">{t("profile:password.newPassword")} <span className="text-destructive">*</span></Label>
            <PasswordInput id="new_password" dir="ltr" placeholder={t("profile:password.newPasswordPlaceholder")} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} showStrength />
            {pwErrors.new_password && <p className="text-sm text-destructive">{pwErrors.new_password}</p>}
          </div>
          <div className="space-y-2">
            <Label htmlFor="confirm_password">{t("profile:password.confirmPassword")} <span className="text-destructive">*</span></Label>
            <PasswordInput id="confirm_password" dir="ltr" placeholder={t("profile:password.confirmPasswordPlaceholder")} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} />
            {pwErrors.confirm_password && <p className="text-sm text-destructive">{pwErrors.confirm_password}</p>}
          </div>
        </div>
        <div className="flex justify-end">
          <Button onClick={onChangePassword} disabled={changingPw} variant="outline">{changingPw ? t("profile:password.changing") : t("profile:password.submit")}</Button>
        </div>
      </Card>
    </div>
  );

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t("profile:title")}</h1>
        <p className="text-muted-foreground mt-1">
          {isSSA ? "Platform Super Admin" : `${localizedDesignation} · ${localizedDepartment}`}
        </p>
      </div>

      {isSSA || features.isAttendanceOnly ? (
        profileDetailsContent
      ) : (
        <Tabs defaultValue="profile">
          <TabsList>
            <TabsTrigger value="profile">{t("profile:tabs.profile")}</TabsTrigger>
            <TabsTrigger value="skills">{t("profile:tabs.skills")}</TabsTrigger>
          </TabsList>

          <TabsContent value="profile">
            {profileDetailsContent}
          </TabsContent>

          <TabsContent value="skills">
            <EmployeeSkillsTab
              userId={user.id}
              isAdmin={isAdmin}
              isOwnProfile={true}
            />
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}
