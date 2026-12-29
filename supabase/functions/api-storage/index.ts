import { createApiApp, ok, fail, handleDbError } from "../_shared/app.ts";
import { requireAuth } from "../_shared/auth.ts";
import { createAdminClient } from "../_shared/db.ts";

const app = createApiApp("api-storage");

const ALLOWED_BUCKETS = new Set(["avatars", "tenant-assets"]);
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
  "image/gif",
  "image/svg+xml",
  "image/x-icon",
]);

function sanitizeExtension(filename: string, mimeType: string): string {
  const rawExt = filename.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || "";
  if (rawExt && ["png", "jpg", "jpeg", "webp", "gif", "svg", "ico"].includes(rawExt)) {
    return rawExt;
  }
  if (mimeType === "image/webp") return "webp";
  if (mimeType === "image/png") return "png";
  if (mimeType === "image/gif") return "gif";
  return "jpg";
}

function isSafeStoragePath(path: string): boolean {
  if (!path || path.includes("..") || path.startsWith("/") || path.includes("\\")) {
    return false;
  }
  return /^[a-zA-Z0-9._\-/]+$/.test(path);
}

/**
 * Authenticated file upload via REST API.
 * Validates MIME type, size, role, and path scope so the browser never talks
 * directly to Supabase Storage.
 *
 * Supported purposes:
 *   - "avatar"       -> bucket "avatars", path "<targetUserId>/avatar_<ts>.<ext>"
 *   - "editor-media" -> bucket "avatars", path "editor-media/<ts>-<rand>.<ext>"
 *   - "tenant-logo"  -> bucket "tenant-assets", path "<tenantId>/logo_<ts>.<ext>" (admin only)
 *   - "tenant-favicon" -> bucket "tenant-assets", path "<tenantId>/favicon_<ts>.<ext>" (admin only)
 */
app.post("/upload", requireAuth, async (c) => {
  const auth = c.get("auth");
  const formData = await c.req.formData().catch(() => null);
  if (!formData) {
    return fail(c, 400, "Expected multipart form data", "INVALID_INPUT");
  }

  const file = formData.get("file");
  const purpose = String(formData.get("purpose") || "").trim();
  const targetUserId = String(formData.get("target_user_id") || "").trim();

  if (!(file instanceof File)) {
    return fail(c, 400, "Missing file upload", "INVALID_INPUT");
  }
  if (file.size === 0 || file.size > MAX_UPLOAD_BYTES) {
    return fail(c, 400, "File must be non-empty and under 5 MB.", "FILE_TOO_LARGE");
  }
  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    return fail(c, 400, "Unsupported file format. Please upload an image.", "UNSUPPORTED_MEDIA_TYPE");
  }

  const ext = sanitizeExtension(file.name, file.type);
  const ts = Date.now();
  const rand = Math.random().toString(36).slice(2, 8);

  let bucket = "avatars";
  let storagePath = "";

  if (purpose === "avatar") {
    const ownerId = targetUserId || auth.userId;
    const isAdminOrHr = auth.role === "admin" || auth.role === "hr_manager" || auth.isSSA;
    if (ownerId !== auth.userId && !isAdminOrHr) {
      return fail(c, 403, "You can only upload your own profile picture.", "FORBIDDEN");
    }
    bucket = "avatars";
    storagePath = `${ownerId}/avatar_${ts}.${ext}`;
  } else if (purpose === "editor-media") {
    bucket = "avatars";
    storagePath = `editor-media/${ts}-${rand}.${ext}`;
  } else if (purpose === "tenant-logo" || purpose === "tenant-favicon") {
    if (auth.role !== "admin" && !auth.isSSA) {
      return fail(c, 403, "Only workspace administrators can update branding assets.", "FORBIDDEN");
    }
    if (!auth.tenantId) {
      return fail(c, 400, "Workspace context required to upload branding assets.", "INVALID_INPUT");
    }
    bucket = "tenant-assets";
    const prefix = purpose === "tenant-favicon" ? "favicon" : "logo";
    storagePath = `${auth.tenantId}/${prefix}_${ts}.${ext}`;
  } else {
    return fail(c, 400, "Unsupported upload purpose.", "INVALID_INPUT");
  }

  const admin = createAdminClient();
  const bytes = new Uint8Array(await file.arrayBuffer());

  const { data, error } = await admin.storage.from(bucket).upload(storagePath, bytes, {
    contentType: file.type,
    cacheControl: "3600",
    upsert: true,
  });

  if (error || !data?.path) {
    return handleDbError(c, error, "Failed to upload file");
  }

  const encodedPath = data.path
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");

  return ok(c, {
    bucket,
    path: data.path,
    url: `/api/api-storage/media/${bucket}/${encodedPath}`,
  });
});

/**
 * Proxies public media assets through `/api/api-storage/media/:bucket/*` so
 * image URLs never expose the underlying Supabase Storage host.
 */
app.get("/media/:bucket/*", async (c) => {
  const bucket = c.req.param("bucket");
  if (!ALLOWED_BUCKETS.has(bucket)) {
    return fail(c, 404, "Asset not found", "NOT_FOUND");
  }

  const fullPath = new URL(c.req.url).pathname;
  const prefix = `/api-storage/media/${bucket}/`;
  const idx = fullPath.indexOf(prefix);
  if (idx === -1) {
    return fail(c, 404, "Asset not found", "NOT_FOUND");
  }

  const rawStoragePath = decodeURIComponent(fullPath.slice(idx + prefix.length));
  if (!isSafeStoragePath(rawStoragePath)) {
    return fail(c, 400, "Invalid asset path", "INVALID_INPUT");
  }

  const admin = createAdminClient();
  const { data, error } = await admin.storage.from(bucket).download(rawStoragePath);
  if (error || !data) {
    return fail(c, 404, "Asset not found", "NOT_FOUND");
  }

  return new Response(data.stream(), {
    status: 200,
    headers: {
      "Content-Type": data.type || "application/octet-stream",
      "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
      "X-Content-Type-Options": "nosniff",
    },
  });
});

Deno.serve(app.fetch);
