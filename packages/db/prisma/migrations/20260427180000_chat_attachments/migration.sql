-- Story 12.5 — chat attachments. Six nullable columns on `messages` so a
-- message can carry an inline image OR a PDF (single attachment per
-- message; multi-attachment is a future normalize-to-table change).
--
-- All additive — existing rows have NULLs; readers tolerate NULLs.

-- AddColumn
ALTER TABLE "messages" ADD COLUMN "attachment_url" TEXT;
ALTER TABLE "messages" ADD COLUMN "attachment_mime_type" VARCHAR(100);
ALTER TABLE "messages" ADD COLUMN "attachment_name" VARCHAR(255);
ALTER TABLE "messages" ADD COLUMN "attachment_size_bytes" INTEGER;
ALTER TABLE "messages" ADD COLUMN "attachment_width" INTEGER;
ALTER TABLE "messages" ADD COLUMN "attachment_height" INTEGER;
