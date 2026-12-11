import { useEffect, useMemo, useRef, useState } from "react";
import gsap from "gsap";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import {
  Broadcast as Radio,
  CaretDown as ChevronDown,
  CaretUp as ChevronUp,
  Crown,
  MagnifyingGlass as Search,
  Medal as Award,
  Pulse as Activity,
  Sparkle as Sparkles,
  TrendUp as TrendingUp,
  Trophy,
} from "@phosphor-icons/react";
import type { LeaderboardEntry, LeaderboardPayload, Track } from "../lib/client";
import { useLiveLeaderboard } from "../lib/useLiveLeaderboard";
import { StageShowcase } from "./StageShowcase";
import { Empty, ErrorLine } from "./UI";
import "./leaderboard.css";

const SNAPPY = [0.22, 1, 0.36, 1] as const;

function formatPoints(pts: number) {
  return Number.isInteger(pts) ? String(pts) : pts.toFixed(2).replace(/\.?0+$/, "");
}

function formatTime(iso: string | null) {
  if (!iso) return "Awaiting first score";
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "Live";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function MedalIcon({ rank, points }: { rank: number; points: number }) {
  if (points <= 0) return null;
  if (rank === 1) return <Crown size={15} className="lb-medal gold" aria-hidden="true" />;
  if (rank === 2) return <Trophy size={14} className="lb-medal silver" aria-hidden="true" />;
  if (rank === 3) return <Award size={14} className="lb-medal bronze" aria-hidden="true" />;
  return null;
}

export function LiveLeaderboard({
  initial,
  tracks = [],
  compact = false,
  onLockChange,
}: {
  initial?: LeaderboardPayload;
  tracks?: Track[];
  compact?: boolean;
  onLockChange?: (locked: boolean) => void;
}) {
  const {
    entries,
    locked,
    stage,
    callout,
    currentTeam,
    nextTeam,
    updatedAt,
    loading,
    err,
    socketState,
    deltas,
    pulseId,
    refresh,
  } = useLiveLeaderboard(initial);
  const [query, setQuery] = useState("");
  const [trackFilter, setTrackFilter] = useState("all");
  const [showAll, setShowAll] = useState(false);
  const boardRef = useRef<HTMLDivElement>(null);

  const hasEntries = entries.length > 0;
  useEffect(() => {
    const el = boardRef.current;
    if (!el || !hasEntries) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        el,
        {
          opacity: 0,
          clipPath: "inset(0 0 100% 0 round 6px)",
          transformOrigin: "50% 0%",
        },
        {
          opacity: 1,
          clipPath: "inset(0 0 0% 0 round 6px)",
          duration: 0.65,
          ease: "expo.out",
          clearProps: "clipPath",
        },
      );
      gsap.fromTo(
        el.querySelectorAll(".lb-row"),
        { opacity: 0, x: -12 },
        {
          opacity: 1,
          x: 0,
          duration: 0.42,
          stagger: 0.035,
          ease: "power3.out",
          clearProps: "transform",
        },
      );
    }, el);
    return () => ctx.revert();
  }, [hasEntries]);

  useEffect(() => {
    const el = boardRef.current;
    if (!el || !pulseId) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const bumped = el.querySelectorAll(".lb-row.is-bumped");
    if (!bumped.length) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        bumped,
        { scale: 1.018, transformOrigin: "0% 50%" },
        {
          scale: 1,
          duration: 0.55,
          stagger: 0.04,
          ease: "elastic.out(1, 0.7)",
          clearProps: "transform",
        },
      );
    }, el);
    return () => ctx.revert();
  }, [pulseId]);

  const trackOptions = useMemo(() => {
    const set = new Set<string>();
    for (const t of tracks) if (t.title) set.add(t.title);
    for (const e of entries) if (e.track) set.add(e.track);
    return Array.from(set);
  }, [tracks, entries]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const compactQ = q.replace(/[\s-]+/g, "");
    return entries.filter((e) => {
      if (trackFilter !== "all" && e.track !== trackFilter) return false;
      if (!q) return true;
      return (
        e.teamName.toLowerCase().includes(q) ||
        e.track.toLowerCase().includes(q) ||
        e.project.toLowerCase().includes(q) ||
        e.teamCode.toLowerCase().includes(q) ||
        e.teamCode.toLowerCase().replace(/[\s-]+/g, "").includes(compactQ)
      );
    });
  }, [entries, query, trackFilter]);

  const visible = useMemo(() => {
    if (!compact || showAll || query.trim() || trackFilter !== "all") {
      return filtered;
    }
    return filtered.slice(0, 10);
  }, [compact, showAll, filtered, query, trackFilter]);

  const scored = useMemo(() => entries.filter((e) => e.points > 0), [entries]);
  const topLeaders = useMemo(
    () => (scored.length > 0 ? entries.slice(0, Math.min(3, scored.length)) : []),
    [entries, scored.length],
  );
  const maxPoints = scored.length > 0 ? scored[0].points : 0;

  useEffect(() => onLockChange?.(locked), [locked, onLockChange]);
  if (locked) return null;

  return (
    <MotionConfig reducedMotion="user">
      <div className="lb-shell">
        <div className="lb-status-strip">
          <div className="lb-status-left">
            <span
              className={`lb-live-pill ${socketState === "live" ? "is-live" : ""}`}
            >
              <Radio size={12} />
              {socketState === "live"
                ? "LIVE SYNC ACTIVE"
                : socketState === "connecting"
                  ? "CONNECTING FEED…"
                  : "AUTO-SYNC ACTIVE"}
            </span>
            <span className="lb-sync-time">
              <Activity size={12} />
              {updatedAt ? `UPDATED ${formatTime(updatedAt)}` : "STANDBY"}
            </span>
          </div>
          <div className="lb-metrics">
            <span>
              <b>{entries.length}</b> TEAMS
            </span>
            <span>
              <b>{scored.length}</b> SCORED
            </span>
            <span>
              <b>{formatPoints(maxPoints)}</b> TOP PTS
            </span>
          </div>
        </div>

        {err && <ErrorLine error={err} />}

        <StageShowcase
          stage={stage}
          callout={callout}
          currentTeam={currentTeam}
          nextTeam={nextTeam}
        />

        {topLeaders.length > 0 && (
          <div className="lb-podium-strip" aria-label="Top ranked teams">
            {topLeaders.map((item: LeaderboardEntry, idx) => {
              const tone =
                item.rank === 1
                  ? "gold"
                  : item.rank === 2
                    ? "silver"
                    : item.rank === 3
                      ? "bronze"
                      : "lime";
              const delta = deltas[item.id];
              return (
                <motion.div
                  key={item.id}
                  layout
                  transition={{ duration: 0.35, ease: SNAPPY }}
                  className={`lb-leader-card tone-${tone} ${delta ? "is-updated" : ""}`}
                >
                  <div className="lb-leader-top">
                    <span className="lb-leader-rank">
                      #{String(item.rank).padStart(2, "0")}
                      {item.tied && <em className="lb-tied-tag">TIED</em>}
                    </span>
                    <MedalIcon rank={item.rank} points={item.points} />
                  </div>
                  <strong className="lb-leader-name">{item.teamName}</strong>
                  <div className="lb-leader-meta">
                    <span>{item.track || (idx === 0 ? "Current leader" : "Contender")}</span>
                    <b>{formatPoints(item.points)} PTS</b>
                  </div>
                </motion.div>
              );
            })}
          </div>
        )}

        {(entries.length > 5 || !compact) && entries.length > 0 && (
          <div className="lb-toolbar">
            <label className="search lb-search">
              <Search size={15} />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search team name, code, or project"
                aria-label="Search leaderboard teams"
              />
            </label>
            {trackOptions.length > 0 && (
              <select
                aria-label="Filter leaderboard by track"
                value={trackFilter}
                onChange={(e) => setTrackFilter(e.target.value)}
              >
                <option value="all">All tracks</option>
                {trackOptions.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}

        {loading && entries.length === 0 ? (
          <div className="lb-empty-box">
            <Sparkles size={18} />
            <span>Loading live leaderboard…</span>
          </div>
        ) : entries.length === 0 ? (
          <Empty title="Leaderboard standing by">
            Teams and live scores will appear here automatically as soon as the event desk adds them.
          </Empty>
        ) : filtered.length === 0 ? (
          <Empty title="No matching teams">
            Try clearing your search or selecting another track filter.
          </Empty>
        ) : (
          <div
            ref={boardRef}
            className="lb-board"
            role="region"
            aria-label="Live team standings"
          >
            <div className="lb-head-row" aria-hidden="true">
              <span>RANK</span>
              <span>TEAM</span>
              <span>TRACK / PROJECT</span>
              <span className="lb-col-pts">POINTS</span>
            </div>
            <AnimatePresence initial={false}>
              {visible.map((item) => {
                const delta = deltas[item.id];
                const rankTone =
                  item.points > 0 && item.rank <= 3
                    ? `is-top-${item.rank}`
                    : item.points === 0
                      ? "is-zero"
                      : "";
                const pct =
                  maxPoints > 0
                    ? Math.max(4, Math.min(100, Math.round((item.points / maxPoints) * 100)))
                    : 0;
                return (
                  <motion.div
                    key={item.id}
                    layout
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.34, ease: SNAPPY }}
                    className={`lb-row ${rankTone} ${delta ? "is-bumped" : ""}`}
                  >
                    <div className="lb-rank-cell">
                      <span className="lb-rank-num">
                        {String(item.rank).padStart(2, "0")}
                      </span>
                      <MedalIcon rank={item.rank} points={item.points} />
                      {item.tied && <span className="lb-tied-tag">TIED</span>}
                      {delta && delta.rankDelta !== 0 && (
                        <span
                          className={`lb-rank-delta ${delta.rankDelta > 0 ? "up" : "down"}`}
                          title={
                            delta.rankDelta > 0
                              ? `Moved up ${delta.rankDelta}`
                              : `Moved down ${Math.abs(delta.rankDelta)}`
                          }
                        >
                          {delta.rankDelta > 0 ? `▲${delta.rankDelta}` : `▼${Math.abs(delta.rankDelta)}`}
                        </span>
                      )}
                    </div>

                    <div className="lb-team-cell">
                      <div className="lb-team-title">
                        <strong>{item.teamName}</strong>
                        {item.teamCode && <span className="lb-code-pill">{item.teamCode}</span>}
                      </div>
                      {item.points > 0 && maxPoints > 0 && (
                        <div className="lb-bar" aria-hidden="true">
                          <span style={{ width: `${pct}%` }} />
                        </div>
                      )}
                    </div>

                    <div className="lb-meta-cell">
                      {item.track && <span className="lb-track-pill">{item.track}</span>}
                      {item.project ? (
                        <small className="lb-project-text">{item.project}</small>
                      ) : (
                        !item.track && <small className="lb-muted-dash">—</small>
                      )}
                    </div>

                    <div className="lb-pts-cell">
                      {delta && delta.pointDelta !== 0 && (
                        <span
                          className={`lb-pts-delta ${delta.pointDelta > 0 ? "pos" : "neg"}`}
                        >
                          <TrendingUp size={11} />
                          {delta.pointDelta > 0 ? "+" : ""}
                          {formatPoints(delta.pointDelta)}
                        </span>
                      )}
                      <span className={`lb-pts-badge ${item.points === 0 ? "zero" : ""}`}>
                        <b>{formatPoints(item.points)}</b>
                        <small>PTS</small>
                      </span>
                    </div>
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </div>
        )}

        {compact && filtered.length > 10 && !query.trim() && trackFilter === "all" && (
          <div className="lb-footer-bar">
            <button
              type="button"
              className="btn"
              onClick={() => setShowAll((s) => !s)}
            >
              {showAll ? (
                <>
                  Show top 10 <ChevronUp size={14} />
                </>
              ) : (
                <>
                  Show all {filtered.length} teams <ChevronDown size={14} />
                </>
              )}
            </button>
            <button
              type="button"
              className="text-link"
              onClick={() => void refresh()}
            >
              Refresh standings
            </button>
          </div>
        )}
      </div>
    </MotionConfig>
  );
}
