import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpRight,
  DownloadSimple as Download,
  Certificate as FileBadge,
  Image as ImageIcon,
  ArrowsClockwise as RefreshCw,
  MagnifyingGlass as Search,
  Ticket,
  UsersThree as UsersRound,
  X,
} from "@phosphor-icons/react";
import { api, msg, runPool } from "../lib/client";
import type { Team } from "../lib/client";
import { paint, printPng } from "../lib/credentialCanvas";
import type { EventMeta, Layout, Person } from "../lib/credentialCanvas";
import {
  buildZipBlob,
  formatPassFilename,
  sanitizeFilenamePart,
  uniquePassFilename,
} from "../lib/zip";
import type { ZipEntry } from "../lib/zip";
import { Empty, ErrorLine } from "./UI";

type PassFormat = "png" | "pdf";

type ScannerMember = {
  id: string;
  name: string;
  year: string;
  username: string;
  serial?: string;
  checkedIn?: string | null;
  revoked?: boolean;
  hasPass?: boolean;
};

type ScannerTeam = {
  user_id: string;
  members: ScannerMember[];
};

type PreparedPass = {
  owner: string;
  person: Person;
  serial: string;
  issued: string;
  expires: string;
  checkedIn: string | null;
  token: string;
};

type BulkPrepareResponse = {
  enabled: boolean;
  layout: Layout;
  event?: EventMeta;
  passes: PreparedPass[];
  skipped: { owner: string; name: string; team: string; reason: string }[];
};

type ParticipantRow = {
  key: string;
  owner: string;
  teamId: string;
  teamCode: string;
  teamName: string;
  teamStatus: string;
  college: string;
  name: string;
  year: string;
  username: string;
  serial: string;
  checkedIn: string | null;
  revoked: boolean;
  hasPass: boolean;
  eligible: boolean;
};

export function BulkPassExport({
  teams,
  studio,
}: {
  teams: Team[];
  studio: () => void;
}) {
  const [passMeta, setPassMeta] = useState<Map<string, ScannerMember>>(new Map());
  const [passesEnabled, setPassesEnabled] = useState<boolean | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const [teamFilter, setTeamFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [format, setFormat] = useState<PassFormat>("png");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{
    done: number;
    total: number;
    stage: string;
  } | null>(null);
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");

  const cancelRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const deferredSearch = useDeferredValue(search);

  const applyScannerIndex = (idx: { enabled?: boolean; teams?: ScannerTeam[] }) => {
    setPassesEnabled(Boolean(idx.enabled));
    if (Array.isArray(idx.teams)) {
      const next = new Map<string, ScannerMember>();
      for (const t of idx.teams) {
        for (const m of t.members || []) {
          if (m.id) next.set(m.id, m);
        }
      }
      setPassMeta(next);
    }
  };

  const syncIndex = async () => {
    setSyncing(true);
    try {
      applyScannerIndex(await api("scanner"));
    } catch {
      // Keep working from team roster if scanner metadata is temporarily unavailable.
    } finally {
      setSyncing(false);
    }
  };

  useEffect(() => {
    let active = true;
    api("scanner")
      .then((idx) => {
        if (active) applyScannerIndex(idx);
      })
      .catch(() => {
        // Keep working from team roster if scanner metadata is temporarily unavailable.
      });
    return () => {
      active = false;
    };
  }, [teams]);

  useEffect(() => {
    return () => {
      cancelRef.current = true;
      abortRef.current?.abort();
    };
  }, []);

  const rows = useMemo<ParticipantRow[]>(() => {
    return teams.flatMap((t) =>
      t.members.map((m, idx) => {
        const owner = m.id || "";
        const meta = owner ? passMeta.get(owner) : undefined;
        const revoked = Boolean(meta?.revoked);
        return {
          key: `${t.user_id}:${owner || idx}`,
          owner,
          teamId: t.user_id,
          teamCode: t.team_code,
          teamName: t.name,
          teamStatus: t.status,
          college: t.college,
          name: m.name,
          year: m.year,
          username: m.username || meta?.username || "",
          serial: meta?.serial || "",
          checkedIn: meta?.checkedIn || null,
          revoked,
          hasPass: Boolean(meta?.hasPass),
          eligible: Boolean(owner) && !revoked,
        };
      }),
    );
  }, [teams, passMeta]);

  const filtered = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return rows.filter((r) => {
      if (teamFilter !== "all" && r.teamId !== teamFilter) return false;
      if (statusFilter !== "all" && r.teamStatus !== statusFilter) return false;
      if (!q) return true;
      return [
        r.name,
        r.username,
        r.teamName,
        r.teamCode,
        r.college,
        r.serial,
      ]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [rows, deferredSearch, teamFilter, statusFilter]);

  const visibleEligible = useMemo(
    () => filtered.filter((r) => r.eligible),
    [filtered],
  );

  const picked = useMemo(
    () => rows.filter((r) => r.eligible && selected.has(r.owner)),
    [rows, selected],
  );

  const toggleOne = (owner: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(owner)) next.delete(owner);
      else next.add(owner);
      return next;
    });
    setNote("");
  };

  const allVisibleSelected =
    visibleEligible.length > 0 &&
    visibleEligible.every((r) => selected.has(r.owner));

  const toggleAllVisible = (checked: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const r of visibleEligible) {
        if (checked) next.add(r.owner);
        else next.delete(r.owner);
      }
      return next;
    });
    setNote("");
  };

  const cancelExport = () => {
    cancelRef.current = true;
    abortRef.current?.abort();
  };

  const exportZip = async () => {
    if (!picked.length || picked.length > 500) return;
    cancelRef.current = false;
    abortRef.current = new AbortController();
    setBusy(true);
    setErr("");
    setNote("");
    setProgress({
      done: 0,
      total: picked.length,
      stage: "Preparing pass records…",
    });

    try {
      const prep: BulkPrepareResponse = await api("passes", "POST", {
        action: "bulk_prepare",
        participants: picked.map((p) => ({
          owner: p.owner,
          team_id: p.teamId,
        })),
      });
      if (cancelRef.current) {
        setNote("Bulk download cancelled.");
        return;
      }

      if (!prep.passes.length) {
        const skippedText = prep.skipped.length
          ? ` (${prep.skipped.map((s) => `${s.name}: ${s.reason}`).join("; ")})`
          : "";
        throw new Error(
          "No valid passes were available for the selected participants" +
            skippedText +
            ".",
        );
      }

      const usedNames = new Set<string>();
      const entries: ZipEntry[] = [];

      if (format === "png") {
        const canvas = document.createElement("canvas");
        for (let i = 0; i < prep.passes.length; i++) {
          if (cancelRef.current) {
            setNote("Bulk download cancelled.");
            return;
          }
          const item = prep.passes[i];
          const filename = uniquePassFilename(
            item.person.name,
            item.person.team,
            "png",
            item.serial,
            usedNames,
          );
          setProgress({
            done: i,
            total: prep.passes.length,
            stage: `Rendering ${filename} (${i + 1}/${prep.passes.length})…`,
          });
          const title = item.person.demo
            ? "SIMULATION ACCESS"
            : prep.layout.awardTitle || "PARTICIPANT CLEARANCE";
          const foot = `${item.person.demo ? "DEMO / NOT FOR ADMISSION   ·   " : ""}${item.serial}`;
          await paint(
            canvas,
            prep.layout,
            item.person,
            title,
            item.token,
            foot,
            { issued: item.issued, expires: item.expires },
            prep.event,
          );
          const blob = await printPng(canvas, prep.layout);
          entries.push({
            name: filename,
            data: new Uint8Array(await blob.arrayBuffer()),
          });
          if (i % 5 === 4) {
            await new Promise((r) => setTimeout(r, 0));
          }
        }
      } else {
        const tasks = prep.passes.map((pass, index) => ({
          index,
          pass,
          filename: uniquePassFilename(
            pass.person.name,
            pass.person.team,
            "pdf",
            pass.serial,
            usedNames,
          ),
        }));
        const results = new Array<ZipEntry>(tasks.length);
        let completed = 0;

        await runPool(tasks, 4, async (task) => {
          if (cancelRef.current) return;
          const url =
            `/api/passes?format=pdf&owner=${encodeURIComponent(task.pass.owner)}` +
            `&team_id=${encodeURIComponent(task.pass.person.workspace)}`;
          const r = await fetch(url, {
            credentials: "same-origin",
            signal: abortRef.current?.signal,
          });
          if (!r.ok) {
            const body = await r.json().catch(() => null);
            throw new Error(
              body?.error || `Could not generate PDF for ${task.pass.person.name}.`,
            );
          }
          const data = new Uint8Array(await r.arrayBuffer());
          results[task.index] = { name: task.filename, data };
          completed++;
          setProgress({
            done: completed,
            total: tasks.length,
            stage: `Generated ${task.filename} (${completed}/${tasks.length})…`,
          });
        });

        if (cancelRef.current) {
          setNote("Bulk download cancelled.");
          return;
        }
        entries.push(...results);
      }

      setProgress({
        done: prep.passes.length,
        total: prep.passes.length,
        stage: "Packaging ZIP archive…",
      });

      const zipBlob = buildZipBlob(entries);
      const date = new Date().toISOString().slice(0, 10);
      const uniqueTeamNames = [...new Set(prep.passes.map((p) => p.person.team))];
      const zipName =
        uniqueTeamNames.length === 1
          ? `${sanitizeFilenamePart(uniqueTeamNames[0], "team")} - passes (${date}).zip`
          : `aarambh-passes-${date}.zip`;

      const href = URL.createObjectURL(zipBlob);
      try {
        const a = document.createElement("a");
        a.href = href;
        a.download = zipName;
        a.click();
      } finally {
        setTimeout(() => URL.revokeObjectURL(href), 2000);
      }

      const skippedSummary = prep.skipped.length
        ? ` · ${prep.skipped.length} skipped (${prep.skipped.map((s) => `${s.name}: ${s.reason}`).join(", ")})`
        : "";
      setNote(
        `Downloaded ${entries.length} ${format.toUpperCase()} pass${entries.length === 1 ? "" : "es"} in ${zipName}${skippedSummary}.`,
      );
      void syncIndex();
    } catch (e) {
      if (cancelRef.current || (e instanceof Error && e.name === "AbortError")) {
        setNote("Bulk download cancelled.");
      } else {
        setErr(msg(e));
      }
    } finally {
      setBusy(false);
      setProgress(null);
      abortRef.current = null;
    }
  };

  return (
    <section className="admin-tool assign-desk">
      <div className="admin-section-top">
        <div>
          <div className="eyebrow">GATE CREDENTIALS // BULK EXPORT</div>
          <h3>Bulk pass download</h3>
          <p>
            Select participants or filter by team, then package their individual
            passes into a ZIP archive named by participant and team.
          </p>
        </div>
        <div className="actions" style={{ margin: 0 }}>
          <button
            className="btn"
            disabled={syncing || busy}
            onClick={() => void syncIndex()}
            title="Refresh pass status"
          >
            <RefreshCw size={14} />
            {syncing ? "Refreshing…" : "Refresh"}
          </button>
          <button className="btn" disabled={busy} onClick={studio}>
            Configure template <ArrowUpRight size={14} />
          </button>
        </div>
      </div>

      {passesEnabled === false && (
        <div className="info-box" style={{ marginBottom: 16 }}>
          <Ticket size={16} />
          <span>
            Participant passes are currently hidden on participant profiles. You
            can still generate and download passes here for printing or advance
            distribution.
          </span>
        </div>
      )}

      <div className="award-config">
        <Ticket size={22} />
        <div>
          <span className="mini" style={{ margin: 0 }}>
            ARCHIVE FORMAT &amp; FILE NAMING
          </span>
          <div className="studio-chip-row" role="radiogroup" aria-label="Pass export format">
            <button
              type="button"
              role="radio"
              aria-checked={format === "png"}
              disabled={busy}
              className={`chip-btn ${format === "png" ? "selected" : ""}`}
              onClick={() => setFormat("png")}
            >
              <ImageIcon size={13} />
              PNG image (CR80 · fast)
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={format === "pdf"}
              disabled={busy}
              className={`chip-btn ${format === "pdf" ? "selected" : ""}`}
              onClick={() => setFormat("pdf")}
            >
              <FileBadge size={13} />
              Print-size PDF
            </button>
          </div>
          <small>
            Each file inside the ZIP is named{" "}
            <code>Participant Name - Team Name.{format}</code>
          </small>
        </div>
        <span className="badge">{rows.filter((r) => r.eligible).length} ELIGIBLE</span>
      </div>

      <div className="admin-filters">
        <label className="search">
          <Search size={15} />
          <input
            aria-label="Search participants for bulk pass download"
            value={search}
            disabled={busy}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search participant, @username, team, or serial"
          />
        </label>
        <select
          aria-label="Filter by team"
          value={teamFilter}
          disabled={busy}
          onChange={(e) => setTeamFilter(e.target.value)}
        >
          <option value="all">All teams ({teams.length})</option>
          {teams.map((t) => (
            <option key={t.user_id} value={t.user_id}>
              {t.name} ({t.team_code})
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by team status"
          value={statusFilter}
          disabled={busy}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="all">All statuses</option>
          {["Shortlisted", "Under review", "Completed", "Not shortlisted"].map(
            (s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ),
          )}
        </select>
      </div>

      {note && (
        <div className="success" role="status" style={{ marginBottom: 12 }}>
          {note}
        </div>
      )}
      <ErrorLine error={err} />

      {progress && (
        <div className="form-panel" style={{ marginBottom: 14 }}>
          <div className="panel-title" style={{ marginBottom: 10 }}>
            <span className="small">{progress.stage}</span>
            <button
              type="button"
              className="btn"
              onClick={cancelExport}
              style={{ marginLeft: "auto" }}
            >
              <X size={14} /> Cancel
            </button>
          </div>
          <div className="progress-track" aria-hidden="true">
            <div
              className="progress-fill"
              style={{
                width: `${
                  progress.total
                    ? Math.round((progress.done / progress.total) * 100)
                    : 0
                }%`,
              }}
            />
          </div>
        </div>
      )}

      <div className="assignment-scroll">
        <table className="assignment-table">
          <thead>
            <tr>
              <th>
                <input
                  aria-label="Select all visible eligible participants"
                  type="checkbox"
                  disabled={!visibleEligible.length || busy}
                  checked={allVisibleSelected}
                  onChange={(e) => toggleAllVisible(e.target.checked)}
                />
              </th>
              <th>PARTICIPANT</th>
              <th>TEAM</th>
              <th>PASS STATUS</th>
              <th>ZIP FILE NAME</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((r) => (
              <tr key={r.key}>
                <td>
                  <input
                    aria-label={`Select ${r.name} (${r.teamName})`}
                    type="checkbox"
                    checked={r.eligible && selected.has(r.owner)}
                    disabled={!r.eligible || busy}
                    onChange={() => r.owner && toggleOne(r.owner)}
                  />
                </td>
                <td>
                  <strong>{r.name}</strong>
                  <small>
                    {r.username ? `@${r.username} · ` : ""}BTech Year {r.year}
                  </small>
                </td>
                <td>
                  <strong>{r.teamName}</strong>
                  <small>
                    {r.teamCode} · {r.teamStatus}
                  </small>
                </td>
                <td>
                  {!r.owner ? (
                    <small>No login assigned</small>
                  ) : r.revoked ? (
                    <span className="badge">Revoked</span>
                  ) : r.hasPass ? (
                    <>
                      <span className="badge">
                        {r.checkedIn ? "Checked in" : "Issued"}
                      </span>
                      {r.serial && <small>{r.serial}</small>}
                    </>
                  ) : (
                    <small>Will generate on export</small>
                  )}
                </td>
                <td>
                  {r.eligible ? (
                    <small style={{ color: "#d5e6ca" }}>
                      {formatPassFilename(r.name, r.teamName, format)}
                    </small>
                  ) : (
                    <small>—</small>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!filtered.length && (
          <Empty title="No matching participants">
            {rows.length
              ? "Try another search, team filter, or status filter."
              : "Create a participant in the directory first."}
          </Empty>
        )}
      </div>

      <div className="admin-save">
        <span className="small">
          <UsersRound size={14} /> {picked.length} selected · up to 500 per ZIP
        </span>
        <button
          type="button"
          className="btn"
          disabled={!visibleEligible.length || busy || allVisibleSelected}
          onClick={() => toggleAllVisible(true)}
        >
          Select visible ({visibleEligible.length})
        </button>
        <button
          type="button"
          className="btn"
          disabled={!selected.size || busy}
          onClick={() => {
            setSelected(new Set());
            setNote("");
          }}
        >
          Clear
        </button>
        <button
          type="button"
          className="btn primary"
          disabled={busy || !picked.length || picked.length > 500}
          onClick={() => void exportZip()}
        >
          <Download size={15} />
          {busy
            ? "Creating ZIP…"
            : `Download ZIP (${picked.length})`}
        </button>
      </div>
    </section>
  );
}
