import { useEffect, useState } from "react";
import type { PortalUser } from "../lib/client";
import {
  Plus,
  LogOut,
  FileBadge,
  Search,
  ShieldCheck,
  ArrowUpRight,
  Edit3,
  Trash2,
  Download,
} from "lucide-react";
import { api, signOut, msg, file64 } from "../lib/client";
import type { Hub, Team, Post, Cert } from "../lib/client";
import { AuthForm, TeamForm } from "./Account";
import { Load, ErrorLine, Modal, Empty } from "./UI";
import { ParticipantDirectory, EventSettings } from './AdminTools';
import {PassScanner,DesignStudio} from './CredentialDesk';
import {BulkImport} from './BulkImport';
import {AssignmentDesk} from './CertificateAssignments';
export function Organizer({
  data,
  user,
  refresh,
}: {
  data: Hub;
  user: PortalUser | null;
  refresh: () => Promise<void>;
}) {
  const [tab, setTab] = useState("Participants"),
    [teams, setTeams] = useState<Team[]>([]),
    [certs, setCerts] = useState<Cert[]>([]),
    [loading, setLoading] = useState(true),
    [allowed, setAllowed] = useState(false),
    [error, setError] = useState(""),
    [note, setNote] = useState(""),
    [busy, setBusy] = useState(false),
    [query, setQuery] = useState(""),
    [editing, setEditing] = useState<Team | null>(null),
    [post, setPost] = useState<Post | "new" | null>(null),
    [award, setAward] = useState(false),
    [confirm, setConfirm] = useState<{
      resource: string;
      body: object;
      title: string;
    } | null>(null);
  const load = async () => {
    const [r, c] = await Promise.all([api("teams?all=1"), api("certificates?all=1")]);
    setTeams(r.teams);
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
      await Promise.all([load(), refresh()]);
      onDone?.();
      setNote("Changes saved to the event console.");
    } catch (e) {
      setError(msg(e));
    } finally {
      setBusy(false);
    }
  };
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
  const filtered = teams.filter((t) =>
    (t.name + t.email + t.members.map((m) => m.name).join(" "))
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  const problem = <ErrorLine error={error} />;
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
      <div className="tab-bar">
        {["Participants", "Teams", "Pass scanner", "Credential studio", "Bulk import", "Event settings", "Publishing", "Results", "Certificates"].map(
          (x) => (
            <button
              key={x}
              className={tab === x ? "selected" : ""}
              onClick={() => {
                setTab(x);
                setError("");
                setNote("");
              }}
            >
              {x}
            </button>
          ),
        )}
      </div>
      {problem}
      {note && (
        <div className="success" role="status">
          {note}
        </div>
      )}
      {tab==='Pass scanner'?<PassScanner teams={teams}/>:tab==='Credential studio'?<DesignStudio onAssign={()=>setTab('Certificates')}/>:tab==='Bulk import'?<BulkImport refresh={async()=>{await Promise.all([load(),refresh()])}}/>:tab==='Participants'?<ParticipantDirectory teams={teams} data={data} refresh={load}/>:tab==='Event settings'?<EventSettings info={data.event.info} refresh={refresh}/>:tab==='Teams' ? (
        <>
          <label className="search">
            <Search size={16} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search team, participant, or captain email"
            />
          </label>
          {!filtered.length && (
            <Empty title="No matching teams">
              Create a participant in the directory to provision a team workspace.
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
                  {t.deck&&<a
                    href={t.deck}
                    target="_blank"
                    rel="noreferrer"
                    className="text-link"
                  >
                    Review presentation <ArrowUpRight size={13} />
                  </a>}
                </>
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
                    onChange={(e) =>
                      mutate("teams", "PUT", {
                        action: "review",
                        user_id: t.user_id,
                        status: e.target.value,
                      })
                    }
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
              {c.url && <a href={c.url} className="btn" download>PDF <FileBadge size={14}/></a>}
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
