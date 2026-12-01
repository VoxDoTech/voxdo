import { Task } from "@voxdo/db";
import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";

import { protectedProcedure } from "../../orpc";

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
    return context.db
      .select()
      .from(Task)
      .where(
        and(
          eq(Task.userId, context.session.user.id),
          input.includeCompleted ? undefined : isNull(Task.completedAt),
        ),
      )
      .orderBy(
        sql`case when ${Task.completedAt} is null then 0 else 1 end`,
        sql`case when ${Task.dueAt} is null then 1 else 0 end`,
        asc(Task.dueAt),
        desc(Task.createdAt),
      )
      .limit(input.limit)
      .offset(input.offset);
  });
