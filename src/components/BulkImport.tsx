import { useRef, useState } from "react";
import { UploadSimple as Upload, DownloadSimple as Download, Check, FileXls as FileSpreadsheet } from "@phosphor-icons/react";
import { api, msg, runPool } from "../lib/client";
import { ErrorLine } from "./UI";

const headers = {
  teams: [
    "team_id",
    "name",
    "college",
    "track_id",
    "project",
    "deck",
    "video",
    "can_edit",
    "status",
  ],
  submissions: ["team_id", "project", "deck", "video", "can_edit", "status"],
  participants: ["team_id", "name", "year", "username", "password"],
  results: ["team_id", "rank", "project"],
  posts: ["kind", "title", "body", "link"],
};

const requiredHeaders = {
  teams: ["team_id", "name", "college", "track_id"],
  submissions: ["team_id"],
  participants: ["team_id", "name", "year", "username", "password"],
  results: ["team_id", "rank", "project"],
  posts: ["kind", "title", "body"],
};

const labels: Record<Kind, string> = {
  teams: "Teams (Create / Update)",
  submissions: "Team submissions (Proposal, Links, Permission & Status)",
  participants: "Participants",
  results: "Results",
  posts: "Posts",
};

const headerAliases: Record<string, string> = {
  team_id: "team_id",
  "team id": "team_id",
  teamid: "team_id",
  name: "name",
  "team name": "name",
  "full name": "name",
  college: "college",
  institution: "college",
  track_id: "track_id",
  "track id": "track_id",
  track: "track_id",
  project: "project",
  "project proposal": "project",
  proposal: "project",
  deck: "deck",
  "presentation link": "deck",
  presentation: "deck",
  "ppt link": "deck",
  video: "video",
  "concept video link": "video",
  "video link": "video",
  can_edit: "can_edit",
  "permission to edit": "can_edit",
  permission_to_edit: "can_edit",
  "edit permission": "can_edit",
  allow_edit: "can_edit",
  status: "status",
  year: "year",
  "btech year": "year",
  username: "username",
  password: "password",
  rank: "rank",
  kind: "kind",
  title: "title",
  body: "body",
  link: "link",
};

function normalizeKey(raw: string) {
  const k = raw.trim().toLowerCase().replace(/\s+/g, " ");
  return headerAliases[k] || raw.trim();
}

type Kind = keyof typeof headers;
type Row = Record<string, string>;
type Review = { row: number; label: string; issues: string[] };

function parse(content: string): Row[] {
  const s = content.replace(/^\ufeff/, "").trim();
  if (s.startsWith("[")) {
    const a = JSON.parse(s);
    if (
      !Array.isArray(a) ||
      a.some((r) => !r || typeof r !== "object" || Array.isArray(r))
    )
      throw new Error("Use an array of records.");
    return a.map((r) =>
      Object.fromEntries(
        Object.entries(r).map(([k, v]) => [normalizeKey(k), String(v ?? "")]),
      ),
    );
  }
  const rows: string[][] = [];
  let line: string[] = [],
    v = "",
    quoted = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '"') {
      if (quoted && s[i + 1] === '"') {
        v += '"';
        i++;
      } else quoted = !quoted;
    } else if (ch === "," && !quoted) {
      line.push(v);
      v = "";
    } else if ((ch === "\n" || ch === "\r") && !quoted) {
      if (ch === "\r" && s[i + 1] === "\n") i++;
      line.push(v);
      if (line.some((x) => x.trim())) rows.push(line);
      line = [];
      v = "";
    } else v += ch;
  }
  if (quoted) throw Error("Unclosed quoted CSV field.");
  line.push(v);
  if (line.some((x) => x.trim())) rows.push(line);
  const keys = (rows.shift() || []).map(normalizeKey);
  if (new Set(keys).size !== keys.length || keys.includes(""))
    throw Error("CSV headers must be unique and non-empty.");
  return rows.map((r, i) => {
    if (r.length !== keys.length)
      throw Error(`CSV row ${i + 2} has the wrong column count.`);
    return Object.fromEntries(keys.map((k, j) => [k, r[j]]));
  });
}

export function BulkImport({ refresh }: { refresh: () => Promise<void> }) {
  const [kind, setKind] = useState<Kind>("teams"),
    [content, setContent] = useState(""),
    [updateExisting, setUpdateExisting] = useState(true),
    [review, setReview] = useState<Review[]>([]),
    [rows, setRows] = useState<Row[]>([]),
    [err, setErr] = useState(""),
    [note, setNote] = useState(""),
    [busy, setBusy] = useState(false),
    [run, setRun] = useState(false),
    [out, setOut] = useState<string[]>([]);
  const stop = useRef(false);
  const reset = () => {
    setReview([]);
    setRows([]);
    setOut([]);
    setNote("");
    setErr("");
  };
  const preview = async () => {
    reset();
    setBusy(true);
    try {
      if (content.length > 130000) throw Error("Use a file under 130 KB.");
      const parsed = parse(content);
      if (!parsed.length || parsed.length > 25)
        throw Error("Import 1–25 records at a time.");
      const required = requiredHeaders[kind];
      if (parsed.some((r) => required.some((k) => !(k in r))))
        throw Error("Required columns: " + required.join(", "));
      const r = await api("imports", "POST", {
        action: "preview",
        kind,
        updateExisting,
        rows: parsed,
      });
      setRows(parsed);
      setReview(r.review);
      setNote(
        r.ready
          ? "Validation passed. Review the rows before committing."
          : "Fix the flagged rows and preview again.",
      );
    } catch (e) {
      setErr(msg(e));
    } finally {
      setBusy(false);
    }
  };
  const completed = out.filter(Boolean).length;
  return (
    <div className="admin-tool">
      <div className="admin-section-top">
        <div>
          <div className="eyebrow">DATA INTAKE // PARALLEL BATCH OPERATIONS</div>
          <h3>Bulk import</h3>
          <p>
            Import teams, update team submissions &amp; permissions, or add
            participants, results, and posts in parallel.
          </p>
        </div>
        <FileSpreadsheet size={25} />
      </div>
      <div className="form-panel bulk-panel">
        <label>
          Import resource
          <select
            disabled={busy || run}
            value={kind}
            onChange={(e) => {
              setKind(e.target.value as Kind);
              setContent("");
              reset();
            }}
          >
            {(Object.keys(headers) as Kind[]).map((k) => (
              <option value={k} key={k}>
                {labels[k]}
              </option>
            ))}
          </select>
        </label>
        {kind === "teams" && (
          <label className="checkbox">
            <input
              type="checkbox"
              disabled={busy || run}
              checked={updateExisting}
              onChange={(e) => {
                setUpdateExisting(e.target.checked);
                reset();
              }}
            />
            Update existing teams when Team ID already exists (proposal, links,
            permission to edit, status)
          </label>
        )}
        <div className="actions">
          <label className="btn upload-control">
            <Upload size={14} />
            Load CSV or JSON
            <input
              aria-label="Import data file"
              type="file"
              accept=".csv,.json,text/csv,application/json"
              disabled={busy || run}
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                reset();
                if (f.size > 130000) {
                  setErr("File exceeds 130 KB.");
                  return;
                }
                try {
                  setContent(await f.text());
                } catch {
                  setErr("Could not read this file.");
                }
              }}
            />
          </label>
          <button
            className="btn"
            onClick={() => {
              const sample =
                kind === "submissions"
                  ? "team_id,Project proposal,Presentation link,Concept video link,permission to edit,status\r\n"
                  : headers[kind].join(",") + "\r\n";
              const url = URL.createObjectURL(
                new Blob([sample], { type: "text/csv" }),
              );
              const a = document.createElement("a");
              a.href = url;
              a.download = kind + "-template.csv";
              a.click();
              setTimeout(() => URL.revokeObjectURL(url), 1500);
            }}
          >
            <Download size={14} />
            CSV template
          </button>
        </div>
        <label>
          CSV or JSON records
          <textarea
            disabled={busy || run}
            autoComplete="off"
            spellCheck={false}
            value={content}
            onChange={(e) => {
              setContent(e.target.value);
              reset();
            }}
            placeholder={
              kind === "submissions"
                ? "team_id,Project proposal,Presentation link,Concept video link,permission to edit,status"
                : headers[kind].join(",")
            }
            rows={6}
          />
        </label>
        <p className="small">
          Up to 25 rows · Supports friendly headers (
          <code>Project proposal</code>, <code>Presentation link</code>,{" "}
          <code>Concept video link</code>, <code>permission to edit</code>,{" "}
          <code>status</code>). Status accepts Under review, Shortlisted, Not
          shortlisted, or Completed; permission accepts yes/no, allow/lock, or
          auto.
        </p>
        <button
          className="btn"
          disabled={busy || run || !content.trim()}
          onClick={preview}
        >
          <Check size={14} />
          {busy ? "Checking…" : "Validate import"}
        </button>
        <ErrorLine error={err} />
        {note && (
          <div className="info-box" role="status">
            {note}
          </div>
        )}
        {review.length > 0 && (
          <>
            {(run || completed > 0) && (
              <div className="progress-track" aria-label="Import progress">
                <div
                  className="progress-fill"
                  style={{
                    width: `${Math.round((completed / review.length) * 100)}%`,
                  }}
                />
              </div>
            )}
            <div className="bulk-review">
              {review.map((r, i) => (
                <div className="list-row" key={i}>
                  <span className="mini">{String(r.row).padStart(2, "0")}</span>
                  <strong>{r.label}</strong>
                  <small>{out[i] || r.issues.join(" · ") || "Ready"}</small>
                </div>
              ))}
            </div>
            <div className="actions">
              <button
                className="btn primary"
                disabled={
                  run || !!out.length || review.some((r) => r.issues.length > 0)
                }
                onClick={async () => {
                  setRun(true);
                  stop.current = false;
                  const statuses = new Array(rows.length).fill("");
                  const chunkSize = 8;
                  const chunks: { start: number; slice: Row[] }[] = [];
                  for (let i = 0; i < rows.length; i += chunkSize) {
                    chunks.push({ start: i, slice: rows.slice(i, i + chunkSize) });
                  }
                  let ok = 0;
                  let processed = 0;
                  // Run independent chunks in parallel (for participants, single batch avoids cross-chunk team collisions).
                  const concurrency = kind === "participants" ? 1 : 2;
                  await runPool(chunks, concurrency, async ({ start, slice }) => {
                    if (stop.current) return;
                    try {
                      const res = await api("imports", "POST", {
                        action: "apply",
                        kind,
                        updateExisting,
                        rows: slice,
                      });
                      const list = res.results || [];
                      list.forEach(
                        (
                          item: { row: number; ok: boolean; message: string },
                          idx: number,
                        ) => {
                          statuses[start + idx] = item.message || (item.ok ? "Imported" : "Failed");
                          if (item.ok) ok++;
                          processed++;
                        },
                      );
                    } catch (x) {
                      const message = msg(x);
                      slice.forEach((_, idx) => {
                        statuses[start + idx] = message;
                        processed++;
                      });
                    }
                    setOut([...statuses]);
                  });
                  setRun(false);
                  setRows([]);
                  setContent("");
                  try {
                    await refresh();
                  } catch {
                    setErr(
                      "Import finished. Reload the panel to refresh the directory.",
                    );
                  }
                  setNote(
                    `${ok} imported · ${processed - ok} failed · ${review.length - processed} not processed.`,
                  );
                }}
              >
                {run ? "Importing in parallel…" : `Import ${review.length} rows`}
              </button>
              {run && (
                <button
                  className="btn"
                  onClick={() => {
                    stop.current = true;
                  }}
                >
                  Stop after current batch
                </button>
              )}
            </div>
            <p className="small">
              Processed in parallel server batches for fast throughput.
              Passwords are never displayed in the review.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
