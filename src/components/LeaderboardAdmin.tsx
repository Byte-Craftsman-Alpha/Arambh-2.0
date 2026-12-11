import { useDeferredValue, useEffect, useMemo, useState } from "react";
import {
  ArrowCounterClockwise as RotateCcw,
  Broadcast as Radio,
  FloppyDisk as Save,
  LockKey as LockKeyhole,
  LockKeyOpen as LockKeyholeOpen,
  MagnifyingGlass as Search,
  Megaphone,
  PencilSimple as Edit3,
  Plus,
  PresentationChart,
  SkipForward,
  Trash as Trash2,
  Trophy,
  X,
} from "@phosphor-icons/react";
import { api, msg, notifyLeaderboardUpdate } from "../lib/client";
import type {
  Hub,
  LeaderboardEntry,
  LeaderboardPayload,
  StageCallout,
  StageState,
  Team,
} from "../lib/client";
import { Empty, ErrorLine, Load, Modal } from "./UI";
import "./leaderboard.css";

const EMPTY_STAGE: StageState = {
  currentTeamId: "",
  nextTeamId: "",
  stageNote: "",
  updatedAt: null,
};

const CALLOUT_PRESETS = [
  "Report to Main Stage Desk immediately",
  "On Deck — Standby near stage with laptop & HDMI",
  "Judge Q&A active — Please take the mic",
  "Verification / Submission check at organizer desk",
];

function formatPoints(pts: number) {
  return Number.isInteger(pts) ? String(pts) : pts.toFixed(2).replace(/\.?0+$/, "");
}

function ScoreInput({
  entry,
  disabled,
  onSave,
}: {
  entry: LeaderboardEntry;
  disabled: boolean;
  onSave: (id: string, points: number) => Promise<void>;
}) {
  const [val, setVal] = useState(() => formatPoints(entry.points));

  const parsed = Number(val);
  const valid = val.trim() !== "" && Number.isFinite(parsed) && parsed >= 0;
  const changed = valid && Math.round(parsed * 100) / 100 !== entry.points;

  return (
    <form
      className="lb-inline-set"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid || disabled) return;
        void onSave(entry.id, Math.round(parsed * 100) / 100);
      }}
    >
      <input
        type="number"
        min={0}
        max={1000000}
        step="any"
        aria-label={`Set points for ${entry.teamName}`}
        value={val}
        onChange={(e) => setVal(e.target.value)}
        disabled={disabled}
      />
      <button
        type="submit"
        className="btn"
        disabled={disabled || !valid || !changed}
      >
        <Save size={13} /> Set
      </button>
    </form>
  );
}

export function LeaderboardAdmin({
  teams,
  data,
  refresh,
}: {
  teams: Team[];
  data: Hub;
  refresh: () => Promise<void>;
}) {
  const [entries, setEntries] = useState<LeaderboardEntry[]>(
    () => data.leaderboard?.entries || [],
  );
  const [stage, setStage] = useState<StageState>(
    () => data.leaderboard?.stage || EMPTY_STAGE,
  );
  const [activeCallout, setActiveCallout] = useState<StageCallout | null>(
    () => data.leaderboard?.callout || null,
  );
  const [loading, setLoading] = useState(true);
  const [locked, setLocked] = useState(data.leaderboard?.locked === true);
  const [lockBusy, setLockBusy] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [query, setQuery] = useState("");

  // Stage control form state
  const [draftCurrentId, setDraftCurrentId] = useState(
    () => data.leaderboard?.stage?.currentTeamId || "",
  );
  const [draftNextId, setDraftNextId] = useState(
    () => data.leaderboard?.stage?.nextTeamId || "",
  );
  const [draftStageNote, setDraftStageNote] = useState(
    () => data.leaderboard?.stage?.stageNote || "",
  );
  const [stageBusy, setStageBusy] = useState(false);

  // Callout broadcast state
  const [calloutTeamId, setCalloutTeamId] = useState("");
  const [calloutMemberId, setCalloutMemberId] = useState("");
  const [calloutMessage, setCalloutMessage] = useState(CALLOUT_PRESETS[0]);
  const [calloutBusy, setCalloutBusy] = useState(false);

  // Add form state
  const [teamName, setTeamName] = useState("");
  const [teamNameFocused, setTeamNameFocused] = useState(false);
  const [activeTeamSuggestion, setActiveTeamSuggestion] = useState(-1);
  const [points, setPoints] = useState("0");
  const [track, setTrack] = useState("");
  const [teamCode, setTeamCode] = useState("");
  const [project, setProject] = useState("");
  const [prefillId, setPrefillId] = useState("");

  // Edit & confirm modals
  const [editing, setEditing] = useState<LeaderboardEntry | null>(null);
  const [editName, setEditName] = useState("");
  const [editPoints, setEditPoints] = useState("0");
  const [editTrack, setEditTrack] = useState("");
  const [editCode, setEditCode] = useState("");
  const [editProject, setEditProject] = useState("");
  const [confirmRemove, setConfirmRemove] = useState<
    LeaderboardEntry | "all" | null
  >(null);

  const deferredQuery = useDeferredValue(query);

  useEffect(() => {
    let active = true;
    (api("leaderboard?admin=1") as Promise<LeaderboardPayload>)
      .then((res) => {
        if (!active) return;
        setEntries(res.entries || []);
        setLocked(res.locked === true);
        const nextStage = res.stage || EMPTY_STAGE;
        setStage(nextStage);
        setDraftCurrentId(nextStage.currentTeamId || "");
        setDraftNextId(nextStage.nextTeamId || "");
        setDraftStageNote(nextStage.stageNote || "");
        setActiveCallout(res.callout || null);
      })
      .catch((e) => {
        if (active) setError(msg(e));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const syncAfterMutation = (res: LeaderboardPayload) => {
    setEntries(res.entries || []);
    setLocked(res.locked === true);
    if (res.stage) {
      setStage(res.stage);
      setDraftCurrentId(res.stage.currentTeamId || "");
      setDraftNextId(res.stage.nextTeamId || "");
      setDraftStageNote(res.stage.stageNote || "");
    }
    if (res.callout !== undefined) {
      setActiveCallout(res.callout);
    }
    notifyLeaderboardUpdate({
      ...res,
      entries: res.locked ? [] : res.entries,
    });
    void refresh().catch(() => {});
  };

  const toggleLock = async () => {
    setError("");
    setNote("");
    setLockBusy(true);
    try {
      const res = (await api("leaderboard", "PUT", {
        action: "lock",
        locked: !locked,
      })) as LeaderboardPayload;
      syncAfterMutation(res);
      setNote(
        res.locked
          ? "Leaderboard locked. Public standings are hidden; admin edits are staged."
          : "Leaderboard unlocked. All saved changes are now live.",
      );
    } catch (err) {
      setError(msg(err));
    } finally {
      setLockBusy(false);
    }
  };

  const stageTeamChoices = useMemo(() => {
    const items = teams.map((t) => ({
      id: t.user_id,
      name: t.name,
      code: t.team_code || "",
      track: data.tracks.find((tr) => tr.id === t.track_id)?.title || "",
      leader: t.members?.[0]?.name || "",
      memberCount: t.members?.length || 0,
    }));
    const knownCodes = new Set(items.map((i) => i.code.toUpperCase()).filter(Boolean));
    const knownNames = new Set(items.map((i) => i.name.toLowerCase()));
    for (const e of entries) {
      if (e.teamId && items.some((i) => i.id === e.teamId)) continue;
      if (e.teamCode && knownCodes.has(e.teamCode.toUpperCase())) continue;
      if (knownNames.has(e.teamName.toLowerCase())) continue;
      items.push({
        id: e.id,
        name: e.teamName,
        code: e.teamCode || "",
        track: e.track || "",
        leader: "",
        memberCount: 0,
      });
    }
    return items.sort((a, b) => a.name.localeCompare(b.name));
  }, [teams, entries, data.tracks]);

  const calloutTeamObj = useMemo(
    () => teams.find((t) => t.user_id === calloutTeamId) || null,
    [teams, calloutTeamId],
  );

  const saveStage = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setNote("");
    setStageBusy(true);
    try {
      const res = (await api("leaderboard", "PUT", {
        action: "stage",
        currentTeamId: draftCurrentId,
        nextTeamId: draftNextId,
        stageNote: draftStageNote.trim(),
      })) as LeaderboardPayload;
      syncAfterMutation(res);
      setNote("Live presenting & next callout team broadcast to display.");
    } catch (err) {
      setError(msg(err));
    } finally {
      setStageBusy(false);
    }
  };

  const advanceStage = async () => {
    setError("");
    setNote("");
    setStageBusy(true);
    try {
      const res = (await api("leaderboard", "PUT", {
        action: "advance",
        nextTeamId: "",
        stageNote: draftStageNote.trim(),
      })) as LeaderboardPayload;
      syncAfterMutation(res);
      setNote("Promoted Next Team to Now Presenting live.");
    } catch (err) {
      setError(msg(err));
    } finally {
      setStageBusy(false);
    }
  };

  const sendCallout = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setNote("");
    const choice = stageTeamChoices.find((c) => c.id === calloutTeamId);
    const regTeam = teams.find((t) => t.user_id === calloutTeamId);
    const memberIdx =
      regTeam && calloutMemberId
        ? regTeam.members.findIndex((m, idx) => (m.id || `${regTeam.user_id}:m:${idx}`) === calloutMemberId)
        : -1;
    const pickedMember =
      regTeam && memberIdx >= 0 ? regTeam.members[memberIdx] : null;
    if (!choice && !regTeam) {
      setError("Select a team for the live callout.");
      return;
    }
    setCalloutBusy(true);
    try {
      const isParticipant = Boolean(pickedMember);
      const res = (await api("leaderboard", "PUT", {
        action: "callout",
        kind: isParticipant ? "participant" : "team",
        teamId: regTeam?.user_id || "",
        memberId: pickedMember ? pickedMember.id || `${regTeam!.user_id}:m:${memberIdx}` : "",
        memberName: pickedMember?.name || "",
        teamName: regTeam?.name || choice?.name || "",
        teamCode: regTeam?.team_code || choice?.code || "",
        track: regTeam
          ? data.tracks.find((tr) => tr.id === regTeam.track_id)?.title || ""
          : choice?.track || "",
        message: calloutMessage.trim(),
      })) as LeaderboardPayload;
      syncAfterMutation(res);
      setNote(
        isParticipant
          ? `Live callout broadcast for ${pickedMember!.name}.`
          : `Live team callout broadcast for ${regTeam?.name || choice?.name}.`,
      );
    } catch (err) {
      setError(msg(err));
    } finally {
      setCalloutBusy(false);
    }
  };

  const clearCallout = async () => {
    setError("");
    setNote("");
    setCalloutBusy(true);
    try {
      const res = (await api("leaderboard", "PUT", {
        action: "clear_callout",
      })) as LeaderboardPayload;
      syncAfterMutation(res);
      setNote("Cleared active callout banner.");
    } catch (err) {
      setError(msg(err));
    } finally {
      setCalloutBusy(false);
    }
  };

  const registeredChoices = useMemo(() => {
    const onBoard = new Set(entries.map((e) => e.teamName.toLowerCase()));
    return teams.filter((t) => !onBoard.has(t.name.trim().toLowerCase()));
  }, [teams, entries]);

  const teamSuggestions = useMemo(() => {
    const search = teamName.trim().toLowerCase();
    if (!search) return [];
    return registeredChoices.filter((t) =>
      t.name.toLowerCase().includes(search),
    );
  }, [registeredChoices, teamName]);
  const showTeamSuggestions =
    teamNameFocused && teamSuggestions.length > 0;

  const filtered = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(
      (e) =>
        e.teamName.toLowerCase().includes(q) ||
        e.track.toLowerCase().includes(q) ||
        e.teamCode.toLowerCase().includes(q) ||
        e.project.toLowerCase().includes(q),
    );
  }, [entries, deferredQuery]);

  const scoredCount = useMemo(
    () => entries.filter((e) => e.points > 0).length,
    [entries],
  );
  const topScore = entries.length ? entries[0].points : 0;

  const handlePrefill = (userId: string) => {
    setPrefillId(userId);
    if (!userId) return;
    const t = teams.find((x) => x.user_id === userId);
    if (!t) return;
    setTeamName(t.name);
    setTeamCode(t.team_code || "");
    const tr = data.tracks.find((x) => x.id === t.track_id)?.title || "";
    setTrack(tr);
    setProject((t.project || "").slice(0, 160));
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setNote("");
    const trimmed = teamName.trim();
    if (!trimmed) {
      setError("Enter a team name.");
      return;
    }
    const pts = points.trim() === "" ? 0 : Number(points);
    if (!Number.isFinite(pts) || pts < 0) {
      setError("Points must be 0 or higher.");
      return;
    }

    setAdding(true);
    try {
      const matchedTeam = teams.find(
        (t) =>
          t.user_id === prefillId ||
          t.name.trim().toLowerCase() === trimmed.toLowerCase(),
      );
      const res = (await api("leaderboard", "POST", {
        teamName: trimmed,
        teamId: matchedTeam?.user_id || "",
        points: Math.round(pts * 100) / 100,
        track: track.trim(),
        teamCode: teamCode.trim(),
        project: project.trim(),
      })) as LeaderboardPayload;
      syncAfterMutation(res);
      setTeamName("");
      setPoints("0");
      setTrack("");
      setTeamCode("");
      setProject("");
      setPrefillId("");
      setNote(
        locked
          ? `Added "${trimmed}" (${formatPoints(pts)} pts) to the locked leaderboard.`
          : `Added "${trimmed}" (${formatPoints(pts)} pts) — live leaderboard updated.`,
      );
    } catch (err) {
      setError(msg(err));
    } finally {
      setAdding(false);
    }
  };

  const adjustPoints = async (id: string, delta: number) => {
    setError("");
    setNote("");
    setBusyId(id);
    try {
      const res = (await api("leaderboard", "PUT", {
        id,
        action: "adjust",
        delta,
      })) as LeaderboardPayload;
      syncAfterMutation(res);
      setNote(locked ? "Score saved to the locked leaderboard." : "Score updated and broadcast live.");
    } catch (err) {
      setError(msg(err));
    } finally {
      setBusyId(null);
    }
  };

  const setExactPoints = async (id: string, nextPoints: number) => {
    setError("");
    setNote("");
    setBusyId(id);
    try {
      const res = (await api("leaderboard", "PUT", {
        id,
        points: nextPoints,
      })) as LeaderboardPayload;
      syncAfterMutation(res);
      setNote(
        locked
          ? "Points saved to the locked leaderboard."
          : "Points updated and rankings recalculated live.",
      );
    } catch (err) {
      setError(msg(err));
    } finally {
      setBusyId(null);
    }
  };

  const openEdit = (entry: LeaderboardEntry) => {
    setError("");
    setNote("");
    setEditing(entry);
    setEditName(entry.teamName);
    setEditPoints(formatPoints(entry.points));
    setEditTrack(entry.track);
    setEditCode(entry.teamCode);
    setEditProject(entry.project);
  };

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setError("");
    const pts = editPoints.trim() === "" ? 0 : Number(editPoints);
    if (!Number.isFinite(pts) || pts < 0) {
      setError("Points must be 0 or higher.");
      return;
    }
    setBusyId(editing.id);
    try {
      const res = (await api("leaderboard", "PUT", {
        id: editing.id,
        teamName: editName.trim(),
        points: Math.round(pts * 100) / 100,
        track: editTrack.trim(),
        teamCode: editCode.trim(),
        project: editProject.trim(),
      })) as LeaderboardPayload;
      syncAfterMutation(res);
      setEditing(null);
      setNote(
        locked
          ? "Leaderboard entry saved. It will publish when you unlock the board."
          : "Leaderboard entry updated live.",
      );
    } catch (err) {
      setError(msg(err));
    } finally {
      setBusyId(null);
    }
  };

  const confirmDelete = async () => {
    if (!confirmRemove) return;
    setError("");
    setNote("");
    setBusyId(confirmRemove === "all" ? "all" : confirmRemove.id);
    try {
      const res = (await api(
        "leaderboard",
        "DELETE",
        confirmRemove === "all" ? { clear: true } : { id: confirmRemove.id },
      )) as LeaderboardPayload;
      syncAfterMutation(res);
      setNote(
        confirmRemove === "all"
          ? locked
            ? "Locked leaderboard cleared. The public view remains hidden."
            : "Leaderboard cleared live."
          : locked
            ? `Removed "${confirmRemove.teamName}" from the locked leaderboard.`
            : `Removed "${confirmRemove.teamName}" from the leaderboard.`,
      );
      setConfirmRemove(null);
    } catch (err) {
      setError(msg(err));
    } finally {
      setBusyId(null);
    }
  };

  if (loading) return <Load />;

  return (
    <div className="admin-tool lb-admin-wrap">
      <div className="admin-section-top">
        <div>
          <div className="eyebrow">REAL-TIME RANKING DESK</div>
          <h3>Live leaderboard control</h3>
          <p>
            Add teams or update scores anytime. Lock the public leaderboard to stage changes, then unlock to publish them together.
          </p>
        </div>
        <div className="actions">
          <span className={`lb-live-pill ${locked ? "" : "is-live"}`}>
            {locked ? <LockKeyhole size={12} /> : <Radio size={12} />}
            {locked ? "PUBLIC VIEW HIDDEN" : "INSTANT BROADCAST"}
          </span>
          <button
            type="button"
            className={locked ? "btn primary" : "btn"}
            onClick={() => void toggleLock()}
            disabled={lockBusy}
          >
            {locked ? <LockKeyholeOpen size={15} /> : <LockKeyhole size={15} />}
            {lockBusy ? "Updating…" : locked ? "Unlock and publish" : "Lock public view"}
          </button>
        </div>
      </div>

      <div className="admin-counts">
        <span>
          <b>{String(entries.length).padStart(2, "0")}</b> Listed teams
        </span>
        <span>
          <b>{String(scoredCount).padStart(2, "0")}</b> With points
        </span>
        <span>
          <b>{formatPoints(topScore)}</b> Leading score
        </span>
        <span>
          <Trophy size={14} /> Auto-ranked by points
        </span>
      </div>

      <div className="lb-stage-admin-grid">
        <form className="form-panel" onSubmit={saveStage}>
          <div className="panel-title">
            <PresentationChart size={18} />
            <h3>Stage presenting &amp; next callout</h3>
          </div>
          <p className="small">
            Set who is presenting right now and which team is called next on deck. Live display and leaderboard update over WebSocket.
          </p>
          <div className="lb-stage-selects">
            <label>
              Now presenting team
              <select
                value={draftCurrentId}
                onChange={(e) => setDraftCurrentId(e.target.value)}
              >
                <option value="">None (Standby)</option>
                {stageTeamChoices.map((c) => (
                  <option key={`cur-${c.id}`} value={c.id}>
                    {c.name}
                    {c.code ? ` (${c.code})` : ""}
                    {c.leader ? ` · Lead: ${c.leader}` : ""}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Next team callout (On deck)
              <select
                value={draftNextId}
                onChange={(e) => setDraftNextId(e.target.value)}
              >
                <option value="">None queued</option>
                {stageTeamChoices.map((c) => (
                  <option key={`next-${c.id}`} value={c.id}>
                    {c.name}
                    {c.code ? ` (${c.code})` : ""}
                    {c.leader ? ` · Lead: ${c.leader}` : ""}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label>
            Stage cue / round status <small>(OPTIONAL)</small>
            <input
              maxLength={120}
              value={draftStageNote}
              onChange={(e) => setDraftStageNote(e.target.value)}
              placeholder="e.g. Track Pitch · 5 min demo + Q&A"
            />
          </label>
          <div className="actions">
            <button
              type="submit"
              className="btn primary"
              disabled={stageBusy}
            >
              <Radio size={15} /> {stageBusy ? "Broadcasting…" : "Broadcast stage"}
            </button>
            {stage.nextTeamId && (
              <button
                type="button"
                className="btn"
                disabled={stageBusy}
                onClick={() => void advanceStage()}
              >
                <SkipForward size={15} /> Call next to stage
              </button>
            )}
          </div>
        </form>

        <form className="form-panel" onSubmit={sendCallout}>
          <div className="panel-title">
            <Megaphone size={18} />
            <h3>Participant &amp; team callout</h3>
          </div>
          <p className="small">
            Call an individual participant or squad to the stage with an instant animated WebSocket alert on the public screens.
          </p>
          <div className="lb-stage-selects">
            <label>
              Select team
              <select
                value={calloutTeamId}
                onChange={(e) => {
                  setCalloutTeamId(e.target.value);
                  setCalloutMemberId("");
                }}
              >
                <option value="">Choose team…</option>
                {stageTeamChoices.map((c) => (
                  <option key={`call-${c.id}`} value={c.id}>
                    {c.name}
                    {c.code ? ` (${c.code})` : ""}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Participant <small>(OR WHOLE TEAM)</small>
              <select
                value={calloutMemberId}
                onChange={(e) => setCalloutMemberId(e.target.value)}
                disabled={!calloutTeamObj || !calloutTeamObj.members?.length}
              >
                <option value="">Whole team callout</option>
                {calloutTeamObj?.members.map((m, idx) => (
                  <option
                    key={m.id || `${calloutTeamObj.user_id}:m:${idx}`}
                    value={m.id || `${calloutTeamObj.user_id}:m:${idx}`}
                  >
                    {m.name} {idx === 0 ? "(Team Leader)" : `(Year ${m.year})`}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label>
            Callout instruction
            <input
              maxLength={200}
              value={calloutMessage}
              onChange={(e) => setCalloutMessage(e.target.value)}
              placeholder="Instruction shown on screen"
            />
          </label>
          <div className="lb-preset-row">
            {CALLOUT_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                className="lb-preset-chip"
                onClick={() => setCalloutMessage(preset)}
              >
                {preset}
              </button>
            ))}
          </div>
          <div className="actions">
            <button
              type="submit"
              className="btn primary"
              disabled={calloutBusy || !calloutTeamId}
            >
              <Megaphone size={15} /> {calloutBusy ? "Sending…" : "Broadcast callout"}
            </button>
            {activeCallout && (
              <button
                type="button"
                className="btn"
                disabled={calloutBusy}
                onClick={() => void clearCallout()}
              >
                <X size={15} /> Dismiss callout
              </button>
            )}
          </div>
          {activeCallout && (
            <div className="lb-active-callout-mini">
              <span>LIVE CALLOUT:</span>{" "}
              <strong>{activeCallout.title}</strong>
              {activeCallout.subtitle ? ` — ${activeCallout.subtitle}` : ""}
            </div>
          )}
        </form>
      </div>

      <form className="form-panel" onSubmit={handleAdd}>
        <div className="panel-title">
          <Plus size={18} />
          <h3>Add team to leaderboard</h3>
        </div>
        <p className="small">
          Teams appear on the public leaderboard only when added here. You can add a new team with 0 points and update its score later.
        </p>

        {registeredChoices.length > 0 && (
          <label>
            <span className="lb-admin-label">
              Quick-fill from registered teams <small>(OPTIONAL)</small>
            </span>
            <select
              value={prefillId}
              onChange={(e) => handlePrefill(e.target.value)}
            >
              <option value="">Type a custom team name below…</option>
              {registeredChoices.map((t) => (
                <option key={t.user_id} value={t.user_id}>
                  {t.name} ({t.team_code})
                </option>
              ))}
            </select>
          </label>
        )}

        <div className="lb-admin-form-grid">
          <div className="lb-admin-field">
            <label htmlFor="lb-admin-team-name">Team name</label>
            <div className="lb-team-autocomplete">
              <input
                id="lb-admin-team-name"
                required
                maxLength={80}
                value={teamName}
                onChange={(e) => {
                  setTeamName(e.target.value);
                  setTeamNameFocused(true);
                  setActiveTeamSuggestion(-1);
                }}
                onFocus={() => setTeamNameFocused(true)}
                onBlur={() => {
                  setTeamNameFocused(false);
                  setActiveTeamSuggestion(-1);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setTeamNameFocused(false);
                    setActiveTeamSuggestion(-1);
                  } else if (
                    e.key === "ArrowDown" &&
                    teamSuggestions.length > 0
                  ) {
                    e.preventDefault();
                    setTeamNameFocused(true);
                    setActiveTeamSuggestion((index) =>
                      index < teamSuggestions.length - 1 ? index + 1 : 0,
                    );
                  } else if (
                    e.key === "ArrowUp" &&
                    teamSuggestions.length > 0
                  ) {
                    e.preventDefault();
                    setTeamNameFocused(true);
                    setActiveTeamSuggestion((index) =>
                      index > 0 ? index - 1 : teamSuggestions.length - 1,
                    );
                  } else if (
                    e.key === "Enter" &&
                    showTeamSuggestions &&
                    activeTeamSuggestion >= 0
                  ) {
                    e.preventDefault();
                    setTeamName(teamSuggestions[activeTeamSuggestion].name);
                    setTeamNameFocused(false);
                    setActiveTeamSuggestion(-1);
                  }
                }}
                placeholder="Enter new team name"
                role="combobox"
                aria-haspopup="listbox"
                aria-autocomplete="list"
                aria-expanded={showTeamSuggestions}
                aria-controls={
                  showTeamSuggestions ? "lb-team-suggestions" : undefined
                }
                aria-activedescendant={
                  showTeamSuggestions && activeTeamSuggestion >= 0
                    ? `lb-team-suggestion-${activeTeamSuggestion}`
                    : undefined
                }
              />
              {showTeamSuggestions && (
                <div
                  className="lb-team-suggestions"
                  id="lb-team-suggestions"
                  role="listbox"
                  aria-label="Matching registered teams"
                >
                  {teamSuggestions.map((t, index) => (
                    <div
                      key={t.user_id}
                      id={`lb-team-suggestion-${index}`}
                      role="option"
                      aria-selected={activeTeamSuggestion === index}
                      onMouseDown={(e) => e.preventDefault()}
                      onMouseMove={() => setActiveTeamSuggestion(index)}
                      onClick={() => {
                        setTeamName(t.name);
                        setTeamNameFocused(false);
                        setActiveTeamSuggestion(-1);
                      }}
                    >
                      {t.name}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
          <label>
            Initial points
            <input
              type="number"
              min={0}
              max={1000000}
              step="any"
              value={points}
              onChange={(e) => setPoints(e.target.value)}
              placeholder="0"
            />
          </label>
          <label>
            <span className="lb-admin-label">
              Track <small>(OPTIONAL)</small>
            </span>
            <input
              list="lb-track-suggestions"
              maxLength={80}
              value={track}
              onChange={(e) => setTrack(e.target.value)}
              placeholder="e.g. Digital Reality"
            />
            <datalist id="lb-track-suggestions">
              {data.tracks.map((t) => (
                <option key={t.id} value={t.title} />
              ))}
            </datalist>
          </label>
        </div>

        <div className="lb-admin-secondary-grid">
          <label>
            <span className="lb-admin-label">
              Project or note <small>(OPTIONAL)</small>
            </span>
            <input
              maxLength={160}
              value={project}
              onChange={(e) => setProject(e.target.value)}
              placeholder="Short project title or round note"
            />
          </label>
          <label>
            <span className="lb-admin-label">
              Team code <small>(OPTIONAL)</small>
            </span>
            <input
              maxLength={32}
              value={teamCode}
              onChange={(e) => setTeamCode(e.target.value)}
              placeholder="e.g. AR2-101"
            />
          </label>
          <button type="submit" className="btn primary" disabled={adding}>
            <Plus size={15} /> {adding ? "Adding…" : "Add to leaderboard"}
          </button>
        </div>
      </form>

      <ErrorLine error={error} />
      {note && (
        <div className="success" role="status">
          {note}
        </div>
      )}

      <div className="admin-filters">
        <label className="search">
          <Search size={16} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search leaderboard teams"
          />
        </label>
        {entries.length > 0 && (
          <button
            type="button"
            className="btn"
            disabled={busyId !== null}
            onClick={() => setConfirmRemove("all")}
          >
            <RotateCcw size={14} /> Clear leaderboard
          </button>
        )}
      </div>

      {!entries.length ? (
        <Empty title="No teams on the leaderboard yet">
          Add a team name above (with 0 or more points) to publish it live on the website.
        </Empty>
      ) : !filtered.length ? (
        <Empty title="No matching leaderboard teams">
          Try a different search term.
        </Empty>
      ) : (
        <div className="lb-admin-list">
          {filtered.map((entry) => {
            const isBusy = busyId === entry.id;
            return (
              <div className="lb-admin-row" key={entry.id}>
                <div
                  className={`lb-admin-rank ${entry.points === 0 ? "zero" : ""}`}
                >
                  <b>#{String(entry.rank).padStart(2, "0")}</b>
                  {entry.tied && <span className="lb-tied-tag">TIED</span>}
                </div>

                <div className="lb-admin-team">
                  <strong>
                    {entry.teamName}{" "}
                    {entry.teamCode && (
                      <span className="lb-code-pill">{entry.teamCode}</span>
                    )}
                  </strong>
                  <small>
                    {[entry.track, entry.project].filter(Boolean).join(" · ") ||
                      "No track or note"}
                  </small>
                </div>

                <div className="lb-score-controls">
                  {[-5, -1].map((d) => (
                    <button
                      key={d}
                      type="button"
                      className="lb-step-btn neg"
                      disabled={isBusy || entry.points === 0}
                      onClick={() => void adjustPoints(entry.id, d)}
                    >
                      {d}
                    </button>
                  ))}
                  {[1, 5, 10].map((d) => (
                    <button
                      key={d}
                      type="button"
                      className="lb-step-btn"
                      disabled={isBusy}
                      onClick={() => void adjustPoints(entry.id, d)}
                    >
                      +{d}
                    </button>
                  ))}
                  <ScoreInput
                    key={`${entry.id}:${entry.points}`}
                    entry={entry}
                    disabled={isBusy}
                    onSave={setExactPoints}
                  />
                </div>

                <div className="lb-admin-actions">
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={`Edit ${entry.teamName}`}
                    title="Edit team details"
                    disabled={isBusy}
                    onClick={() => openEdit(entry)}
                  >
                    <Edit3 size={15} />
                  </button>
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={`Remove ${entry.teamName}`}
                    title="Remove from leaderboard"
                    disabled={isBusy}
                    onClick={() => setConfirmRemove(entry)}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {editing && (
        <Modal
          title="Edit leaderboard entry"
          label="ADMIN // LEADERBOARD"
          close={() => {
            if (!busyId) setEditing(null);
          }}
        >
          <form onSubmit={saveEdit}>
            <label>
              Team name
              <input
                required
                maxLength={80}
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
              />
            </label>
            <label>
              Points
              <input
                required
                type="number"
                min={0}
                max={1000000}
                step="any"
                value={editPoints}
                onChange={(e) => setEditPoints(e.target.value)}
              />
            </label>
            <label>
              Track <small>OPTIONAL</small>
              <input
                list="lb-track-suggestions"
                maxLength={80}
                value={editTrack}
                onChange={(e) => setEditTrack(e.target.value)}
              />
            </label>
            <label>
              Team code <small>OPTIONAL</small>
              <input
                maxLength={32}
                value={editCode}
                onChange={(e) => setEditCode(e.target.value)}
              />
            </label>
            <label>
              Project or note <small>OPTIONAL</small>
              <input
                maxLength={160}
                value={editProject}
                onChange={(e) => setEditProject(e.target.value)}
              />
            </label>
            <ErrorLine error={error} />
            <div className="actions">
              <button
                type="button"
                className="btn"
                disabled={busyId === editing.id}
                onClick={() => setEditing(null)}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn primary"
                disabled={busyId === editing.id}
              >
                {busyId === editing.id ? "Saving…" : "Save changes"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {confirmRemove && (
        <Modal
          title={
            confirmRemove === "all"
              ? "Clear entire leaderboard?"
              : `Remove ${confirmRemove.teamName}?`
          }
          label="ADMIN // CONFIRM REMOVAL"
          close={() => {
            if (!busyId) setConfirmRemove(null);
          }}
        >
          <p>
            {confirmRemove === "all"
              ? "This removes all teams and scores from the live public leaderboard. Registered team accounts are not affected."
              : `This removes ${confirmRemove.teamName} from the live leaderboard immediately. Registered team accounts are not affected.`}
          </p>
          <ErrorLine error={error} />
          <div className="actions">
            <button
              type="button"
              className="btn"
              disabled={busyId !== null}
              onClick={() => setConfirmRemove(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn danger"
              disabled={busyId !== null}
              onClick={() => void confirmDelete()}
            >
              {busyId !== null ? "Removing…" : "Confirm removal"}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
