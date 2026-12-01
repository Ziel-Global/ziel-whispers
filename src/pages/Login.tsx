import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { toast } from "sonner";
import { PasswordInput } from "@/components/ui/password-input";
import zielLogoWhite from "@/assets/ziel-logo-black.png";
import { Badge } from "@/components/ui/badge";
import { Database, AlertCircle } from "lucide-react";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [emailError, setEmailError] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const [dbStatus, setDbStatus] = useState<"checking" | "connected" | "failed">("checking");

  // "Sign in with SSO": email → 6-digit code (sent by sso-send-code) → verifyOtp.
  const [mode, setMode] = useState<"password" | "sso-email" | "sso-code">("password");
  const [ssoEmail, setSsoEmail] = useState("");
  const [ssoCode, setSsoCode] = useState("");
  const [ssoError, setSsoError] = useState("");
  const [resendIn, setResendIn] = useState(0);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  const sendSsoCode = async () => {
    setSsoError("");
    setLoading(true);
    const { data, error } = await supabase.functions.invoke("sso-send-code", {
      body: { email: ssoEmail.trim() },
    });
    setLoading(false);
    if (error || !data?.ok) {
      setSsoError(data?.error || "Could not send the code. Please try again.");
      return;
    }
    if (data.already_sent) {
      // A code was emailed less than a minute ago and still works: let them type it.
      setResendIn(Number(data.retry_in) || 60);
      setMode("sso-code");
      toast.info("We already sent a code to this email. Enter it below.");
      return;
    }
    setSsoCode("");
    setResendIn(60);
    setMode("sso-code");
    toast.success("Code sent. Check your email.");
  };

  const handleSsoEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    await sendSsoCode();
  };

  const handleSsoCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setSsoError("");
    if (!/^\d{6}$/.test(ssoCode.trim())) {
      setSsoError("Please enter the 6-digit code");
      return;
    }
    setLoading(true);
    const { data, error } = await supabase.auth.verifyOtp({
      email: ssoEmail.trim().toLowerCase(),
      token: ssoCode.trim(),
      type: "email",
    });
    if (error || !data.user) {
      setSsoError("Invalid or expired code. Please try again or request a new code.");
      setLoading(false);
      return;
    }
    await supabase.from("audit_logs").insert({
      actor_id: data.user.id,
      action: "session.login",
      target_entity: "users",
      target_id: data.user.id,
      metadata: { method: "sso_email_code" },
    });
    setLoading(false);
    navigate("/", { replace: true });
  };

  const backToPassword = () => {
    setMode("password");
    setSsoError("");
    setSsoCode("");
  };

  useEffect(() => {
    const checkConn = async () => {
      try {
        const { error } = await supabase.from("system_settings").select("key").limit(1);
        if (error) {
          console.error("DB Connection Error:", error);
          setDbStatus("failed");
        } else {
          setDbStatus("connected");
        }
      } catch (err) {
        console.error("DB Connection Exception:", err);
        setDbStatus("failed");
      }
    };
    checkConn();
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    const { data: lockData } = await supabase.functions.invoke("log-login-attempt", {
      body: { action: "check", email },
    });

    if (lockData?.locked) {
      toast.error("Your account has been locked due to too many failed attempts. Please try again in 15 minutes.");
      setLoading(false);
      return;
    }

    const { data, error } = await supabase.auth.signInWithPassword({ email, password });

    if (error) {
      await supabase.functions.invoke("log-login-attempt", {
        body: { action: "record", email, success: false },
      });
      toast.error(error.message);
      setLoading(false);
      return;
    }

    // Super Admins sign in only at /super-admin/login. Here they get the same message as an
    // unregistered email, so the page never reveals that a Super Admin account exists.
    const { data: ssaRow } = await (supabase as any)
      .from("platform_roles").select("role").eq("user_id", data.user.id).maybeSingle();
    if (ssaRow?.role) {
      await supabase.auth.signOut();
      await supabase.functions.invoke("log-login-attempt", {
        body: { action: "record", email, success: false },
      });
      toast.error("Invalid login credentials");
      setLoading(false);
      return;
    }

    await supabase.functions.invoke("log-login-attempt", {
      body: { action: "record", email, success: true },
    });

    if (data.user) {
      await supabase.from("audit_logs").insert({
        actor_id: data.user.id,
        action: "session.login",
        target_entity: "users",
        target_id: data.user.id,
      });
    }
    setLoading(false);
    navigate("/", { replace: true });
  };

  return (
    <div className="flex min-h-screen items-center justify-center" style={{ backgroundColor: "#1A1B1E" }}>
      <Card className="w-full max-w-sm border-border bg-card">
        <CardHeader className="text-center">
          <img src={zielLogoWhite} alt="Ziel" className="h-10 mx-auto" />
          <p className="text-sm text-muted-foreground mt-1">Sign in to your account</p>
        </CardHeader>
        <CardContent>
          {mode === "password" && (
          <form onSubmit={handleLogin} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="text"
                placeholder="you@company.com"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setEmailError("");
                }}
                className={emailError ? "!border-red-500" : ""}
              />
              {emailError && <p className="text-sm text-red-500 font-medium">{emailError}</p>}
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Password</Label>
              <PasswordInput
                id="password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setPasswordError("");
                }}
                className={passwordError ? "!border-red-500" : ""}
              />
              {passwordError && <p className="text-sm text-red-500 font-medium">{passwordError}</p>}
            </div>
            <Button
              type="submit"
              disabled={loading || dbStatus === "failed"}
              className="w-full rounded-btn bg-primary text-primary-foreground hover:bg-primary/90"
            >
              {loading ? "Signing in…" : "Sign In"}
            </Button>
          </form>
          )}

          {mode === "password" && (
            <>
              <div className="flex items-center gap-3 my-4">
                <div className="h-px flex-1 bg-border" />
                <span className="text-xs text-muted-foreground">or</span>
                <div className="h-px flex-1 bg-border" />
              </div>
              <Button
                type="button"
                variant="secondary"
                className="w-full rounded-btn"
                disabled={dbStatus === "failed"}
                onClick={() => {
                  setSsoEmail(email.trim());
                  setSsoError("");
                  setMode("sso-email");
                }}
              >
                Sign in with SSO
              </Button>
            </>
          )}

          {mode === "sso-email" && (
            <form onSubmit={handleSsoEmail} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="sso-email">Work email</Label>
                <Input
                  id="sso-email"
                  type="email"
                  placeholder="you@company.com"
                  autoFocus
                  value={ssoEmail}
                  onChange={(e) => {
                    setSsoEmail(e.target.value);
                    setSsoError("");
                  }}
                  className={ssoError ? "!border-red-500" : ""}
                />
                {ssoError && <p className="text-sm text-red-500 font-medium">{ssoError}</p>}
              </div>
              <Button
                type="submit"
                disabled={loading || !ssoEmail.trim()}
                className="w-full rounded-btn bg-primary text-primary-foreground hover:bg-primary/90"
              >
                {loading ? "Sending code…" : "Send code"}
              </Button>
              <button type="button" onClick={backToPassword} className="w-full text-sm text-muted-foreground hover:underline">
                ← Back to password sign in
              </button>
            </form>
          )}

          {mode === "sso-code" && (
            <form onSubmit={handleSsoCode} className="space-y-4">
              <p className="text-sm text-muted-foreground text-center">
                We sent a 6-digit code to <span className="font-medium text-foreground">{ssoEmail.trim()}</span>
              </p>
              <div className="space-y-2">
                <Label htmlFor="sso-code">Code</Label>
                <Input
                  id="sso-code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  placeholder="000000"
                  autoFocus
                  value={ssoCode}
                  onChange={(e) => {
                    setSsoCode(e.target.value.replace(/\D/g, ""));
                    setSsoError("");
                  }}
                  className={`tracking-[0.5em] ${ssoError ? "!border-red-500" : ""}`}
                />
                {ssoError && <p className="text-sm text-red-500 font-medium">{ssoError}</p>}
              </div>
              <Button
                type="submit"
                disabled={loading || ssoCode.length !== 6}
                className="w-full rounded-btn bg-primary text-primary-foreground hover:bg-primary/90"
              >
                {loading ? "Signing in…" : "Sign In"}
              </Button>
              <div className="flex flex-col items-center gap-2 text-sm">
                <button
                  type="button"
                  disabled={resendIn > 0 || loading}
                  onClick={sendSsoCode}
                  className="text-primary hover:underline disabled:text-muted-foreground disabled:no-underline"
                >
                  {resendIn > 0 ? `Resend code in ${resendIn}s` : "Resend code"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode("sso-email");
                    setSsoError("");
                    setSsoCode("");
                  }}
                  className="text-muted-foreground hover:underline"
                >
                  ← Use a different email
                </button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
