/**
 * Trigger.dev task declarations (`@acme/jobs/workflows`).
 *
 * These modules pull in the task runtime dependencies (`@acme/db`,
 * `@acme/storage`, `@acme/emails`). App code should go through `@acme/jobs`
 * instead, which triggers tasks by id with type-only imports.
 */

export type { TranscribeNoteInput } from "../transcription";
export { deleteAudioTask } from "./delete-audio";
export { sendEmailTask } from "./send-email";
export { transcribeAudioTask } from "./transcribe-audio";
