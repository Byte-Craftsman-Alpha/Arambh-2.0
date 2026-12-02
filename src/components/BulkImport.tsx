import { useRef, useState } from "react";
import { Upload, Download, Check, FileSpreadsheet } from "lucide-react";
import { api, msg } from "../lib/client";
import { ErrorLine } from "./UI";
const headers = {
  teams: ["team_id", "name", "college", "track_id"],
  participants: ["team_id", "name", "year", "username", "password"],
  results: ["team_id", "rank", "project"],
  posts: ["kind", "title", "body", "link"],
};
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
        Object.entries(r).map(([k, v]) => [k, String(v ?? "")]),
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
  const keys = (rows.shift() || []).map((x) => x.trim());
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
      const required = headers[kind].filter((k) => k !== "link");
      if (parsed.some((r) => required.some((k) => !(k in r))))
        throw Error("Required columns: " + required.join(", "));
      const r = await api("imports", "POST", {
        action: "preview",
        kind,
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
  return (
    <div className="admin-tool">
      <div className="admin-section-top">
        <div>
          <div className="eyebrow">DATA INTAKE // BATCH OPERATIONS</div>
          <h3>Bulk import</h3>
          <p>
            Import teams first, then participants and results using their team
            IDs.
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
            {Object.keys(headers).map((k) => (
              <option value={k} key={k}>
                {k.charAt(0).toUpperCase() + k.slice(1)}
              </option>
            ))}
          </select>
        </label>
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
              const url = URL.createObjectURL(
                new Blob([headers[kind].join(",") + "\r\n"], {
                  type: "text/csv",
                }),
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
            placeholder={headers[kind].join(",")}
            rows={6}
          />
        </label>
        <p className="small">
          Up to 25 rows · Teams: unique 3–32 character ID and track number.
          Participants: year 1 or 2 and a unique 12+ character initial password.
          Results: rank 1–3. Posts: Article or Social. Imports never overwrite
          existing records.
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
                  const statuses: string[] = [];
                  let ok = 0;
                  for (const row of rows) {
                    if (stop.current) break;
                    try {
                      await api("imports", "POST", {
                        action: "apply",
                        kind,
                        rows: [row],
                      });
                      statuses.push("Imported");
                      ok++;
                    } catch (x) {
                      statuses.push(msg(x));
                    }
                    setOut([...statuses]);
                  }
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
                    `${ok} imported · ${statuses.length - ok} failed · ${review.length - statuses.length} not processed. Local file contents cleared.`,
                  );
                }}
              >
                {run ? "Importing…" : `Import ${review.length} rows`}
              </button>
              {run && (
                <button
                  className="btn"
                  onClick={() => {
                    stop.current = true;
                  }}
                >
                  Stop after current row
                </button>
              )}
            </div>
            <p className="small">
              Each row commits independently. A stopped or partially successful
              import does not roll back successful rows. Passwords are never
              displayed in the review.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
