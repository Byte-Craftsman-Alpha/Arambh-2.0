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
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [prevDeckUrl, setPrevDeckUrl] = useState(deckUrl);
  const [linkDraft, setLinkDraft] = useState(deckUrl || "");
  const [savedNotice, setSavedNotice] = useState("");
  const [err, setErr] = useState("");

  if (deckUrl !== prevDeckUrl) {
    setPrevDeckUrl(deckUrl);
    setLinkDraft(deckUrl || "");
  }

  const handleFile = async (file: File) => {
    setErr("");
    setSavedNotice("");
    setBusy(true);
    setProgress(0);
    try {
      const nextFile = await uploadPresentationFile(teamId, file, setProgress);
      onUpdated({ deck_file: nextFile });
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
    setBusy(true);
    try {
      const res = (await api("teams", "PUT", {
        action: "deck_link",
        user_id: teamId,
        deck: normalized,
      })) as { deck: string };
      onUpdated({ deck: res.deck });
      setSavedNotice(res.deck ? "Presentation link saved." : "Presentation link cleared.");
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
            {canEdit
              ? deckFile
                ? `${deckFile.filename} · ${formatDeckBytes(deckFile.size)}`
                : "Upload a PPT/PDF file (up to 100 MB) and/or attach a presentation link."
              : lockNote ||
                (deckFile
                  ? `${deckFile.filename} · ${formatDeckBytes(deckFile.size)}`
                  : deckUrl
                    ? "Presentation link configured."
                    : "No presentation uploaded yet.")}
          </small>
        </div>
        <div className="team-logo-actions">
          {deckFile && (
            <a
              href={deckFile.url}
              target="_blank"
              rel="noreferrer"
              className="btn"
            >
              <FileText size={14} /> View uploaded file <ArrowUpRight size={13} />
            </a>
          )}
          {canEdit && (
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
          )}
          {canEdit && deckFile && (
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
      </div>

      {progress !== null && (
        <div className="deck-progress" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
          <span style={{ width: `${progress}%` }} />
        </div>
      )}

      {canEdit ? (
        <form className="deck-link-row" onSubmit={(e) => void handleSaveLink(e)}>
          <label className="deck-link-field">
            <span className="mini">OR PRESENTATION LINK (HTTPS)</span>
            <input
              type="url"
              pattern="https://.+"
              value={linkDraft}
              onBlur={() => {
                const next = normalizeHttpsUrl(linkDraft);
                if (next !== linkDraft) setLinkDraft(next);
              }}
              onChange={(e) => {
                setLinkDraft(e.target.value);
                setSavedNotice("");
              }}
              placeholder="https://docs.google.com/presentation/… (optional if file uploaded)"
            />
          </label>
          <button
            type="submit"
            className="btn"
            disabled={busy || linkDraft.trim() === (deckUrl || "")}
          >
            <LinkIcon size={14} /> Save link
          </button>
        </form>
      ) : (
        deckUrl && (
          <div className="deck-readonly-link">
            <a href={deckUrl} target="_blank" rel="noreferrer" className="text-link">
              <LinkIcon size={13} /> Open presentation link <ArrowUpRight size={13} />
            </a>
          </div>
        )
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
