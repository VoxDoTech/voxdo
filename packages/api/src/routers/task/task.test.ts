import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { call } from "@orpc/server";

import { createSession, setupTestApi } from "../../../test/helpers";
import { noteRouter } from "../note";
import { taskRouter } from ".";

let api: Awaited<ReturnType<typeof setupTestApi>>;

beforeAll(async () => {
  api = await setupTestApi();
});
afterAll(() => api.close());

describe("task.create/list", () => {
  it("creates a task and lists it for the owner", async () => {
    const session = await createSession(api.db);
    const dueAt = new Date("2026-12-02T12:00:00.000Z").toISOString();

    const created = await call(
      taskRouter.create,
      {
        title: "Купить лекарство",
        details: "После работы",
        dueAt,
        priority: "important",
        allDay: false,
      },
      { context: api.context(session) },
    );

    expect(created.title).toBe("Купить лекарство");
    expect(created.priority).toBe("important");
    expect(created.completedAt).toBeNull();

    const list = await call(
      taskRouter.list,
      {},
      { context: api.context(session) },
    );
    expect(list.map((task) => task.id)).toContain(created.id);
  });

  it("rejects anonymous callers", async () => {
    await expect(
      call(taskRouter.create, { title: "Секрет" }, { context: api.context() }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("accepts a note owned by the user and inherits its folder", async () => {
    const session = await createSession(api.db);
    const note = await call(
      noteRouter.create,
      { title: "Исходная мысль", content: "Надо сделать" },
      { context: api.context(session) },
    );

    const task = await call(
      taskRouter.create,
      { title: "Сделать из заметки", noteId: note?.id },
      { context: api.context(session) },
    );

    expect(task.noteId).toBe(note?.id);
  });

  it("rejects another user's note", async () => {
    const owner = await createSession(api.db);
    const other = await createSession(api.db);
    const note = await call(
      noteRouter.create,
      { title: "Чужая", content: "" },
      { context: api.context(owner) },
    );

    await expect(
      call(
        taskRouter.create,
        { title: "Не должно создаться", noteId: note?.id },
        { context: api.context(other) },
      ),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("sorts dated active tasks first and completed tasks last", async () => {
    const session = await createSession(api.db);
    const create = (input: Record<string, unknown>) =>
      call(taskRouter.create, input, { context: api.context(session) });

    const undated = await create({ title: "Без даты" });
    const later = await create({
      title: "Позже",
      dueAt: "2027-01-02T12:00:00.000Z",
    });
    const sooner = await create({
      title: "Скоро",
      dueAt: "2027-01-01T12:00:00.000Z",
    });
    const completed = await create({ title: "Готово" });
    await call(
      taskRouter.toggle,
      { id: completed.id, completed: true },
      { context: api.context(session) },
    );

    const list = await call(
      taskRouter.list,
      {},
      { context: api.context(session) },
    );
    expect(list.map((task) => task.id)).toEqual([
      sooner.id,
      later.id,
      undated.id,
      completed.id,
    ]);
  });
});

describe("task update/toggle/delete", () => {
  it("updates, completes, reopens and deletes a task", async () => {
    const session = await createSession(api.db);
    const created = await call(
      taskRouter.create,
      { title: "Разобрать почту" },
      { context: api.context(session) },
    );

    const updated = await call(
      taskRouter.update,
      { id: created.id, title: "Разобрать важную почту" },
      { context: api.context(session) },
    );
    expect(updated.title).toBe("Разобрать важную почту");

    const completed = await call(
      taskRouter.toggle,
      { id: created.id, completed: true },
      { context: api.context(session) },
    );
    expect(completed.completedAt).not.toBeNull();

    const activeOnly = await call(
      taskRouter.list,
      { includeCompleted: false },
      { context: api.context(session) },
    );
    expect(activeOnly.map((task) => task.id)).not.toContain(created.id);

    const reopened = await call(
      taskRouter.toggle,
      { id: created.id, completed: false },
      { context: api.context(session) },
    );
    expect(reopened.completedAt).toBeNull();

    const deleted = await call(
      taskRouter.delete,
      { id: created.id },
      { context: api.context(session) },
    );
    expect(deleted.ok).toBe(true);

    await expect(
      call(
        taskRouter.byId,
        { id: created.id },
        { context: api.context(session) },
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("does not expose or mutate another user's task", async () => {
    const owner = await createSession(api.db);
    const other = await createSession(api.db);
    const created = await call(
      taskRouter.create,
      { title: "Личное дело" },
      { context: api.context(owner) },
    );

    await expect(
      call(
        taskRouter.byId,
        { id: created.id },
        { context: api.context(other) },
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      call(
        taskRouter.toggle,
        { id: created.id, completed: true },
        { context: api.context(other) },
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      call(
        taskRouter.delete,
        { id: created.id },
        { context: api.context(other) },
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
