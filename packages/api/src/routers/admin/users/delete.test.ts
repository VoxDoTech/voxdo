import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { call } from "@orpc/server";
import { eq, Folder, Note, user } from "@voxdo/db";

import { createSession, setupTestApi } from "../../../../test/helpers";
import { adminUsersRouter } from ".";

let api: Awaited<ReturnType<typeof setupTestApi>>;

beforeAll(async () => {
  api = await setupTestApi();
});
afterAll(() => api.close());

describe("admin.users.delete", () => {
  it("rejects non-admin callers", async () => {
    const caller = await createSession(api.db, { role: "user" });

    const promise = call(
      adminUsersRouter.delete,
      { id: crypto.randomUUID() },
      { context: api.context(caller) },
    );

    await expect(promise).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("rejects deleting the caller's own account", async () => {
    const admin = await createSession(api.db, { role: "admin" });

    const promise = call(
      adminUsersRouter.delete,
      { id: admin.user.id },
      { context: api.context(admin) },
    );

    await expect(promise).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("returns NOT_FOUND for a missing user", async () => {
    const admin = await createSession(api.db, { role: "admin" });

    const promise = call(
      adminUsersRouter.delete,
      { id: crypto.randomUUID() },
      { context: api.context(admin) },
    );

    await expect(promise).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("deletes the user and cascaded notes and folders", async () => {
    const admin = await createSession(api.db, { role: "admin" });
    const target = await createSession(api.db, { role: "user" });
    const other = await createSession(api.db, { role: "user" });

    const [folder] = await api.db
      .insert(Folder)
      .values({ userId: target.user.id, name: "Target folder" })
      .returning();
    if (!folder) throw new Error("Failed to insert test folder");

    await api.db.insert(Note).values({
      userId: target.user.id,
      folderId: folder.id,
      title: "Target note",
      content: "note contents",
    });
    await api.db.insert(Note).values({
      userId: other.user.id,
      title: "Other note",
      content: "must stay",
    });

    const result = await call(
      adminUsersRouter.delete,
      { id: target.user.id },
      { context: api.context(admin) },
    );

    expect(result).toEqual({ ok: true });
    expect(
      await api.db.query.user.findFirst({
        where: eq(user.id, target.user.id),
      }),
    ).toBeUndefined();
    expect(
      await api.db.query.Note.findFirst({
        where: eq(Note.userId, target.user.id),
      }),
    ).toBeUndefined();
    expect(
      await api.db.query.Folder.findFirst({
        where: eq(Folder.userId, target.user.id),
      }),
    ).toBeUndefined();
    expect(
      await api.db.query.Note.findFirst({
        where: eq(Note.userId, other.user.id),
      }),
    ).toMatchObject({ title: "Other note" });
  });
});
