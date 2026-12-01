import { TASK_PRIORITIES, Task } from "@voxdo/db";
import { z } from "zod";

import { protectedProcedure } from "../../orpc";
import { folderBelongsToUser, isoDateTime, noteBelongsToUser } from "./shared";

/**
 * Create a task, optionally attached to a note and/or folder.
 *
 * @example client.task.create({ title: "Позвонить в банк", dueAt, allDay: true })
 */
export const create = protectedProcedure
  .errors({
    BAD_REQUEST: { message: "Папка или заметка не найдена" },
  })
  .input(
    z.object({
      title: z.string().trim().min(1).max(256),
      details: z.string().max(10_000).optional(),
      priority: z.enum(TASK_PRIORITIES).default("normal"),
      dueAt: isoDateTime.nullish(),
      allDay: z.boolean().default(true),
      folderId: z.uuid().nullish(),
      noteId: z.uuid().nullish(),
    }),
  )
  .handler(async ({ context, input, errors }) => {
    let folderId = input.folderId ?? null;
    if (folderId) {
      const folder = await folderBelongsToUser(
        context.db,
        folderId,
        context.session.user.id,
      );
      if (!folder) throw errors.BAD_REQUEST();
    }

    const noteId = input.noteId ?? null;
    if (noteId) {
      const note = await noteBelongsToUser(
        context.db,
        noteId,
        context.session.user.id,
      );
      if (!note) throw errors.BAD_REQUEST();
      folderId ??= note.folderId ?? null;
    }

    const [task] = await context.db
      .insert(Task)
      .values({
        userId: context.session.user.id,
        noteId,
        folderId,
        title: input.title,
        details: input.details ?? "",
        priority: input.priority,
        dueAt: input.dueAt ? new Date(input.dueAt) : null,
        allDay: input.allDay,
      })
      .returning();
    if (!task) throw new Error("Task insert returned no row");
    return task;
  });
