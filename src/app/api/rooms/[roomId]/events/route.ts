import { NextRequest } from "next/server";
import {
  isValidId,
  subscribeToRoom,
  unsubscribeFromRoom,
  verifySessionToken,
} from "@/lib/roomStore";
import type { ParticipantState, ServerSSEEvent } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ roomId: string }> }
) {
  const { roomId } = await context.params;
  const searchParams = request.nextUrl.searchParams;
  const participantId = (searchParams.get("participantId") ?? "").trim();
  const sessionToken = (searchParams.get("sessionToken") ?? "").trim();
  const audioEnabled = searchParams.get("audio") !== "false";
  const videoEnabled = searchParams.get("video") !== "false";

  if (!isValidId(roomId) || !isValidId(participantId)) {
    return new Response("Invalid roomId or participantId", { status: 400 });
  }

  const session = verifySessionToken(sessionToken, roomId, participantId);
  if (!session) {
    return new Response("Unauthorized room session", { status: 401 });
  }

  const encoder = new TextEncoder();
  let heartbeat: ReturnType<typeof setInterval> | null = null;
  let recycleTimer: ReturnType<typeof setTimeout> | null = null;
  let closed = false;

  const cleanup = () => {
    if (closed) return;
    closed = true;
    if (heartbeat) clearInterval(heartbeat);
    if (recycleTimer) clearTimeout(recycleTimer);
    unsubscribeFromRoom(roomId, participantId);
  };

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode("retry: 1500\n\n"));

      const send = (event: ServerSSEEvent) => {
        if (closed) return;
        const line = `data: ${JSON.stringify(event)}\n\n`;
        controller.enqueue(encoder.encode(line));
      };

      const participant: ParticipantState = {
        id: participantId,
        userId: session.userId,
        name: session.userName,
        picture: session.userPicture,
        audioEnabled,
        videoEnabled,
        screenSharing: false,
        handRaised: false,
      };

      subscribeToRoom(roomId, participant, session.userId, send);

      heartbeat = setInterval(() => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(": keepalive\n\n"));
        } catch {
          cleanup();
        }
      }, 15000);

      // Recycle cleanly before Vercel 60s function timeout so clients do not hit ERR_CONNECTION_RESET
      if (process.env.VERCEL === "1") {
        recycleTimer = setTimeout(() => {
          if (closed) return;
          try {
            send({ kind: "reconnect" });
          } catch {
            // Stream already closed
          }
          cleanup();
          try {
            controller.close();
          } catch {
            // Stream already closed
          }
        }, 45_000);
      }

      request.signal.addEventListener("abort", () => {
        cleanup();
        try {
          controller.close();
        } catch {
          // Stream already closed
        }
      });
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
