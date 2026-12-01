import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { Note } from "@voxdo/db";
import { call } from "@orpc/server";
import { eq } from "drizzle-orm";

import { createSession, setupTestApi } from "../../../test/helpers";
import { noteRouter } from ".";

let api: Awaited<ReturnType<typeof setupTestApi>>;

beforeAll(async () => {
  api = await setupTestApi();
});
afterAll(() => api.close());

describe("note.createVoice", () => {
  it("returns the existing note for a repeated clientUploadId", async () => {
    const session = await createSession(api.db);
    const clientUploadId = crypto.randomUUID();
    const [existing] = await api.db
      .insert(Note)
      .values({
        userId: session.user.id,
        kind: "voice",
        status: "processing",
        clientUploadId,
      })
      .returning();
    if (!existing) throw new Error("Failed to insert test note");

    const result = await call(
      noteRouter.createVoice,
      {
        audioBase64: Buffer.from("retry").toString("base64"),
        mimeType: "audio/webm",
        clientUploadId,
      },
      { context: api.context(session) },
    );

    expect(result.id).toBe(existing.id);
    const rows = await api.db
      .select({ id: Note.id })
      .from(Note)
      .where(eq(Note.clientUploadId, clientUploadId));
    expect(rows).toHaveLength(1);
  });

  it("enforces clientUploadId uniqueness per user", async () => {
    const session = await createSession(api.db);
    const clientUploadId = crypto.randomUUID();
    const values = {
      userId: session.user.id,
      kind: "voice",
      status: "processing",
      clientUploadId,
    };
    await api.db.insert(Note).values(values);

    await expect(
      Promise.resolve(api.db.insert(Note).values(values)),
    ).rejects.toThrow();
  });
});
