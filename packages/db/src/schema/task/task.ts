import { sql } from "drizzle-orm";
import { index, pgTable } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

import { user } from "../auth/user";
import { Folder } from "../note/folder";
import { Note } from "../note/note";

export const TASK_PRIORITIES = ["normal", "important"] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

/**
 * A concrete action extracted from or attached to a note.
 *
 * `dueAt` is the user's deadline; `allDay` distinguishes date-only items
 * (shown without a clock time) from precise appointments. Completion is
 * derived from `completedAt`, so completed tasks keep the exact moment.
 */
export const Task = pgTable(
  "tasks",
  (t) => ({
    id: t.uuid().notNull().primaryKey().defaultRandom(),
    userId: t
      .text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    noteId: t.uuid().references(() => Note.id, { onDelete: "set null" }),
    folderId: t.uuid().references(() => Folder.id, { onDelete: "set null" }),
    title: t.varchar({ length: 256 }).notNull(),
    details: t.text().notNull().default(""),
    priority: t.varchar({ length: 16 }).notNull().default("normal"),
    dueAt: t.timestamp({ withTimezone: true }),
    allDay: t.boolean().notNull().default(true),
    completedAt: t.timestamp({ withTimezone: true }),
    createdAt: t.timestamp({ withTimezone: true }).defaultNow().notNull(),
    updatedAt: t
      .timestamp({ mode: "date", withTimezone: true })
      .$onUpdateFn(() => sql`now()`),
  }),
  (table) => [
    index("tasks_user_due_at_idx").on(table.userId, table.dueAt),
    index("tasks_user_completed_at_idx").on(table.userId, table.completedAt),
  ],
);

export const CreateTaskSchema = createInsertSchema(Task, {
  title: z.string().min(1).max(256),
  details: z.string().max(10_000),
  priority: z.enum(TASK_PRIORITIES),
})
  .omit({
    id: true,
    createdAt: true,
    updatedAt: true,
  })
  .extend({
    userId: z.string(),
  });
