import { Hono, type Context } from "jsr:@hono/hono@4";
import { cors } from "jsr:@hono/hono@4/cors";
import { corsHeaders } from "./cors.ts";
import { sanitizeError } from "./errors.ts";
import type { ApiEnv } from "./auth.ts";

export function createApiApp(functionName: string) {
  const normalizedName = functionName.replace(/^\/+/, "");
  const app = new Hono<ApiEnv>().basePath(`/${normalizedName}`);

  app.use(
    "*",
    cors({
      origin: "*",
      allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowHeaders: [
        "authorization",
        "content-type",
        "x-request-id",
        "x-client-info",
        "idempotency-key",
      ],
      maxAge: 86400,
    })
  );

  app.options("*", (c) => c.text("ok", 200, corsHeaders));

  app.onError((err, c) => {
    console.error(`[${functionName}] unhandled error:`, err);
    const safe = sanitizeError(err);
    return c.json(
      {
        ok: false,
        error: {
          code: safe.code,
          message: safe.message,
          ...(safe.details ? { details: safe.details } : {}),
        },
      },
      safe.status as 400 | 401 | 403 | 404 | 409 | 422 | 500 | 503
    );
  });

  app.notFound((c) =>
    c.json(
      { ok: false, error: { code: "NOT_FOUND", message: "Endpoint not found" } },
      404
    )
  );

  return app;
}

export function ok<T>(c: Context, data: T, status: 200 | 201 = 200) {
  return c.json({ ok: true, data }, status);
}

export function fail(
  c: Context,
  status: 400 | 401 | 403 | 404 | 409 | 422 | 429 | 500 | 503,
  message: string,
  code = "BAD_REQUEST",
  details?: Record<string, unknown>
) {
  return c.json(
    {
      ok: false,
      error: {
        code,
        message,
        ...(details ? { details } : {}),
      },
    },
    status
  );
}

export function handleDbError(c: Context, err: unknown, fallback = "Operation failed") {
  const safe = sanitizeError(err, fallback);
  return c.json(
    {
      ok: false,
      error: {
        code: safe.code,
        message: safe.message,
        ...(safe.details ? { details: safe.details } : {}),
      },
    },
    safe.status as 400 | 401 | 403 | 404 | 409 | 422 | 500 | 503
  );
}
