import { Task } from "@voxdo/db";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { protectedProcedure } from "../../orpc";

function timestamp(value: Date | string | null): number {
  return value ? new Date(value).getTime() : Number.MAX_SAFE_INTEGER;
}

/**
 * List the current user's tasks. Active tasks come first, then completed ones;
 * inside both groups dated tasks are sorted by deadline.
 *
 * @example client.task.list({ includeCompleted: true })
 */
export const list = protectedProcedure
  .input(
    z.object({
      includeCompleted: z.boolean().default(true),
      limit: z.number().min(1).max(500).default(200),
      offset: z.number().min(0).default(0),
    }),
  )
  .handler(async ({ context, input }) => {
    const rows = await context.db.query.Task.findMany({
      where: eq(Task.userId, context.session.user.id),
      limit: input.limit + input.offset,
      orderBy: (tasks, { desc }) => [desc(tasks.createdAt)],
    });

    const visible = input.includeCompleted
      ? rows
      : rows.filter((task) => !task.completedAt);

    return visible
      .sort((left, right) => {
        const completed =
          Number(Boolean(left.completedAt)) -
          Number(Boolean(right.completedAt));
        if (completed !== 0) return completed;
        const due = timestamp(left.dueAt) - timestamp(right.dueAt);
        if (due !== 0) return due;
        return timestamp(right.createdAt) - timestamp(left.createdAt);
      })
      .slice(input.offset, input.offset + input.limit);
  });
