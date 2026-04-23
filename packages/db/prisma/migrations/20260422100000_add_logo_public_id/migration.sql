-- AlterTable: track Cloudinary public_id alongside the logo URL.
ALTER TABLE "tenants" ADD COLUMN "logo_public_id" TEXT;
