import { useEffect, useRef } from "react";
import gsap from "gsap";
import {
  ArrowUpRight,
  Broadcast as Radio,
  CheckCircle,
  Crown,
  FileText,
  Megaphone,
  PresentationChart,
  Trophy,
  Users,
  VideoCamera,
} from "@phosphor-icons/react";
import type {
  StageCallout,
  StageState,
  StageTeamDetail,
} from "../lib/client";

function prefersReducedMotion() {
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function StageTeamCard({
  role,
  tone,
  team,
  stageNote,
  onInspect,
}: {
  role: "NOW PRESENTING" | "NEXT TEAM CALLOUT";
  tone: "presenting" | "next";
  team: StageTeamDetail;
  stageNote?: string;
  onInspect?: (teamId: string) => void;
}) {
  const cardRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = cardRef.current;
    if (!el || prefersReducedMotion()) return;
    const ctx = gsap.context(() => {
      const origin = tone === "presenting" ? "0% 0%" : "100% 0%";
      gsap.fromTo(
        el,
        {
          opacity: 0,
          y: 16,
          scale: 0.965,
          transformOrigin: origin,
          clipPath: "inset(0 0 100% 0 round 8px)",
        },
        {
          opacity: 1,
          y: 0,
          scale: 1,
          clipPath: "inset(0 0 0% 0 round 8px)",
          duration: 0.72,
          ease: "expo.out",
          clearProps: "clipPath,transform",
        },
      );
      gsap.fromTo(
        el.querySelectorAll(".stage-reveal-item"),
        { opacity: 0, y: 12 },
        {
          opacity: 1,
          y: 0,
          duration: 0.52,
          stagger: 0.055,
          delay: 0.12,
          ease: "power3.out",
          clearProps: "transform",
        },
      );
    }, el);
    return () => ctx.revert();
  }, [team.teamId, team.teamCode, team.name, tone]);

  const leaderName =
    team.leader || team.members.find((m) => m.isLeader)?.name || team.members[0]?.name || "";

  return (
    <article
      ref={cardRef}
      className={`stage-card tone-${tone}`}
      aria-label={`${role}: ${team.name}`}
    >
      <div className="stage-card-glow" aria-hidden="true" />
      <div className="stage-card-head stage-reveal-item">
        <span className={`stage-role-pill tone-${tone}`}>
          <Radio size={12} weight="fill" />
          {role}
        </span>
        <div className="stage-head-tags">
          {stageNote && tone === "presenting" && (
            <span className="stage-cue-pill">{stageNote}</span>
          )}
          {team.rank !== null && team.rank !== undefined && (
            <span className="stage-rank-pill">
              <Trophy size={12} /> RANK #{String(team.rank).padStart(2, "0")}
              {team.points !== null ? ` · ${team.points} PTS` : ""}
            </span>
          )}
        </div>
      </div>

      <div className="stage-identity stage-reveal-item">
        {team.teamLogo ? (
          <img
            src={team.teamLogo}
            alt={`${team.name} logo`}
            className="stage-team-logo"
          />
        ) : (
          <div className="stage-team-monogram" aria-hidden="true">
            {team.name.slice(0, 2).toUpperCase()}
          </div>
        )}
        <div className="stage-identity-copy">
          <div className="stage-meta-pills">
            {team.teamCode && <span className="lb-code-pill">{team.teamCode}</span>}
            {team.track && <span className="lb-track-pill">{team.track}</span>}
            {team.totalMembers > 0 && (
              <span
                className={`stage-presence-pill ${team.checkedInCount > 0 ? "present" : ""}`}
              >
                {team.checkedInCount}/{team.totalMembers} ON SITE
              </span>
            )}
          </div>
          <h4>{team.name}</h4>
          <div className="stage-subline">
            {team.college && <span>{team.college}</span>}
            {leaderName && (
              <span className="stage-leader-chip">
                <Crown size={12} weight="fill" /> Leader: <b>{leaderName}</b>
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="stage-submission-box stage-reveal-item">
        <div className="stage-box-label">
          <FileText size={13} /> PROJECT PROPOSAL &amp; SUBMISSIONS
        </div>
        <p className="stage-project-copy">
          {team.project || "No project synopsis submitted yet."}
        </p>
        <div className="stage-submission-links">
          {team.deck ? (
            <a
              href={team.deck}
              target="_blank"
              rel="noreferrer"
              className="stage-link-btn"
            >
              <PresentationChart size={14} /> Presentation Deck{" "}
              <ArrowUpRight size={12} />
            </a>
          ) : (
            <span className="stage-link-empty">No deck link</span>
          )}
          {team.video ? (
            <a
              href={team.video}
              target="_blank"
              rel="noreferrer"
              className="stage-link-btn"
            >
              <VideoCamera size={14} /> Concept Video <ArrowUpRight size={12} />
            </a>
          ) : (
            <span className="stage-link-empty">No video link</span>
          )}
          {onInspect && (
            <button
              type="button"
              className="stage-inspect-btn"
              onClick={() => onInspect(team.teamId)}
            >
              Focus in spotlight
            </button>
          )}
        </div>
      </div>

      {team.members.length > 0 && (
        <div className="stage-members-box stage-reveal-item">
          <div className="stage-box-label">
            <Users size={13} /> SQUAD ROSTER ({team.members.length})
          </div>
          <div className="stage-members-grid">
            {team.members.map((m, idx) => {
              const isLead = m.isLeader || idx === 0;
              return (
                <div
                  key={m.id || idx}
                  className={`stage-member-chip ${m.checkedIn ? "is-checked" : ""} ${isLead ? "is-leader" : ""}`}
                >
                  <div className="stage-member-top">
                    <span className="stage-member-idx">
                      {isLead ? <Crown size={11} weight="fill" /> : `0${idx + 1}`}
                    </span>
                    <strong>{m.name}</strong>
                  </div>
                  <small>
                    {isLead ? "Team Leader · " : ""}
                    {m.year ? `Year ${m.year}` : "Builder"}
                    {m.checkedIn && (
                      <span className="stage-member-ok">
                        {" "}
                        · <CheckCircle size={11} weight="fill" /> In
                      </span>
                    )}
                  </small>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </article>
  );
}

export function StageShowcase({
  stage,
  callout,
  currentTeam,
  nextTeam,
  onInspectTeam,
  showStandby = false,
}: {
  stage?: StageState;
  callout?: StageCallout | null;
  currentTeam?: StageTeamDetail | null;
  nextTeam?: StageTeamDetail | null;
  onInspectTeam?: (teamId: string) => void;
  showStandby?: boolean;
}) {
  const calloutRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = calloutRef.current;
    if (!el || !callout || prefersReducedMotion()) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        el,
        {
          opacity: 0,
          scale: 0.94,
          transformOrigin: "0% 50%",
          clipPath: "inset(0 100% 0 0 round 8px)",
        },
        {
          opacity: 1,
          scale: 1,
          clipPath: "inset(0 0% 0 0 round 8px)",
          duration: 0.68,
          ease: "expo.out",
          clearProps: "clipPath,transform",
        },
      );
      gsap.fromTo(
        el.querySelectorAll(".callout-stagger"),
        { opacity: 0, x: -14 },
        {
          opacity: 1,
          x: 0,
          duration: 0.48,
          stagger: 0.06,
          delay: 0.14,
          ease: "power3.out",
          clearProps: "transform",
        },
      );
      // Exaggerated feedback: brief damped impact shake on callout icon
      const iconEl = el.querySelector(".stage-callout-icon");
      if (iconEl) {
        gsap.fromTo(
          iconEl,
          { x: -6, rotate: -6, scale: 1.14 },
          {
            x: 0,
            rotate: 0,
            scale: 1,
            duration: 0.44,
            delay: 0.18,
            ease: "elastic.out(1.2, 0.45)",
            clearProps: "transform",
          },
        );
      }
    }, el);
    return () => ctx.revert();
  }, [callout?.id, callout]);

  const hasStage = Boolean(currentTeam || nextTeam);
  if (!callout && !hasStage && !showStandby) return null;

  return (
    <section className="stage-showcase" aria-label="Live presenting stage and callouts">
      {callout && (
        <div
          ref={calloutRef}
          className={`stage-callout-banner kind-${callout.kind}`}
          role="status"
          aria-live="polite"
        >
          <div className="stage-callout-icon callout-stagger">
            <Megaphone size={22} weight="fill" />
          </div>
          <div className="stage-callout-copy">
            <div className="stage-callout-kicker callout-stagger">
              <span>
                {callout.kind === "participant"
                  ? "LIVE PARTICIPANT CALLOUT"
                  : "LIVE TEAM CALLOUT"}
              </span>
              {callout.subtitle && <em>{callout.subtitle}</em>}
            </div>
            <h3 className="callout-stagger">{callout.title}</h3>
            {callout.message && (
              <p className="callout-stagger">{callout.message}</p>
            )}
          </div>
          {onInspectTeam && callout.teamId && (
            <button
              type="button"
              className="stage-callout-btn callout-stagger"
              onClick={() => onInspectTeam(callout.teamId)}
            >
              Inspect team <ArrowUpRight size={13} />
            </button>
          )}
        </div>
      )}

      {hasStage ? (
        <div className={`stage-cards-grid ${currentTeam && nextTeam ? "two-col" : "single-col"}`}>
          {currentTeam && (
            <StageTeamCard
              role="NOW PRESENTING"
              tone="presenting"
              team={currentTeam}
              stageNote={stage?.stageNote}
              onInspect={onInspectTeam}
            />
          )}
          {nextTeam && (
            <StageTeamCard
              role="NEXT TEAM CALLOUT"
              tone="next"
              team={nextTeam}
              onInspect={onInspectTeam}
            />
          )}
        </div>
      ) : (
        showStandby && (
          <div className="stage-standby-card">
            <PresentationChart size={18} />
            <div>
              <strong>Presentation stage standing by</strong>
              <p>
                Assign the current presenting squad and next callout team from the Admin Leaderboard tab to reveal full project submissions, deck, video, and squad roster here live.
              </p>
            </div>
          </div>
        )
      )}
    </section>
  );
}
