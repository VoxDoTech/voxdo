import { TASK_PRIORITIES, Task } from "@voxdo/db";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { protectedProcedure } from "../../orpc";
import { folderBelongsToUser, isoDateTime, noteBelongsToUser } from "./shared";

/**
 * Update task fields — owner only. Passing `null` to `dueAt`, `folderId` or
 * `noteId` clears that value.
 */
export const update = protectedProcedure
  .errors({
    NOT_FOUND: { message: "Дело не найдено" },
    BAD_REQUEST: { message: "Папка или заметка не найдена" },
  })
  .input(
    z.object({
      id: z.uuid(),
      title: z.string().trim().min(1).max(256).optional(),
      details: z.string().max(10_000).optional(),
      priority: z.enum(TASK_PRIORITIES).optional(),
      dueAt: isoDateTime.nullish(),
      allDay: z.boolean().optional(),
      folderId: z.uuid().nullish(),
      noteId: z.uuid().nullish(),
    }),
  )
  .handler(async ({ context, input, errors }) => {
    const existing = await context.db.query.Task.findFirst({
      where: and(
        eq(Task.id, input.id),
        eq(Task.userId, context.session.user.id),
      ),
    });
    if (!existing) throw errors.NOT_FOUND();

    if (input.folderId) {
      const folder = await folderBelongsToUser(
        context.db,
        input.folderId,
        context.session.user.id,
      );
      if (!folder) throw errors.BAD_REQUEST();
    }
    if (input.noteId) {
      const note = await noteBelongsToUser(
        context.db,
        input.noteId,
        context.session.user.id,
      );
      if (!note) throw errors.BAD_REQUEST();
    }

    const patch: Partial<typeof Task.$inferInsert> = {};
    if (input.title !== undefined) patch.title = input.title;
    if (input.details !== undefined) patch.details = input.details;
    if (input.priority !== undefined) patch.priority = input.priority;
    if (input.dueAt !== undefined) {
      patch.dueAt = input.dueAt ? new Date(input.dueAt) : null;
    }
    if (input.allDay !== undefined) patch.allDay = input.allDay;
    if (input.folderId !== undefined) patch.folderId = input.folderId;
    if (input.noteId !== undefined) patch.noteId = input.noteId;

    const [task] = await context.db
      .update(Task)
      .set(patch)
      .where(eq(Task.id, input.id))
      .returning();
    if (!task) throw errors.NOT_FOUND();
    return task;
  });
