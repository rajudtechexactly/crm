import { v2 as cloudinary, type UploadApiResponse } from "cloudinary";
import { config, isTest } from "../config.js";
import { logger } from "../logger.js";

/**
 * Pluggable file storage. Real Cloudinary upload in dev/prod; an in-memory
 * mock in tests. Mirrors the EmailTransport pattern: keeps service code free
 * of integration details and lets tests assert calls without hitting the
 * Cloudinary network.
 */
export interface FileStorage {
  uploadLogo(input: {
    buffer: Buffer;
    mimeType: string;
    tenantId: string;
  }): Promise<{ url: string; publicId: string }>;

  deleteLogo(publicId: string): Promise<void>;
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
