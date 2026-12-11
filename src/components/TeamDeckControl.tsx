import { useState } from "react";
import {
  ArrowUpRight,
  Check,
  FileText,
  Link as LinkIcon,
  PresentationChart,
  Trash as Trash2,
  UploadSimple as Upload,
} from "@phosphor-icons/react";
import { api, msg } from "../lib/client";
import type { DeckFile } from "../lib/client";
import {
  formatDeckBytes,
  normalizeHttpsUrl,
  uploadPresentationFile,
} from "../lib/presentationUpload";
import { ErrorLine } from "./UI";

export function TeamDeckControl({
  teamId,
  teamName,
  deckUrl,
  deckFile,
  canEdit,
  lockNote,
  onUpdated,
}: {
  teamId: string;
  teamName: string;
  deckUrl?: string;
  deckFile?: DeckFile | null;
  canEdit: boolean;
  lockNote?: string;
  onUpdated: (patch: { deck?: string; deck_file?: DeckFile | null }) => void;
}) {
  const activeUrl = deckFile?.url || deckUrl || "";
  const sourceKey = `${deckFile?.url || ""}|${deckUrl || ""}`;

  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [prevSourceKey, setPrevSourceKey] = useState(sourceKey);
  const [mode, setMode] = useState<"file" | "link">(deckFile ? "file" : deckUrl ? "link" : "file");
  const [linkDraft, setLinkDraft] = useState(deckUrl || "");
  const [savedNotice, setSavedNotice] = useState("");
  const [err, setErr] = useState("");

  if (sourceKey !== prevSourceKey) {
    setPrevSourceKey(sourceKey);
    setLinkDraft(deckUrl || "");
    if (deckFile) setMode("file");
    else if (deckUrl) setMode("link");
  }

  const handleFile = async (file: File) => {
    setErr("");
    setSavedNotice("");
    setBusy(true);
    setProgress(0);
    try {
      const nextFile = await uploadPresentationFile(teamId, file, setProgress);
      setLinkDraft("");
      setMode("file");
      onUpdated({ deck: "", deck_file: nextFile });
      setSavedNotice(`Uploaded ${nextFile.filename} (${formatDeckBytes(nextFile.size)}).`);
    } catch (e) {
      setErr(msg(e));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const handleRemoveFile = async () => {
    setErr("");
    setSavedNotice("");
    setBusy(true);
    try {
      await api("teams", "PUT", {
        action: "deck_remove",
        user_id: teamId,
      });
      onUpdated({ deck_file: null });
      setSavedNotice("Uploaded presentation file removed.");
    } catch (e) {
      setErr(msg(e));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    setSavedNotice("");
    const normalized = normalizeHttpsUrl(linkDraft);
    setLinkDraft(normalized);
    if (!normalized) {
      setErr("Enter an HTTPS presentation link or switch to Upload PPT / PDF.");
      return;
    }
    setBusy(true);
    try {
      const res = (await api("teams", "PUT", {
        action: "deck_link",
        user_id: teamId,
        deck: normalized,
      })) as { deck: string };
      setMode("link");
      onUpdated({ deck: res.deck, deck_file: null });
      setSavedNotice("Presentation link saved.");
    } catch (e) {
      setErr(msg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="team-deck-box">
      <div className="team-logo-row">
        <div className="team-deck-thumb" aria-hidden="true">
          <PresentationChart size={22} />
        </div>
        <div className="team-logo-meta">
          <div className="team-logo-title">
            <strong>Presentation deck</strong>
            <span className="mini">PPT · PPTX · PDF · MAX 100 MB</span>
          </div>
          <small>
            {deckFile
              ? `${deckFile.filename} · ${formatDeckBytes(deckFile.size)}`
              : deckUrl
                ? "External presentation link active."
                : canEdit
                  ? "Upload a PPT/PDF file (up to 100 MB) or provide an HTTPS link."
                  : lockNote || "No presentation uploaded yet."}
          </small>
        </div>
        <div className="team-logo-actions">
          {activeUrl && (
            <a
              href={activeUrl}
              target="_blank"
              rel="noreferrer"
              className="btn"
            >
              <FileText size={14} /> View presentation <ArrowUpRight size={13} />
            </a>
          )}
        </div>
      </div>

      {canEdit ? (
        <>
          <div className="deck-mode-switch" role="tablist" aria-label="Presentation submission method">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "file"}
              className={"btn" + (mode === "file" ? " is-mode-active" : "")}
              disabled={busy}
              onClick={() => {
                setMode("file");
                setErr("");
              }}
            >
              <Upload size={14} /> Upload PPT / PDF
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "link"}
              className={"btn" + (mode === "link" ? " is-mode-active" : "")}
              disabled={busy}
              onClick={() => {
                setMode("link");
                setErr("");
              }}
            >
              <LinkIcon size={14} /> Use presentation link
            </button>
          </div>

          {mode === "file" ? (
            <div className="deck-mode-panel">
              <label className="btn upload-control">
                <Upload size={14} />
                {busy && progress !== null
                  ? `Uploading ${progress}%`
                  : busy
                    ? "Saving…"
                    : deckFile
                      ? "Change PPT / PDF"
                      : "Upload PPT / PDF"}
                <input
                  aria-label={`Upload PPT or PDF presentation for ${teamName}`}
                  type="file"
                  accept=".ppt,.pptx,.pdf,application/pdf,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation"
                  disabled={busy}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) void handleFile(file);
                  }}
                />
              </label>
              {deckFile && (
                <button
                  type="button"
                  className="text-link danger-link"
                  disabled={busy}
                  onClick={() => void handleRemoveFile()}
                >
                  <Trash2 size={13} />
                  Remove file
                </button>
              )}
            </div>
          ) : (
            <form className="deck-link-row" onSubmit={(e) => void handleSaveLink(e)}>
              <label className="deck-link-field">
                <span className="mini">PRESENTATION LINK (HTTPS)</span>
                <input
                  type="url"
                  pattern="https://.+"
                  required
                  value={linkDraft}
                  onBlur={() => {
                    const next = normalizeHttpsUrl(linkDraft);
                    if (next !== linkDraft) setLinkDraft(next);
                  }}
                  onChange={(e) => {
                    setLinkDraft(e.target.value);
                    setSavedNotice("");
                  }}
                  placeholder="https://docs.google.com/presentation/…"
                />
              </label>
              <button
                type="submit"
                className="btn"
                disabled={busy || !linkDraft.trim() || (linkDraft.trim() === (deckUrl || "") && !deckFile)}
              >
                <LinkIcon size={14} /> Save link
              </button>
            </form>
          )}
        </>
      ) : (
        lockNote && <small className="muted">{lockNote}</small>
      )}

      {progress !== null && (
        <div className="deck-progress" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
          <span style={{ width: `${progress}%` }} />
        </div>
      )}

      {savedNotice && (
        <div className="success deck-notice" role="status">
          <Check size={14} /> {savedNotice}
        </div>
      )}
      <ErrorLine error={err} />
    </div>
  );
}
