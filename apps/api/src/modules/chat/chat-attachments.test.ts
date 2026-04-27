import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { createWithOwner } from "../tenants/repo.js";
import { signAccess } from "../../shared/jwt.js";
import { memoryFileStorage } from "../../test/setup.js";

const app = createApp();

async function seedTwoUsers() {
  const db = rawPrisma();
  const created = await db.$transaction((tx) =>
    createWithOwner(tx, {
      orgName: "Acme",
      email: `a-${Date.now()}-${Math.random()}@example.com`,
      password: "Aa1bcdefghij",
    }),
  );
  await db.user.update({
    where: { id: created.userId },
    data: { isVerified: true, role: "OWNER" },
  });
  const bUser = await db.user.create({
    data: {
      tenantId: created.tenantId,
      email: `b-${Date.now()}-${Math.random()}@example.com`,
      passwordHash: "x",
      role: "MEMBER",
      isVerified: true,
    },
  });
  return {
    aId: created.userId,
    aToken: signAccess({
      sub: created.userId,
      tenantId: created.tenantId,
      role: "OWNER",
    }),
    bId: bUser.id,
    bToken: signAccess({
      sub: bUser.id,
      tenantId: created.tenantId,
      role: "MEMBER",
    }),
  };
}

async function startDirect(token: string, otherUserId: string): Promise<string> {
  const res = await request(app)
    .post("/chat/conversations")
    .set("Authorization", `Bearer ${token}`)
    .send({ type: "DIRECT", otherUserId });
  return res.body.data.id as string;
}

describe("Story 12.5 — POST /chat/uploads", () => {
  it("AC1 — 5 MB image upload returns Cloudinary URL + dimensions", async () => {
    const { aToken } = await seedTwoUsers();
    const fiveMb = Buffer.alloc(5 * 1024 * 1024, 0xff);
    const res = await request(app)
      .post("/chat/uploads")
      .set("Authorization", `Bearer ${aToken}`)
      .attach("file", fiveMb, { filename: "vacation.png", contentType: "image/png" });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.url).toMatch(/^https?:\/\//);
    expect(res.body.data.mimeType).toBe("image/png");
    expect(res.body.data.name).toBe("vacation.png");
    expect(res.body.data.sizeBytes).toBe(5 * 1024 * 1024);
    // Memory storage synthesizes 50x50 dims for image fixtures.
    expect(res.body.data.width).toBe(50);
    expect(res.body.data.height).toBe(50);
    // FileStorage saw the upload.
    expect(memoryFileStorage.uploaded.at(-1)?.bytes).toBe(5 * 1024 * 1024);
  });

  it("AC2 — 11 MB upload → 413 ATTACHMENT_TOO_LARGE", async () => {
    const { aToken } = await seedTwoUsers();
    const elevenMb = Buffer.alloc(11 * 1024 * 1024, 0xff);
    const before = memoryFileStorage.uploaded.length;
    const res = await request(app)
      .post("/chat/uploads")
      .set("Authorization", `Bearer ${aToken}`)
      .attach("file", elevenMb, { filename: "huge.png", contentType: "image/png" });
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe("ATTACHMENT_TOO_LARGE");
    // Multer rejected before our handler ran → no FileStorage call.
    expect(memoryFileStorage.uploaded.length).toBe(before);
  });

  it("audio/webm voice message uploads (allowlisted); non-image gets null dims", async () => {
    const { aToken } = await seedTwoUsers();
    const audio = Buffer.alloc(50_000, 0xab); // 50 KB synthetic recording
    const res = await request(app)
      .post("/chat/uploads")
      .set("Authorization", `Bearer ${aToken}`)
      .attach("file", audio, {
        filename: "voice-message.webm",
        contentType: "audio/webm",
      });
    expect(res.status).toBe(200);
    expect(res.body.data.mimeType).toBe("audio/webm");
    expect(res.body.data.sizeBytes).toBe(50_000);
    expect(res.body.data.width).toBeNull();
    expect(res.body.data.height).toBeNull();
  });

  it("bad mime → 422 ATTACHMENT_BAD_MIME", async () => {
    const { aToken } = await seedTwoUsers();
    const res = await request(app)
      .post("/chat/uploads")
      .set("Authorization", `Bearer ${aToken}`)
      .attach("file", Buffer.from("hello,world\n"), {
        filename: "data.csv",
        contentType: "text/csv",
      });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("ATTACHMENT_BAD_MIME");
  });
});

describe("Story 12.5 — POST /chat/conversations/:id/messages with attachment", () => {
  it("AC1 — uploaded URL embeds in the message + persists on the row", async () => {
    const { aToken, bId } = await seedTwoUsers();
    const convoId = await startDirect(aToken, bId);
    const upload = await request(app)
      .post("/chat/uploads")
      .set("Authorization", `Bearer ${aToken}`)
      .attach("file", Buffer.alloc(1024, 0xab), {
        filename: "screenshot.png",
        contentType: "image/png",
      });
    expect(upload.status).toBe(200);

    const send = await request(app)
      .post(`/chat/conversations/${convoId}/messages`)
      .set("Authorization", `Bearer ${aToken}`)
      .send({
        body: "check this out",
        attachmentUrl: upload.body.data.url,
        attachmentMimeType: upload.body.data.mimeType,
        attachmentName: upload.body.data.name,
        attachmentSizeBytes: upload.body.data.sizeBytes,
        attachmentWidth: upload.body.data.width,
        attachmentHeight: upload.body.data.height,
      });
    expect(send.status).toBe(201);
    expect(send.body.data.attachmentUrl).toBe(upload.body.data.url);
    expect(send.body.data.attachmentMimeType).toBe("image/png");
    expect(send.body.data.attachmentName).toBe("screenshot.png");
    expect(send.body.data.attachmentSizeBytes).toBe(1024);
    expect(send.body.data.attachmentWidth).toBe(50);
    expect(send.body.data.attachmentHeight).toBe(50);

    const row = await rawPrisma().message.findUnique({
      where: { id: send.body.data.id as string },
    });
    expect(row?.attachmentUrl).toBe(upload.body.data.url);
    expect(row?.attachmentName).toBe("screenshot.png");
  });

  it("attachment-only message (empty body) is allowed", async () => {
    const { aToken, bId } = await seedTwoUsers();
    const convoId = await startDirect(aToken, bId);
    const send = await request(app)
      .post(`/chat/conversations/${convoId}/messages`)
      .set("Authorization", `Bearer ${aToken}`)
      .send({
        attachmentUrl: "https://res.cloudinary.test/x.png",
        attachmentMimeType: "image/png",
        attachmentName: "x.png",
        attachmentSizeBytes: 100,
      });
    expect(send.status).toBe(201);
    expect(send.body.data.body).toBe("");
    expect(send.body.data.attachmentUrl).toBe("https://res.cloudinary.test/x.png");
  });

  it("neither body nor attachment → 400", async () => {
    const { aToken, bId } = await seedTwoUsers();
    const convoId = await startDirect(aToken, bId);
    const res = await request(app)
      .post(`/chat/conversations/${convoId}/messages`)
      .set("Authorization", `Bearer ${aToken}`)
      .send({});
    expect(res.status).toBe(400);
  });

  it("attachment URL without other fields → 400", async () => {
    const { aToken, bId } = await seedTwoUsers();
    const convoId = await startDirect(aToken, bId);
    const res = await request(app)
      .post(`/chat/conversations/${convoId}/messages`)
      .set("Authorization", `Bearer ${aToken}`)
      .send({
        attachmentUrl: "https://res.cloudinary.test/x.png",
        // missing mimeType / name / sizeBytes
      });
    expect(res.status).toBe(400);
  });
});
