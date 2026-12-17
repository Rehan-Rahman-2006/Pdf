const cachedPdfMap = new Map<string, Uint8Array>();

export function setCachedPdfBytes(docId: string, bytes: Uint8Array) {
  if (!docId || bytes.byteLength === 0) return;
  if (cachedPdfMap.size > 10) {
    const oldestKey = cachedPdfMap.keys().next().value;
    if (oldestKey) cachedPdfMap.delete(oldestKey);
  }
  // Keep an independent copy because pdfjs-dist detaches transferred ArrayBuffers
  cachedPdfMap.set(docId, bytes.slice());
}

export function getCachedPdfBytes(docId: string): Uint8Array | null {
  const entry = cachedPdfMap.get(docId);
  return entry ? entry.slice() : null;
}
