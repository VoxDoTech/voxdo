import { task } from "@trigger.dev/sdk";

import { type TranscribeNoteInput, transcribeNote } from "../transcription";

/** Total attempts; `error` is only written on the last one. */
const MAX_ATTEMPTS = 4;

/**
 * Transcribes a voice note's audio via the self-hosted GigaAM service and
 * writes the transcript back to the note row.
 *
 * Enqueue it through `dispatchTranscription` from `@voxdo/jobs`, which runs
 * the same logic inline when Trigger.dev isn't configured.
 */
export const transcribeAudioTask = task({
  id: "transcribe-audio",
  retry: {
    maxAttempts: MAX_ATTEMPTS,
    factor: 2,
    maxTimeoutInMs: 120_000,
  },
  // Transcription of long memos can take a while on CPU.
  maxDuration: 15 * 60,
  run: async (input: TranscribeNoteInput, { ctx }) => {
    return transcribeNote(input, {
      finalAttempt: ctx.attempt.number >= MAX_ATTEMPTS,
    });
  },
});
