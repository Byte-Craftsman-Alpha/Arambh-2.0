import { randomUUID } from "node:crypto";
import db from "./db-client.js";
import { fail, take } from "./access.js";
import { invalidate, invalidatePrefix } from "./cache.js";
import { open, seal } from "./vault.js";

export const DECK_BUCKET = "aarambh-presentations";
export const MAX_DECK_BYTES = 100 * 1024 * 1024; // 100 MB

const EXT_TO_MIME = new Map([
  [".pdf", "application/pdf"],
  [".ppt", "application/vnd.ms-powerpoint"],
  [".pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation"],
]);

const ACCEPTED_MIME_SET = new Set([
  "application/pdf",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/mspowerpoint",
  "application/powerpoint",
  "application/x-mspowerpoint",
  "application/octet-stream",
  "",
]);

export const deckMetaKey = (teamId) => "deck-file:" + teamId;

export function teamDeckUrl(teamId, revision) {
  if (!teamId || !revision) return "";
  return `/api/teams?deck=1&team_id=${encodeURIComponent(teamId)}&v=${encodeURIComponent(revision)}`;
}

export function publicTeamDeckUrl(teamId, revision) {
  if (!teamId || !revision) return "";
  return `/api/screen?deck=${encodeURIComponent(teamId)}&v=${encodeURIComponent(revision)}`;
}

export function formatDeckMeta(teamId, meta) {
  if (!meta?.path) return null;
  return {
    filename: meta.filename || "presentation",
    size: Number(meta.size) || 0,
    mime: meta.mime || "application/pdf",
    url: teamDeckUrl(teamId, meta.revision || "1"),
    updatedAt: meta.updatedAt || "",
  };
}

export function openDeckPayload(teamId, payload) {
  if (!payload) return null;
  try {
    return open(payload, "deck-file/" + teamId);
  } catch {
    return null;
  }
}

export async function teamDeckMeta(teamId) {
  const row = take(
    await db
      .from("ar_designs")
      .select("payload,revision")
      .eq("id", deckMetaKey(teamId))
      .maybeSingle(),
  );
  if (!row?.payload) return null;
  const parsed = openDeckPayload(teamId, row.payload);
  return parsed ? { ...parsed, revision: parsed.revision || row.revision } : null;
}

export function validateDeckInput({ filename, size, mime }) {
  const rawName = String(filename || "").trim();
  const baseName = rawName.split(/[\\/]/).pop() || "";
  const match = baseName.match(/(\.[a-z0-9]+)$/i);
  const ext = match ? match[1].toLowerCase() : "";
  const canonicalMime = EXT_TO_MIME.get(ext);
  if (!canonicalMime) {
    fail(400, "Only PPT, PPTX, and PDF files are supported.");
  }
  const cleanMime = String(mime || "").trim().toLowerCase();
  if (!ACCEPTED_MIME_SET.has(cleanMime)) {
    fail(400, "Only PPT, PPTX, and PDF files are supported.");
  }
  const byteSize = Number(size);
  if (!Number.isFinite(byteSize) || byteSize <= 0 || byteSize > MAX_DECK_BYTES) {
    fail(400, "Presentation file must be 100 MB or smaller.");
  }
  const cleanFilename = baseName.replace(/[^\w.\- ()+]/g, "_").slice(0, 140) || `presentation${ext}`;
  return { ext, mime: canonicalMime, filename: cleanFilename, size: Math.round(byteSize) };
}

export async function createDeckUploadUrl(teamId, input) {
  const valid = validateDeckInput(input);
  const objectPath = `decks/${teamId}/${randomUUID()}${valid.ext}`;
  const { data, error } = await db.storage
    .from(DECK_BUCKET)
    .createSignedUploadUrl(objectPath);
  if (error || !data?.signedUrl) {
    fail(500, "Could not prepare presentation upload. Please retry.");
  }
  return {
    signedUrl: data.signedUrl,
    token: data.token,
    path: objectPath,
    mime: valid.mime,
    filename: valid.filename,
    size: valid.size,
  };
}

export async function commitTeamDeck(teamId, input) {
  const path = String(input?.path || "").trim();
  const prefix = `decks/${teamId}/`;
  if (!path.startsWith(prefix) || path.slice(prefix.length).includes("/")) {
    fail(400, "Invalid uploaded presentation reference.");
  }
  const valid = validateDeckInput({
    filename: input?.filename || path,
    size: input?.size,
    mime: input?.mime,
  });
  const fileNameInBucket = path.slice(prefix.length);
  const { data: listed, error: listErr } = await db.storage
    .from(DECK_BUCKET)
    .list(`decks/${teamId}`, { limit: 100, search: fileNameInBucket });
  if (listErr) throw listErr;
  const found = (listed || []).find((f) => f.name === fileNameInBucket);
  if (!found) {
    fail(400, "Uploaded presentation file was not found. Please upload again.");
  }
  const storedSize = Number(found.metadata?.size || valid.size);
  if (storedSize > MAX_DECK_BYTES) {
    await db.storage.from(DECK_BUCKET).remove([path]);
    fail(400, "Presentation file exceeds the 100 MB limit.");
  }

  const cur = await teamDeckMeta(teamId);
  const revision = randomUUID();
  const updatedAt = new Date().toISOString();
  const nextMeta = {
    path,
    filename: valid.filename,
    mime: valid.mime,
    size: storedSize,
    revision,
    updatedAt,
  };
  const payload = seal(nextMeta, "deck-file/" + teamId);
  const saved = await db
    .from("ar_designs")
    .upsert({ id: deckMetaKey(teamId), revision, payload }, { onConflict: "id" })
    .select("id")
    .maybeSingle();
  if (saved.error || !saved.data) {
    await db.storage.from(DECK_BUCKET).remove([path]);
    if (saved.error) throw saved.error;
    fail(409, "Could not save presentation file; please retry.");
  }
  if (cur?.path && cur.path !== path) {
    await db.storage.from(DECK_BUCKET).remove([cur.path]);
  }
  invalidate("team:" + teamId);
  invalidate("screen:snapshot");
  invalidatePrefix("scanner:");
  return formatDeckMeta(teamId, nextMeta);
}

export async function deleteTeamDeck(teamId) {
  const cur = await teamDeckMeta(teamId);
  await db.from("ar_designs").delete().eq("id", deckMetaKey(teamId));
  if (cur?.path) {
    await db.storage.from(DECK_BUCKET).remove([cur.path]);
  }
  invalidate("team:" + teamId);
  invalidate("screen:snapshot");
  invalidatePrefix("scanner:");
}

export async function signedDeckDownloadUrl(teamId) {
  const meta = await teamDeckMeta(teamId);
  if (!meta?.path) fail(404, "Presentation file not found.");
  const { data, error } = await db.storage
    .from(DECK_BUCKET)
    .createSignedUrl(meta.path, 120, {
      download: meta.mime === "application/pdf" ? false : meta.filename || "presentation.pptx",
    });
  if (error || !data?.signedUrl) {
    fail(404, "Presentation file could not be loaded.");
  }
  return data.signedUrl;
}
