import { api } from "./client";
import type { DeckFile } from "./client";

export const MAX_DECK_BYTES = 100 * 1024 * 1024; // 100 MB

export function formatDeckBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** Postel's Law: normalize bare domains into canonical https:// URLs. */
export function normalizeHttpsUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed.replace(/^http:\/\//i, "https://");
  }
  return "https://" + trimmed.replace(/^\/+/, "");
}

async function validateDeckSignature(file: File, ext: string): Promise<void> {
  const header = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  if (ext === ".pdf") {
    const isPdf =
      header.length >= 4 &&
      header[0] === 0x25 &&
      header[1] === 0x50 &&
      header[2] === 0x44 &&
      header[3] === 0x46;
    if (!isPdf) throw new Error("Invalid PDF file. Please select a valid PDF document.");
    return;
  }
  if (ext === ".ppt") {
    const ole2 = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
    const isPpt = ole2.every((b, idx) => header[idx] === b);
    if (!isPpt) throw new Error("Invalid PPT file. Please select a valid PowerPoint (.ppt) file.");
    return;
  }
  if (ext === ".pptx") {
    const isZip = header.length >= 2 && header[0] === 0x50 && header[1] === 0x4b;
    if (!isZip) throw new Error("Invalid PPTX file. Please select a valid PowerPoint (.pptx) file.");
  }
}

export async function validatePresentationFile(file: File): Promise<void> {
  const match = file.name.trim().match(/(\.[a-z0-9]+)$/i);
  const ext = match ? match[1].toLowerCase() : "";
  if (![".ppt", ".pptx", ".pdf"].includes(ext)) {
    throw new Error("Only PPT, PPTX, and PDF files are supported.");
  }
  if (file.size <= 0) {
    throw new Error("Selected file is empty.");
  }
  if (file.size > MAX_DECK_BYTES) {
    throw new Error(`File is ${formatDeckBytes(file.size)}. Maximum allowed size is 100 MB.`);
  }
  await validateDeckSignature(file, ext);
}

function putToSignedUrl(
  signedUrl: string,
  file: File,
  filename: string,
  mime: string,
  onProgress?: (pct: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append("cacheControl", "3600");
    form.append("", new File([file], filename, { type: mime }));

    const xhr = new XMLHttpRequest();
    xhr.open("PUT", signedUrl, true);
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) {
        onProgress(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100);
        resolve();
        return;
      }
      if (xhr.status === 413) {
        reject(
          new Error(
            "File exceeds the storage upload limit. Compress the deck or use a presentation link.",
          ),
        );
        return;
      }
      let msg = "Presentation upload failed. Please try again.";
      try {
        const parsed = JSON.parse(xhr.responseText || "{}");
        if (parsed.message || parsed.error) msg = parsed.message || parsed.error;
      } catch {
        // Keep default message
      }
      reject(new Error(msg));
    };
    xhr.onerror = () => reject(new Error("Network error while uploading presentation."));
    xhr.send(form);
  });
}

export async function uploadPresentationFile(
  teamId: string,
  file: File,
  onProgress?: (pct: number) => void,
): Promise<DeckFile> {
  await validatePresentationFile(file);
  const prep = (await api("teams", "PUT", {
    action: "deck_upload_url",
    user_id: teamId,
    filename: file.name,
    size: file.size,
    mime: file.type,
  })) as {
    signedUrl: string;
    path: string;
    mime: string;
    filename: string;
    size: number;
  };
  await putToSignedUrl(prep.signedUrl, file, prep.filename, prep.mime, onProgress);
  const committed = (await api("teams", "PUT", {
    action: "deck_commit",
    user_id: teamId,
    path: prep.path,
    filename: prep.filename,
    size: prep.size,
    mime: prep.mime,
  })) as { deck_file: DeckFile };
  return committed.deck_file;
}
