/**
 * Central Frontend REST API Client
 *
 * Talks exclusively to `/api/<domain>/*` (proxied to Supabase Edge Functions).
 * Never imports `@supabase/supabase-js` and never embeds any API key or secret.
 */

const ACCESS_TOKEN_KEY = "ziel_api_access_token";
const REFRESH_TOKEN_KEY = "ziel_api_refresh_token";
const EXPIRES_AT_KEY = "ziel_api_expires_at";

export interface ApiSessionTokens {
  access_token: string;
  refresh_token: string;
  expires_at?: number | null;
}

export class ApiError extends Error {
  status: number;
  code: string;
  details?: Record<string, unknown>;

  constructor(
    message: string,
    status = 500,
    code = "API_ERROR",
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    if (details) this.details = details;
  }
}

export function getApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_BASE_URL;
  if (configured && typeof configured === "string" && configured.trim()) {
    return configured.trim().replace(/\/$/, "");
  }
  return "/api";
}

// Optional token provider bridge used temporarily during Strangler-Fig migration
// so existing sessions started before api-auth login can still supply a JWT.
type ExternalTokenProvider = () => Promise<string | null>;
let externalTokenProvider: ExternalTokenProvider | null = null;

export function registerExternalTokenProvider(provider: ExternalTokenProvider | null) {
  externalTokenProvider = provider;
}

// Optional callback notified whenever tokens are refreshed or cleared
type TokenChangeListener = (tokens: ApiSessionTokens | null) => void;
const tokenListeners = new Set<TokenChangeListener>();

export function onApiTokensChange(listener: TokenChangeListener): () => void {
  tokenListeners.add(listener);
  return () => tokenListeners.delete(listener);
}

export function getStoredTokens(): ApiSessionTokens | null {
  try {
    const access_token = localStorage.getItem(ACCESS_TOKEN_KEY);
    const refresh_token = localStorage.getItem(REFRESH_TOKEN_KEY);
    if (!access_token) return null;
    const rawExp = localStorage.getItem(EXPIRES_AT_KEY);
    return {
      access_token,
      refresh_token: refresh_token || "",
      expires_at: rawExp ? Number(rawExp) : null,
    };
  } catch {
    return null;
  }
}

export function setStoredTokens(tokens: ApiSessionTokens | null): void {
  try {
    if (!tokens) {
      localStorage.removeItem(ACCESS_TOKEN_KEY);
      localStorage.removeItem(REFRESH_TOKEN_KEY);
      localStorage.removeItem(EXPIRES_AT_KEY);
    } else {
      localStorage.setItem(ACCESS_TOKEN_KEY, tokens.access_token);
      if (tokens.refresh_token) {
        localStorage.setItem(REFRESH_TOKEN_KEY, tokens.refresh_token);
      }
      if (tokens.expires_at != null) {
        localStorage.setItem(EXPIRES_AT_KEY, String(tokens.expires_at));
      }
    }
  } catch {
    // ignore storage errors
  }
  tokenListeners.forEach((fn) => fn(tokens));
}

export function clearStoredTokens(): void {
  setStoredTokens(null);
}

async function resolveAccessToken(): Promise<string | null> {
  const stored = getStoredTokens();
  if (stored?.access_token) {
    // Proactively refresh if token is within 60 seconds of expiry
    if (stored.expires_at && stored.refresh_token && stored.expires_at * 1000 - Date.now() < 60_000) {
      const refreshed = await refreshAccessTokenSingleFlight(stored.refresh_token);
      if (refreshed) return refreshed;
    }
    return stored.access_token;
  }
  if (externalTokenProvider) {
    return externalTokenProvider();
  }
  return null;
}

let inFlightRefresh: Promise<string | null> | null = null;

async function refreshAccessTokenSingleFlight(refreshToken: string): Promise<string | null> {
  if (inFlightRefresh) return inFlightRefresh;

  inFlightRefresh = (async () => {
    try {
      const res = await fetch(`${getApiBaseUrl()}/api-auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: refreshToken }),
      });
      if (!res.ok) {
        clearStoredTokens();
        return null;
      }
      const payload = await res.json();
      if (!payload?.ok || !payload?.data?.session?.access_token) {
        clearStoredTokens();
        return null;
      }
      const next: ApiSessionTokens = {
        access_token: payload.data.session.access_token,
        refresh_token: payload.data.session.refresh_token || refreshToken,
        expires_at: payload.data.session.expires_at ?? null,
      };
      setStoredTokens(next);
      return next.access_token;
    } catch {
      return null;
    } finally {
      inFlightRefresh = null;
    }
  })();

  return inFlightRefresh;
}

export interface ApiRequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  query?: Record<string, string | number | boolean | null | undefined>;
  skipAuth?: boolean;
  signal?: AbortSignal;
  headers?: Record<string, string>;
  idempotencyKey?: string;
}

function buildUrl(path: string, query?: ApiRequestOptions["query"]): string {
  const base = getApiBaseUrl();
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const full = `${base}${normalizedPath}`;

  if (!query) return full;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== null && v !== "") {
      params.set(k, String(v));
    }
  }
  const qs = params.toString();
  return qs ? `${full}?${qs}` : full;
}

export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const {
    method = "GET",
    body,
    query,
    skipAuth = false,
    signal,
    headers: extraHeaders,
    idempotencyKey,
  } = options;
  const url = buildUrl(path, query);

  const execute = async (token: string | null) => {
    const headers: Record<string, string> = {
      ...(extraHeaders || {}),
    };
    if (idempotencyKey) {
      headers["Idempotency-Key"] = idempotencyKey;
    }
    if (body !== undefined && !(body instanceof FormData)) {
      headers["Content-Type"] = "application/json";
    }
    if (!skipAuth && token) {
      headers["Authorization"] = `Bearer ${token}`;
    }

    return fetch(url, {
      method,
      headers,
      body:
        body === undefined
          ? undefined
          : body instanceof FormData
            ? body
            : JSON.stringify(body),
      signal,
    });
  };

  let token = skipAuth ? null : await resolveAccessToken();
  let res = await execute(token);

  // Retry once on 401 if we have a refresh token
  if (res.status === 401 && !skipAuth) {
    const stored = getStoredTokens();
    if (stored?.refresh_token) {
      const refreshed = await refreshAccessTokenSingleFlight(stored.refresh_token);
      if (refreshed) {
        token = refreshed;
        res = await execute(token);
      }
    }
  }

  let parsed: any = null;
  const contentType = res.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    try {
      parsed = await res.json();
    } catch {
      parsed = null;
    }
  }

  if (!res.ok || (parsed && parsed.ok === false)) {
    const errObj = parsed?.error;
    const message =
      (typeof errObj === "string" ? errObj : errObj?.message) ||
      parsed?.message ||
      `Request failed with status ${res.status}`;
    const code = (typeof errObj === "object" && errObj?.code) || "API_ERROR";
    const details =
      typeof errObj === "object" && errObj?.details && typeof errObj.details === "object"
        ? (errObj.details as Record<string, unknown>)
        : undefined;
    throw new ApiError(message, res.status, code, details);
  }

  if (parsed && typeof parsed === "object" && "data" in parsed) {
    return parsed.data as T;
  }
  return parsed as T;
}

export const apiGet = <T>(
  path: string,
  query?: ApiRequestOptions["query"],
  opts?: Omit<ApiRequestOptions, "method" | "query">
) => apiRequest<T>(path, { ...opts, method: "GET", query });

export const apiPost = <T>(
  path: string,
  body?: unknown,
  opts?: Omit<ApiRequestOptions, "method" | "body">
) => apiRequest<T>(path, { ...opts, method: "POST", body });

export const apiPatch = <T>(
  path: string,
  body?: unknown,
  opts?: Omit<ApiRequestOptions, "method" | "body">
) => apiRequest<T>(path, { ...opts, method: "PATCH", body });

export const apiPut = <T>(
  path: string,
  body?: unknown,
  opts?: Omit<ApiRequestOptions, "method" | "body">
) => apiRequest<T>(path, { ...opts, method: "PUT", body });

export const apiDelete = <T>(
  path: string,
  body?: unknown,
  opts?: Omit<ApiRequestOptions, "method" | "body">
) => apiRequest<T>(path, { ...opts, method: "DELETE", body });
