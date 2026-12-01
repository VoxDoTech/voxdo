import { task } from "@trigger.dev/sdk";
import { deleteFromS3 } from "@voxdo/storage";

/**
 * Deletes a voice note's recording from S3 after the note row is gone.
 *
 * Enqueue it through `dispatchAudioDeletion` from `@voxdo/jobs`, which
 * deletes inline when Trigger.dev isn't configured.
 */
export const deleteAudioTask = task({
  id: "delete-note-audio",
  retry: {
    maxAttempts: 6,
    factor: 2,
    maxTimeoutInMs: 300_000,
  },
  maxDuration: 60,
  run: async ({ audioKey }: { audioKey: string }) => {
    await deleteFromS3(audioKey);
    return { audioKey };
  },
});
