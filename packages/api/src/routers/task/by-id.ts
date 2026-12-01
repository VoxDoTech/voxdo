import { Task } from "@voxdo/db";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { protectedProcedure } from "../../orpc";

/** Fetch a single task — owner only. */
export const byId = protectedProcedure
  .errors({
    NOT_FOUND: { message: "Дело не найдено" },
  })
  .input(z.object({ id: z.uuid() }))
  .handler(async ({ context, input, errors }) => {
    const task = await context.db.query.Task.findFirst({
      where: and(
        eq(Task.id, input.id),
        eq(Task.userId, context.session.user.id),
      ),
    });
    if (!task) throw errors.NOT_FOUND();
    return task;
  });
