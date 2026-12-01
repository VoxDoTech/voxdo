import { appRouter, createORPCContext } from "@voxdo/api";
import { logger } from "@voxdo/config";
import { onError } from "@orpc/server";
import { RPCHandler } from "@orpc/server/fetch";
import { after } from "next/server";
import { handleCorsPreflight, withCors } from "~/lib/cors";

const handler = new RPCHandler(appRouter, {
  interceptors: [
    onError((error) => {
      logger.error("orpc.handler_error", error);
    }),
  ],
});

async function handleRequest(request: Request) {
  const preflight = handleCorsPreflight(request);
  if (preflight) return preflight;

  const { auth } = await import("~/auth/server");

  const session = await auth.api.getSession({ headers: request.headers });

  const { response } = await handler.handle(request, {
    prefix: "/api/orpc",
    context: createORPCContext({
      headers: request.headers,
      session,
      // Keeps inline background work (e.g. transcription fallback) alive
      // past the response on serverless; no-op outside a request.
      defer: (promise) => {
        try {
          after(promise);
        } catch {
          void promise;
        }
      },
    }),
  });

  return withCors(
    request,
    response ?? new Response("Not found", { status: 404 }),
  );
}

export const HEAD = handleRequest;
export const GET = handleRequest;
export const POST = handleRequest;
export const PUT = handleRequest;
export const PATCH = handleRequest;
export const DELETE = handleRequest;
export const OPTIONS = handleRequest;
