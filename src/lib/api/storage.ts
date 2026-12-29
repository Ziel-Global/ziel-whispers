import { apiPost, getApiBaseUrl } from "./client";

export type UploadPurpose = "avatar" | "editor-media" | "tenant-logo" | "tenant-favicon";

export interface UploadResponse {
  bucket: string;
  path: string;
  url: string;
}

export const storageApi = {
  upload: async (
    file: File | Blob,
    purpose: UploadPurpose,
    options?: { filename?: string; targetUserId?: string }
  ): Promise<UploadResponse> => {
    const formData = new FormData();
    const filename =
      options?.filename || (file instanceof File ? file.name : `upload-${Date.now()}.jpg`);
    formData.append("file", file, filename);
    formData.append("purpose", purpose);
    if (options?.targetUserId) {
      formData.append("target_user_id", options.targetUserId);
    }
    return apiPost<UploadResponse>("/api-storage/upload", formData);
  },

  /**
   * Resolves a stored bucket/path to our REST media proxy URL (hides Supabase storage host).
   */
  getMediaUrl: (bucket: "avatars" | "tenant-assets", path: string): string => {
    const encodedPath = path
      .split("/")
      .map((seg) => encodeURIComponent(seg))
      .join("/");
    return `${getApiBaseUrl()}/api-storage/media/${bucket}/${encodedPath}`;
  },
};
