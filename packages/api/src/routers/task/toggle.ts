import { Task } from "@voxdo/db";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { protectedProcedure } from "../../orpc";

/**
 * Mark a task completed or return it to active — owner only.
 *
 * @example client.task.toggle({ id, completed: true })
 */
export const toggle = protectedProcedure
  .errors({
    NOT_FOUND: { message: "Дело не найдено" },
  })
  .input(z.object({ id: z.uuid(), completed: z.boolean() }))
  .handler(async ({ context, input, errors }) => {
    const [task] = await context.db
      .update(Task)
      .set({ completedAt: input.completed ? new Date() : null })
      .where(
        and(eq(Task.id, input.id), eq(Task.userId, context.session.user.id)),
      )
      .returning();
    if (!task) throw errors.NOT_FOUND();
    return task;
  });
