import { useDeferredValue, useEffect, useMemo, useState } from "react";
import {
  Checks as CheckCheck,
  Certificate as FileBadge,
  UploadSimple as Upload,
  ArrowUpRight,
  DownloadSimple as Download,
  MagnifyingGlass as Search,
  UsersThree as UsersRound,
  Copy,
  ShareNetwork as Share2,
  ArrowSquareOut as ExternalLink,
} from "@phosphor-icons/react";
import { api, downloadFile, msg, runPool } from "../lib/client";
import type { Cert, Team } from "../lib/client";
import { Artwork } from "./CredentialDesk";
import type { Person } from "../lib/credentialCanvas";
import { Empty, ErrorLine, Load, Modal } from "./UI";

type Recipient = {
  id: string;
  teamId: string;
  teamStatus: string;
  username: string;
  name: string;
  team: string;
  demo: boolean;
};
const presets = {
  participation: "Certificate of Participation",
  first_place: "Certificate of Achievement — First Place",
  second_place: "Certificate of Achievement — Second Place",
  third_place: "Certificate of Achievement — Third Place",
  appreciation: "Certificate of Appreciation",
  merit: "Certificate of Merit",
};
const BADGE_LABELS: Record<AwardKind, string> = {
  participation: "PARTICIPATION BADGE",
  first_place: "1ST PLACE BADGE",
  second_place: "2ND PLACE BADGE",
  third_place: "3RD PLACE BADGE",
  appreciation: "APPRECIATION",
  merit: "MERIT",
  custom: "A4 LANDSCAPE",
};
type AwardKind = keyof typeof presets | "custom";
export function AssignmentDesk({
  teams,
  certs,
  refresh,
  studio,
}: {
  teams: Team[];
  certs: Cert[];
  refresh: () => Promise<void>;
  studio: () => void;
}) {
  const [template, setTemplate] = useState<{
      title: string;
      revision: string;
      sample: Person;
    } | null>(null),
    [selected, select] = useState<Set<string>>(new Set()),
    [search, setSearch] = useState(""),
    [csv, setCSV] = useState(""),
    [importing, setImporting] = useState(false),
    [err, setErr] = useState(""),
    [note, setNote] = useState(""),
    [busy, setBusy] = useState(false);
  const [kind, setKind] = useState<AwardKind>("participation"),
    [custom, setCustom] = useState(""),
    [teamFilter, setTeamFilter] = useState("all"),
    [statusFilter, setStatusFilter] = useState("all");
  const title = kind === "custom" ? custom.trim() : presets[kind];
  const load = async () => {
    setErr("");
    try {
      const d = await api("designs");
      const configured = d.certificate.awardTitle || presets.participation;
      const initial = (Object.keys(presets) as (keyof typeof presets)[]).find(
        (k) => presets[k].toLowerCase() === configured.toLowerCase(),
      );
      setKind(initial || "custom");
      setCustom(initial ? "" : configured);
      setTemplate({
        title: d.certificate.awardTitle || "Certificate of participation",
        revision: d.certificate.revision,
        sample: d.sample,
      });
    } catch (e) {
      setErr(msg(e));
    }
  };
  useEffect(() => {
    void load();
  }, []);
  const directory = useMemo(() => {
    const live: Recipient[] = teams.flatMap((t) =>
      t.members
        .filter((m) => m.id && m.username)
        .map((m) => ({
          id: m.id!,
          teamId: t.user_id,
          teamStatus: t.status,
          username: m.username!,
          name: m.name,
          team: t.name,
          demo: false,
        })),
    );
    const demo = template?.sample;
    return demo?.id
      ? [
          ...live,
          {
            id: demo.id,
            teamId: demo.workspace,
            teamStatus: demo.status || "Shortlisted",
            username: demo.username,
            name: demo.name,
            team: demo.team,
            demo: true,
          },
        ]
      : live;
  }, [teams, template]);
  const deferredSearch = useDeferredValue(search);
  const assignments = useMemo(
    () =>
      new Map(
        certs.filter((c) => c.recipientId).map((c) => [c.recipientId, c]),
      ),
    [certs],
  );
  const filtered = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return directory.filter((p) => {
      if (teamFilter !== "all" && p.teamId !== teamFilter) return false;
      if (statusFilter !== "all" && p.teamStatus !== statusFilter) return false;
      if (!q) return true;
      return [p.name, p.username, p.team].join(" ").toLowerCase().includes(q);
    });
  }, [directory, deferredSearch, teamFilter, statusFilter]);
  const sameAward = (id: string) =>
    assignments.get(id)?.title.trim().toLowerCase() === title.toLowerCase();
  const eligible = filtered.filter((p) => !sameAward(p.id));
  const picked = directory.filter(
    (p) => selected.has(p.id) && !sameAward(p.id),
  );
  const replacements = picked.filter((p) => assignments.has(p.id));
  const change = (id: string) => {
    const n = new Set(selected);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    select(n);
    setNote("");
  };
  const importNames = () => {
    setErr("");
    const lines = csv
      .replace(/^\ufeff/, "")
      .split(/\r?\n/)
      .map((x) => x.trim())
      .filter(Boolean);
    if (!lines.length) {
      setErr("Add at least one username.");
      return;
    }
    let names: string[];
    if (lines[0].toLowerCase() === "username") lines.shift();
    try {
      names = lines
        .flatMap((x) => x.split(","))
        .map((x) =>
          x
            .trim()
            .replace(/^"(.*)"$/, "$1")
            .replace(/^@/, "")
            .toLowerCase(),
        )
        .filter(Boolean);
      if (!names.length || names.length > 100)
        throw Error("Import 1–100 usernames at a time.");
      const people = new Map(
        directory.map((p) => [p.username.toLowerCase(), p]),
      );
      const unknown = names.filter((n) => !people.has(n));
      if (unknown.length)
        throw Error("Unknown usernames: " + unknown.slice(0, 8).join(", "));
      const next = new Set(selected);
      for (const n of names) {
        const id = people.get(n)!.id;
        if (!sameAward(id)) next.add(id);
      }
      if (next.size > 100)
        throw Error("Select at most 100 recipients per batch.");
      select(next);
      setImporting(false);
      setCSV("");
      setNote(
        next.size
          ? "Matching recipients selected. Review the table, then issue."
          : "These recipients already have this award.",
      );
    } catch (e) {
      setErr(msg(e));
    }
  };
  if (!template)
    return err ? (
      <>
        <ErrorLine error={err} />
        <button className="btn" onClick={load}>
          Reload recipients
        </button>
      </>
    ) : (
      <Load />
    );
  return (
    <section className="admin-tool assign-desk">
      <div className="admin-section-top">
        <div>
          <div className="eyebrow">ISSUER REGISTRY // DISTRIBUTION</div>
          <h3>Certificate recipients</h3>
          <p>
            Choose an award type, then select its recipients. Each participant
            has one current certificate.
          </p>
        </div>
        <button className="btn" onClick={studio}>
          Configure template <ArrowUpRight size={14} />
        </button>
      </div>
      <div className="award-config">
        <FileBadge size={22} />
        <div>
          <label>
            Certificate type
            <select
              aria-label="Certificate type"
              value={kind}
              disabled={busy}
              onChange={(e) => {
                setKind(e.target.value as AwardKind);
                select(new Set());
                setNote("");
                setErr("");
              }}
            >
              <option value="participation">Participation (Participation badge)</option>
              <option value="first_place">1st Place Winner (Gold badge)</option>
              <option value="second_place">2nd Place Winner (Silver badge)</option>
              <option value="third_place">3rd Place Winner (Bronze badge)</option>
              <option value="appreciation">Appreciation</option>
              <option value="merit">Merit</option>
              <option value="custom">Custom award</option>
            </select>
          </label>
          {kind === "custom" ? (
            <label>
              Custom certificate title
              <input
                required
                maxLength={150}
                value={custom}
                disabled={busy}
                onChange={(e) => {
                  setCustom(e.target.value);
                  setNote("");
                }}
                placeholder="e.g. Certificate of Technical Excellence"
              />
              <small>
                This exact title appears on the PDF and its public verification
                record.
              </small>
            </label>
          ) : (
            <strong>{title}</strong>
          )}
        </div>
        <span className="badge">{BADGE_LABELS[kind]}</span>
      </div>
      <div className="admin-filters">
        <label className="search">
          <Search size={15} />
          <input
            aria-label="Search certificate recipients"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search participant, username or team"
          />
        </label>
        <select
          aria-label="Filter recipients by team"
          value={teamFilter}
          disabled={busy}
          onChange={(e) => setTeamFilter(e.target.value)}
        >
          <option value="all">All teams ({teams.length})</option>
          {teams.map((t) => (
            <option key={t.user_id} value={t.user_id}>
              {t.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter recipients by team status"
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
        <button
          className="btn"
          onClick={() => {
            setImporting(true);
            setErr("");
          }}
        >
          <Upload size={14} />
          Import usernames
        </button>
      </div>
      {note && (
        <div className="success" role="status">
          {note}
        </div>
      )}
      {!importing && <ErrorLine error={err} />}
      <div className="assignment-scroll">
        <table className="assignment-table">
          <thead>
            <tr>
              <th>
                <input
                  aria-label="Select all eligible recipients"
                  type="checkbox"
                  disabled={!eligible.length || busy}
                  checked={
                    !!eligible.length &&
                    eligible.every((p) => selected.has(p.id))
                  }
                  onChange={(e) => {
                    const n = new Set(selected);
                    for (const p of eligible)
                      e.target.checked ? n.add(p.id) : n.delete(p.id);
                    select(n);
                  }}
                />
              </th>
              <th>PARTICIPANT</th>
              <th>TEAM</th>
              <th>CURRENT CERTIFICATE</th>
              <th>ISSUANCE</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((p) => {
              const c = assignments.get(p.id);
              return (
                <tr key={p.id}>
                  <td>
                    <input
                      aria-label={"Select " + p.username}
                      type="checkbox"
                      checked={selected.has(p.id) && !sameAward(p.id)}
                      disabled={sameAward(p.id) || busy}
                      onChange={() => change(p.id)}
                    />
                  </td>
                  <td>
                    <strong>{p.name}</strong>
                    <small>
                      @{p.username}
                      {p.demo ? " · DEMO" : ""}
                    </small>
                  </td>
                  <td>{p.team}</td>
                  <td>{c?.title || "—"}</td>
                  <td>
                    {c ? (
                      <span className="badge">
                        {c.revoked
                          ? "Revoked"
                          : c.pending
                            ? "Assigned"
                            : "Ready"}
                      </span>
                    ) : (
                      <small>Not issued</small>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!filtered.length && (
          <Empty title="No matching recipients">
            Add a participant in the directory or change your search.
          </Empty>
        )}
      </div>
      <div className="admin-save">
        <span className="small">
          <UsersRound size={14} /> {picked.length} selected
          {replacements.length
            ? ` · ${replacements.length} replacement(s)`
            : ""}{" "}
          · up to 100 per batch
        </span>
        <button
          className="btn"
          disabled={!selected.size || busy}
          onClick={() => select(new Set())}
        >
          Clear
        </button>
        <button
          className="btn primary"
          disabled={busy || !picked.length || picked.length > 100 || !title}
          onClick={async () => {
            if (
              replacements.length &&
              !window.confirm(
                `Replace the current certificate for ${replacements.length} participant(s) with “${title}”? Their old verification links will report Superseded.`,
              )
            )
              return;
            setBusy(true);
            setErr("");
            setNote("");
            try {
              const r = await api("certificates", "POST", {
                action: "assign",
                certificateType: kind,
                customTitle: kind === "custom" ? title : undefined,
                replaceExisting: replacements.length > 0,
                revision: template.revision,
                recipients: picked.map((p) => ({
                  team_id: p.teamId,
                  member_id: p.id,
                  previousCertificateId: assignments.get(p.id)?.id || null,
                })),
              });
              await refresh();
              select(new Set());
              setNote(
                `${title}: ${r.issued} assigned · ${r.replaced} replaced · ${r.unchanged} unchanged.${r.conflicts ? ` ${r.conflicts} changed in another session; review the table and retry.` : ""}`,
              );
            } catch (e) {
              setErr(msg(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          <CheckCheck size={15} />
          {busy
            ? "Issuing…"
            : replacements.length
              ? "Replace and issue"
              : "Issue to selected"}
        </button>
      </div>
      {importing && (
        <Modal
          title="Import certificate recipients"
          label="ISSUANCE // USERNAME LIST"
          close={() => setImporting(false)}
        >
          <p>
            Paste usernames or upload a one-column CSV with a{" "}
            <code>username</code> header. Import selects existing people; it
            does not create accounts or issue anything until you confirm.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              importNames();
            }}
          >
            <label>
              Username CSV
              <input
                type="file"
                accept=".csv,.txt,text/csv"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  if (f.size > 20000) {
                    setErr("Use a CSV under 20 KB.");
                    return;
                  }
                  try {
                    setCSV(await f.text());
                    setErr("");
                  } catch {
                    setErr("Could not read the file.");
                  }
                }}
              />
            </label>
            <label>
              Recipient usernames
              <textarea
                required
                rows={5}
                maxLength={20000}
                value={csv}
                onChange={(e) => setCSV(e.target.value)}
                placeholder={"username\nparticipant.one\nparticipant.two"}
              />
            </label>
            <ErrorLine error={err} />
            <button className="btn primary">Select matching recipients</button>
          </form>
        </Modal>
      )}
    </section>
  );
}

function shareURL(c: Cert) {
  return (
    c.verification ||
    location.origin + "/#verify?code=" + encodeURIComponent(c.id)
  );
}
function linkedin(c: Cert, demo: boolean) {
  const d = new Date(c.created_at || Date.now());
  const q = new URLSearchParams({
    startTask: "CERTIFICATION_NAME",
    name: (demo ? "Sample — " : "") + c.title,
    organizationName: "IET TechSphere",
    issueYear: String(d.getUTCFullYear()),
    issueMonth: String(d.getUTCMonth() + 1),
    certId: c.id,
    certUrl: shareURL(c),
  });
  return "https://www.linkedin.com/profile/add?" + q;
}
export function CertificateWallet({ demo }: { demo: boolean }) {
  const [items, setItems] = useState<Cert[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [share, setShare] = useState<Cert | null>(null),
    [message, setMessage] = useState(""),
    [downloading, setDownloading] = useState<string | null>(null),
    [attempt, retry] = useState(0);
  useEffect(() => {
    let live = true;
    const run = async () => {
      setLoading(true);
      setError("");
      try {
        let rows: Cert[] = await api("certificates");
        if (!live) return;
        setItems(rows);
        setLoading(false);
        const pending = rows.filter((c) => c.pending && !c.revoked);
        if (pending.length) {
          await runPool(pending, 4, async (c) => {
            if (!live) return;
            await api("certificates?prepare=" + encodeURIComponent(c.id));
          });
          if (live) {
            rows = await api("certificates");
            if (live) setItems(rows);
          }
        }
      } catch (e) {
        if (live) setError(msg(e));
      } finally {
        if (live) setLoading(false);
      }
    };
    void run();
    return () => {
      live = false;
    };
  }, [attempt]);
  const controls = (c: Cert) => (
    <div className="cert-actions">
      <button
        className="btn primary"
        disabled={downloading === c.id}
        onClick={async () => {
          setDownloading(c.id);
          setError("");
          try {
            await downloadFile(c.url, c.id + ".pdf");
          } catch (e) {
            setError(msg(e));
          } finally {
            setDownloading(null);
          }
        }}
      >
        <Download size={14} />
        {downloading === c.id ? "Preparing PDF…" : "Download PDF"}
      </button>
      <button
        className="btn"
        onClick={async () => {
          setMessage("");
          if (navigator.share) {
            try {
              await navigator.share({
                title: c.title,
                text: (demo ? "Sample credential: " : "") + c.title,
                url: shareURL(c),
              });
              return;
            } catch (e) {
              if (e instanceof Error && e.name === "AbortError") return;
            }
          }
          setShare(c);
        }}
      >
        <Share2 size={14} />
        Share
      </button>
      <button
        className="btn"
        onClick={() => {
          setMessage("");
          setShare(c);
        }}
      >
        Post on social
      </button>
      <a
        className="btn"
        href={linkedin(c, demo)}
        target="_blank"
        rel="noreferrer"
      >
        Add to LinkedIn <ExternalLink size={13} />
      </a>
      <a className="text-link" href={shareURL(c)}>
        Verify <ArrowUpRight size={13} />
      </a>
    </div>
  );
  const card = (c: Cert) => (
    <article className="wallet-record" key={c.id}>
      <div className="panel-title">
        <FileBadge size={18} />
        <h3>{c.title}</h3>
        <span className="badge">
          {c.revoked ? "Revoked" : c.pending ? "Preparing" : "Issued"}
        </span>
      </div>
      <p className="small">
        {c.recipient} · {c.id}
      </p>
      {c.revoked ? (
        <p>This credential is no longer valid.</p>
      ) : c.pending ? (
        <p role="status">Preparing your personal certificate…</p>
      ) : (
        <>
          {c.preview && (
            <Artwork
              layout={c.preview.layout}
              person={c.preview.person}
              title={c.title}
              token={shareURL(c)}
              foot={(demo ? "SAMPLE ONLY / NOT AN AWARD   ·   " : "") + c.id}
              dates={{ issued: c.created_at }}
              event={c.preview.event}
            />
          )}{" "}
          {controls(c)}
        </>
      )}
    </article>
  );
  return (
    <section className="section certificate-wallet">
      <div className="gate-heading">
        <div>
          <div className="eyebrow">CREDENTIAL VAULT</div>
          <h2>My certificates</h2>
        </div>
        <span className="gate-stamp">{items.length} RECORDS</span>
      </div>
      <ErrorLine error={error} />
      {error && (
        <button className="btn" onClick={() => retry((x) => x + 1)}>
          Retry preparation
        </button>
      )}
      {loading ? (
        <Load />
      ) : !items.length ? (
        <Empty title="No certificates issued yet">
          An award assigned by the event desk will appear here automatically.
        </Empty>
      ) : (
        items.map(card)
      )}
      {share && (
        <Modal
          title="Share your certificate"
          label="CREDENTIAL // PUBLIC VERIFICATION"
          close={() => setShare(null)}
        >
          <p>
            Share the verification link, not your private PDF download. The
            public page confirms authenticity without revealing your roster or
            login details.
          </p>
          <label>
            Verification link
            <input
              readOnly
              value={shareURL(share)}
              onFocus={(e) => e.target.select()}
            />
          </label>
          <div className="actions">
            <button
              className="btn primary"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(shareURL(share));
                  setMessage("Verification link copied.");
                } catch {
                  setMessage("Select and copy the verification link above.");
                }
              }}
            >
              <Copy size={14} />
              Copy link
            </button>
            <a
              className="btn"
              href={
                "https://www.linkedin.com/sharing/share-offsite/?url=" +
                encodeURIComponent(shareURL(share))
              }
              target="_blank"
              rel="noreferrer"
            >
              Post on LinkedIn
            </a>
            <a
              className="btn"
              href={
                "https://twitter.com/intent/tweet?" +
                new URLSearchParams({
                  text:
                    (demo ? "Sample credential: " : "") +
                    share.title +
                    " · Aarambh 2.0",
                  url: shareURL(share),
                })
              }
              target="_blank"
              rel="noreferrer"
            >
              Post on X
            </a>
          </div>
          {message && <p role="status">{message}</p>}
        </Modal>
      )}
    </section>
  );
}
