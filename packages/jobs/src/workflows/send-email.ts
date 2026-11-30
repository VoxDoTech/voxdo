import { sendTemplateEmail, type TemplateEmail } from "@acme/emails";
import { task } from "@trigger.dev/sdk";

/**
 * Sends a template email from Trigger.dev, with retries.
 *
 * Enqueue it through `dispatchEmail` from `@acme/jobs`, which falls back to
 * sending inline when Trigger.dev isn't configured.
 */
export const sendEmailTask = task({
  id: "send-email",
  retry: {
    maxAttempts: 6,
    factor: 2,
    maxTimeoutInMs: 300_000,
  },
  maxDuration: 30,
  run: async (input: TemplateEmail) => {
    await sendTemplateEmail(input);

    return { template: input.template, recipients: input.to.length };
  },
});
