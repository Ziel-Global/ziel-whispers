import { apiGet, apiPost, setStoredTokens, clearStoredTokens, type ApiSessionTokens } from "./client";
import type { TenantBranding, TenantInfo } from "@/lib/tenantTheme";

export type PlatformRole = "Master_SSA" | "Provisioning_SSA" | "Support_SSA" | null;

export interface ApiAuthUser {
  id: string;
  email: string;
}

export interface ApiUserProfile {
  id: string;
  tenant_id: string | null;
  full_name: string;
  email: string;
  role: string;
  department: string;
  designation: string;
  avatar_url: string | null;
  status: string;
  must_change_password: boolean;
  join_date: string | null;
  created_at: string;
  working_days: number;
  working_days_of_week: number[];
  overtime_enabled: boolean;
  remote_access: boolean;
  remote_access_from: string | null;
  remote_access_to: string | null;
  restrict_logs?: boolean;
  task_timer_enabled?: boolean;
}

export interface AuthBootstrapResponse {
  user: ApiAuthUser;
  profile: ApiUserProfile | null;
  tenant: TenantInfo | null;
  branding: TenantBranding | null;
  platform_role: PlatformRole;
  session_timeout_hours: number;
}

export interface LoginResponse extends AuthBootstrapResponse {
  session: ApiSessionTokens;
}

export interface SsaLoginResponse {
  session: ApiSessionTokens;
  user: ApiAuthUser;
  platform_role: PlatformRole;
}

export const authApi = {
  health: () =>
    apiGet<{ status: string; server_time: string }>("/api-auth/health", undefined, {
      skipAuth: true,
    }),

  login: async (email: string, password: string): Promise<LoginResponse> => {
    const res = await apiPost<LoginResponse>(
      "/api-auth/login",
      { email, password },
      { skipAuth: true }
    );
    if (res.session?.access_token) {
      setStoredTokens(res.session);
    }
    return res;
  },

  sendSsoCode: (email: string) =>
    apiPost<{ already_sent: boolean; retry_in: number }>(
      "/api-auth/sso/send-code",
      { email },
      { skipAuth: true }
    ),

  verifySsoCode: async (email: string, code: string): Promise<LoginResponse> => {
    const res = await apiPost<LoginResponse>(
      "/api-auth/sso/verify",
      { email, code },
      { skipAuth: true }
    );
    if (res.session?.access_token) {
      setStoredTokens(res.session);
    }
    return res;
  },

  ssaLogin: async (email: string, password: string): Promise<SsaLoginResponse> => {
    const res = await apiPost<SsaLoginResponse>(
      "/api-auth/ssa/login",
      { email, password },
      { skipAuth: true }
    );
    if (res.session?.access_token) {
      setStoredTokens(res.session);
    }
    return res;
  },

  ssaResendOtp: () => apiPost<{ sent: boolean }>("/api-auth/ssa/resend-otp", {}),

  ssaVerifyOtp: (code: string) =>
    apiPost<{ verified: boolean }>("/api-auth/ssa/verify-otp", { code }),

  me: () => apiGet<AuthBootstrapResponse>("/api-auth/me"),

  heartbeat: () =>
    apiGet<{ user_status: string | null; tenant_status: string | null }>("/api-auth/heartbeat"),

  setPassword: (password: string) =>
    apiPost<{ updated: boolean }>("/api-auth/set-password", { password }),

  logout: async () => {
    try {
      await apiPost<{ signed_out: boolean }>("/api-auth/logout", {});
    } finally {
      clearStoredTokens();
    }
  },
};
