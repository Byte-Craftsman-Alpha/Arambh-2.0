import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import gsap from "gsap";
import { createClient } from "@supabase/supabase-js";
import {
  AnimatePresence,
  MotionConfig,
  motion,
} from "framer-motion";
import {
  ArrowUpRight,
  ArrowsIn as Minimize2,
  ArrowsOut as Maximize2,
  BellRinging as BellRing,
  Broadcast as Radio,
  CaretLeft as ChevronLeft,
  CaretRight as ChevronRight,
  CheckCircle as CheckCircle2,
  Clock,
  Crown,
  FileText,
  Medal as Award,
  Pause,
  Play,
  PresentationChart,
  Pulse as Activity,
  ShieldCheck,
  Sparkle as Sparkles,
  SpeakerHigh as Volume2,
  SpeakerSlash as VolumeX,
  Trophy,
  UserCheck,
  Users,
  VideoCamera,
} from "@phosphor-icons/react";
import { api, msg } from "../lib/client";
import type {
  LeaderboardEntry,
  LeaderboardPayload,
  StageCallout,
  StageState,
  StageTeamDetail,
} from "../lib/client";
import { StageShowcase } from "./StageShowcase";
import { ErrorLine, Load } from "./UI";
import "./smart-screen.css";
import "./leaderboard.css";

type ScreenMember = {
  id: string;
  name: string;
  year: string;
  serial: string;
  isLeader?: boolean;
  checkedIn: string | null;
};

type ScreenTeam = {
  teamId: string;
  teamCode: string;
  name: string;
  college: string;
  track: string;
  status: string;
  project: string;
  deck?: string;
  video?: string;
  teamLogo?: string;
  leader?: string;
  points?: number | null;
  rank?: number | null;
  members: ScreenMember[];
  checkedInCount: number;
  totalMembers: number;
  latestCheckinAt: string | null;
};

type CheckinFeedItem = {
  id: string;
  memberName: string;
  memberYear: string;
  teamId: string;
  teamCode: string;
  teamName: string;
  track: string;
  serial: string;
  checkedInAt: string;
  bulkCount?: number;
};

type ScreenPayload = {
  stats: {
    totalTeams: number;
    checkedInTeams: number;
    totalParticipants: number;
    checkedInParticipants: number;
    updatedAt: string;
  };
  teams: ScreenTeam[];
  recentCheckins: CheckinFeedItem[];
  results: { rank: number; team: string; project: string }[];
  leaderboard?: LeaderboardEntry[];
  leaderboardUpdatedAt?: string | null;
  leaderboardRevision?: string;
  stage?: StageState;
  callout?: StageCallout | null;
  currentTeam?: StageTeamDetail | null;
  nextTeam?: StageTeamDetail | null;
  tracks: { id: number; title: string; subtitle: string; tag: string; color: string }[];
  event: {
    title: string;
    tagline: string;
    venue: string;
    day: string;
    organizer: string;
    teamSize: string;
    rewards: string;
    awards: string[];
    timeline: { date: string; time: string; title: string; body: string }[];
  };
  realtime: {
    url: string;
    key: string;
    channel: string;
  };
};

type BroadcastCheckin = {
  id?: string;
  kind?: "checkin" | "checkout" | "checkin_team";
  teamId?: string;
  teamCode?: string;
  teamName?: string;
  track?: string;
  memberId?: string;
  memberName?: string;
  memberYear?: string;
  serial?: string;
  checkedInAt?: string | null;
  count?: number;
  memberIds?: string[];
  ts?: number;
};

const SNAPPY_EASE = [0.22, 1, 0.36, 1] as const;

const EVENT_DAY_RULES = [
  {
    code: "01",
    title: "Gate QR Verification",
    body: "Every participant must present their issued Event Pass QR at entry for individual attendance logging.",
  },
  {
    code: "02",
    title: "Full Squad Readiness",
    body: "Teams build on-site in squads of 5. Keep your Team ID and member passes accessible throughout the sprint.",
  },
  {
    code: "03",
    title: "Track & Prototype Discipline",
    body: "Build strictly for your registered Doomsday Track. Code must be verifiable on-site during jury evaluation.",
  },
  {
    code: "04",
    title: "Judging & Showcase Demo",
    body: "Shortlisted squads present a working live prototype + pitch before the faculty jury to unlock Podium honors.",
  },
];

function AnimatedCounter({ value }: { value: number }) {
  const [display, setDisplay] = useState(value);
  const currentRef = useRef(value);

  useEffect(() => {
    const start = currentRef.current;
    const end = value;
    if (start === end) return;
    const duration = 520;
    const t0 = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / duration);
      // Cubic ease-out matching cubic-bezier(0.22, 1, 0.36, 1)
      const eased = 1 - Math.pow(1 - p, 3);
      const next = Math.round(start + (end - start) * eased);
      currentRef.current = next;
      setDisplay(next);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);

  return <>{display}</>;
}

/**
 * 60fps canvas particle deformation & geometric morph field.
 * Morphs particle attractors cyclically across Shield, Orbital Ring, Victory Crown, and Core Diamond,
 * and radiates a kinetic shockwave ring on every live WebSocket check-in.
 */
function ParticleMorphCanvas({
  pulseKey,
  paused,
}: {
  pulseKey: number;
  paused: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const shockRef = useRef(0);
  const pointerRef = useRef<{ x: number; y: number; active: boolean }>({
    x: 0,
    y: 0,
    active: false,
  });

  useEffect(() => {
    if (pulseKey > 0) shockRef.current = 1;
  }, [pulseKey]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const COUNT = 128;

    const targetPoint = (shape: number, i: number, w: number, h: number) => {
      const cx = w * 0.78;
      const cy = h * 0.5;
      const r = Math.min(w, h) * 0.34;
      const t = (i / COUNT) * Math.PI * 2;
      if (shape === 0) {
        // Hexagonal Shield
        const sides = 6;
        const sector = Math.floor((t / (Math.PI * 2)) * sides);
        const a1 = (sector / sides) * Math.PI * 2 - Math.PI / 2;
        const a2 = ((sector + 1) / sides) * Math.PI * 2 - Math.PI / 2;
        const u = ((t / (Math.PI * 2)) * sides) % 1;
        const scale = i % 2 === 0 ? 1 : 0.62;
        return {
          x: cx + (Math.cos(a1) * (1 - u) + Math.cos(a2) * u) * r * scale,
          y: cy + (Math.sin(a1) * (1 - u) + Math.sin(a2) * u) * r * scale,
        };
      }
      if (shape === 1) {
        // Double Orbital Vortex
        const arm = i % 2 === 0 ? 1 : 0.58;
        const spin = i % 2 === 0 ? t : -t * 1.5;
        return {
          x: cx + Math.cos(spin) * r * arm,
          y: cy + Math.sin(spin) * r * arm * 0.72,
        };
      }
      if (shape === 2) {
        // Victory Crown Wave
        const u = i / (COUNT - 1);
        const span = r * 2.1;
        const x = cx - span * 0.5 + u * span;
        const peaks = Math.abs(Math.sin(u * Math.PI * 3));
        const y = cy + r * 0.35 - peaks * r * 0.9;
        return { x, y };
      }
      // Diamond Grid Star
      const angle = t;
      const superR = r / Math.pow(Math.pow(Math.abs(Math.cos(angle)), 1.4) + Math.pow(Math.abs(Math.sin(angle)), 1.4), 0.7);
      return {
        x: cx + Math.cos(angle) * superR * 0.85,
        y: cy + Math.sin(angle) * superR * 0.85,
      };
    };

    const particles = Array.from({ length: COUNT }, (_, i) => ({
      x: Math.random() * 900,
      y: Math.random() * 260,
      vx: 0,
      vy: 0,
      size: 1.4 + (i % 4) * 0.55,
      phase: i * 0.19,
    }));

    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const rect = canvas.getBoundingClientRect();
      canvas.width = Math.max(320, Math.round(rect.width * dpr));
      canvas.height = Math.max(160, Math.round(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    let raf = 0;
    const render = (now: number) => {
      const rect = canvas.getBoundingClientRect();
      const w = rect.width || 900;
      const h = rect.height || 220;
      ctx.clearRect(0, 0, w, h);

      const cycle = now * 0.00024;
      const shapeA = Math.floor(cycle) % 4;
      const shapeB = (shapeA + 1) % 4;
      const frac = cycle - Math.floor(cycle);
      // Smoothstep morph interpolation between geometric targets
      const morph = frac < 0.72 ? 0 : Math.pow((frac - 0.72) / 0.28, 2) * (3 - 2 * ((frac - 0.72) / 0.28));

      const shock = shockRef.current;
      if (shock > 0) shockRef.current = Math.max(0, shock - 0.022);

      const cx = w * 0.78;
      const cy = h * 0.5;
      if (shock > 0.02) {
        const ringR = (1 - shock) * Math.min(w, h) * 0.75 + 14;
        ctx.beginPath();
        ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(185, 247, 128, ${(shock * 0.55).toFixed(3)})`;
        ctx.lineWidth = 2.2;
        ctx.stroke();
      }

      for (let i = 0; i < COUNT; i++) {
        const pt = particles[i];
        const a = targetPoint(shapeA, i, w, h);
        const b = targetPoint(shapeB, i, w, h);
        const wave = reduce || paused ? 0 : Math.sin(now * 0.0021 + pt.phase) * 6;
        const tx = a.x + (b.x - a.x) * morph + wave;
        const ty = a.y + (b.y - a.y) * morph + Math.cos(now * 0.0017 + pt.phase) * (reduce || paused ? 0 : 4);

        const dx = tx - pt.x;
        const dy = ty - pt.y;
        pt.vx = (pt.vx + dx * 0.055) * 0.78;
        pt.vy = (pt.vy + dy * 0.055) * 0.78;

        if (shock > 0.1) {
          const sx = pt.x - cx;
          const sy = pt.y - cy;
          const dist = Math.max(12, Math.hypot(sx, sy));
          pt.vx += (sx / dist) * shock * 2.4;
          pt.vy += (sy / dist) * shock * 2.4;
        }

        if (pointerRef.current.active && !reduce && !paused) {
          const px = pt.x - pointerRef.current.x;
          const py = pt.y - pointerRef.current.y;
          const pd = Math.hypot(px, py);
          if (pd > 1 && pd < 110) {
            const push = ((110 - pd) / 110) * 1.45;
            pt.vx += (px / pd) * push;
            pt.vy += (py / pd) * push;
          }
        }

        pt.x += pt.vx;
        pt.y += pt.vy;

        const alpha = 0.28 + (i % 5) * 0.12 + shock * 0.25;
        ctx.fillStyle =
          i % 7 === 0
            ? `rgba(241, 200, 122, ${Math.min(0.92, alpha)})`
            : `rgba(185, 247, 128, ${Math.min(0.95, alpha)})`;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size + shock * 0.9, 0, Math.PI * 2);
        ctx.fill();
      }

      if (!reduce && !paused) {
        raf = requestAnimationFrame(render);
      }
    };

    const heroEl = canvas.parentElement;
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const r = canvas.getBoundingClientRect();
      pointerRef.current = { x: e.clientX - r.left, y: e.clientY - r.top, active: true };
    };
    const onLeave = () => {
      pointerRef.current.active = false;
    };
    heroEl?.addEventListener("pointermove", onMove, { passive: true });
    heroEl?.addEventListener("pointerleave", onLeave);

    raf = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      heroEl?.removeEventListener("pointermove", onMove);
      heroEl?.removeEventListener("pointerleave", onLeave);
    };
  }, [paused]);

  return <canvas ref={canvasRef} className="screen-particle-canvas" aria-hidden="true" />;
}

function playCheckinChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ac = new AudioCtx();
    const now = ac.currentTime;
    const notes = [587.33, 880]; // D5 -> A5 crisp chime
    notes.forEach((freq, idx) => {
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.09);
      gain.gain.setValueAtTime(0.001, now + idx * 0.09);
      gain.gain.exponentialRampToValueAtTime(0.08, now + idx * 0.09 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.09 + 0.35);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(now + idx * 0.09);
      osc.stop(now + idx * 0.09 + 0.38);
    });
    setTimeout(() => void ac.close().catch(() => {}), 800);
  } catch {
    // Ignore autoplay-blocked audio cleanly.
  }
}

export function SmartScreen() {
  const [data, setData] = useState<ScreenPayload | null>(null);
  const [err, setErr] = useState("");
  const [socketState, setSocketState] = useState<"connecting" | "live" | "offline">("connecting");
  const [paused, setPaused] = useState(false);
  const [chime, setChime] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [spotlightIdx, setSpotlightIdx] = useState(0);
  const [toast, setToast] = useState<{
    id: string;
    title: string;
    subtitle: string;
    track: string;
    time: string;
  } | null>(null);
  const [pulseKey, setPulseKey] = useState(0);
  const [clock, setClock] = useState(() => new Date());
  const screenRef = useRef<HTMLDivElement>(null);
  const spotlightCardRef = useRef<HTMLDivElement>(null);
  const toastTimer = useRef<number>(0);
  const lastCalloutIdRef = useRef<string>("");
  const chimeRef = useRef(chime);
  useEffect(() => {
    chimeRef.current = chime;
  }, [chime]);

  const applyLeaderboardLive = useCallback(
    (ev: Partial<LeaderboardPayload>) => {
      setPulseKey((k) => k + 1);
      if (ev.callout?.id && ev.callout.id !== lastCalloutIdRef.current) {
        lastCalloutIdRef.current = ev.callout.id;
        if (chimeRef.current) playCheckinChime();
        setToast({
          id: ev.callout.id,
          title:
            ev.callout.kind === "participant"
              ? `Callout: ${ev.callout.title}`
              : `Team callout: ${ev.callout.title}`,
          subtitle: ev.callout.message || ev.callout.subtitle || "Stage callout",
          track: ev.callout.track || "",
          time: new Date(ev.callout.createdAt || Date.now()).toLocaleTimeString(
            [],
            { hour: "2-digit", minute: "2-digit" },
          ),
        });
        window.clearTimeout(toastTimer.current);
        toastTimer.current = window.setTimeout(() => setToast(null), 8000);
      }

      if (ev.currentTeam?.teamId || ev.stage?.currentTeamId) {
        const targetId = ev.currentTeam?.teamId || ev.stage?.currentTeamId;
        setData((curr) => {
          if (curr && targetId) {
            const idx = curr.teams.findIndex((t) => t.teamId === targetId);
            if (idx >= 0) setSpotlightIdx(idx);
          }
          return curr;
        });
      }

      if (Array.isArray(ev.entries)) {
        setData((prev) =>
          prev
            ? {
                ...prev,
                leaderboard: ev.entries || [],
                leaderboardUpdatedAt: ev.updatedAt || new Date().toISOString(),
                leaderboardRevision: ev.revision || prev.leaderboardRevision,
                stage: ev.stage ?? prev.stage,
                callout: ev.callout !== undefined ? ev.callout : prev.callout,
                currentTeam:
                  ev.currentTeam !== undefined ? ev.currentTeam : prev.currentTeam,
                nextTeam:
                  ev.nextTeam !== undefined ? ev.nextTeam : prev.nextTeam,
              }
            : prev,
        );
      }
    },
    [],
  );

  const fetchSnapshot = useCallback(async () => {
    try {
      const snap = (await api("screen")) as ScreenPayload;
      if (snap.callout?.id && !lastCalloutIdRef.current) {
        lastCalloutIdRef.current = snap.callout.id;
      }
      setData(snap);
      setErr("");
      return snap;
    } catch (e) {
      setErr(msg(e));
      return null;
    }
  }, []);

  useEffect(() => {
    void fetchSnapshot();
    const ticker = window.setInterval(() => setClock(new Date()), 15000);
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFs);

    const onCustom = (ev: Event) => {
      applyLeaderboardLive((ev as CustomEvent<LeaderboardPayload>).detail || {});
    };
    window.addEventListener("aarambh-leaderboard-update", onCustom);

    let bc: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== "undefined") {
        bc = new BroadcastChannel("aarambh-leaderboard");
        bc.onmessage = (ev) =>
          applyLeaderboardLive((ev.data || {}) as LeaderboardPayload);
      }
    } catch {
      /* Ignore BroadcastChannel failures. */
    }

    return () => {
      window.clearInterval(ticker);
      document.removeEventListener("fullscreenchange", onFs);
      window.removeEventListener("aarambh-leaderboard-update", onCustom);
      bc?.close();
    };
  }, [fetchSnapshot, applyLeaderboardLive]);

  // Live Supabase Realtime WebSocket subscription fed by /api/scanner & /api/passes check-ins.
  const rtUrl = data?.realtime?.url || "";
  const rtKey = data?.realtime?.key || "";
  const rtChannel = data?.realtime?.channel || "";

  useEffect(() => {
    if (!rtUrl || !rtKey || !rtChannel) return;
    const sb = createClient(rtUrl, rtKey, {
      realtime: { params: { eventsPerSecond: 10 } },
    });
    const channel = sb.channel(rtChannel);

    channel
      .on("broadcast", { event: "checkin" }, ({ payload }) => {
        const ev = (payload || {}) as BroadcastCheckin;
        setPulseKey((k) => k + 1);
        if (chimeRef.current && ev.kind !== "checkout") playCheckinChime();

        // Update state optimistically on arrival AND refresh snapshot from server cleanly
        setData((prev) => {
          if (!prev) return prev;
          const nextTeams = prev.teams.map((t) => {
            if (t.teamId !== ev.teamId && t.teamCode !== ev.teamCode) return t;
            const bulkIds = new Set(ev.memberIds || []);
            const nextMembers = t.members.map((m) => {
              if (ev.kind === "checkin_team" && (bulkIds.size === 0 || bulkIds.has(m.id))) {
                return { ...m, checkedIn: ev.checkedInAt || new Date().toISOString() };
              }
              if (m.id === ev.memberId || (!m.id && m.name === ev.memberName)) {
                return {
                  ...m,
                  serial: ev.serial || m.serial,
                  checkedIn: ev.kind === "checkout" ? null : ev.checkedInAt || new Date().toISOString(),
                };
              }
              return m;
            });
            const checkedTimes = nextMembers.map((m) => m.checkedIn).filter(Boolean).sort();
            return {
              ...t,
              members: nextMembers,
              checkedInCount: checkedTimes.length,
              latestCheckinAt: checkedTimes.length ? checkedTimes[checkedTimes.length - 1] : null,
            };
          });

          const totalParticipants = nextTeams.reduce((s, t) => s + t.totalMembers, 0);
          const checkedInParticipants = nextTeams.reduce((s, t) => s + t.checkedInCount, 0);
          const checkedInTeams = nextTeams.filter((t) => t.checkedInCount > 0).length;

          const newEntry: CheckinFeedItem | null =
            ev.kind !== "checkout" && ev.memberName && ev.teamCode
              ? {
                  id: ev.id || `${ev.teamCode}:${Date.now()}`,
                  memberName: ev.memberName,
                  memberYear: ev.memberYear || "1",
                  teamId: ev.teamId || "",
                  teamCode: ev.teamCode,
                  teamName: ev.teamName || "",
                  track: ev.track || "",
                  serial: ev.serial || "",
                  checkedInAt: ev.checkedInAt || new Date().toISOString(),
                  bulkCount: ev.count,
                }
              : null;

          const nextFeed = newEntry
            ? [newEntry, ...prev.recentCheckins.filter((x) => x.id !== newEntry.id)].slice(0, 20)
            : prev.recentCheckins;

          return {
            ...prev,
            stats: {
              ...prev.stats,
              totalTeams: nextTeams.length,
              checkedInTeams,
              totalParticipants,
              checkedInParticipants,
              updatedAt: new Date().toISOString(),
            },
            teams: nextTeams,
            recentCheckins: nextFeed,
          };
        });

        // Snap spotlight to newly checked-in team
        if (ev.kind !== "checkout" && ev.teamCode) {
          setData((curr) => {
            if (curr) {
              const idx = curr.teams.findIndex((t) => t.teamCode === ev.teamCode || t.teamId === ev.teamId);
              if (idx >= 0) setSpotlightIdx(idx);
            }
            return curr;
          });
          setToast({
            id: ev.id || String(Date.now()),
            title: `${ev.memberName || "Participant"} checked in`,
            subtitle: `${ev.teamCode} · ${ev.teamName || ""}`,
            track: ev.track || "",
            time: new Date(ev.checkedInAt || Date.now()).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            }),
          });
          window.clearTimeout(toastTimer.current);
          toastTimer.current = window.setTimeout(() => setToast(null), 7000);
        }

        // Background sync to ensure exact DB truth
        void fetchSnapshot();
      })
      .on("broadcast", { event: "results" }, () => {
        setPulseKey((k) => k + 1);
        void fetchSnapshot();
      })
      .on("broadcast", { event: "leaderboard" }, ({ payload }) => {
        const ev = (payload || {}) as Partial<LeaderboardPayload>;
        if (Array.isArray(ev.entries)) {
          applyLeaderboardLive(ev);
        } else {
          if (ev.stage || ev.callout !== undefined) {
            applyLeaderboardLive(ev);
          }
          void fetchSnapshot();
        }
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") setSocketState("live");
        else if (status === "CLOSED" || status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          setSocketState("offline");
        }
      });

    // Periodic safety resync every 45s in case hall display idles across hours
    const resync = window.setInterval(() => void fetchSnapshot(), 45000);
    return () => {
      window.clearTimeout(toastTimer.current);
      window.clearInterval(resync);
      void sb.removeChannel(channel);
    };
  }, [rtUrl, rtKey, rtChannel, fetchSnapshot, applyLeaderboardLive]);

  // Auto-rotate featured Team & Participant spotlight when not paused
  const teamsCount = data?.teams.length || 0;
  useEffect(() => {
    if (paused || teamsCount <= 1) return;
    const t = window.setInterval(() => {
      setSpotlightIdx((i) => (i + 1) % teamsCount);
    }, 7500);
    return () => window.clearInterval(t);
  }, [paused, teamsCount]);

  const presentTeams = useMemo(() => {
    if (!data) return [];
    return [...data.teams]
      .filter((t) => t.checkedInCount > 0)
      .sort(
        (a, b) =>
          Date.parse(b.latestCheckinAt || "0") -
          Date.parse(a.latestCheckinAt || "0"),
      );
  }, [data]);

  const activeSpotlightCode = data?.teams.length
    ? data.teams[spotlightIdx % data.teams.length]?.teamCode || ""
    : "";

  useEffect(() => {
    const el = spotlightCardRef.current;
    if (!el || !activeSpotlightCode) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        el,
        {
          opacity: 0,
          y: 14,
          scale: 0.972,
          transformOrigin: "0% 0%",
          clipPath: "inset(0 0 100% 0 round 8px)",
        },
        {
          opacity: 1,
          y: 0,
          scale: 1,
          clipPath: "inset(0 0 0% 0 round 8px)",
          duration: 0.62,
          ease: "expo.out",
          clearProps: "clipPath,transform",
        },
      );
      gsap.fromTo(
        el.querySelectorAll(".spotlight-stagger"),
        { opacity: 0, y: 10 },
        {
          opacity: 1,
          y: 0,
          duration: 0.44,
          stagger: 0.045,
          delay: 0.08,
          ease: "power3.out",
          clearProps: "transform",
        },
      );
    }, el);
    return () => ctx.revert();
  }, [activeSpotlightCode]);

  if (!data && err) {
    return (
      <div className="form-panel">
        <ErrorLine error={err} />
        <button className="btn" onClick={() => void fetchSnapshot()}>
          Reconnect live display
        </button>
      </div>
    );
  }
  if (!data) return <Load />;

  const safeIdx = data.teams.length ? spotlightIdx % data.teams.length : 0;
  const spotlightTeam = data.teams[safeIdx];
  const podiumSlots = [
    {
      rank: 1,
      tier: "1ST PLACE · CHAMPION",
      lore: data.event.awards[0] || "The Dawnbringers",
      tone: "gold",
    },
    {
      rank: 2,
      tier: "2ND PLACE · RUNNER-UP",
      lore: data.event.awards[1] || "The Survivors",
      tone: "silver",
    },
    {
      rank: 3,
      tier: "3RD PLACE · FINALIST",
      lore: data.event.awards[2] || "The Last Hope",
      tone: "bronze",
    },
  ];
  const teamPct = data.stats.totalTeams
    ? Math.round((data.stats.checkedInTeams / data.stats.totalTeams) * 100)
    : 0;
  const partPct = data.stats.totalParticipants
    ? Math.round(
        (data.stats.checkedInParticipants / data.stats.totalParticipants) * 100,
      )
    : 0;

  return (
    <MotionConfig reducedMotion="user">
      <div className="smart-screen" ref={screenRef}>
        {/* Accessible polite live announcement region */}
        <div className="sr-only" aria-live="polite" aria-atomic="true">
          {toast ? `${toast.title} from ${toast.subtitle}` : ""}
        </div>

        {/* Live New Check-In Notification Overlay */}
        <div
          className="screen-toast-dock"
          role="region"
          aria-label="Live check-in notifications"
        >
          <AnimatePresence>
            {toast && (
              <motion.div
                key={toast.id}
                className="screen-toast"
                initial={{ opacity: 0, y: -24, scale: 0.92 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -16, scale: 0.95 }}
                transition={{ type: "spring", stiffness: 440, damping: 24 }}
              >
                <div className="screen-toast-icon">
                  <BellRing size={20} />
                </div>
                <div className="screen-toast-copy">
                  <span className="eyebrow">
                    NEW CHECK-IN BROADCAST · {toast.time}
                  </span>
                  <strong>{toast.title}</strong>
                  <small>
                    {toast.subtitle}
                    {toast.track ? ` · ${toast.track}` : ""}
                  </small>
                </div>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Dismiss notification"
                  onClick={() => setToast(null)}
                >
                  ×
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Hero Telemetry Header with 60fps Morphing Particle Canvas */}
        <motion.section
          className="screen-hero"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.55, ease: SNAPPY_EASE }}
        >
          <ParticleMorphCanvas pulseKey={pulseKey} paused={paused} />
          <div className="screen-hero-content">
            <div className="screen-status-row">
              <span
                className={`socket-pill ${socketState === "live" ? "is-live" : ""}`}
              >
                <Radio size={13} />
                {socketState === "live"
                  ? "LIVE SOCKET CONNECTED"
                  : socketState === "connecting"
                    ? "CONNECTING LIVE SOCKET…"
                    : "SNAPSHOT SYNC MODE"}
              </span>
              <span className="screen-clock">
                <Clock size={13} />
                {clock.toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                })}{" "}
                IST · {data.event.venue || "IET, DDUGU"}
              </span>
            </div>
            <h2>{data.event.title} · Event Day Command Screen</h2>
            <p>
              Real-time check-in telemetry, active teams on site, participant
              spotlights, and Championship Podium showcase.
            </p>
            <div className="screen-controls">
              <button
                type="button"
                className="btn"
                onClick={() => setPaused((p) => !p)}
              >
                {paused ? <Play size={14} /> : <Pause size={14} />}
                {paused ? "Resume rotation" : "Pause rotation"}
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => setChime((c) => !c)}
                aria-pressed={chime}
              >
                {chime ? <Volume2 size={14} /> : <VolumeX size={14} />}
                Check-in chime ({chime ? "On" : "Off"})
              </button>
              <button
                type="button"
                className="btn primary"
                onClick={() => {
                  if (!document.fullscreenElement) {
                    void screenRef.current?.requestFullscreen().catch(() => {});
                  } else {
                    void document.exitFullscreen().catch(() => {});
                  }
                }}
              >
                {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                {isFullscreen ? "Exit fullscreen" : "Fullscreen display"}
              </button>
            </div>
          </div>
        </motion.section>

        {/* 4 Telemetry Metric Cards */}
        <section className="screen-kpi-grid" aria-label="Attendance statistics">
          <motion.article
            className="screen-kpi-card"
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, delay: 0.04, ease: SNAPPY_EASE }}
          >
            <div className="kpi-head">
              <span>TOTAL TEAMS</span>
              <Users size={18} />
            </div>
            <div className="kpi-num">
              <AnimatedCounter value={data.stats.totalTeams} />
            </div>
            <small>Registered &amp; shortlisted squads</small>
          </motion.article>

          <motion.article
            key={`teams-${data.stats.checkedInTeams}`}
            className="screen-kpi-card accent"
            initial={{ scale: 0.985 }}
            animate={{ scale: 1 }}
            transition={{ duration: 0.42, ease: SNAPPY_EASE }}
          >
            <div className="kpi-head">
              <span>CHECKED-IN TEAMS</span>
              <ShieldCheck size={18} />
            </div>
            <div className="kpi-num">
              <AnimatedCounter value={data.stats.checkedInTeams} />
              <em> / {data.stats.totalTeams}</em>
            </div>
            <div className="kpi-meter">
              <span style={{ width: `${teamPct}%` }} />
            </div>
            <small>{teamPct}% of teams active on site</small>
          </motion.article>

          <motion.article
            className="screen-kpi-card"
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, delay: 0.1, ease: SNAPPY_EASE }}
          >
            <div className="kpi-head">
              <span>TOTAL PARTICIPANTS</span>
              <Users size={18} />
            </div>
            <div className="kpi-num">
              <AnimatedCounter value={data.stats.totalParticipants} />
            </div>
            <small>Approved hackathon builders</small>
          </motion.article>

          <motion.article
            key={`parts-${data.stats.checkedInParticipants}`}
            className="screen-kpi-card accent"
            initial={{ scale: 0.985 }}
            animate={{ scale: 1 }}
            transition={{ duration: 0.42, ease: SNAPPY_EASE }}
          >
            <div className="kpi-head">
              <span>CHECKED-IN PARTICIPANTS</span>
              <UserCheck size={18} />
            </div>
            <div className="kpi-num">
              <AnimatedCounter value={data.stats.checkedInParticipants} />
              <em> / {data.stats.totalParticipants}</em>
            </div>
            <div className="kpi-meter">
              <span style={{ width: `${partPct}%` }} />
            </div>
            <small>{partPct}% builders cleared entry gate</small>
          </motion.article>
        </section>

        {/* Live Stage: Now Presenting Team, Next Team Callout & Participant Callouts */}
        <StageShowcase
          stage={data.stage}
          callout={data.callout}
          currentTeam={data.currentTeam}
          nextTeam={data.nextTeam}
          onInspectTeam={(teamId) => {
            const idx = data.teams.findIndex((t) => t.teamId === teamId);
            if (idx >= 0) {
              setSpotlightIdx(idx);
              spotlightCardRef.current?.scrollIntoView({
                behavior: "smooth",
                block: "nearest",
              });
            }
          }}
          showStandby
        />

        {/* Winner Podium Showcase (Engaging Blank Slots or Live Announced Winners) */}
        <section className="screen-podium-section">
          <div className="screen-section-head">
            <div>
              <div className="eyebrow">
                <Trophy size={13} /> GRAND FINALE SHOWCASE
              </div>
              <h3>Winner podium &amp; honors</h3>
            </div>
            <span className="badge">
              {data.results.length
                ? `${data.results.length} WINNERS ANNOUNCED`
                : "LIVE STAGE REVEAL PENDING"}
            </span>
          </div>
          <div className="screen-podium-grid">
            {podiumSlots.map((slot, idx) => {
              const winner = data.results.find((r) => r.rank === slot.rank);
              return (
                <motion.article
                  key={slot.rank}
                  className={`podium-showcase podium-${slot.tone} ${winner ? "is-revealed" : "is-blank"}`}
                  initial={{ opacity: 0, y: 18 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{
                    duration: 0.5,
                    delay: 0.06 * idx,
                    ease: SNAPPY_EASE,
                  }}
                >
                  <div className="podium-aurora" aria-hidden="true" />
                  <div className="podium-top">
                    <span className="podium-rank-num">0{slot.rank}</span>
                    <span className="podium-crest">
                      {slot.rank === 1 ? (
                        <Crown size={22} />
                      ) : slot.rank === 2 ? (
                        <Trophy size={20} />
                      ) : (
                        <Award size={20} />
                      )}
                    </span>
                  </div>
                  <div className="podium-tier">{slot.tier}</div>
                  <h4 className="podium-lore">{slot.lore}</h4>
                  {winner ? (
                    <div className="podium-winner-box">
                      <span className="eyebrow">OFFICIAL CHAMPION</span>
                      <strong>{winner.team}</strong>
                      <p>{winner.project}</p>
                    </div>
                  ) : (
                    <div className="podium-mystery-box">
                      <div className="podium-spark-pill">
                        <Sparkles size={13} />
                        RESERVE SLOT · FINAL JURY VERDICT
                      </div>
                      <p>
                        Could your team claim <strong>{slot.lore}</strong>? Build
                        boldly and prepare for the final pitch.
                      </p>
                    </div>
                  )}
                </motion.article>
              );
            })}
          </div>
        </section>

        {data.leaderboard && data.leaderboard.length > 0 && (
          <section className="screen-panel" aria-label="Live event leaderboard">
            <div className="panel-title">
              <div className="eyebrow">
                <Trophy size={13} /> LIVE LEADERBOARD STANDINGS
              </div>
              <span className="badge">
                {data.leaderboard.length} TEAMS · LIVE
              </span>
            </div>
            <div className="lb-board">
              <AnimatePresence initial={false}>
                {data.leaderboard.slice(0, 8).map((entry) => (
                  <motion.div
                    key={entry.id}
                    layout
                    transition={{ duration: 0.35, ease: SNAPPY_EASE }}
                    className={`lb-row ${entry.points > 0 && entry.rank <= 3 ? `is-top-${entry.rank}` : entry.points === 0 ? "is-zero" : ""}`}
                  >
                    <div className="lb-rank-cell">
                      <span className="lb-rank-num">
                        {String(entry.rank).padStart(2, "0")}
                      </span>
                      {entry.tied && <span className="lb-tied-tag">TIED</span>}
                    </div>
                    <div className="lb-team-cell">
                      <div className="lb-team-title">
                        <strong>{entry.teamName}</strong>
                        {entry.teamCode && (
                          <span className="lb-code-pill">{entry.teamCode}</span>
                        )}
                      </div>
                    </div>
                    <div className="lb-meta-cell">
                      {entry.track && (
                        <span className="lb-track-pill">{entry.track}</span>
                      )}
                      {entry.project && (
                        <small className="lb-project-text">{entry.project}</small>
                      )}
                    </div>
                    <div className="lb-pts-cell">
                      <span className={`lb-pts-badge ${entry.points === 0 ? "zero" : ""}`}>
                        <b>
                          {Number.isInteger(entry.points)
                            ? entry.points
                            : entry.points.toFixed(2).replace(/\.?0+$/, "")}
                        </b>
                        <small>PTS</small>
                      </span>
                    </div>
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          </section>
        )}

        {/* Main Asymmetric Board: Featured Team/Participant Spotlight + Live Feed + Rules */}
        <div className="screen-board">
          {/* Featured Team & Participant Info Display */}
          <section className="screen-panel spotlight-panel">
            <div className="panel-title">
              <div className="eyebrow">
                <Sparkles size={13} /> TEAM &amp; PARTICIPANT SPOTLIGHT
              </div>
              <div className="spotlight-nav">
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Previous team"
                  onClick={() =>
                    setSpotlightIdx(
                      (i) => (i - 1 + data.teams.length) % data.teams.length,
                    )
                  }
                >
                  <ChevronLeft size={16} />
                </button>
                <span className="mini">
                  {safeIdx + 1} / {data.teams.length}
                </span>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Next team"
                  onClick={() =>
                    setSpotlightIdx((i) => (i + 1) % data.teams.length)
                  }
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>

            {spotlightTeam && (
              <div
                ref={spotlightCardRef}
                key={spotlightTeam.teamCode}
                className="spotlight-morph-card"
              >
                <div className="spotlight-header spotlight-stagger">
                  {spotlightTeam.teamLogo && (
                    <img
                      src={spotlightTeam.teamLogo}
                      alt={`${spotlightTeam.name} logo`}
                      className="spotlight-logo"
                    />
                  )}
                  <div>
                    <div className="spotlight-pills">
                      <span className="badge">{spotlightTeam.teamCode}</span>
                      <span className="track-pill">{spotlightTeam.track}</span>
                      <span
                        className={`presence-pill ${spotlightTeam.checkedInCount > 0 ? "present" : ""}`}
                      >
                        {spotlightTeam.checkedInCount}/
                        {spotlightTeam.totalMembers} ON SITE
                      </span>
                    </div>
                    <h3>{spotlightTeam.name}</h3>
                    <small>
                      {spotlightTeam.college}
                      {spotlightTeam.leader
                        ? ` · Team Leader: ${spotlightTeam.leader}`
                        : ""}
                    </small>
                  </div>
                </div>
                <p className="spotlight-project spotlight-stagger">
                  <FileText size={13} className="inline-ico" />{" "}
                  {spotlightTeam.project ||
                    "Project showcase details loading on team portal."}
                </p>
                {(spotlightTeam.deck || spotlightTeam.video) && (
                  <div className="stage-submission-links spotlight-stagger">
                    {spotlightTeam.deck && (
                      <a
                        href={spotlightTeam.deck}
                        target="_blank"
                        rel="noreferrer"
                        className="stage-link-btn"
                      >
                        <PresentationChart size={14} /> Presentation Deck{" "}
                        <ArrowUpRight size={12} />
                      </a>
                    )}
                    {spotlightTeam.video && (
                      <a
                        href={spotlightTeam.video}
                        target="_blank"
                        rel="noreferrer"
                        className="stage-link-btn"
                      >
                        <VideoCamera size={14} /> Concept Video{" "}
                        <ArrowUpRight size={12} />
                      </a>
                    )}
                  </div>
                )}
                <div className="spotlight-roster">
                  {spotlightTeam.members.map((m, i) => {
                    const isLead = m.isLeader || i === 0;
                    return (
                      <div
                        key={m.id || i}
                        className={`spotlight-member spotlight-stagger ${m.checkedIn ? "is-checked" : ""}`}
                      >
                        <span className="member-idx">0{i + 1}</span>
                        <div className="member-copy">
                          <strong>
                            {m.name}{" "}
                            {isLead && (
                              <span className="leader-tag">LEADER</span>
                            )}
                          </strong>
                          <small>
                            BTech Year {m.year}
                            {m.serial ? ` · ${m.serial}` : ""}
                          </small>
                        </div>
                        <span className="member-status">
                          {m.checkedIn ? (
                            <>
                              <CheckCircle2 size={14} /> Checked in
                            </>
                          ) : (
                            "Awaiting gate"
                          )}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {/* Live Broadcast Check-In Feed */}
          <section className="screen-panel live-feed-panel">
            <div className="panel-title">
              <div className="eyebrow">
                <Activity size={13} /> LIVE CHECK-IN FEED
              </div>
              <span className="badge">{data.recentCheckins.length} RECENT</span>
            </div>
            {!data.recentCheckins.length ? (
              <div className="screen-empty">
                <Radio size={20} />
                <p>
                  Waiting for gate scanner check-ins. Each participant check-in
                  broadcasts here live.
                </p>
              </div>
            ) : (
              <div className="live-feed-list">
                <AnimatePresence initial={false}>
                  {data.recentCheckins.slice(0, 10).map((item) => (
                    <motion.div
                      key={item.id}
                      layout
                      initial={{ opacity: 0, x: 18, scale: 0.97 }}
                      animate={{ opacity: 1, x: 0, scale: 1 }}
                      exit={{ opacity: 0, x: -12 }}
                      transition={{ duration: 0.35, ease: SNAPPY_EASE }}
                      className="live-feed-item"
                      onClick={() => {
                        const idx = data.teams.findIndex(
                          (t) => t.teamCode === item.teamCode,
                        );
                        if (idx >= 0) setSpotlightIdx(idx);
                      }}
                    >
                      <span className="feed-dot" />
                      <div className="feed-copy">
                        <strong>{item.memberName}</strong>
                        <small>
                          {item.teamCode} · {item.teamName}
                          {item.track ? ` · ${item.track}` : ""}
                        </small>
                      </div>
                      <time>
                        {new Date(item.checkedInAt).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </time>
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>
            )}
          </section>
        </div>

        {/* Bottom Dual Grid: Present Teams on Event Day + Event Day Rules & Guidelines */}
        <div className="screen-bottom-grid">
          <section className="screen-panel present-teams-panel">
            <div className="panel-title">
              <div className="eyebrow">
                <UserCheck size={13} /> PRESENT TEAMS ON EVENT DAY
              </div>
              <span className="badge">
                {presentTeams.length} OF {data.teams.length} PRESENT
              </span>
            </div>
            {!presentTeams.length ? (
              <div className="screen-empty">
                <Users size={20} />
                <p>
                  No teams checked in yet. Checked-in squads appear here live as
                  passes are scanned at the gate.
                </p>
              </div>
            ) : (
              <div className="present-teams-grid">
                {presentTeams.map((t) => (
                  <motion.button
                    type="button"
                    key={t.teamCode}
                    layout
                    transition={{ duration: 0.35, ease: SNAPPY_EASE }}
                    className={`present-team-tile ${spotlightTeam?.teamCode === t.teamCode ? "active" : ""}`}
                    onClick={() => {
                      const idx = data.teams.findIndex(
                        (x) => x.teamCode === t.teamCode,
                      );
                      if (idx >= 0) setSpotlightIdx(idx);
                    }}
                  >
                    <div className="tile-top">
                      <span>{t.teamCode}</span>
                      <b>
                        {t.checkedInCount}/{t.totalMembers}
                      </b>
                    </div>
                    <strong>{t.name}</strong>
                    <small>{t.track}</small>
                  </motion.button>
                ))}
              </div>
            )}
          </section>

          <section className="screen-panel rules-panel">
            <div className="panel-title">
              <div className="eyebrow">
                <ShieldCheck size={13} /> EVENT-DAY RULES &amp; GUIDELINES
              </div>
              <span className="badge">{data.event.day || "HACKATHON DAY"}</span>
            </div>
            <div className="rules-list">
              {EVENT_DAY_RULES.map((rule) => (
                <div key={rule.code} className="rule-row">
                  <span>{rule.code}</span>
                  <div>
                    <strong>{rule.title}</strong>
                    <p>{rule.body}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </MotionConfig>
  );
}
