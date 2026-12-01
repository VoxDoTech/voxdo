import { type Database, Folder, Note } from "@voxdo/db";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

/** Transport-friendly ISO timestamp accepted by the task procedures. */
export const isoDateTime = z
  .string()
  .max(64)
  .refine((value) => !Number.isNaN(Date.parse(value)), {
    message: "Некорректная дата",
  });

export function folderBelongsToUser(
  db: Database,
  folderId: string,
  userId: string,
) {
  return db.query.Folder.findFirst({
    where: and(eq(Folder.id, folderId), eq(Folder.userId, userId)),
  });
}

export function noteBelongsToUser(
  db: Database,
  noteId: string,
  userId: string,
) {
  return db.query.Note.findFirst({
    where: and(eq(Note.id, noteId), eq(Note.userId, userId)),
  });
}
