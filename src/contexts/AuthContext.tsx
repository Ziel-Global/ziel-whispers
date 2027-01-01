import { createContext, useContext, useEffect, useState, useRef, useCallback, ReactNode } from "react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { applyTenantTheme, TenantBranding, TenantInfo } from "@/lib/tenantTheme";
import {
  authApi,
  clearStoredTokens,
  getStoredTokens,
  onApiTokensChange,
  setStoredTokens,
  type ApiSessionTokens,
} from "@/lib/api";
import type { AuthBootstrapResponse, PlatformRole, ApiUserProfile } from "@/lib/api/auth";

const ACTIVITY_KEY = "ziel_last_activity";
const SESSION_ID_KEY = "ziel_session_id";
const SESSION_START_KEY = "ziel_session_start";
const STATUS_CHECK_INTERVAL = 30000; // 30 seconds
const MAX_SESSION_LIFETIME_MS = 12 * 60 * 60 * 1000; // 12 hours — absolute max
const SESSION_AGE_CHECK_INTERVAL = 60000; // check every 60 seconds

export type { PlatformRole };
export type UserProfile = ApiUserProfile;

export interface AuthUser {
  id: string;
  email: string;
}

export interface AuthSession {
  access_token: string;
  refresh_token: string;
  expires_at?: number | null;
  token_type: "bearer";
  user: AuthUser;
}

type AuthContextType = {
  session: AuthSession | null;
  user: AuthUser | null;
  profile: UserProfile | null;
  tenant: TenantInfo | null;
  branding: TenantBranding | null;
  platformRole: PlatformRole;
  isSSA: boolean;
  isSuspended: boolean;
  loading: boolean;
  signOut: () => Promise<void>;
  refreshTenantBranding: () => Promise<void>;
  hydrateSession: (
    tokens: ApiSessionTokens,
    bootstrap?: Partial<AuthBootstrapResponse>
  ) => Promise<void>;
};

const AuthContext = createContext<AuthContextType>({
  session: null,
  user: null,
  profile: null,
  tenant: null,
  branding: null,
  platformRole: null,
  isSSA: false,
  isSuspended: false,
  loading: true,
  signOut: async () => {},
  refreshTenantBranding: async () => {},
  hydrateSession: async () => {},
});

export const useAuth = () => useContext(AuthContext);

const DEFAULT_THEME: TenantBranding = {
  primaryColor: "17 84% 52%",
  secondaryColor: "40 8% 96%",
  appName: "Ziel Whispers",
  logoUrl: null,
  faviconUrl: null,
};

function buildSession(
  tokens: ApiSessionTokens,
  user?: { id: string; email?: string } | null
): AuthSession {
  return {
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    expires_at: tokens.expires_at ?? undefined,
    token_type: "bearer",
    user: {
      id: user?.id ?? "",
      email: user?.email ?? "",
    },
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [tenant, setTenant] = useState<TenantInfo | null>(null);
  const [branding, setBranding] = useState<TenantBranding | null>(null);
  const [platformRole, setPlatformRole] = useState<PlatformRole>(null);
  const [isSuspended, setIsSuspended] = useState(false);
  const [loading, setLoading] = useState(true);

  const sessionIdRef = useRef<string | null>(null);
  const inactivityTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const statusCheckRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const sessionAgeCheckRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const sessionTimeoutMsRef = useRef<number>(12 * 60 * 60 * 1000);
  const queryClient = useQueryClient();

  const clearLocalSessionState = useCallback(() => {
    setSession(null);
    setProfile(null);
    setTenant(null);
    setBranding(null);
    setPlatformRole(null);
    setIsSuspended(false);
    localStorage.removeItem(SESSION_ID_KEY);
    localStorage.removeItem(ACTIVITY_KEY);
    localStorage.removeItem(SESSION_START_KEY);
    if (statusCheckRef.current) clearInterval(statusCheckRef.current);
    if (sessionAgeCheckRef.current) clearInterval(sessionAgeCheckRef.current);
    applyTenantTheme(DEFAULT_THEME);
  }, []);

  const forceLocalSignOut = useCallback(async () => {
    clearStoredTokens();
    clearLocalSessionState();
  }, [clearLocalSessionState]);

  const applyBootstrap = useCallback(
    async (data: Partial<AuthBootstrapResponse>) => {
      if (data.platform_role !== undefined) {
        setPlatformRole(data.platform_role);
      }
      if (data.session_timeout_hours && data.session_timeout_hours > 0) {
        sessionTimeoutMsRef.current = data.session_timeout_hours * 60 * 60 * 1000;
      }
      if (data.profile !== undefined) {
        if (data.profile && data.profile.status === "inactive") {
          toast.error("Your account has been deactivated. Please contact your administrator.");
          await forceLocalSignOut();
          return null;
        }
        setProfile(data.profile);
      }
      if (data.tenant !== undefined) {
        setTenant(data.tenant);
        setIsSuspended(data.tenant?.status === "suspended");
      }
      if (data.branding) {
        setBranding(data.branding);
        applyTenantTheme(data.branding);
      }
      return data.profile ?? null;
    },
    [forceLocalSignOut]
  );

  const startStatusCheck = useCallback(() => {
    if (statusCheckRef.current) clearInterval(statusCheckRef.current);
    statusCheckRef.current = setInterval(async () => {
      try {
        const hb = await authApi.heartbeat();
        if (hb.user_status === "inactive") {
          toast.error("Your account has been deactivated. Please contact your administrator.");
          await forceLocalSignOut();
          return;
        }
        if (hb.tenant_status === "suspended") {
          setIsSuspended(true);
        } else if (hb.tenant_status === "active") {
          setIsSuspended(false);
        }
      } catch {
        // Ignore transient network errors during background heartbeat
      }
    }, STATUS_CHECK_INTERVAL);
  }, [forceLocalSignOut]);

  const loadBootstrapFromApi = useCallback(async () => {
    try {
      const me = await authApi.me();
      const prof = await applyBootstrap(me);
      return { me, profile: prof };
    } catch (err) {
      console.error("Failed to load user bootstrap:", err);
      return null;
    }
  }, [applyBootstrap]);

  const refreshTenantBranding = useCallback(async () => {
    await loadBootstrapFromApi();
  }, [loadBootstrapFromApi]);

  const resetInactivityTimer = useCallback(() => {
    localStorage.setItem(ACTIVITY_KEY, Date.now().toString());
    if (inactivityTimerRef.current) clearTimeout(inactivityTimerRef.current);
    inactivityTimerRef.current = setTimeout(async () => {
      toast.error("Your session has expired. Please log in again");
      await authApi.logout().catch(() => {});
      await forceLocalSignOut();
    }, sessionTimeoutMsRef.current);
  }, [forceLocalSignOut]);

  const checkInactivityExpiry = useCallback(async () => {
    const last = localStorage.getItem(ACTIVITY_KEY);
    if (last && Date.now() - Number(last) > sessionTimeoutMsRef.current) {
      toast.error("Your session has expired due to inactivity. Please log in again");
      await authApi.logout().catch(() => {});
      await forceLocalSignOut();
      return true;
    }
    return false;
  }, [forceLocalSignOut]);

  const checkMaxSessionLifetime = useCallback(async () => {
    const start = localStorage.getItem(SESSION_START_KEY);
    if (start && Date.now() - Number(start) > MAX_SESSION_LIFETIME_MS) {
      toast.error("Your session has expired. Please log in again.");
      await authApi.logout().catch(() => {});
      await forceLocalSignOut();
      return true;
    }
    return false;
  }, [forceLocalSignOut]);

  const hydrateSession = useCallback(
    async (tokens: ApiSessionTokens, bootstrap?: Partial<AuthBootstrapResponse>) => {
      setStoredTokens(tokens);

      const newSid = tokens.access_token.slice(-16);
      sessionIdRef.current = newSid;
      localStorage.setItem(SESSION_ID_KEY, newSid);
      localStorage.setItem(SESSION_START_KEY, Date.now().toString());
      localStorage.setItem(ACTIVITY_KEY, Date.now().toString());

      let resolvedUser = bootstrap?.user ?? null;

      if (bootstrap && (bootstrap.profile !== undefined || bootstrap.platform_role !== undefined)) {
        await applyBootstrap(bootstrap);
      } else {
        const res = await loadBootstrapFromApi();
        if (res?.me?.user) resolvedUser = res.me.user;
      }

      setSession(buildSession(tokens, resolvedUser));
      startStatusCheck();
      setLoading(false);
    },
    [applyBootstrap, loadBootstrapFromApi, startStatusCheck]
  );

  // Sync cross-tab logout / new session events
  useEffect(() => {
    const handleStorage = (e: StorageEvent) => {
      if (e.key === SESSION_ID_KEY && e.newValue && e.newValue !== sessionIdRef.current) {
        toast.info("You have been logged out because a new session was started");
        setSession(null);
        setProfile(null);
      }
      if (e.key === SESSION_ID_KEY && !e.newValue) {
        setSession(null);
        setProfile(null);
      }
    };

    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, []);

  // Keep session state synchronized when the REST API client refreshes or clears tokens
  useEffect(() => {
    return onApiTokensChange((nextTokens) => {
      if (!nextTokens) {
        clearLocalSessionState();
        setLoading(false);
        return;
      }
      setSession((prev) =>
        prev
          ? {
              ...prev,
              access_token: nextTokens.access_token,
              refresh_token: nextTokens.refresh_token || prev.refresh_token,
              expires_at: nextTokens.expires_at ?? prev.expires_at,
            }
          : buildSession(nextTokens)
      );
    });
  }, [clearLocalSessionState]);

  useEffect(() => {
    if (!session) return;

    const events = ["mousedown", "keydown", "scroll", "touchstart"];
    const handler = () => resetInactivityTimer();
    events.forEach((ev) => window.addEventListener(ev, handler, { passive: true }));
    resetInactivityTimer();

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, handler));
      if (inactivityTimerRef.current) clearTimeout(inactivityTimerRef.current);
    };
  }, [session, resetInactivityTimer]);

  useEffect(() => {
    if (!session) {
      if (sessionAgeCheckRef.current) clearInterval(sessionAgeCheckRef.current);
      return;
    }
    sessionAgeCheckRef.current = setInterval(() => {
      void checkMaxSessionLifetime();
    }, SESSION_AGE_CHECK_INTERVAL);
    return () => {
      if (sessionAgeCheckRef.current) clearInterval(sessionAgeCheckRef.current);
    };
  }, [session, checkMaxSessionLifetime]);

  // Initial session hydration purely via REST API tokens
  useEffect(() => {
    let isMounted = true;

    const initSession = async () => {
      try {
        const tokens = getStoredTokens();
        if (!tokens?.access_token) {
          clearLocalSessionState();
          setLoading(false);
          return;
        }

        const newSid = tokens.access_token.slice(-16);
        sessionIdRef.current = newSid;
        localStorage.setItem(SESSION_ID_KEY, newSid);
        if (!localStorage.getItem(SESSION_START_KEY)) {
          localStorage.setItem(SESSION_START_KEY, Date.now().toString());
        }

        const maxExpired = await checkMaxSessionLifetime();
        if (maxExpired) {
          if (isMounted) setLoading(false);
          return;
        }

        const res = await loadBootstrapFromApi();
        if (!isMounted) return;

        if (!res) {
          await forceLocalSignOut();
          setLoading(false);
          return;
        }

        const expired = await checkInactivityExpiry();
        if (expired) {
          if (isMounted) setLoading(false);
          return;
        }

        const latestTokens = getStoredTokens() ?? tokens;
        setSession(buildSession(latestTokens, res.me.user));
        startStatusCheck();
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    void initSession();

    return () => {
      isMounted = false;
      if (statusCheckRef.current) clearInterval(statusCheckRef.current);
      if (sessionAgeCheckRef.current) clearInterval(sessionAgeCheckRef.current);
    };
  }, []);

  const signOut = async () => {
    await authApi.logout().catch(() => {});
    sessionStorage.clear();
    queryClient.clear();
    clearLocalSessionState();
  };

  const isSSA = platformRole !== null;

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        profile,
        tenant,
        branding,
        platformRole,
        isSSA,
        isSuspended,
        loading,
        signOut,
        refreshTenantBranding,
        hydrateSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
