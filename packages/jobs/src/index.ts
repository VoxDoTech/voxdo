import { tasks } from "@trigger.dev/sdk";
import { env, logger } from "@voxdo/config";
import { sendTemplateEmail, type TemplateEmail } from "@voxdo/emails";
import { deleteFromS3 } from "@voxdo/storage";

import { type TranscribeNoteInput, transcribeNote } from "./transcription";
import type { deleteAudioTask } from "./workflows/delete-audio";
import type { sendEmailTask } from "./workflows/send-email";
import type { transcribeAudioTask } from "./workflows/transcribe-audio";

/**
 * App-facing entry of `@voxdo/jobs`: safe to import whether or not
 * Trigger.dev is configured. Tasks are triggered by id through the
 * Trigger.dev API (type-only imports keep the task modules — and their
 * runtime dependencies — out of the app bundle).
 */

/** Whether background work goes to Trigger.dev (TRIGGER_SECRET_KEY is set). */
export const jobsEnabled = Boolean(env.TRIGGER_SECRET_KEY);

/**
 * Sends a template email via the `send-email` Trigger.dev task (durable,
 * with retries) when Trigger.dev is configured; otherwise — or if
 * triggering fails — sends it right away in this process.
 */
export async function dispatchEmail(message: TemplateEmail): Promise<void> {
  if (jobsEnabled) {
    try {
      await tasks.trigger<typeof sendEmailTask>("send-email", message);
      return;
    } catch (error) {
      logger.warn("jobs.enqueue_failed", {
        task: "send-email",
        template: message.template,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  await sendTemplateEmail(message);
}

/**
 * Registers fire-and-forget work so the surrounding request runtime keeps
 * the process alive until it settles — Next.js `after()` on Vercel.
 * Without it the promise still runs, but a serverless function may freeze
 * after the response and never finish the work.
 */
export type DeferWork = (promise: Promise<unknown>) => void;

/**
 * Transcribes a voice note via GigaAM: through the `transcribe-audio`
 * Trigger.dev task when configured; otherwise — or if triggering fails —
 * runs the transcription right away, registered via `defer` when the caller
 * provides one (the oRPC context does inside a Next.js request).
 */
export async function dispatchTranscription(
  input: TranscribeNoteInput,
  defer?: DeferWork,
): Promise<void> {
  if (jobsEnabled) {
    try {
      await tasks.trigger<typeof transcribeAudioTask>(
        "transcribe-audio",
        input,
      );
      return;
    } catch (error) {
      logger.warn("jobs.enqueue_failed", {
        task: "transcribe-audio",
        noteId: input.noteId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  // Inline fallback is fire-and-forget for the API caller: the note row is
  // already `processing`, and failures land in `error`/`errorMessage`.
  const work = transcribeNote(input).catch((error) => {
    logger.error("jobs.transcription_inline_failed", error, {
      noteId: input.noteId,
    });
  });
  if (defer) {
    defer(work);
  } else {
    void work;
  }
}

/**
 * Deletes a voice note's recording from S3: through the `delete-note-audio`
 * Trigger.dev task (with retries) when configured; otherwise deletes it
 * right away in this process.
 */
export async function dispatchAudioDeletion(audioKey: string): Promise<void> {
  if (jobsEnabled) {
    try {
      await tasks.trigger<typeof deleteAudioTask>("delete-note-audio", {
        audioKey,
      });
      return;
    } catch (error) {
      logger.warn("jobs.enqueue_failed", {
        task: "delete-note-audio",
        audioKey,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  await deleteFromS3(audioKey).catch((error) => {
    logger.error("jobs.audio_delete_failed", error, { audioKey });
  });
}
