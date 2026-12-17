import fs from "node:fs/promises";
import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  checkRateLimit,
  getPdfFilePath,
  issuePdfOwnershipToken,
  isValidId,
  registerRoomPdf,
  sanitizeFileName,
  verifySessionToken,
} from "@/lib/roomStore";

const MAX_PDF_BYTES = 50 * 1024 * 1024; // 50 MB
const MAX_CHUNK_BYTES = 4 * 1024 * 1024; // Safe under Vercel 4.5 MB limit
const MAX_CHUNKS = 32;

export async function POST(request: NextRequest) {
  try {
    const roomId = request.headers.get("x-meet-room")?.trim() ?? "";
    const sessionToken = request.headers.get("x-meet-session")?.trim() ?? "";

    if (!sessionToken) {
      return NextResponse.json(
        { error: "Unauthorized room session" },
        { status: 401 }
      );
    }

    if (!isValidId(roomId)) {
      return NextResponse.json({ error: "Invalid roomId" }, { status: 400 });
    }

    const session = verifySessionToken(sessionToken, roomId);
    if (!session) {
      return NextResponse.json(
        { error: "Unauthorized room session" },
        { status: 401 }
      );
    }

    const uploadId = request.headers.get("x-upload-id")?.trim() ?? "";
    const chunkIndexRaw = request.headers.get("x-chunk-index");
    const totalChunksRaw = request.headers.get("x-total-chunks");

    // Chunked binary upload path (supports files > 4.5 MB on Vercel serverless)
    if (uploadId && chunkIndexRaw !== null && totalChunksRaw !== null) {
      if (!isValidId(uploadId)) {
        return NextResponse.json({ error: "Invalid upload ID" }, { status: 400 });
      }
      const chunkIndex = Number(chunkIndexRaw);
      const totalChunks = Number(totalChunksRaw);
      if (
        !Number.isInteger(chunkIndex) ||
        !Number.isInteger(totalChunks) ||
        totalChunks < 1 ||
        totalChunks > MAX_CHUNKS ||
        chunkIndex < 0 ||
        chunkIndex >= totalChunks
      ) {
        return NextResponse.json({ error: "Invalid chunk metadata" }, { status: 400 });
      }

      if (
        chunkIndex === 0 &&
        !checkRateLimit(`pdf:${roomId}:${session.participantId}`, 15, 60_000)
      ) {
        return NextResponse.json(
          { error: "Upload rate limit exceeded. Please wait a moment." },
          { status: 429 }
        );
      }

      const rawName = decodeURIComponent(
        request.headers.get("x-file-name")?.trim() || "document.pdf"
      );
      if (!rawName.toLowerCase().endsWith(".pdf")) {
        return NextResponse.json(
          { error: "Only PDF files are supported" },
          { status: 400 }
        );
      }

      const chunkBuf = Buffer.from(await request.arrayBuffer());
      if (chunkBuf.length <= 0 || chunkBuf.length > MAX_CHUNK_BYTES) {
        return NextResponse.json(
          { error: "Invalid chunk size" },
          { status: 400 }
        );
      }

      const partPath = getPdfFilePath(`part-${uploadId}`);
      if (!partPath) {
        return NextResponse.json({ error: "Invalid upload path" }, { status: 500 });
      }

      if (chunkIndex === 0) {
        if (chunkBuf.subarray(0, 4).toString("ascii") !== "%PDF") {
          return NextResponse.json(
            { error: "Uploaded file is not a valid PDF document" },
            { status: 400 }
          );
        }
        await fs.writeFile(partPath, chunkBuf);
      } else {
        let stat;
        try {
          stat = await fs.stat(partPath);
        } catch {
          return NextResponse.json(
            { error: "Upload chunk state missing on server instance" },
            { status: 409 }
          );
        }
        if (stat.size + chunkBuf.length > MAX_PDF_BYTES) {
          await fs.unlink(partPath).catch(() => {});
          return NextResponse.json(
            { error: "PDF exceeds maximum 50 MB limit" },
            { status: 400 }
          );
        }
        await fs.appendFile(partPath, chunkBuf);
      }

      if (chunkIndex < totalChunks - 1) {
        return NextResponse.json({ partial: true, chunkIndex });
      }

      const finalStat = await fs.stat(partPath);
      const docId = crypto.randomUUID();
      const filePath = getPdfFilePath(docId);
      if (!filePath) {
        await fs.unlink(partPath).catch(() => {});
        return NextResponse.json({ error: "Invalid document ID" }, { status: 500 });
      }

      const registered = registerRoomPdf(docId, roomId, session.participantId);
      if (!registered) {
        await fs.unlink(partPath).catch(() => {});
        return NextResponse.json(
          { error: "Room PDF storage quota reached" },
          { status: 429 }
        );
      }

      await fs.rename(partPath, filePath);
      const safeName = sanitizeFileName(rawName);
      const docToken = issuePdfOwnershipToken(docId, roomId);

      return NextResponse.json({
        docId,
        docToken,
        fileName: safeName,
        size: finalStat.size,
      });
    }

    if (!checkRateLimit(`pdf:${roomId}:${session.participantId}`, 15, 60_000)) {
      return NextResponse.json(
        { error: "Upload rate limit exceeded. Please wait a moment." },
        { status: 429 }
      );
    }

    const formData = await request.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Missing PDF file" }, { status: 400 });
    }

    const isPdfMime = file.type === "application/pdf";
    const isPdfName = file.name.toLowerCase().endsWith(".pdf");
    if (!isPdfMime && !isPdfName) {
      return NextResponse.json(
        { error: "Only PDF files are supported" },
        { status: 400 }
      );
    }

    if (file.size <= 0 || file.size > MAX_PDF_BYTES) {
      return NextResponse.json(
        { error: "PDF must be between 1 byte and 50 MB" },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    if (buffer.length > MAX_PDF_BYTES) {
      return NextResponse.json(
        { error: "PDF exceeds maximum 50 MB limit" },
        { status: 400 }
      );
    }

    if (buffer.subarray(0, 4).toString("ascii") !== "%PDF") {
      return NextResponse.json(
        { error: "Uploaded file is not a valid PDF document" },
        { status: 400 }
      );
    }

    const docId = crypto.randomUUID();
    const filePath = getPdfFilePath(docId);
    if (!filePath) {
      return NextResponse.json({ error: "Invalid document ID" }, { status: 500 });
    }

    const registered = registerRoomPdf(docId, roomId, session.participantId);
    if (!registered) {
      return NextResponse.json(
        { error: "Room PDF storage quota reached" },
        { status: 429 }
      );
    }

    await fs.writeFile(filePath, buffer);
    const safeName = sanitizeFileName(file.name);
    const docToken = issuePdfOwnershipToken(docId, roomId);

    return NextResponse.json({
      docId,
      docToken,
      fileName: safeName,
      size: file.size,
    });
  } catch (err) {
    console.error("PDF upload failed:", err);
    return NextResponse.json({ error: "PDF upload failed" }, { status: 500 });
  }
}
