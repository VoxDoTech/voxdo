import { eq, Note, user } from "@voxdo/db";
import { dispatchAudioDeletion } from "@voxdo/jobs";
import { z } from "zod";

import { adminProcedure } from "../../../orpc";

/**
 * Delete a user account and all cascaded data. Voice-note recordings are
 * removed from S3 through retryable cleanup tasks so they don't leak storage.
 * Admins cannot delete their own account from the admin panel.
 *
 * @example client.admin.users.delete({ id: "user-id" })
 */
export const deleteUser = adminProcedure
  .errors({
    NOT_FOUND: { message: "Пользователь не найден" },
    BAD_REQUEST: { message: "Нельзя удалить собственный аккаунт" },
  })
  .input(z.object({ id: z.string().min(1) }))
  .handler(async ({ context, input, errors }) => {
    if (input.id === context.session.user.id) {
      throw errors.BAD_REQUEST();
    }

    const notes = await context.db
      .select({ audioKey: Note.audioKey })
      .from(Note)
      .where(eq(Note.userId, input.id));

    const [deleted] = await context.db
      .delete(user)
      .where(eq(user.id, input.id))
      .returning({ id: user.id });
    if (!deleted) throw errors.NOT_FOUND();

    const audioKeys = notes.flatMap((note) =>
      note.audioKey ? [note.audioKey] : [],
    );
    await Promise.all(audioKeys.map((key) => dispatchAudioDeletion(key)));

    return { ok: true };
  });
