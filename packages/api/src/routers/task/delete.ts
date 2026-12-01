import { Task } from "@voxdo/db";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { protectedProcedure } from "../../orpc";

/** Delete a task — owner only. */
export const deleteTask = protectedProcedure
  .errors({
    NOT_FOUND: { message: "Дело не найдено" },
  })
  .input(z.object({ id: z.uuid() }))
  .handler(async ({ context, input, errors }) => {
    const [deleted] = await context.db
      .delete(Task)
      .where(
        and(eq(Task.id, input.id), eq(Task.userId, context.session.user.id)),
      )
      .returning({ id: Task.id });
    if (!deleted) throw errors.NOT_FOUND();
    return { ok: true };
  });
