import { v2 as cloudinary, type UploadApiResponse } from "cloudinary";
import { config, isTest } from "../config.js";
import { logger } from "../logger.js";

/**
 * Pluggable file storage. Real Cloudinary upload in dev/prod; an in-memory
 * mock in tests. Mirrors the EmailTransport pattern: keeps service code free
 * of integration details and lets tests assert calls without hitting the
 * Cloudinary network.
 */
export interface ChatAttachmentResult {
  url: string;
  publicId: string;
  bytes: number;
  width: number | null;
  height: number | null;
}

export interface FileStorage {
  uploadLogo(input: {
    buffer: Buffer;
    mimeType: string;
    tenantId: string;
  }): Promise<{ url: string; publicId: string }>;

  deleteLogo(publicId: string): Promise<void>;

  /**
   * Story 12.5 — chat attachments. resource_type is `image` for image
   * mimes, `raw` for application/pdf. public_id derives from a server-
   * minted UUID so user-controlled bytes (filename) never end up in
   * URLs. Returns Cloudinary's reported width/height for images; null
   * for non-images.
   */
  uploadChatAttachment(input: {
    buffer: Buffer;
    mimeType: string;
    tenantId: string;
    uploadId: string;
  }): Promise<ChatAttachmentResult>;
}

class CloudinaryStorage implements FileStorage {
  private configured = false;

  private ensureConfigured(): void {
    if (this.configured) return;
    const { cloudName, apiKey, apiSecret } = config.cloudinary;
    if (!cloudName || !apiKey || !apiSecret) {
      throw new Error(
        "Cloudinary is not configured. Set CLOUDINARY_CLOUD_NAME / CLOUDINARY_API_KEY / CLOUDINARY_API_SECRET in .env",
      );
    }
    cloudinary.config({
      cloud_name: cloudName,
      api_key: apiKey,
      api_secret: apiSecret,
      secure: true,
    });
    this.configured = true;
  }

  async uploadLogo({
    buffer,
    tenantId,
  }: {
    buffer: Buffer;
    mimeType: string;
    tenantId: string;
  }): Promise<{ url: string; publicId: string }> {
    this.ensureConfigured();
    // Stable per-tenant public_id with overwrite=true so re-uploads replace
    // the existing asset on Cloudinary instead of piling up history.
    const publicId = `${config.cloudinary.folder}/${tenantId}-logo`;

    const result = await new Promise<UploadApiResponse>((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          public_id: publicId,
          overwrite: true,
          resource_type: "image",
          // Auto-format + auto-quality keeps the served asset small without
          // burning our quota on transformations on every request.
          format: undefined,
          invalidate: true,
        },
        (err, res) => {
          if (err || !res) return reject(err ?? new Error("cloudinary-upload-failed"));
          resolve(res);
        },
      );
      stream.end(buffer);
    });

    logger.info(
      { publicId: result.public_id, url: result.secure_url, bytes: result.bytes },
      "logo uploaded to Cloudinary",
    );
    return { url: result.secure_url, publicId: result.public_id };
  }

  async deleteLogo(publicId: string): Promise<void> {
    this.ensureConfigured();
    await cloudinary.uploader.destroy(publicId, { invalidate: true });
    logger.info({ publicId }, "logo destroyed on Cloudinary");
  }

  async uploadChatAttachment({
    buffer,
    mimeType,
    tenantId,
    uploadId,
  }: {
    buffer: Buffer;
    mimeType: string;
    tenantId: string;
    uploadId: string;
  }): Promise<ChatAttachmentResult> {
    this.ensureConfigured();
    const isImage = mimeType.startsWith("image/");
    const isAudio = mimeType.startsWith("audio/");
    // Per-tenant subdir so cleanup + accounting is straightforward when we
    // need it. UUID-based public_id (not filename) so user-controlled bytes
    // never end up in URLs.
    const publicId = `crm-saas/chat/${tenantId}/${uploadId}`;

    // resource_type:
    //  - "image" for image/* — auto-format/quality pipeline
    //  - "video" for audio/* — Cloudinary's a/v pipeline (handles audio
    //    too); gives us a stable URL the browser's <audio> element can
    //    play directly. (Cloudinary's "raw" works for audio but doesn't
    //    set the right Content-Type for in-browser playback.)
    //  - "raw" for PDFs and anything else — passthrough
    const resourceType = isImage ? "image" : isAudio ? "video" : "raw";

    const result = await new Promise<UploadApiResponse>((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          public_id: publicId,
          resource_type: resourceType,
        },
        (err, res) => {
          if (err || !res) return reject(err ?? new Error("cloudinary-upload-failed"));
          resolve(res);
        },
      );
      stream.end(buffer);
    });

    logger.info(
      {
        publicId: result.public_id,
        url: result.secure_url,
        bytes: result.bytes,
        mime: mimeType,
      },
      "chat attachment uploaded to Cloudinary",
    );

    return {
      url: result.secure_url,
      publicId: result.public_id,
      bytes: result.bytes,
      width: isImage ? (result.width ?? null) : null,
      height: isImage ? (result.height ?? null) : null,
    };
  }
}

export class MemoryFileStorage implements FileStorage {
  public readonly uploaded: Array<{
    publicId: string;
    tenantId: string;
    bytes: number;
    mimeType: string;
  }> = [];
  public readonly destroyed: string[] = [];
  public shouldFail = false;

  async uploadLogo({
    buffer,
    mimeType,
    tenantId,
  }: {
    buffer: Buffer;
    mimeType: string;
    tenantId: string;
  }): Promise<{ url: string; publicId: string }> {
    if (this.shouldFail) throw new Error("storage-upload-failed");
    const publicId = `test/${tenantId}-logo`;
    this.uploaded.push({
      publicId,
      tenantId,
      bytes: buffer.length,
      mimeType,
    });
    return {
      url: `https://res.cloudinary.test/${publicId}.${mimeType.split("/")[1] ?? "bin"}`,
      publicId,
    };
  }

  async deleteLogo(publicId: string): Promise<void> {
    this.destroyed.push(publicId);
  }

  async uploadChatAttachment({
    buffer,
    mimeType,
    tenantId,
    uploadId,
  }: {
    buffer: Buffer;
    mimeType: string;
    tenantId: string;
    uploadId: string;
  }): Promise<ChatAttachmentResult> {
    if (this.shouldFail) throw new Error("storage-upload-failed");
    const isImage = mimeType.startsWith("image/");
    const publicId = `crm-saas/chat/${tenantId}/${uploadId}`;
    this.uploaded.push({
      publicId,
      tenantId,
      bytes: buffer.length,
      mimeType,
    });
    // Synthesize plausible dimensions for image fixtures — tests can swap
    // shouldFail/inspect uploaded[] but don't need real image decoding.
    return {
      url: `https://res.cloudinary.test/${publicId}`,
      publicId,
      bytes: buffer.length,
      width: isImage ? 50 : null,
      height: isImage ? 50 : null,
    };
  }
}

let _storage: FileStorage | null = null;

export function fileStorage(): FileStorage {
  if (_storage) return _storage;
  _storage = isTest ? new MemoryFileStorage() : new CloudinaryStorage();
  return _storage;
}

export function setFileStorage(s: FileStorage): void {
  _storage = s;
}
