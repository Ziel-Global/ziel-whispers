import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  Info,
  KeyRound,
  Lock,
  Mail,
  Shield,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import "@/styles/zielRedesign.css";

const REMEMBER_EMAIL_KEY = "ziel_one_remember_email";

function ZielWordmarkLockup() {
  return (
    <div
      className="zr-signin-lockup"
      role="img"
      aria-label="Ziel One Admin Console"
    >
      <svg
        className="zr-signin-wordmark"
        viewBox="0 0 112 80"
        fill="none"
        aria-hidden="true"
        xmlns="http://www.w3.org/2000/svg"
      >
        <g
          stroke="currentColor"
          strokeWidth="7.8"
          strokeLinecap="butt"
          strokeLinejoin="round"
        >
          <path d="M5 21H26C27 33 16 46 10 58C7 65 6 71 6 75H28" />
          <path d="M40 22V79" />
          <path d="M54 50L75 41V31C75 23 70 19 64 19C57 19 53 24 53 33V65C53 73 57 77 64 77C71 77 75 72 75 65V59" />
          <path d="M91 17V75H109" />
        </g>
        <g stroke="#EC581F" strokeWidth="2.7" strokeLinecap="round">
          <path d="M40 13V5M33 14L29 7M47 14L51 7M27 16L23 12M53 16L57 12" />
        </g>
      </svg>
      <div className="zr-signin-product">
        <span className="zr-signin-one">one</span>
        <small className="zr-signin-console">Admin Console</small>
      </div>
    </div>
  );
}

function SigninHeroPattern() {
  const rings = Array.from({ length: 18 }, (_, i) => {
    const r = 104 + i * 31;
    const accent = i === 7 || i === 12;
    return {
      r,
      stroke: accent ? "#EC581F" : "#f0efed",
      opacity: accent ? (i === 7 ? 0.46 : 0.24) : 0.075,
      strokeWidth: accent ? 1.6 : 1,
    };
  });

  return (
    <svg
      className="zr-signin-pattern"
      viewBox="0 0 720 840"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <radialGradient id="zr-signin-pattern-glow" cx="100%" cy="100%" r="75%">
          <stop offset="0%" stopColor="#EC581F" stopOpacity="0.15" />
          <stop offset="100%" stopColor="#EC581F" stopOpacity="0" />
        </radialGradient>
        <pattern
          id="zr-signin-dot-grid"
          width="22"
          height="22"
          patternUnits="userSpaceOnUse"
        >
          <circle cx="1.5" cy="1.5" r="0.8" fill="#fff" opacity="0.12" />
        </pattern>
        <linearGradient id="zr-signin-grid-fade" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="white" stopOpacity="0" />
          <stop offset="0.55" stopColor="white" stopOpacity="0.75" />
          <stop offset="1" stopColor="white" stopOpacity="1" />
        </linearGradient>
        <mask id="zr-signin-grid-mask">
          <rect width="720" height="840" fill="url(#zr-signin-grid-fade)" />
        </mask>
      </defs>
      <rect width="720" height="840" fill="url(#zr-signin-pattern-glow)" />
      <rect
        x="360"
        y="30"
        width="360"
        height="350"
        fill="url(#zr-signin-dot-grid)"
        mask="url(#zr-signin-grid-mask)"
        opacity="0.75"
      />
      {rings.map((ring) => (
        <circle
          key={ring.r}
          cx="765"
          cy="790"
          r={ring.r}
          fill="none"
          stroke={ring.stroke}
          strokeOpacity={ring.opacity}
          strokeWidth={ring.strokeWidth}
        />
      ))}
      <path
        d="M765 790 L410 385"
        stroke="#EC581F"
        strokeWidth="1"
        strokeOpacity="0.18"
      />
      <path
        d="M765 790 L168 649"
        stroke="#EC581F"
        strokeWidth="1"
        strokeOpacity="0.12"
      />
      <circle cx="453" cy="445" r="3" fill="#EC581F" opacity="0.62" />
      <circle cx="262" cy="670" r="2.3" fill="#EC581F" opacity="0.48" />
    </svg>
  );
}

export default function LoginPage() {
  const [email, setEmail] = useState(() => {
    try {
      return localStorage.getItem(REMEMBER_EMAIL_KEY) || "";
    } catch {
      return "";
    }
  });
  const [rememberMe, setRememberMe] = useState(() => {
    try {
      return Boolean(localStorage.getItem(REMEMBER_EMAIL_KEY));
    } catch {
      return false;
    }
  });
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [emailError, setEmailError] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [infoMessage, setInfoMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const [dbStatus, setDbStatus] = useState<"checking" | "connected" | "failed">(
    "checking"
  );

  // "Sign in with SSO": email → 6-digit code (sent by sso-send-code) → verifyOtp.
  const [mode, setMode] = useState<"password" | "sso-email" | "sso-code">(
    "password"
  );
  const [ssoEmail, setSsoEmail] = useState("");
  const [ssoCode, setSsoCode] = useState("");
  const [ssoError, setSsoError] = useState("");
  const [resendIn, setResendIn] = useState(0);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  useEffect(() => {
    const checkConn = async () => {
      try {
        const { error } = await supabase
          .from("system_settings")
          .select("key")
          .limit(1);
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
      setSsoError(
        "Invalid or expired code. Please try again or request a new code."
      );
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
    setInfoMessage("");
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailError("");
    setPasswordError("");
    setInfoMessage("");

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setEmailError("Please enter your email address.");
      return;
    }
    if (!password) {
      setPasswordError("Please enter your password.");
      return;
    }

    setLoading(true);

    const { data: lockData } = await supabase.functions.invoke(
      "log-login-attempt",
      {
        body: { action: "check", email: trimmedEmail },
      }
    );

    if (lockData?.locked) {
      toast.error(
        "Your account has been locked due to too many failed attempts. Please try again in 15 minutes."
      );
      setLoading(false);
      return;
    }

    const { data, error } = await supabase.auth.signInWithPassword({
      email: trimmedEmail,
      password,
    });

    if (error) {
      await supabase.functions.invoke("log-login-attempt", {
        body: { action: "record", email: trimmedEmail, success: false },
      });
      toast.error(error.message);
      setLoading(false);
      return;
    }

    // Super Admins sign in only at /super-admin/login.
    const { data: ssaRow } = await (supabase as any)
      .from("platform_roles")
      .select("role")
      .eq("user_id", data.user.id)
      .maybeSingle();
    if (ssaRow?.role) {
      await supabase.auth.signOut();
      await supabase.functions.invoke("log-login-attempt", {
        body: { action: "record", email: trimmedEmail, success: false },
      });
      toast.error("Invalid login credentials");
      setLoading(false);
      return;
    }

    try {
      if (rememberMe) {
        localStorage.setItem(REMEMBER_EMAIL_KEY, trimmedEmail);
      } else {
        localStorage.removeItem(REMEMBER_EMAIL_KEY);
      }
    } catch {
      // ignore storage errors
    }

    await supabase.functions.invoke("log-login-attempt", {
      body: { action: "record", email: trimmedEmail, success: true },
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
    <div className="zr-signin-page">
      {/* Left White Workspace Column */}
      <main className="zr-signin-side">
        <header className="zr-signin-header">
          <ZielWordmarkLockup />
        </header>

        <div className="zr-signin-body">
          {mode === "password" && (
            <form
              className="zr-signin-form"
              onSubmit={handleLogin}
              noValidate
            >
              <div className="zr-signin-title">
                <h1>Welcome back</h1>
                <p>Sign in to your Ziel One workspace.</p>
              </div>

              <div className="zr-signin-field">
                <label htmlFor="signinEmail">Email address</label>
                <div
                  className={`zr-signin-input ${emailError ? "is-error" : ""}`}
                >
                  <Mail className="zr-signin-input-ico" />
                  <input
                    id="signinEmail"
                    type="email"
                    placeholder="name@company.com"
                    autoComplete="username"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      setEmailError("");
                    }}
                    required
                  />
                </div>
                {emailError && (
                  <p className="zr-signin-field-error">{emailError}</p>
                )}
              </div>

              <div className="zr-signin-field">
                <label htmlFor="signinPassword">Password</label>
                <div
                  className={`zr-signin-input ${passwordError ? "is-error" : ""}`}
                >
                  <Lock className="zr-signin-input-ico" />
                  <input
                    id="signinPassword"
                    type={showPassword ? "text" : "password"}
                    placeholder="Enter your password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      setPasswordError("");
                    }}
                    required
                  />
                  <button
                    type="button"
                    className="zr-signin-eye"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword((v) => !v)}
                  >
                    {showPassword ? <EyeOff /> : <Eye />}
                  </button>
                </div>
                {passwordError && (
                  <p className="zr-signin-field-error">{passwordError}</p>
                )}
              </div>

              <div className="zr-signin-options">
                <label>
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                  />
                  <span>Remember me</span>
                </label>
                <button
                  type="button"
                  className="zr-signin-text-link"
                  onClick={() =>
                    setInfoMessage(
                      "To reset your password, contact your workspace administrator or sign in using a one-time SSO code."
                    )
                  }
                >
                  Forgot password?
                </button>
              </div>

              <button
                className="zr-signin-primary"
                type="submit"
                disabled={loading || dbStatus === "failed"}
              >
                <span>{loading ? "Signing in..." : "Sign in"}</span>
                <ArrowRight className="zr-signin-primary-arrow" />
              </button>

              <div className="zr-signin-divider">
                <span />
                <small>or</small>
                <span />
              </div>

              <button
                className="zr-signin-sso"
                type="button"
                disabled={dbStatus === "failed" || loading}
                onClick={() => {
                  setSsoEmail(email.trim());
                  setSsoError("");
                  setInfoMessage("");
                  setMode("sso-email");
                }}
              >
                <Shield />
                <span>Sign in with SSO</span>
              </button>

              {dbStatus === "failed" && (
                <div className="zr-signin-message is-error" role="alert">
                  <AlertCircle />
                  <span>
                    Unable to reach the workspace service right now. Please try
                    again shortly.
                  </span>
                </div>
              )}

              {infoMessage && (
                <div className="zr-signin-message" role="status">
                  <Info />
                  <span>{infoMessage}</span>
                </div>
              )}
            </form>
          )}

          {mode === "sso-email" && (
            <form className="zr-signin-form" onSubmit={handleSsoEmail}>
              <div className="zr-signin-title">
                <h1>Sign in with SSO</h1>
                <p>Enter your work email to receive a 6-digit sign-in code.</p>
              </div>

              <div className="zr-signin-field">
                <label htmlFor="ssoEmail">Work email</label>
                <div
                  className={`zr-signin-input ${ssoError ? "is-error" : ""}`}
                >
                  <Mail className="zr-signin-input-ico" />
                  <input
                    id="ssoEmail"
                    type="email"
                    placeholder="name@company.com"
                    autoFocus
                    value={ssoEmail}
                    onChange={(e) => {
                      setSsoEmail(e.target.value);
                      setSsoError("");
                    }}
                    required
                  />
                </div>
              </div>

              {ssoError && (
                <div className="zr-signin-message is-error" role="alert">
                  <AlertCircle />
                  <span>{ssoError}</span>
                </div>
              )}

              <button
                className="zr-signin-primary"
                type="submit"
                disabled={loading || !ssoEmail.trim()}
              >
                <span>{loading ? "Sending code..." : "Send code"}</span>
                <ArrowRight className="zr-signin-primary-arrow" />
              </button>

              <div className="flex justify-center">
                <button
                  type="button"
                  className="zr-signin-text-link"
                  onClick={backToPassword}
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Back to password sign in</span>
                </button>
              </div>
            </form>
          )}

          {mode === "sso-code" && (
            <form className="zr-signin-form" onSubmit={handleSsoCode}>
              <div className="zr-signin-title">
                <h1>Enter verification code</h1>
                <p>
                  We sent a 6-digit code to{" "}
                  <strong className="font-medium text-[#1c1e20]">
                    {ssoEmail.trim()}
                  </strong>
                  .
                </p>
              </div>

              <div className="zr-signin-field">
                <label htmlFor="ssoCode">Verification code</label>
                <div
                  className={`zr-signin-input ${ssoError ? "is-error" : ""}`}
                >
                  <KeyRound className="zr-signin-input-ico" />
                  <input
                    id="ssoCode"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    placeholder="000000"
                    autoFocus
                    style={{ letterSpacing: "0.42em", fontWeight: 600 }}
                    value={ssoCode}
                    onChange={(e) => {
                      setSsoCode(e.target.value.replace(/\D/g, ""));
                      setSsoError("");
                    }}
                    required
                  />
                </div>
              </div>

              {ssoError && (
                <div className="zr-signin-message is-error" role="alert">
                  <AlertCircle />
                  <span>{ssoError}</span>
                </div>
              )}

              <button
                className="zr-signin-primary"
                type="submit"
                disabled={loading || ssoCode.length !== 6}
              >
                <span>{loading ? "Signing in..." : "Sign in"}</span>
                <ArrowRight className="zr-signin-primary-arrow" />
              </button>

              <div className="zr-signin-options">
                <button
                  type="button"
                  className="zr-signin-text-link"
                  onClick={() => {
                    setMode("sso-email");
                    setSsoError("");
                    setSsoCode("");
                  }}
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Use a different email</span>
                </button>
                <button
                  type="button"
                  className="zr-signin-text-link"
                  disabled={resendIn > 0 || loading}
                  onClick={sendSsoCode}
                >
                  {resendIn > 0 ? `Resend code in ${resendIn}s` : "Resend code"}
                </button>
              </div>
            </form>
          )}
        </div>

        <footer className="zr-signin-footer">
          <span>© 2026 Ziel Global</span>
          <span>Admin portal</span>
        </footer>
      </main>

      {/* Right Charcoal Brand Panel — Exact HTML signin-hero */}
      <aside className="zr-signin-hero">
        <SigninHeroPattern />
        <div className="zr-signin-hero-copy">
          <h2>
            One workspace.
            <br />
            Complete <em>clarity.</em>
          </h2>
          <p>
            Stay on top of your people, projects and delivery, all from one
            place.
          </p>
        </div>
      </aside>
    </div>
  );
}
