import { logger } from "@voxdo/config";
import { and, eq, getDb, Note } from "@voxdo/db";
import { downloadFromS3 } from "@voxdo/storage";
import { handleCorsPreflight, withCors } from "~/lib/cors";

/**
 * Authenticated audio stream for a voice note.
 *
 * The mobile app cannot use presigned storage URLs reliably: in local dev
 * the presigned host is MinIO on the dev machine's localhost (unreachable
 * from a phone or emulator), and `<audio>` elements cannot send the bearer
 * token anyway. Instead the app fetches this endpoint with its bearer
 * token and plays the bytes from a blob URL. Works for cookies too, so the
 * web app can use it as well.
 */

async function handleGet(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const preflight = handleCorsPreflight(request);
  if (preflight) return preflight;

  const { auth } = await import("~/auth/server");
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) {
    return withCors(
      request,
      Response.json({ error: "unauthorized" }, { status: 401 }),
    );
  }

  const { id } = await params;
  const note = await getDb().query.Note.findFirst({
    where: and(eq(Note.id, id), eq(Note.userId, session.user.id)),
  });
  if (!note?.audioKey) {
    return withCors(
      request,
      Response.json({ error: "audio_not_found" }, { status: 404 }),
    );
  }

  try {
    const audio = await downloadFromS3(note.audioKey);
    return withCors(
      request,
      new Response(new Uint8Array(audio), {
        headers: {
          "content-type": note.audioMimeType ?? "application/octet-stream",
          "content-length": String(audio.length),
          // Private per-user data: the WebView may cache it in-memory, but
          // shared caches must not.
          "cache-control": "private, no-store",
        },
      }),
    );
  } catch (error) {
    logger.error("note_audio.stream_failed", error, { noteId: note.id });
    return withCors(
      request,
      Response.json({ error: "audio_unavailable" }, { status: 502 }),
    );
  }
}

export const GET = handleGet;
export const OPTIONS = (request: Request) =>
  handleCorsPreflight(request) ?? new Response(null, { status: 204 });
