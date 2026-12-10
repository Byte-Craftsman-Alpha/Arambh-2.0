import { useEffect, useState } from "react";
import {
  ArrowRight,
  SignOut as LogOut,
  LockKey as LockKeyhole,
  UsersThree as UsersRound,
  ShieldCheck,
} from "@phosphor-icons/react";
import { signIn, signOut, api, msg, go } from "../lib/client";
import type { Hub, Team, PortalUser, DeckFile } from "../lib/client";
import { Modal, ErrorLine, Load, External } from "./UI";
import {ParticipantPass} from './CredentialDesk';
import {CertificateWallet} from './CertificateAssignments';
import {TeamLogoControl} from './TeamLogoControl';
import {TeamDeckControl} from './TeamDeckControl';
import {
  formatDeckBytes,
  normalizeHttpsUrl,
  uploadPresentationFile,
} from "../lib/presentationUpload";
export function AuthForm({ organizer = false }: { organizer?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  return (
    <div className="auth-layout">
      <div className="auth-picture">
        <img src="/art/hero.webp" alt="Doomsday mission artwork" />
        <div className="auth-overlay">
          <span className="eyebrow">DOOMSDAY PROTOCOL // ACCESS CONTROL</span>
          <h2>
            {organizer
              ? "Admin clearance."
              : "Your squad.\nYour workspace."}
          </h2>
        </div>
      </div>
      <div className="auth-form">
        <div className="eyebrow">
          <LockKeyhole size={13} /> SECURE TERMINAL
        </div>
        <h2>
          {organizer ? "Admin sign in" : "Participant sign in"}
        </h2>
        <p>
          {organizer
            ? "Sign in with your assigned administrator username and password."
            : "Enter your assigned credentials to open your team workspace."}
        </p>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setErr("");
            setBusy(true);
            const d = new FormData(e.currentTarget);
            try {
              await signIn(String(d.get('username')).trim(),String(d.get('password')));
            } catch (x) {
              setErr(msg(x));
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            Username
            <input
              name="username"
              type="text"
              required
              maxLength={32}
              autoComplete="username"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="Your assigned username"
            />
          </label>
          <label>
            Password
            <input
              name="password"
              type="password"
              required
              maxLength={256}
              autoComplete="current-password"
              placeholder="Enter your password"
            />
          </label>
          <ErrorLine error={err} />
          <button disabled={busy} className="btn primary full">
            {busy ? "Connecting…" : "Sign in"}{" "}
            <ArrowRight size={16} />
          </button>
        </form>
        <div className="divider"/>
        <div className="mini">{organizer?'STAFF CLEARANCE REQUIRED':'ASSIGNED ACCOUNTS ONLY'}</div>
        <p className="small">{organizer?'Staff permissions are checked by the event server.':'For a read-only preview, sign in with the supplied demo credentials. Its roster and project are fictional.'}</p>
      </div>
    </div>
  );
}
export function TeamForm({
  data,
  team,
  close,
  saved,
  staff = false,
  individual = false,
  onDeckUpdated,
}: {
  data: Hub;
  team: Team;
  close: () => void;
  saved: () => Promise<void>;
  staff?: boolean;
  individual?: boolean;
  onDeckUpdated?: (patch: { deck?: string; deck_file?: DeckFile | null }) => void;
}) {
  const [step, setStep] = useState(0),
    [busy, setBusy] = useState(false),
    [uploadPct, setUploadPct] = useState<number | null>(null),
    [deckFile, setDeckFile] = useState<DeckFile | null>(team?.deck_file || null),
    [deckMode, setDeckMode] = useState<"file" | "link">(
      team?.deck_file ? "file" : team?.deck ? "link" : "file",
    ),
    [error, setError] = useState("");
  const rosterManaged = !staff && individual;
  const steps = rosterManaged ? ["Team", "Proposal"] : ["Team", "Participants", "Proposal"];
  const lastStep = steps.length - 1;
  const isProposalStep = step === lastStep;
  const isParticipantsStep = !rosterManaged && step === 1;
  const [form, setForm] = useState({
    name: team?.name || "",
    college: team?.college || "",
    track_id:
      team?.track_id ||
      data.tracks.find(
        (t) => t.id === Number(sessionStorage.getItem("aarambh-track")),
      )?.id ||
      data.tracks[0]?.id,
    project: team?.project || "",
    members:
      team?.members ||
      Array.from({ length: 5 }, () => ({ name: "", year: "1" })),
    deck: team?.deck || "",
    video: team?.video || "",
    status: team?.status || "Under review",
    can_edit: team?.can_edit ?? null,
  });
  const fld = (
    key: "name" | "college" | "project" | "deck" | "video",
    v: string,
  ) => setForm({ ...form, [key]: v });
  const normalizeUrl = normalizeHttpsUrl;
  return (
    <Modal
      title="Edit team dossier"
      label={"TEAM MANAGEMENT // STEP " + (step + 1) + " OF " + steps.length}
      close={close}
    >
      <div className="step-tabs">
        {steps.map((v, i) => (
          <span key={v} className={i === step ? "active" : ""}>
            0{i + 1} {v}
          </span>
        ))}
      </div>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (step < lastStep) {
            setStep(step + 1);
            return;
          }
          if (deckMode === "file" && !deckFile) {
            setError("Upload a PPT, PPTX, or PDF file, or switch to Presentation link.");
            return;
          }
          const finalDeckUrl = deckMode === "link" ? normalizeUrl(form.deck) : "";
          if (deckMode === "link" && !finalDeckUrl) {
            setError("Enter a valid HTTPS presentation link, or switch to Upload PPT / PDF.");
            return;
          }
          setBusy(true);
          setError("");
          try {
            await api("teams", "PUT", {
              ...form,
              name: form.name.trim(),
              college: form.college.trim(),
              project: form.project.trim(),
              deck: finalDeckUrl,
              video: normalizeUrl(form.video),
              ...(rosterManaged
                ? {}
                : { members: form.members.map((m) => ({ ...m, name: m.name.trim() })) }),
              user_id: team?.user_id,
            });
            await saved();
            close();
          } catch (x) {
            setError(msg(x));
          } finally {
            setBusy(false);
          }
        }}
      >
        {step === 0 ? (
          <>
            <label>
              Team name
              <input
                autoFocus
                required
                maxLength={80}
                value={form.name}
                onChange={(e) => fld("name", e.target.value)}
              />
            </label>
            <label>
              Institution
              <input
                required
                maxLength={200}
                value={form.college}
                onChange={(e) => fld("college", e.target.value)}
              />
            </label>
            <label>
              Mission track
              <select
                value={form.track_id}
                onChange={(e) =>
                  setForm({ ...form, track_id: Number(e.target.value) })
                }
              >
                {data.tracks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
            </label>
            {rosterManaged && (
              <p className="small muted">
                Squad members are managed by the event administrator.
              </p>
            )}
          </>
        ) : isParticipantsStep ? (
          <>
            <p>
              Enter all five BTech students. The first participant is the team
              captain.
            </p>
            {form.members.map((m, i) => (
              <div className="member-input" key={i}>
                <label>
                  {i === 0 ? "Captain" : "Member " + (i + 1)}
                  <input
                    required
                    maxLength={100}
                    value={m.name}
                    placeholder="Full name"
                    onChange={(e) =>
                      setForm({
                        ...form,
                        members: form.members.map((v, j) =>
                          j === i ? { ...v, name: e.target.value } : v,
                        ),
                      })
                    }
                  />
                </label>
                <label>
                  BTech year
                  <select
                    value={m.year}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        members: form.members.map((v, j) =>
                          j === i ? { ...v, year: e.target.value } : v,
                        ),
                      })
                    }
                  >
                    <option value="1">Year 1</option>
                    <option value="2">Year 2</option>
                  </select>
                </label>
              </div>
            ))}
          </>
        ) : (
          <>
            <label>
              Project proposal
              <textarea
                required
                maxLength={3000}
                value={form.project}
                onChange={(e) => fld("project", e.target.value)}
                placeholder="What will you build, and who will it help?"
              />
            </label>
            <div className="deck-mode-switch" role="tablist" aria-label="Presentation submission method">
              <button
                type="button"
                role="tab"
                aria-selected={deckMode === "file"}
                className={"btn" + (deckMode === "file" ? " is-mode-active" : "")}
                disabled={busy || uploadPct !== null}
                onClick={() => {
                  setDeckMode("file");
                  setError("");
                }}
              >
                Upload PPT / PDF
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={deckMode === "link"}
                className={"btn" + (deckMode === "link" ? " is-mode-active" : "")}
                disabled={busy || uploadPct !== null}
                onClick={() => {
                  setDeckMode("link");
                  setError("");
                }}
              >
                Use presentation link
              </button>
            </div>
            {deckMode === "file" ? (
              <div className="deck-inline-upload">
                <div className="deck-inline-upload-row">
                  <div>
                    <span className="mini">PRESENTATION FILE (MAX 100 MB · PPT, PPTX, PDF)</span>
                    <small className="muted">
                      {deckFile
                        ? `${deckFile.filename} (${formatDeckBytes(deckFile.size)})`
                        : "Select a .ppt, .pptx, or .pdf presentation file."}
                    </small>
                  </div>
                  <label className="btn upload-control">
                    {uploadPct !== null
                      ? `Uploading ${uploadPct}%`
                      : deckFile
                        ? "Change PPT / PDF"
                        : "Upload PPT / PDF"}
                    <input
                      type="file"
                      accept=".ppt,.pptx,.pdf,application/pdf,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation"
                      disabled={busy || uploadPct !== null}
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        if (!file) return;
                        setError("");
                        setUploadPct(0);
                        try {
                          const uploaded = await uploadPresentationFile(team.user_id, file, setUploadPct);
                          setDeckFile(uploaded);
                          fld("deck", "");
                          onDeckUpdated?.({ deck: "", deck_file: uploaded });
                        } catch (err) {
                          setError(msg(err));
                        } finally {
                          setUploadPct(null);
                        }
                      }}
                    />
                  </label>
                </div>
                {uploadPct !== null && (
                  <div className="deck-progress" role="progressbar" aria-valuenow={uploadPct} aria-valuemin={0} aria-valuemax={100}>
                    <span style={{ width: `${uploadPct}%` }} />
                  </div>
                )}
              </div>
            ) : (
              <label>
                Presentation link
                <input
                  type="url"
                  pattern="https://.+"
                  required
                  value={form.deck}
                  onBlur={(e) => fld("deck", normalizeUrl(e.target.value))}
                  onChange={(e) => fld("deck", e.target.value)}
                  placeholder="https://…"
                />
                <small>Share a viewable PPT or PDF link (HTTPS). Replaces any uploaded file.</small>
              </label>
            )}
            <label>
              Concept video link <small>OPTIONAL</small>
              <input
                type="url"
                pattern="https://.+"
                value={form.video}
                onBlur={(e) => fld("video", normalizeUrl(e.target.value))}
                onChange={(e) => fld("video", e.target.value)}
                placeholder="https://…"
              />
            </label>
            {staff && (
              <div className="admin-field-pair">
                <label>
                  Status
                  <select
                    value={form.status}
                    onChange={(e) =>
                      setForm({ ...form, status: e.target.value })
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
                <label>
                  Permission to edit
                  <select
                    value={
                      form.can_edit === true
                        ? "allow"
                        : form.can_edit === false
                          ? "lock"
                          : "auto"
                    }
                    onChange={(e) =>
                      setForm({
                        ...form,
                        can_edit:
                          e.target.value === "allow"
                            ? true
                            : e.target.value === "lock"
                              ? false
                              : null,
                      })
                    }
                  >
                    <option value="auto">Auto (follow deadline)</option>
                    <option value="allow">Allowed</option>
                    <option value="lock">Locked</option>
                  </select>
                </label>
              </div>
            )}
            <label className="checkbox">
              <input type="checkbox" required />I have permission to update this team’s details.
            </label>
          </>
        )}
        <ErrorLine error={error} />
        <div className="actions">
          {step > 0 && (
            <button
              type="button"
              className="btn"
              onClick={() => setStep(step - 1)}
            >
              Back
            </button>
          )}
          <button className="btn primary" disabled={busy}>
            {busy ? "Saving…" : isProposalStep ? "Save team dossier" : "Continue"}{" "}
            <ArrowRight size={15} />
          </button>
        </div>
      </form>
    </Modal>
  );
}
export function Portal({ data, user }: { data: Hub; user: PortalUser | null }) {
  const [teams, setTeams] = useState<Team[]>([]),
    [staff, setStaff] = useState(false),
    [loading, setLoading] = useState(true),
    [err, setErr] = useState(""),
    [edit, setEdit] = useState(false),
    [remove, setRemove] = useState(false),
    [busy, setBusy] = useState(false);
  const load = async () => {
    setErr("");
    try {
      const r=await api('teams');
      setTeams(r.teams);
      setStaff(r.staff);
    } catch (x) {
      setErr(msg(x));
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    if (user) void load();
  }, [user?.id]);
  if (!user) return <AuthForm />;
  if (loading) return <Load />;
  const t = teams[0];
  const isLeader = !user.demo && Boolean(t && (t.is_leader ?? !user.individual));
  const canModifyTeam = !user.demo && Boolean(t?.can_modify);
  const editLockReason =
    t?.edit_scope === "leader" && !isLeader && t?.team_unlocked !== false
      ? "Only team leader can edit"
      : "Editing locked by organizer";
  return (
    <>
      <div className="account-bar">
        <span>
          <i className="online-dot" />
          {user.username}
        </span>
        <div>
          {staff && (
            <button onClick={() => go("organizer")}>
              <ShieldCheck size={14} /> Admin panel
            </button>
          )}
          <button onClick={() => signOut().catch(e=>setErr(msg(e)))}>
            <LogOut size={14} /> Sign out
          </button>
        </div>
      </div>
      <ErrorLine error={err} />
      {err && (
        <button className="btn" onClick={load}>
          Reconnect
        </button>
      )}
      {!err && (
        <>
          {user.demo&&<div className="info-box"><ShieldCheck size={18}/><span><strong>Read-only demo.</strong> Explore a fictional team, its proposal, and a sample credential. No live participant records are included.</span></div>}
          {t&&!staff&&<ParticipantPass logoKey={t.team_logo||""}/>}
          <div className="form-panel">
            <div className="panel-title">
              <UsersRound size={22} />
              <h3>{t ? t.name : "Team workspace"}</h3>
              {t && <span className="badge">{t.status}</span>}
            </div>
            {t ? (
              <>
                <div className="dossier-facts">
                  <span>Team ID<strong>{t.team_code}</strong></span>
                  <span>
                    Track
                    <strong>
                      {data.tracks.find((x) => x.id === t.track_id)?.title}
                    </strong>
                  </span>
                  <span>
                    Institution<strong>{t.college}</strong>
                  </span>
                </div>
                <p>{t.project||'A project proposal has not been added yet.'}</p>
                <div className="roster">
                  {t.members.map((m, i) => (
                    <div key={i}>
                      <span>0{i + 1}</span>
                      <strong>{m.name}</strong>
                      <small>
                        {t.is_leader && m.id === user.id
                          ? "Team leader · "
                          : user.individual
                            ? "Participant · "
                            : i === 0
                              ? "Captain · "
                              : ""}
                        BTech year {m.year}
                      </small>
                    </div>
                  ))}
                </div>
                {!user.demo && (canModifyTeam || isLeader || Boolean(t.team_logo)) && (
                  <TeamLogoControl
                    teamId={t.user_id}
                    teamName={t.name}
                    logoUrl={t.team_logo}
                    canEdit={canModifyTeam}
                    lockNote={
                      t.edit_scope === "leader" && !isLeader && t.team_unlocked !== false
                        ? "Only the team leader can change the team logo."
                        : "Team detail modification is locked by the organizer."
                    }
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
                )}
                {!user.demo && (
                  <TeamDeckControl
                    teamId={t.user_id}
                    teamName={t.name}
                    deckUrl={t.deck}
                    deckFile={t.deck_file}
                    canEdit={canModifyTeam}
                    lockNote={
                      t.edit_scope === "leader" && !isLeader && t.team_unlocked !== false
                        ? "Only the team leader can upload or change the presentation."
                        : "Presentation upload and modification are locked by the organizer."
                    }
                    onUpdated={(patch) => {
                      setTeams((prev) =>
                        prev.map((x) =>
                          x.user_id === t.user_id ? { ...x, ...patch } : x,
                        ),
                      );
                    }}
                  />
                )}
                <div className="actions">
                  {!user.demo && canModifyTeam && (
                    <button className="btn primary" onClick={() => setEdit(true)}>
                      Edit dossier
                    </button>
                  )}
                  {!user.demo && !canModifyTeam && (
                    <span className="badge">{editLockReason}</span>
                  )}
                  {(t.deck_file?.url || t.deck) && (
                    <External href={t.deck_file?.url || t.deck}>View presentation</External>
                  )}
                  {t.video && <External href={t.video}>Concept video</External>}
                  {!user.demo&&!user.individual&&<button
                    className="text-link muted"
                    onClick={() => setRemove(true)}
                  >
                    Withdraw team
                  </button>}
                </div>
              </>
            ) : (
              <>
                <p>
                  No dossier is assigned to this account. Contact the event desk for a workspace assignment.
                </p>
              </>
            )}
          </div>
          <CertificateWallet demo={user.demo}/>
        </>
      )}
      {edit && t && !user.demo && (
        <TeamForm
          data={data}
          team={t}
          individual={user.individual}
          onDeckUpdated={(patch) => {
            setTeams((prev) =>
              prev.map((x) => (x.user_id === t.user_id ? { ...x, ...patch } : x)),
            );
          }}
          saved={load}
          close={() => setEdit(false)}
        />
      )}{" "}
      {remove && !user.demo && (
        <Modal title="Withdraw this team?" close={() => setRemove(false)}>
          <p>
            This will permanently remove the roster, project, and associated
            portal results and certificates. It will not withdraw your Unstop
            registration.
          </p>
          <div className="actions">
            <button className="btn" onClick={() => setRemove(false)}>
              Keep team
            </button>
            <button
              className="btn danger"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await api("teams", "DELETE", {});
                  await load();
                  setRemove(false);
                } catch (e) {
                  setErr(msg(e));
                  setRemove(false);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? "Withdrawing…" : "Confirm withdrawal"}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
