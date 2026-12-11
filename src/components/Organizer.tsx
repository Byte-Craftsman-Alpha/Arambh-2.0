import { useDeferredValue, useEffect, useMemo, useState } from "react";
import type { PortalUser } from "../lib/client";
import {
  Plus,
  SignOut as LogOut,
  Certificate as FileBadge,
  MagnifyingGlass as Search,
  ShieldCheck,
  ArrowUpRight,
  PencilSimple as Edit3,
  Trash as Trash2,
  DownloadSimple as Download,
} from "@phosphor-icons/react";
import { api, downloadFile, signOut, msg, file64 } from "../lib/client";
import type { Hub, Team, Post, Cert, TeamEditScope } from "../lib/client";
import { AuthForm, TeamForm } from "./Account";
import { Load, ErrorLine, Modal, Empty } from "./UI";
import { ParticipantDirectory, EventSettings } from './AdminTools';
import {PassScanner,DesignStudio} from './CredentialDesk';
import {BulkImport} from './BulkImport';
import {BulkPassExport} from './BulkPassExport';
import {AssignmentDesk} from './CertificateAssignments';
import {TeamLogoControl} from './TeamLogoControl';
import {TeamDeckControl} from './TeamDeckControl';
import {LeaderboardAdmin} from './LeaderboardAdmin';
import { LockKey as LockKeyhole, LockKeyOpen, UsersThree, Crown } from "@phosphor-icons/react";
export function Organizer({
  data,
  user,
  refresh,
  standaloneScanner = false,
}: {
  data: Hub;
  user: PortalUser | null;
  refresh: () => Promise<void>;
  standaloneScanner?: boolean;
}) {
  const [tab, setTab] = useState(standaloneScanner ? "Pass scanner" : "Participants"),
    [teams, setTeams] = useState<Team[]>([]),
    [editScope, setEditScope] = useState<TeamEditScope>("none"),
    [certs, setCerts] = useState<Cert[]>([]),
    [loading, setLoading] = useState(true),
    [allowed, setAllowed] = useState(false),
    [error, setError] = useState(""),
    [note, setNote] = useState(""),
    [busy, setBusy] = useState(false),
    [query, setQuery] = useState(""),
    [trackFilter, setTrackFilter] = useState("all"),
    [statusFilter, setStatusFilter] = useState("all"),
    [editing, setEditing] = useState<Team | null>(null),
    [post, setPost] = useState<Post | "new" | null>(null),
    [award, setAward] = useState(false),
    [downloadingCert, setDownloadingCert] = useState<string | null>(null),
    [confirm, setConfirm] = useState<{
      resource: string;
      body: object;
      title: string;
    } | null>(null);
  const deferredQuery = useDeferredValue(query);
  const load = async () => {
    const [r, c] = await Promise.all([api("teams?all=1"), api("certificates?all=1")]);
    setTeams(r.teams);
    setEditScope(r.team_edit_scope || "none");
    setCerts(c);
    setAllowed(r.staff);
  };
  useEffect(() => {
    if (user) {
      setLoading(true);
      setAllowed(false);
      setError("");
      load()
        .catch((e) => setError(msg(e)))
        .finally(() => setLoading(false));
    }
  }, [user?.id]);
  const mutate = async (
    path: string,
    method: string,
    body: object,
    onDone?: () => void,
  ) => {
    setBusy(true);
    setError("");
    setNote("");
    try {
      await api(path, method, body);
      const tasks: Promise<void>[] = [load()];
      if (["posts", "results", "event"].includes(path)) tasks.push(refresh());
      await Promise.all(tasks);
      onDone?.();
      setNote("Changes saved to the event console.");
    } catch (e) {
      setError(msg(e));
    } finally {
      setBusy(false);
    }
  };
  const setAllTeamsEdit = (canEdit: boolean) => {
    setTeams((prev) => prev.map((t) => ({ ...t, can_edit: canEdit })));
    void mutate(
      "teams",
      "PUT",
      { action: "bulk_permission", can_edit: canEdit },
      () =>
        setNote(
          canEdit
            ? `Enabled team detail editing for all ${teams.length} teams.`
            : `Locked team detail editing for all ${teams.length} teams.`,
        ),
    );
  };
  const updateEditScope = (scope: TeamEditScope) => {
    setEditScope(scope);
    void mutate(
      "teams",
      "PUT",
      { action: "edit_scope", scope },
      () =>
        setNote(
          scope === "none"
            ? "Team detail editing disabled for all participants and leaders."
            : scope === "leader"
              ? "Team detail editing restricted to team leaders on unlocked teams."
              : "Team detail editing enabled for all participants on unlocked teams.",
        ),
    );
  };
  const enabledTeamsCount = teams.filter((t) => t.can_edit === true).length;
  const lockedTeamsCount = teams.filter((t) => t.can_edit === false).length;
  const allLocked = teams.length > 0 && lockedTeamsCount === teams.length;
  const allEnabled = teams.length > 0 && enabledTeamsCount === teams.length;
  const trackTitleById = useMemo(
    () => new Map(data.tracks.map((tr) => [tr.id, tr.title])),
    [data.tracks],
  );
  const filtered = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    const compactQ = q.replace(/[\s-]+/g, "");
    return teams.filter((t) => {
      if (trackFilter !== "all" && String(t.track_id) !== trackFilter) return false;
      if (statusFilter !== "all" && t.status !== statusFilter) return false;
      if (!q) return true;
      const trackTitle = trackTitleById.get(t.track_id) || "";
      const haystack = (
        t.team_code +
        " " +
        t.name +
        " " +
        t.college +
        " " +
        t.email +
        " " +
        trackTitle +
        " " +
        t.members.map((m) => `${m.name} ${m.username || ""}`).join(" ")
      ).toLowerCase();
      return (
        haystack.includes(q) ||
        t.team_code.toLowerCase().replace(/[\s-]+/g, "").includes(compactQ)
      );
    });
  }, [teams, deferredQuery, trackFilter, statusFilter, trackTitleById]);
  if (!user) return <AuthForm organizer />;
  if (loading) return <Load />;
  if (!allowed)
    return (
      <div className="form-panel">
        <ShieldCheck />
        <h3>Restricted terminal</h3>
        <ErrorLine error={error || "Organizer clearance required."} />
        <button className="btn" onClick={() => signOut().catch(e=>setError(msg(e)))}>
          Sign out and switch account
        </button>
      </div>
    );
  const problem = <ErrorLine error={error} />;
  if (standaloneScanner) {
    return (
      <>
        <div className="account-bar">
          <span>
            <ShieldCheck size={15} /> Gate scanner · {user.username}
          </span>
          <div>
            <button onClick={() => signOut().catch(e=>setError(msg(e)))}>
              <LogOut size={15} /> Sign out
            </button>
          </div>
        </div>
        {problem}
        <PassScanner teams={teams} standalone />
      </>
    );
  }
  return (
    <>
      <div className="account-bar">
        <span>
          <ShieldCheck size={15} /> Admin clearance granted · {user.username}
        </span>
        <div>
        <a className="text-link" href="/api/source" download><Download size={14}/> Download source</a>
        <button onClick={() => signOut().catch(e=>setError(msg(e)))}>
          <LogOut size={15} /> Sign out
        </button>
        </div>
      </div>
      <div className="admin-tab-clusters" role="tablist" aria-label="Organizer sections">
        {[
          { label: "LIVE OPS", items: ["Pass scanner", "Leaderboard", "Participants", "Teams"] },
          { label: "CREDENTIALS", items: ["Bulk passes", "Credential studio", "Certificates"] },
          { label: "EVENT & CONTENT", items: ["Publishing", "Results", "Bulk import", "Event settings"] },
        ].map((group) => (
          <div className="admin-cluster" key={group.label}>
            <span className="admin-cluster-label">{group.label}</span>
            <div className="admin-cluster-tabs">
              {group.items.map((x) => (
                <button
                  key={x}
                  role="tab"
                  aria-selected={tab === x}
                  className={tab === x ? "selected" : ""}
                  onClick={() => {
                    setTab(x);
                    setError("");
                    setNote("");
                  }}
                >
                  {x}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      {problem}
      {note && (
        <div className="success" role="status">
          {note}
        </div>
      )}
      {tab==='Leaderboard'?<LeaderboardAdmin teams={teams} data={data} refresh={refresh}/>:tab==='Bulk passes'?<BulkPassExport teams={teams} studio={()=>setTab('Credential studio')}/>:tab==='Pass scanner'?<PassScanner teams={teams}/>:tab==='Credential studio'?<DesignStudio onAssign={()=>setTab('Certificates')}/>:tab==='Bulk import'?<BulkImport refresh={async()=>{await Promise.all([load(),refresh()])}}/>:tab==='Participants'?<ParticipantDirectory teams={teams} data={data} refresh={load}/>:tab==='Event settings'?<EventSettings info={data.event.info} refresh={refresh}/>:tab==='Teams' ? (
        <>
          <div className="admin-edit-bar">
            <div className="admin-edit-bar-top">
              <div>
                <div className="eyebrow">TEAM DETAIL EDIT ACCESS</div>
                <strong>Global &amp; role edit policy</strong>
              </div>
              <span className="badge">
                {enabledTeamsCount}/{teams.length} TEAMS UNLOCKED · SCOPE:{" "}
                {editScope === "none"
                  ? "NONE"
                  : editScope === "leader"
                    ? "LEADER ONLY"
                    : "ALL PARTICIPANTS"}
              </span>
            </div>
            <div className="admin-edit-controls">
              <div className="admin-edit-group">
                <span className="admin-cluster-label">ALL TEAMS (1-CLICK)</span>
                <div className="admin-edit-buttons">
                  <button
                    type="button"
                    className={"btn" + (allLocked ? " is-active-lock" : "")}
                    disabled={busy || !teams.length}
                    onClick={() => setAllTeamsEdit(false)}
                  >
                    <LockKeyhole size={14} /> Lock all teams
                  </button>
                  <button
                    type="button"
                    className={"btn" + (allEnabled ? " is-active-open" : "")}
                    disabled={busy || !teams.length}
                    onClick={() => setAllTeamsEdit(true)}
                  >
                    <LockKeyOpen size={14} /> Enable all teams
                  </button>
                </div>
              </div>
              <div className="admin-edit-group">
                <span className="admin-cluster-label">WHO CAN EDIT DETAILS</span>
                <div className="admin-edit-buttons" role="group" aria-label="Team detail editor scope">
                  <button
                    type="button"
                    className={"btn" + (editScope === "none" ? " is-active-lock" : "")}
                    disabled={busy}
                    onClick={() => updateEditScope("none")}
                  >
                    <LockKeyhole size={14} /> None
                  </button>
                  <button
                    type="button"
                    className={"btn" + (editScope === "leader" ? " is-active-open" : "")}
                    disabled={busy}
                    onClick={() => updateEditScope("leader")}
                  >
                    <Crown size={14} /> Only team leader
                  </button>
                  <button
                    type="button"
                    className={"btn" + (editScope === "all" ? " is-active-open" : "")}
                    disabled={busy}
                    onClick={() => updateEditScope("all")}
                  >
                    <UsersThree size={14} /> All participants
                  </button>
                </div>
              </div>
            </div>
            {editScope === "none" && enabledTeamsCount > 0 && (
              <p className="admin-edit-hint">
                Editor scope is <b>None</b> — select <b>Only team leader</b> or{" "}
                <b>All participants</b> to let unlocked teams edit details.
              </p>
            )}
            {editScope !== "none" && lockedTeamsCount === teams.length && teams.length > 0 && (
              <p className="admin-edit-hint">
                All teams are currently locked — click <b>Enable all teams</b> or
                unlock an individual team below to allow edits.
              </p>
            )}
          </div>
          <div className="admin-filters">
            <label className="search">
              <Search size={16} />
              <input
                aria-label="Search teams"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search team, participant, track, or email"
              />
            </label>
            <select
              aria-label="Filter teams by track"
              value={trackFilter}
              onChange={(e) => setTrackFilter(e.target.value)}
            >
              <option value="all">All tracks ({teams.length})</option>
              {data.tracks.map((tr) => (
                <option key={tr.id} value={String(tr.id)}>
                  {tr.title} ({teams.filter((t) => t.track_id === tr.id).length})
                </option>
              ))}
            </select>
            <select
              aria-label="Filter teams by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="all">All statuses</option>
              {["Under review", "Shortlisted", "Not shortlisted", "Completed"].map(
                (s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ),
              )}
            </select>
          </div>
          {!filtered.length && (
            <Empty title="No matching teams">
              {teams.length
                ? "Try another search, track filter, or status filter."
                : "Create a participant in the directory to provision a team workspace."}
            </Empty>
          )}
          {filtered.map((t) => (
            <div className="form-panel" key={t.user_id}>
              <div className="panel-title">
                <h3>{t.name}</h3>
                <span className="badge">{t.status}</span>
              </div>
              <p>
                {t.team_code} · {t.college} · {t.email}
              </p>
                <>
                  <p>
                    <b>{data.tracks.find((x) => x.id === t.track_id)?.title}</b>{" "}
                    — {t.project||'No proposal submitted.'}
                  </p>
                  {(t.deck_file?.url || t.deck)&&<a
                    href={t.deck_file?.url || t.deck}
                    target="_blank"
                    rel="noreferrer"
                    className="text-link"
                  >
                    Review presentation <ArrowUpRight size={13} />
                  </a>}
                </>
              <TeamLogoControl
                teamId={t.user_id}
                teamName={t.name}
                logoUrl={t.team_logo}
                canEdit
                onUpdated={(nextLogo) => {
                  setTeams((prev) =>
                    prev.map((x) =>
                      x.user_id === t.user_id
                        ? { ...x, team_logo: nextLogo }
                        : x,
                    ),
                  );
                }}
              />
              <TeamDeckControl
                teamId={t.user_id}
                teamName={t.name}
                deckUrl={t.deck}
                deckFile={t.deck_file}
                canEdit
                onUpdated={(patch) => {
                  setTeams((prev) =>
                    prev.map((x) =>
                      x.user_id === t.user_id ? { ...x, ...patch } : x,
                    ),
                  );
                }}
              />
              <div className="actions">
                <button className="btn" onClick={() => setEditing(t)}>
                  <Edit3 size={14} /> Edit dossier
                </button>
                <label className="inline-label">
                  Review
                  <select
                    aria-label={"Review " + t.name}
                    value={t.status}
                    disabled={busy}
                    onChange={(e) => {
                      const nextStatus = e.target.value;
                      setTeams((prev) =>
                        prev.map((x) =>
                          x.user_id === t.user_id
                            ? { ...x, status: nextStatus }
                            : x,
                        ),
                      );
                      void mutate("teams", "PUT", {
                        action: "review",
                        user_id: t.user_id,
                        status: nextStatus,
                      });
                    }}
                  >
                    {[
                      "Under review",
                      "Shortlisted",
                      "Not shortlisted",
                      "Completed",
                    ].map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
                <label className="inline-label">
                  Edit access
                  <select
                    aria-label={"Edit permission " + t.name}
                    value={
                      t.can_edit === true
                        ? "allow"
                        : t.can_edit === false
                          ? "lock"
                          : "auto"
                    }
                    disabled={busy}
                    onChange={(e) => {
                      const val =
                        e.target.value === "allow"
                          ? true
                          : e.target.value === "lock"
                            ? false
                            : null;
                      setTeams((prev) =>
                        prev.map((x) =>
                          x.user_id === t.user_id
                            ? { ...x, can_edit: val }
                            : x,
                        ),
                      );
                      void mutate("teams", "PUT", {
                        action: "permission",
                        user_id: t.user_id,
                        can_edit: val,
                      });
                    }}
                  >
                    <option value="auto">Auto</option>
                    <option value="allow">Allowed</option>
                    <option value="lock">Locked</option>
                  </select>
                </label>
                <span className="mini">{t.members.length}/5 MEMBERS</span>
                <button className="text-link" disabled={t.members.some(m=>m.id)} title={t.members.some(m=>m.id)?'Remove assigned participants first':'Delete this team'} onClick={()=>setConfirm({resource:'teams',body:{user_id:t.user_id},title:'Delete '+t.name+'?'})}><Trash2 size={13}/>Delete team</button>
              </div>
            </div>
          ))}
        </>
      ) : tab === "Publishing" ? (
        <>
          <button
            className="btn primary"
            onClick={() => {
              setPost("new");
              setError("");
            }}
          >
            <Plus size={16} /> Publish transmission
          </button>
          {data.posts.map((p) => (
            <div className="list-row" key={p.id}>
              <div className="list-text">
                <div className="mini">{p.kind}</div>
                <strong>{p.title}</strong>
              </div>
              <button
                className="icon-button"
                aria-label={"Edit " + p.title}
                onClick={() => setPost(p)}
              >
                <Edit3 size={16} />
              </button>
              <button
                className="icon-button"
                aria-label={"Delete " + p.title}
                onClick={() =>
                  setConfirm({
                    resource: "posts",
                    body: { id: p.id },
                    title: "Delete this transmission?",
                  })
                }
              >
                <Trash2 size={16} />
              </button>
            </div>
          ))}
        </>
      ) : tab === "Results" ? (
        <>
          <button
            className="btn primary"
            onClick={() => {
              setAward(true);
              setError("");
            }}
          >
            <Plus size={15} /> Declare result
          </button>
          {!data.results.length && (
            <Empty title="Podium unpublished">
              Declare a placement after the judging panel finalizes its
              decision.
            </Empty>
          )}
          {data.results.map((r) => (
            <div className="list-row" key={r.rank}>
              <b>0{r.rank}</b>
              <div className="list-text">
                <strong>{r.team}</strong>
                <p>{r.project}</p>
              </div>
              <button
                className="btn"
                onClick={() =>
                  setConfirm({
                    resource: "results",
                    body: { rank: r.rank },
                    title: "Retract this result?",
                  })
                }
              >
                Retract
              </button>
            </div>
          ))}
        </>
      ) : (
        <>
          <AssignmentDesk teams={teams} certs={certs} refresh={load} studio={()=>setTab('Credential studio')}/>
          <h3 className="top-gap">Issued registry</h3>
          {!certs.length&&<Empty title="No issued credentials yet">Select recipients above to issue your saved certificate.</Empty>}
          {certs.map((c) => (
            <div className="list-row" key={c.id}>
              <FileBadge size={18} />
              <div className="list-text">
                <strong>
                  {c.recipient} / {c.title}
                </strong>
                <p>
                  {c.id} · {c.revoked ? "Revoked" : c.pending ? "Assigned · awaiting profile visit" : "Ready"}
                </p>
              </div>
              {c.url && (
                <button
                  className="btn"
                  disabled={downloadingCert === c.id}
                  onClick={async () => {
                    setDownloadingCert(c.id);
                    setError("");
                    try {
                      await downloadFile(c.url, c.id + ".pdf");
                    } catch (e) {
                      setError(msg(e));
                    } finally {
                      setDownloadingCert(null);
                    }
                  }}
                >
                  {downloadingCert === c.id ? "Preparing…" : "PDF"}{" "}
                  <FileBadge size={14} />
                </button>
              )}
              <button
                className="btn"
                disabled={busy}
                onClick={() =>
                  mutate("certificates", "PUT", {
                    id: c.id,
                    revoked: !c.revoked,
                  })
                }
              >
                {c.revoked ? "Restore" : "Revoke"}
              </button>
            </div>
          ))}
        </>
      )}
      {editing && (
        <TeamForm
          data={data}
          team={editing}
          staff
          onDeckUpdated={(patch) => {
            setTeams((prev) =>
              prev.map((x) => (x.user_id === editing.user_id ? { ...x, ...patch } : x)),
            );
          }}
          close={() => setEditing(null)}
          saved={load}
        />
      )}{" "}
      {confirm && (
        <Modal title={confirm.title} close={() => setConfirm(null)}>
          <p>{confirm.resource==='teams'?'This permanently removes the workspace, its results, and its certificates. Other teams are not affected.':'This removes the record from the public event hub. This action cannot be undone.'}</p>
          {problem}
          <div className="actions">
            <button className="btn" onClick={() => setConfirm(null)}>
              Cancel
            </button>
            <button
              className="btn danger"
              disabled={busy}
              onClick={() =>
                mutate(confirm.resource, "DELETE", confirm.body, () =>
                  setConfirm(null),
                )
              }
            >
              Confirm removal
            </button>
          </div>
        </Modal>
      )}
      {post && (
        <Modal
          title={post === "new" ? "Publish transmission" : "Edit transmission"}
          close={() => setPost(null)}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              try {
                let file = f.get("file") as File;
                const bytes = file?.size ? await file64(file) : "";
                await mutate(
                  "posts",
                  post === "new" ? "POST" : "PUT",
                  {
                    id: post === "new" ? undefined : post.id,
                    kind: f.get("kind"),
                    title: f.get("title"),
                    body: f.get("body"),
                    link: f.get("link"),
                    image: f.get("image"),
                    file: bytes,
                  },
                  () => setPost(null),
                );
              } catch (x) {
                setError(msg(x));
              }
            }}
          >
            <label>
              Channel
              <select
                name="kind"
                defaultValue={post === "new" ? "Social" : post.kind}
              >
                {["Article", "Social", "Media"].map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
            <label>
              Headline
              <input
                name="title"
                required
                maxLength={180}
                defaultValue={post === "new" ? "" : post.title}
              />
            </label>
            <label>
              Content
              <textarea
                required
                name="body"
                maxLength={10000}
                defaultValue={post === "new" ? "" : post.body}
              />
            </label>
            <label>
              Source URL
              <input
                name="link"
                type="url"
                pattern="https://.+"
                defaultValue={post === "new" ? "" : post.link}
              />
            </label>
            <label>
              Image URL
              <input
                name="image"
                defaultValue={post === "new" ? "" : post.image}
              />
            </label>
            <label>
              Or upload image <small>JPG / PNG · MAX 2.5 MB</small>
              <input name="file" type="file" accept="image/png,image/jpeg" />
            </label>
            {problem}
            <button className="btn primary" disabled={busy}>
              {busy ? "Publishing…" : "Publish changes"}
            </button>
          </form>
        </Modal>
      )}
      {award && (
        <Modal
          title="Declare a placement"
          close={() => {
            setAward(false);
          }}
        >
          {!teams.length ? (
            <Empty title="A registered team is required">
              Create an assigned participant and team in the Participants tab before issuing credentials or results.
            </Empty>
          ) : (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                try {
                  await mutate(
                      "results",
                      "POST",
                      {
                        rank: Number(f.get("rank")),
                        team_id: f.get("team_id"),
                        project: f.get("project"),
                      },
                      () => setAward(false),
                    );
                } catch (x) {
                  setError(msg(x));
                }
              }}
            >
              <label>
                Team
                <select
                  name="team_id"
                  defaultValue={teams[0]?.user_id}
                >
                  {teams.map((t) => (
                    <option value={t.user_id} key={t.user_id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </label>
                  <label>
                    Podium place
                    <select name="rank">
                      {data.event.info.awards.map((a, i) => (
                        <option key={a} value={i + 1}>
                          {i + 1} — {a}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Winning project
                    <input required name="project" maxLength={200} />
                  </label>

              {problem}
              <button className="btn primary" disabled={busy}>
                {busy ? "Saving…" : "Publish result"}
              </button>
            </form>
          )}
        </Modal>
      )}
    </>
  );
}
