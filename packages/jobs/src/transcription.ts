import { env, logger } from "@voxdo/config";
import { getDb, Note } from "@voxdo/db";
import { downloadFromS3 } from "@voxdo/storage";
import { eq, sql } from "drizzle-orm";

export interface TranscribeNoteInput {
  noteId: string;
  audioKey: string;
}

export interface TranscribeNoteOptions {
  /**
   * Whether this is the last attempt. While retries remain the note stays
   * `processing` so clients keep polling; `error` is only written once no
   * retry can still succeed. Defaults to `true` (inline execution has no
   * retries).
   */
  finalAttempt?: boolean;
}

interface GigaAmSegment {
  text?: string;
}

interface GigaAmErrorBody {
  detail?: string;
  error?: string | { message?: string };
  message?: string;
}

interface GigaAmResponse extends GigaAmErrorBody {
  success?: boolean;
  segments?: GigaAmSegment[];
}

interface GigaAmStartResponse extends GigaAmErrorBody {
  task_id?: string;
}

interface GigaAmTaskResponse extends GigaAmErrorBody {
  status?: string;
  result?: GigaAmResponse;
}

/** Upper bound for one transcription — long memos on CPU are slow. */
const GIGA_AM_TIMEOUT_MS = 10 * 60 * 1000;
const GIGA_AM_POLL_INTERVAL_MS = 2_000;
const GIGA_AM_POLL_REQUEST_TIMEOUT_MS = 10_000;

function errorMessage(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && "message" in value) {
    const message = (value as { message?: unknown }).message;
    if (typeof message === "string") return message;
  }
  return undefined;
}

function gigaAmError(body: GigaAmErrorBody | null, fallback: string): string {
  return body?.detail ?? errorMessage(body?.error) ?? body?.message ?? fallback;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Downloads the recording from S3, sends it to the GigaAM
 * `/api/transcribe-async` endpoint, polls the task result and writes the
 * transcript back to the note. Shared by the Trigger.dev task and the inline
 * fallback — safe to call from `@voxdo/jobs` without a Trigger.dev key.
 */
export async function transcribeNote(
  input: TranscribeNoteInput,
  opts: TranscribeNoteOptions = {},
): Promise<{
  noteId: string;
  chars: number;
}> {
  const finalAttempt = opts.finalAttempt ?? true;
  const baseUrl = env.GIGA_AM_URL;
  if (!baseUrl) {
    await fail(input.noteId, "GIGA_AM_URL is not configured", finalAttempt);
    throw new Error("GIGA_AM_URL is not configured");
  }

  try {
    const audio = await downloadFromS3(input.audioKey);
    const form = new FormData();
    form.append(
      "file",
      new Blob([new Uint8Array(audio)], {
        type: "application/octet-stream",
      }),
      input.audioKey.split("/").pop() ?? "audio.webm",
    );
    form.append("filename", input.audioKey.split("/").pop() ?? "audio.webm");

    const apiBase = baseUrl.replace(/\/$/, "");
    const failWith = async (message: string): Promise<never> => {
      await fail(input.noteId, message, finalAttempt);
      throw new Error(`Transcription failed: ${message}`);
    };

    const res = await fetch(`${apiBase}/api/transcribe-async`, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(GIGA_AM_TIMEOUT_MS),
    });
    const body = (await res
      .json()
      .catch(() => null)) as GigaAmStartResponse | null;

    if (!res.ok || !body?.task_id) {
      const message = gigaAmError(body, `GigaAM responded ${res.status}`);
      await fail(input.noteId, message, finalAttempt);
      throw new Error(`Transcription failed: ${message}`);
    }

    const taskId = body.task_id;
    const deadline = Date.now() + GIGA_AM_TIMEOUT_MS;
    let segments: GigaAmSegment[] = [];

    for (;;) {
      const remainingMs = deadline - Date.now();
      if (remainingMs <= 0) {
        throw new Error(
          `GigaAM transcription timed out after ${GIGA_AM_TIMEOUT_MS}ms`,
        );
      }

      let pollRes: Response;
      try {
        pollRes = await fetch(
          `${apiBase}/api/tasks/${encodeURIComponent(taskId)}/result`,
          { signal: AbortSignal.timeout(GIGA_AM_POLL_REQUEST_TIMEOUT_MS) },
        );
      } catch {
        await sleep(Math.min(GIGA_AM_POLL_INTERVAL_MS, remainingMs));
        continue;
      }

      const task = (await pollRes
        .json()
        .catch(() => null)) as GigaAmTaskResponse | null;

      if (!pollRes.ok) {
        await failWith(
          gigaAmError(task, `GigaAM polling responded ${pollRes.status}`),
        );
      }

      if (task?.status === "completed") {
        const result = task.result;
        if (!result?.success) {
          await failWith(
            gigaAmError(
              result ?? task,
              "GigaAM completed without a transcription result",
            ),
          );
        } else {
          segments = result.segments ?? [];
          break;
        }
      } else if (task?.status === "failed") {
        await failWith(gigaAmError(task, "GigaAM transcription failed"));
      } else if (task?.status !== "pending" && task?.status !== "processing") {
        await failWith(
          `GigaAM returned an unexpected task status: ${task?.status ?? "missing"}`,
        );
      }

      await sleep(
        Math.min(GIGA_AM_POLL_INTERVAL_MS, Math.max(deadline - Date.now(), 1)),
      );
    }

    const transcript = segments
      .map((s) => s.text?.trim())
      .filter(Boolean)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();

    // Fill `content`/`title` only where the user hasn't typed anything —
    // edits made while the note was `processing` must survive the write.
    await getDb()
      .update(Note)
      .set({
        status: "ready",
        errorMessage: null,
        content: sql`CASE WHEN btrim(${Note.content}) = '' THEN ${transcript} ELSE ${Note.content} END`,
        // Auto-title voice notes from the first words of the transcript.
        title: sql`CASE WHEN (${Note.title} IS NULL OR ${Note.title} = '') AND ${transcript} <> '' THEN ${transcript.slice(0, 80)} ELSE ${Note.title} END`,
      })
      .where(eq(Note.id, input.noteId));

    logger.info("jobs.transcription_done", {
      noteId: input.noteId,
      chars: transcript.length,
    });
    return { noteId: input.noteId, chars: transcript.length };
  } catch (error) {
    // fail already ran for API failures; cover network/S3 errors too.
    if (
      error instanceof Error &&
      !error.message.startsWith("Transcription failed") &&
      error.message !== "GIGA_AM_URL is not configured"
    ) {
      await fail(input.noteId, error.message, finalAttempt).catch(
        () => undefined,
      );
    }
    throw error;
  }
}

/**
 * Marks the note failed — but only on the final attempt. Earlier failures
 * leave the note `processing` so the UI keeps polling through Trigger.dev
 * retries.
 */
async function fail(
  noteId: string,
  message: string,
  finalAttempt: boolean,
): Promise<void> {
  if (!finalAttempt) {
    logger.warn("jobs.transcription_retry", { noteId, error: message });
    return;
  }
  await markError(noteId, message);
}

async function markError(noteId: string, message: string): Promise<void> {
  await getDb()
    .update(Note)
    .set({ status: "error", errorMessage: message.slice(0, 1000) })
    .where(eq(Note.id, noteId));
  logger.warn("jobs.transcription_failed", { noteId, error: message });
}
