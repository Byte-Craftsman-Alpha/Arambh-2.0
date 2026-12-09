import { useState } from "react";
import { Image as ImageIcon, Trash as Trash2, UploadSimple as Upload } from "@phosphor-icons/react";
import { api, msg } from "../lib/client";
import { adaptiveTeamLogo } from "../lib/credentialCanvas";
import { ErrorLine } from "./UI";

export function TeamLogoControl({
  teamId,
  teamName,
  logoUrl,
  canEdit,
  lockNote,
  onUpdated,
}: {
  teamId: string;
  teamName: string;
  logoUrl?: string;
  canEdit: boolean;
  lockNote?: string;
  onUpdated: (nextLogoUrl: string) => Promise<void> | void;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const handleFile = async (file: File) => {
    setErr("");
    setBusy(true);
    try {
      const prepared = await adaptiveTeamLogo(file);
      const res = await api("teams", "PUT", {
        action: "logo",
        user_id: teamId,
        image: prepared.image,
        mime: prepared.mime,
      });
      await onUpdated(res.team_logo || "");
    } catch (e) {
      setErr(msg(e));
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async () => {
    setErr("");
    setBusy(true);
    try {
      await api("teams", "PUT", {
        action: "logo",
        user_id: teamId,
        remove: true,
      });
      await onUpdated("");
    } catch (e) {
      setErr(msg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="team-logo-box">
      <div className="team-logo-row">
        <div className="team-logo-thumb" aria-hidden={!logoUrl}>
          {logoUrl ? (
            <img src={logoUrl} alt={`${teamName} logo`} />
          ) : (
            <ImageIcon size={20} />
          )}
        </div>
        <div className="team-logo-meta">
          <div className="team-logo-title">
            <strong>Team logo</strong>
            <span className="mini">OPTIONAL</span>
          </div>
          <small>
            {canEdit
              ? logoUrl
                ? "Logo set · appears on passes and certificates when enabled in Credential studio."
                : "Upload a PNG, JPEG, or WebP emblem (optional)."
              : lockNote || (logoUrl ? "Team logo configured." : "No team logo uploaded.")}
          </small>
        </div>
        {canEdit && (
          <div className="team-logo-actions">
            <label className="btn upload-control">
              <Upload size={14} />
              {busy ? "Saving…" : logoUrl ? "Change logo" : "Upload logo"}
              <input
                aria-label={`Upload team logo for ${teamName}`}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                disabled={busy}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void handleFile(file);
                }}
              />
            </label>
            {logoUrl && (
              <button
                type="button"
                className="text-link danger-link"
                disabled={busy}
                onClick={() => void handleRemove()}
              >
                <Trash2 size={13} />
                Remove
              </button>
            )}
          </div>
        )}
      </div>
      <ErrorLine error={err} />
    </div>
  );
}
