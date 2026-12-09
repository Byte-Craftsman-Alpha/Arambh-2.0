import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import {
  Scan as ScanLine,
  ShieldCheck,
  DownloadSimple as Download,
  Camera,
  UploadSimple as Upload,
  LockKey as LockKeyhole,
  ArrowsClockwise as RefreshCw,
  FloppyDisk as Save,
  Palette,
  Certificate as FileBadge,
  Ticket,
  SlidersHorizontal,
  Check,
  Checks as CheckCheck,
  MagnifyingGlass as Search,
  ArrowsOut as Maximize2,
  ArrowCounterClockwise as RotateCcw,
  UsersThree as UsersRound,
  Plus,
  Trash as Trash2,
} from "@phosphor-icons/react";
import { api, downloadFile, go, msg } from "../lib/client";
import type { Team } from "../lib/client";
import {
  paint,
  adaptiveBackground,
  scaleLayoutToSize,
  printPng,
} from "../lib/credentialCanvas";
import type {
  Pass,
  Layout,
  LayerKey,
  SelectableLayer,
  Field,
  CustomField,
  DynamicSource,
  EventMeta,
  Person,
} from "../lib/credentialCanvas";
import { ErrorLine, Load } from "./UI";
import "./credential-desk.css";

export function Artwork({
  layout,
  person,
  title,
  token,
  foot,
  dates,
  event,
  previewLogoPlaceholder = false,
  onReady,
}: {
  layout: Layout;
  person: Person;
  title: string;
  token: string;
  foot: string;
  dates?: { issued?: string; expires?: string };
  event?: EventMeta;
  previewLogoPlaceholder?: boolean;
  onReady?: (c: HTMLCanvasElement) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    let live = true;
    setErr("");
    const temp = document.createElement("canvas");
    paint(temp, layout, person, title, token, foot, dates, event, {
      previewLogoPlaceholder,
    })
      .then(() => {
        if (!live || !ref.current) return;
        const c = ref.current;
        c.width = temp.width;
        c.height = temp.height;
        c.getContext("2d")!.drawImage(temp, 0, 0);
        onReady?.(c);
      })
      .catch((e) => {
        if (live) setErr(msg(e));
      });
    return () => {
      live = false;
    };
  }, [layout, person, title, token, foot, dates?.issued, dates?.expires, event?.title, event?.day, event?.venue, event?.organizer, event?.tagline, previewLogoPlaceholder]);
  return (
    <>
      <canvas
        ref={ref}
        className="credential-art"
        width={layout.width}
        height={layout.height}
        role="img"
        aria-label={`${title} for ${person.name}, ${person.team}, team ID ${person.teamId}, with verification QR`}
      />
      <ErrorLine error={err} />
    </>
  );
}

export function ParticipantPass({ logoKey = "" }: { logoKey?: string }) {
  const [pass, setPass] = useState<Pass | null>(null),
    [err, setErr] = useState(""),
    [ready, setReady] = useState(false),
    [disabled, setDisabled] = useState(false),
    [dlBusy, setDlBusy] = useState<"png" | "pdf" | null>(null);
  const art = useRef<HTMLCanvasElement | null>(null);
  const load = async () => {
    setErr("");
    setPass(null);
    setReady(false);
    try {
      const result = await api("passes");
      setDisabled(result.enabled === false);
      if (result.enabled !== false) setPass(result);
    } catch (e) {
      setErr(msg(e));
    }
  };
  useEffect(() => {
    void load();
  }, [logoKey]);
  return (
    <section className="gate-profile">
      <div className="gate-heading">
        <div>
          <div className="eyebrow">
            <LockKeyhole size={12} /> MULTIVERSE ACCESS CONTROL
          </div>
          <h3>Your event pass</h3>
        </div>
        <span className="gate-stamp">AES–256 / GCM</span>
      </div>
      <ErrorLine error={err} />
      {err && !pass ? (
        <button className="btn" onClick={load}>
          Reload pass
        </button>
      ) : disabled ? (
        <p>
          The event desk has not released participant passes. Your personal pass
          appears here automatically when enabled.
        </p>
      ) : !pass ? (
        <Load />
      ) : (
        <>
          <Artwork
            layout={pass.layout}
            person={pass.person}
            title={
              pass.person.demo
                ? "SIMULATION ACCESS"
                : pass.layout.awardTitle || "PARTICIPANT CLEARANCE"
            }
            token={pass.token}
            foot={`${pass.person.demo ? "DEMO / NOT FOR ADMISSION   ·   " : ""}${pass.serial}`}
            dates={{ issued: pass.issued, expires: pass.expires }}
            event={pass.event}
            onReady={(c) => {
              art.current = c;
              setReady(true);
            }}
          />
          <div className="gate-meta">
            <span>
              <b>HOLDER</b>
              {pass.person.name}
            </span>
            <span>
              <b>TEAM ID</b>
              {pass.person.teamId}
            </span>
            <span>
              <b>VALID UNTIL</b>
              {new Date(pass.expires).toISOString().slice(0, 10)}
            </span>
            <span>
              <b>GATE STATUS</b>
              {pass.person.demo
                ? "Training pass"
                : pass.checkedIn
                  ? "Checked in"
                  : "Not checked in"}
            </span>
          </div>
          <div className="actions">
            <button
              className="btn primary"
              disabled={!ready || dlBusy !== null}
              onClick={async () => {
                setDlBusy("png");
                setErr("");
                try {
                  const blob = await printPng(art.current!, pass.layout),
                    url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = pass.serial + ".png";
                  a.click();
                  setTimeout(() => URL.revokeObjectURL(url), 1500);
                } catch (e) {
                  setErr(msg(e));
                } finally {
                  setDlBusy(null);
                }
              }}
            >
              <Download size={15} />
              {dlBusy === "png" ? "Preparing PNG…" : "Download pass"}
            </button>
            <button
              className="btn"
              disabled={dlBusy !== null}
              onClick={async () => {
                setDlBusy("pdf");
                setErr("");
                try {
                  await downloadFile(
                    "/api/passes?format=pdf",
                    pass.serial + ".pdf",
                  );
                } catch (e) {
                  setErr(msg(e));
                } finally {
                  setDlBusy(null);
                }
              }}
            >
              <FileBadge size={15} />
              {dlBusy === "pdf" ? "Generating PDF…" : "Print-size PDF"}
            </button>
          </div>
          <p className="small">
            {pass.layout.paper.label} · {pass.layout.paper.widthMm} ×{" "}
            {pass.layout.paper.heightMm} mm. Print the PDF at actual size
            (100%). Keep your pass private.
          </p>
        </>
      )}
    </section>
  );
}

type ScanMember = {
  id: string;
  name: string;
  year: string;
  username: string;
  serial?: string;
  checkedIn?: string | null;
  revoked?: boolean;
  hasPass?: boolean;
};

type CachedTeam = {
  user_id: string;
  team_code: string;
  name: string;
  college: string;
  track: string;
  status: string;
  project: string;
  members: ScanMember[];
};

type ScanResult = {
  person: Person;
  team?: {
    user_id: string;
    team_code: string;
    name: string;
    college: string;
    track: string;
    status: string;
    project: string;
  };
  members: ScanMember[];
  serial: string;
  expires: string;
  checkedIn: string | null;
  revoked: boolean;
  teamStatus: string;
  project: string;
  scanId?: string;
};

function beepConfirm() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(1320, ctx.currentTime + 0.08);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.14);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.15);
    setTimeout(() => void ctx.close().catch(() => {}), 250);
  } catch {
    // Audio feedback is strictly optional.
  }
}

export function PassScanner({
  teams,
  standalone = false,
}: {
  teams: Team[];
  standalone?: boolean;
}) {
  const [code, setCode] = useState(""),
    [result, setResult] = useState<ScanResult | null>(null),
    [error, setError] = useState(""),
    [note, setNote] = useState(""),
    [busy, setBusy] = useState(false),
    [memberBusy, setMemberBusy] = useState<string | null>(null),
    [camera, setCamera] = useState(false),
    [scanCount, setScanCount] = useState(0),
    [search, setSearch] = useState(""),
    [cachedTeams, setCachedTeams] = useState<CachedTeam[]>([]),
    [targets, setTargets] = useState<{ team: string; owner: string }>({
      team: "",
      owner: "",
    });

  const deferredSearch = useDeferredValue(search);
  const video = useRef<HTMLVideoElement>(null),
    stream = useRef<MediaStream | null>(null),
    loop = useRef(0),
    generation = useRef(0),
    tokenCache = useRef(new Map<string, ScanResult>());

  const syncIndex = async () => {
    try {
      const idx = await api("scanner");
      if (Array.isArray(idx.teams)) setCachedTeams(idx.teams);
    } catch {
      // Fall back quietly to passed teams prop if passes are disabled.
    }
  };

  useEffect(() => {
    void syncIndex();
  }, []);

  const stop = () => {
    generation.current++;
    cancelAnimationFrame(loop.current);
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    if (video.current) video.current.srcObject = null;
    setCamera(false);
  };

  useEffect(() => {
    const hide = () => {
      if (document.hidden) stop();
    };
    document.addEventListener("visibilitychange", hide);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      stop();
    };
  }, []);

  const syncTeamCache = (teamId: string, updater: (m: ScanMember) => ScanMember) => {
    setCachedTeams((prev) =>
      prev.map((t) =>
        t.user_id === teamId ? { ...t, members: t.members.map(updater) } : t,
      ),
    );
    for (const [k, v] of tokenCache.current.entries()) {
      if (v.person.workspace === teamId || v.team?.user_id === teamId) {
        tokenCache.current.set(k, { ...v, members: v.members.map(updater) });
      }
    }
  };

  const inspect = async (token: string, action = "scan") => {
    const trimmed = token.trim();
    if (!trimmed) return;
    setError("");
    setNote("");
    setCode(trimmed);
    const hit = action === "scan" ? tokenCache.current.get(trimmed) : null;
    if (hit) {
      setResult(hit);
    } else {
      setBusy(true);
      setResult(null);
    }
    try {
      const r: ScanResult = await api("scanner", "POST", {
        action,
        token: trimmed,
      });
      tokenCache.current.set(trimmed, r);
      setResult(r);
      if (action === "scan") setScanCount((n) => n + 1);
      if (action === "revoke") {
        setNote("Pass revoked. This QR can no longer be used.");
        syncTeamCache(r.person.workspace, (m) =>
          m.id === r.person.id ? { ...m, revoked: true } : m,
        );
      }
      if (action === "checkin") {
        setNote("Participant checked in.");
        syncTeamCache(r.person.workspace, (m) =>
          m.id === r.person.id ? { ...m, checkedIn: r.checkedIn } : m,
        );
      }
    } catch (e) {
      if (!hit) setResult(null);
      setError(msg(e));
    } finally {
      setBusy(false);
    }
  };

  const lookupTeam = async (teamId: string, owner?: string) => {
    stop();
    setError("");
    setNote("");
    const local = cachedTeams.find((t) => t.user_id === teamId);
    if (local) {
      const holderMember =
        (owner ? local.members.find((m) => m.id === owner) : null) ||
        local.members[0];
      setResult({
        person: {
          id: holderMember?.id || "",
          name: holderMember?.name || local.name,
          year: holderMember?.year || "1",
          username: holderMember?.username || "",
          team: local.name,
          teamId: local.team_code,
          workspace: local.user_id,
          institution: local.college,
          track: local.track,
          demo: false,
        },
        team: {
          user_id: local.user_id,
          team_code: local.team_code,
          name: local.name,
          college: local.college,
          track: local.track,
          status: local.status,
          project: local.project,
        },
        serial: holderMember?.serial || "DIRECT-LOOKUP",
        expires: "",
        checkedIn: holderMember?.checkedIn || null,
        revoked: !!holderMember?.revoked,
        teamStatus: local.status,
        project: local.project,
        members: local.members,
      });
    } else {
      setBusy(true);
    }
    try {
      const r: ScanResult = await api("scanner", "POST", {
        action: "lookup",
        team_id: teamId,
        owner,
      });
      setResult(r);
    } catch (e) {
      if (!local) setError(msg(e));
    } finally {
      setBusy(false);
    }
  };

  const toggleMemberCheckin = async (member: ScanMember, undo = false) => {
    if (!result || !member.id) return;
    const teamId = result.team?.user_id || result.person.workspace;
    setError("");
    setNote("");
    setMemberBusy(member.id);
    const optimisticTime = undo ? null : new Date().toISOString();
    const prevMembers = result.members;
    setResult((cur) =>
      cur
        ? {
            ...cur,
            checkedIn:
              cur.person.id === member.id ? optimisticTime : cur.checkedIn,
            members: cur.members.map((m) =>
              m.id === member.id ? { ...m, checkedIn: optimisticTime } : m,
            ),
          }
        : null,
    );
    try {
      const saved = await api("scanner", "POST", {
        action: "checkin_member",
        team_id: teamId,
        member_id: member.id,
        undo,
      });
      setResult((cur) =>
        cur
          ? {
              ...cur,
              checkedIn:
                cur.person.id === member.id ? saved.checkedIn : cur.checkedIn,
              members: cur.members.map((m) =>
                m.id === member.id
                  ? {
                      ...m,
                      serial: saved.serial || m.serial,
                      checkedIn: saved.checkedIn,
                      hasPass: true,
                    }
                  : m,
              ),
            }
          : null,
      );
      syncTeamCache(teamId, (m) =>
        m.id === member.id
          ? {
              ...m,
              serial: saved.serial || m.serial,
              checkedIn: saved.checkedIn,
              hasPass: true,
            }
          : m,
      );
      setNote(
        undo
          ? `Check-in cleared for ${member.name}.`
          : `${member.name} marked checked in.`,
      );
    } catch (e) {
      setResult((cur) => (cur ? { ...cur, members: prevMembers } : null));
      setError(msg(e));
    } finally {
      setMemberBusy(null);
    }
  };

  const checkinAllMembers = async () => {
    if (!result) return;
    const teamId = result.team?.user_id || result.person.workspace;
    setBusy(true);
    setError("");
    setNote("");
    try {
      const res = await api("scanner", "POST", {
        action: "checkin_team",
        team_id: teamId,
      });
      const updates = new Map<
        string,
        { serial?: string; checkedIn: string | null }
      >(
        (res.updated || []).map(
          (u: {
            member_id: string;
            serial?: string;
            checkedIn: string | null;
          }) => [u.member_id, u],
        ),
      );
      setResult((cur) =>
        cur
          ? {
              ...cur,
              checkedIn:
                updates.get(cur.person.id)?.checkedIn ?? cur.checkedIn,
              members: cur.members.map((m) => {
                const u = updates.get(m.id);
                return u
                  ? {
                      ...m,
                      serial: u.serial || m.serial,
                      checkedIn: u.checkedIn,
                      hasPass: true,
                    }
                  : m;
              }),
            }
          : null,
      );
      syncTeamCache(teamId, (m) => {
        const u = updates.get(m.id);
        return u
          ? {
              ...m,
              serial: u.serial || m.serial,
              checkedIn: u.checkedIn,
              hasPass: true,
            }
          : m;
      });
      setNote("All eligible team members checked in.");
    } catch (e) {
      setError(msg(e));
    } finally {
      setBusy(false);
    }
  };

  const start = async () => {
    stop();
    const g = generation.current;
    setError("");
    setNote("");
    try {
      if (!navigator.mediaDevices?.getUserMedia)
        throw Error(
          "Camera unavailable. Upload a QR image or paste its code instead.",
        );
      const NativeDetector = (
        window as unknown as {
          BarcodeDetector?: new (opts: { formats: string[] }) => {
            detect: (src: CanvasImageSource) => Promise<{ rawValue: string }[]>;
          };
        }
      ).BarcodeDetector;
      const detector = NativeDetector
        ? new NativeDetector({ formats: ["qr_code"] })
        : null;
      const decode = detector ? null : (await import("jsqr")).default;
      const ms = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      });
      if (g !== generation.current) {
        ms.getTracks().forEach((t) => t.stop());
        return;
      }
      stream.current = ms;
      setCamera(true);
      const v = video.current!;
      v.srcObject = ms;
      await v.play();
      const c = document.createElement("canvas"),
        ctx = c.getContext("2d", { willReadFrequently: true })!;
      let last = 0;
      let busyFrame = false;
      const tick = async (t: number) => {
        if (g !== generation.current) return;
        const interval = detector ? 55 : 70;
        if (!busyFrame && t - last > interval && v.readyState >= 2 && v.videoWidth) {
          last = t;
          busyFrame = true;
          try {
            let foundText = "";
            if (detector) {
              const hits = await detector.detect(v);
              foundText = hits[0]?.rawValue || "";
            }
            if (!foundText && decode) {
              c.width = Math.min(640, v.videoWidth);
              c.height = Math.round((c.width * v.videoHeight) / v.videoWidth);
              ctx.drawImage(v, 0, 0, c.width, c.height);
              const im = ctx.getImageData(0, 0, c.width, c.height);
              const hit = decode(im.data, c.width, c.height, {
                inversionAttempts: "dontInvert",
              });
              foundText = hit?.data || "";
            }
            if (g !== generation.current) return;
            if (foundText) {
              // Continuous scan stops immediately on successful decode so gate staff can check in members cleanly.
              stop();
              beepConfirm();
              void inspect(foundText);
              return;
            }
          } catch {
            // Ignore transient frame decode errors and keep scanning.
          } finally {
            busyFrame = false;
          }
        }
        if (g === generation.current) {
          loop.current = requestAnimationFrame((ts) => {
            void tick(ts);
          });
        }
      };
      loop.current = requestAnimationFrame((ts) => {
        void tick(ts);
      });
    } catch (e) {
      stop();
      setError(
        "Camera could not start. Allow camera permission, open this site directly, or upload an image. " +
          msg(e),
      );
    }
  };

  const upload = async (file: File) => {
    stop();
    setResult(null);
    setError("");
    setBusy(true);
    try {
      if (
        !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
        file.size > 6000000
      )
        throw Error("Choose a PNG, JPEG or WebP image under 6 MB.");
      const bitmap = await createImageBitmap(file);
      const z = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height));
      const c = document.createElement("canvas");
      c.width = Math.round(bitmap.width * z);
      c.height = Math.round(bitmap.height * z);
      const g = c.getContext("2d", { willReadFrequently: true })!;
      g.drawImage(bitmap, 0, 0, c.width, c.height);
      bitmap.close();
      const pix = g.getImageData(0, 0, c.width, c.height);
      const found = (await import("jsqr")).default(pix.data, c.width, c.height);
      if (!found)
        throw Error("No QR found. Upload the full pass or a sharper QR image.");
      beepConfirm();
      await inspect(found.data);
    } catch (e) {
      setError(msg(e));
    } finally {
      setBusy(false);
    }
  };

  const quickMatches = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    if (!q) return [];
    const source: CachedTeam[] = cachedTeams.length
      ? cachedTeams
      : teams.map((t) => ({
          user_id: t.user_id,
          team_code: t.team_code,
          name: t.name,
          college: t.college,
          track: "",
          status: t.status,
          project: t.project,
          members: t.members.map((m) => ({
            id: m.id || "",
            name: m.name,
            year: m.year,
            username: m.username || "",
          })),
        }));
    return source
      .filter((t) =>
        (
          t.team_code +
          " " +
          t.name +
          " " +
          t.college +
          " " +
          t.members
            .map((m) => `${m.name} ${m.username} ${m.serial || ""}`)
            .join(" ")
        )
          .toLowerCase()
          .includes(q),
      )
      .slice(0, 6);
  }, [deferredSearch, cachedTeams, teams]);

  const checkedInCount =
    result?.members.filter((m) => !!m.checkedIn).length || 0;
  const eligibleCount = result?.members.filter((m) => !!m.id && !m.revoked).length || 0;

  return (
    <div className="admin-tool">
      <div className="admin-section-top">
        <div>
          <div className="eyebrow">
            GATE CONTROL // CONTINUOUS SCANNER{scanCount ? ` · ${scanCount} SCANNED` : ""}
          </div>
          <h3>Pass scanner</h3>
          <p>
            Continuous camera scanning stops automatically on decode so you can
            review the team and check in each member separately.
          </p>
        </div>
        <div className="actions" style={{ margin: 0 }}>
          {!standalone ? (
            <button className="btn" onClick={() => go("scanner")}>
              <Maximize2 size={14} />
              Dedicated scanner
            </button>
          ) : (
            <button className="btn" onClick={() => go("organizer")}>
              Back to Admin
            </button>
          )}
          <ScanLine size={24} />
        </div>
      </div>

      <div className="scanner-layout">
        <div className="form-panel">
          <div className={"camera-field " + (camera ? "on" : "")}>
            <video ref={video} playsInline muted aria-label="Live QR scanner" />
            {!camera && (
              <div>
                <ScanLine size={40} />
                <span>
                  {result ? "DECODED · CAMERA OFF" : "SCANNER STANDBY"}
                </span>
              </div>
            )}
            <i />
          </div>
          <div className="actions">
            <button
              className="btn primary"
              disabled={busy}
              onClick={camera ? stop : start}
            >
              <Camera size={15} />
              {camera
                ? "Stop camera"
                : result
                  ? "Scan next pass"
                  : "Start continuous scan"}
            </button>
            <label className="btn upload-control">
              <Upload size={15} />
              Scan image
              <input
                aria-label="Scan pass image"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) void upload(f);
                }}
              />
            </label>
          </div>

          <div className="gate-form">
            <label>
              Instant cached lookup (Team ID, name, or @username)
              <div className="search" style={{ margin: 0 }}>
                <Search size={15} />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search team or participant…"
                />
              </div>
            </label>
            {quickMatches.length > 0 && (
              <div className="scanner-quick-list">
                {quickMatches.map((t) => {
                  const doneCount = t.members.filter((m) => !!m.checkedIn).length;
                  return (
                    <button
                      type="button"
                      key={t.user_id}
                      className="scanner-quick-item"
                      onClick={() => {
                        setSearch("");
                        void lookupTeam(t.user_id);
                      }}
                    >
                      <div>
                        <strong>{t.name}</strong>
                        <small>
                          {t.team_code} · {t.college}
                        </small>
                      </div>
                      <span className="badge">
                        {doneCount}/{t.members.length} IN
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <form
            className="gate-form"
            onSubmit={(e) => {
              e.preventDefault();
              stop();
              void inspect(code);
            }}
          >
            <label>
              Encrypted pass code
              <textarea
                required
                maxLength={1800}
                value={code}
                onChange={(e) => {
                  setCode(e.target.value);
                  setResult(null);
                }}
                placeholder="AR2P:…"
                rows={2}
              />
            </label>
            <button className="btn" disabled={busy}>
              {busy ? "Checking…" : "Inspect pass"}
            </button>
          </form>
        </div>

        <div className="form-panel">
          <div className="panel-title">
            <div className="eyebrow">TEAM &amp; MEMBER CHECK-IN</div>
            {result && (
              <span className="badge">
                {checkedInCount}/{result.members.length} CHECKED IN
              </span>
            )}
          </div>
          {result ? (
            <>
              <div className={result.revoked ? "error-block" : "success"}>
                <ShieldCheck size={17} />
                <strong>
                  {result.revoked
                    ? "Revoked"
                    : result.person.demo
                      ? "Valid demo · do not admit"
                      : "Authenticated pass"}
                </strong>
              </div>
              <div className="scanner-team-head">
                <div>
                  <h3>{result.team?.name || result.person.team}</h3>
                  <p>
                    {result.person.teamId} · {result.teamStatus}
                    <br />
                    {result.person.institution}
                    {result.person.track ? ` · ${result.person.track}` : ""}
                  </p>
                </div>
              </div>
              <p className="small">
                Scanned holder: <strong>{result.person.name}</strong> (@
                {result.person.username || "member"} · BTech{" "}
                {result.person.year}) · {result.serial}
                <br />
                {result.project || "No proposal submitted."}
              </p>

              <div className="scanner-members">
                <div className="scanner-members-head">
                  <span className="mini">
                    <UsersRound size={12} /> TEAM ROSTER CHECK-IN
                  </span>
                  {!result.person.demo && eligibleCount > 1 && (
                    <button
                      className="btn"
                      disabled={busy || checkedInCount >= eligibleCount}
                      onClick={checkinAllMembers}
                    >
                      <CheckCheck size={14} />
                      Check in all
                    </button>
                  )}
                </div>
                {result.members.map((m, i) => {
                  const isWorking = memberBusy === m.id;
                  const canAct = !!m.id && !m.revoked && !result.person.demo;
                  return (
                    <div
                      className={
                        "scanner-member-row " +
                        (m.checkedIn ? "checked" : "") +
                        (m.id === result.person.id ? " scanned" : "")
                      }
                      key={m.id || i}
                    >
                      <span className="member-num">0{i + 1}</span>
                      <div className="member-info">
                        <strong>
                          {m.name}
                          {m.id === result.person.id ? " · SCANNED" : ""}
                        </strong>
                        <small>
                          {m.username ? `@${m.username} · ` : ""}Year {m.year}
                          {m.serial ? ` · ${m.serial}` : ""}
                        </small>
                        <small className="checkin-time">
                          {m.revoked
                            ? "Pass revoked"
                            : m.checkedIn
                              ? `Checked in ${new Date(m.checkedIn).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
                              : "Not checked in"}
                        </small>
                      </div>
                      <div className="member-cta">
                        {m.checkedIn ? (
                          <button
                            className="btn checked-btn"
                            disabled={!canAct || isWorking || busy}
                            onClick={() => void toggleMemberCheckin(m, true)}
                            title="Undo check-in"
                          >
                            <Check size={14} />
                            {isWorking ? "Updating…" : "Checked in"}
                          </button>
                        ) : (
                          <button
                            className="btn primary"
                            disabled={!canAct || isWorking || busy}
                            onClick={() => void toggleMemberCheckin(m, false)}
                          >
                            <Check size={14} />
                            {isWorking ? "Checking…" : "Check in"}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="actions">
                <button className="btn primary" onClick={start} disabled={busy}>
                  <Camera size={15} />
                  Scan next pass
                </button>
                {code.startsWith("AR2P:") && (
                  <button
                    className="btn danger"
                    disabled={busy || result.revoked || result.person.demo}
                    onClick={() => {
                      if (
                        confirm(
                          "Revoke this pass? The printed QR will stop working.",
                        )
                      )
                        void inspect(code, "revoke");
                    }}
                  >
                    Revoke pass
                  </button>
                )}
              </div>
            </>
          ) : (
            <p>
              Scan a pass or search by team ID/member name. When a QR is
              scanned, the camera turns off automatically and opens individual
              member check-in controls.
            </p>
          )}
          <ErrorLine error={error} />
          {note && (
            <div className="success" role="status">
              {note}
            </div>
          )}
        </div>
      </div>

      <details className="form-panel">
        <summary>Reissue a participant pass</summary>
        <p>Replaces all older copies and clears the previous check-in.</p>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!confirm("Replace the current pass and invalidate its old QR?"))
              return;
            setError("");
            setBusy(true);
            try {
              await api("passes", "POST", {
                action: "reissue",
                team_id: targets.team,
                owner: targets.owner,
              });
              setNote(
                "Pass reissued. The participant can reload their profile.",
              );
              setResult(null);
              tokenCache.current.clear();
              void syncIndex();
            } catch (e) {
              setError(msg(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            Participant
            <select
              aria-label="Reissue participant"
              required
              value={targets.owner}
              onChange={(e) => {
                const team = teams.find((t) =>
                  t.members.some((m) => m.id === e.target.value),
                );
                setTargets({
                  owner: e.target.value,
                  team: team?.user_id || "",
                });
              }}
            >
              <option value="">Choose participant</option>
              {teams.flatMap((t) =>
                t.members
                  .filter((m) => m.id)
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} · @{m.username}
                    </option>
                  )),
              )}
            </select>
          </label>
          <button className="btn" disabled={busy}>
            <RefreshCw size={14} />
            Reissue pass
          </button>
        </form>
      </details>
    </div>
  );
}

type StudioData = {
  pass: Layout;
  certificate: Layout;
  sample: Person;
  event?: EventMeta;
};
type DesignKind = "pass" | "certificate";
const DYNAMIC_GROUPS: {
  group: string;
  items: { source: DynamicSource; label: string }[];
}[] = [
  {
    group: "Participant",
    items: [
      { source: "participant.name", label: "Participant name" },
      { source: "participant.username", label: "Username" },
      { source: "participant.year", label: "BTech year" },
      { source: "credential.code", label: "Pass / Credential ID" },
      { source: "credential.issued", label: "Issued date" },
    ],
  },
  {
    group: "Team",
    items: [
      { source: "team.name", label: "Team name" },
      { source: "team.teamId", label: "Team ID" },
      { source: "team.college", label: "College / Institution" },
      { source: "team.track", label: "Track" },
      { source: "team.status", label: "Team status" },
    ],
  },
  {
    group: "Event",
    items: [
      { source: "event.title", label: "Event title" },
      { source: "event.day", label: "Event date" },
      { source: "event.venue", label: "Venue" },
      { source: "event.organizer", label: "Organizer" },
      { source: "event.tagline", label: "Tagline" },
    ],
  },
];
const ALL_DYNAMIC_ITEMS = DYNAMIC_GROUPS.flatMap((g) => g.items);
const BUILTIN_KEYS: LayerKey[] = ["name", "team", "teamId", "username", "award"];
export function DesignStudio({ onAssign }: { onAssign: () => void }) {
  const [data, setData] = useState<StudioData | null>(null),
    [kind, setKind] = useState<DesignKind>("pass"),
    [certBadge, setCertBadge] = useState<
      "participation" | "first_place" | "second_place" | "third_place"
    >("participation"),
    [draft, setDraft] = useState<Layout | null>(null),
    [layer, setLayer] = useState<SelectableLayer>("footer"),
    [guides, setGuides] = useState(true),
    [adding, setAdding] = useState(false),
    [newMode, setNewMode] = useState<"static" | "dynamic">("dynamic"),
    [newText, setNewText] = useState(""),
    [newSource, setNewSource] = useState<DynamicSource>("team.track"),
    [newPrefix, setNewPrefix] = useState(""),
    [image, setImage] = useState(""),
    [reset, setReset] = useState(false),
    [err, setErr] = useState(""),
    [note, setNote] = useState(""),
    [busy, setBusy] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    layer: SelectableLayer;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const load = async () => {
    setErr("");
    try {
      const d = await api("designs");
      setData(d);
      setDraft(d[kind]);
    } catch (e) {
      setErr(msg(e));
    }
  };
  useEffect(() => {
    void load();
  }, []);
  if (!data || !draft)
    return err ? (
      <>
        <ErrorLine error={err} />
        <button className="btn" onClick={load}>
          Retry studio
        </button>
      </>
    ) : (
      <Load />
    );
  const customFields = draft.customFields || [];
  const elements: { key: SelectableLayer; label: string }[] = [
    { key: "qr", label: "QR code" },
    { key: "logo", label: "Team logo" },
    { key: "name", label: "Participant name" },
    { key: "team", label: "Team name" },
    { key: "teamId", label: "Team ID" },
    { key: "username", label: "Username / year" },
    {
      key: "award",
      label: kind === "pass" ? "Pass label" : "Award title",
    },
    {
      key: "footer",
      label:
        kind === "pass"
          ? "Pass ID / Design proof"
          : "Certificate ID / Design proof",
    },
    ...customFields.map((cf) => ({
      key: cf.id,
      label:
        cf.mode === "static"
          ? `Static: ${(cf.text || "").slice(0, 26)}`
          : `Dynamic: ${ALL_DYNAMIC_ITEMS.find((x) => x.source === cf.source)?.label || cf.source}`,
    })),
  ];
  const dirty =
    JSON.stringify(draft) !== JSON.stringify(data[kind]) || !!image || reset;
  const select = (k: DesignKind) => {
    if (dirty && !confirm("Discard unsaved template edits?")) return;
    setKind(k);
    setDraft(data[k]);
    setImage("");
    setReset(false);
    setLayer("footer");
    setAdding(false);
    setErr("");
    setNote("");
  };
  const defaultLogoBox = () =>
    draft.logo || {
      x: kind === "pass" ? 820 : 100,
      y: kind === "pass" ? 54 : 530,
      size: kind === "pass" ? 136 : 148,
      visible: kind === "certificate",
    };
  const customSelected = customFields.find((c) => c.id === layer) || null;
  const getTextField = (l: SelectableLayer): Field | null => {
    if (l === "qr" || l === "logo") return null;
    if (l === "footer") return draft.footer;
    if ((BUILTIN_KEYS as string[]).includes(l)) return draft.fields[l as LayerKey];
    return customFields.find((c) => c.id === l) || null;
  };
  const updateTextField = (
    l: SelectableLayer,
    patch: Partial<Field> & Partial<CustomField>,
  ) => {
    setNote("");
    if (l === "footer") {
      setDraft({ ...draft, footer: { ...draft.footer, ...patch } });
    } else if ((BUILTIN_KEYS as string[]).includes(l)) {
      const k = l as LayerKey;
      setDraft({
        ...draft,
        fields: { ...draft.fields, [k]: { ...draft.fields[k], ...patch } },
      });
    } else {
      setDraft({
        ...draft,
        customFields: customFields.map((c) =>
          c.id === l ? { ...c, ...patch } : c,
        ),
      });
    }
  };
  const f = getTextField(layer);
  const logoBox = defaultLogoBox();
  const numeric = (k: "x" | "y" | "size" | "width", label: string) => (
    <label>
      {label}
      <input
        type="number"
        min={
          k === "size"
            ? layer === "qr"
              ? 120
              : layer === "logo"
                ? 40
                : 8
            : k === "width"
              ? 40
              : 0
        }
        max={
          k === "x" || k === "width"
            ? draft.width
            : k === "y"
              ? draft.height
              : layer === "qr" || layer === "logo"
                ? Math.min(draft.width, draft.height)
                : 220
        }
        step={1}
        value={
          layer === "qr"
            ? draft.qr[k as "x" | "y" | "size"]
            : layer === "logo"
              ? logoBox[k as "x" | "y" | "size"]
              : f![k]
        }
        onChange={(e) => {
          const raw = Number(e.target.value);
          if (!Number.isFinite(raw)) return;
          const value = Math.round(raw);
          if (layer === "qr") {
            setDraft({ ...draft, qr: { ...draft.qr, [k]: value } });
            setNote("");
          } else if (layer === "logo") {
            setDraft({ ...draft, logo: { ...logoBox, [k]: value } });
            setNote("");
          } else {
            updateTextField(layer, { [k]: value });
          }
        }}
      />
    </label>
  );
  const boxForLayer = (l: SelectableLayer) => {
    if (l === "qr") {
      return {
        x: draft.qr.x,
        y: draft.qr.y,
        w: draft.qr.size,
        h: draft.qr.size,
        visible: draft.qr.visible !== false,
      };
    }
    if (l === "logo") {
      return {
        x: logoBox.x,
        y: logoBox.y,
        w: logoBox.size,
        h: logoBox.size,
        visible: logoBox.visible === true,
      };
    }
    const fld = getTextField(l);
    if (!fld) return { x: 0, y: 0, w: 0, h: 0, visible: false };
    return {
      x: fld.x,
      y: fld.y,
      w: fld.width,
      h: Math.max(20, Math.round(fld.size * 1.15)),
      visible: fld.visible !== false,
    };
  };
  const onBoxPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    l: SelectableLayer,
  ) => {
    e.stopPropagation();
    setLayer(l);
    const b = boxForLayer(l);
    dragRef.current = {
      layer: l,
      startX: e.clientX,
      startY: e.clientY,
      origX: b.x,
      origY: b.y,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onBoxPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const el = stageRef.current;
    if (!drag || !el) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dx = Math.round(((e.clientX - drag.startX) / rect.width) * draft.width);
    const dy = Math.round(((e.clientY - drag.startY) / rect.height) * draft.height);
    if (drag.layer === "qr") {
      const nx = Math.max(0, Math.min(draft.width - draft.qr.size, drag.origX + dx));
      const ny = Math.max(0, Math.min(draft.height - draft.qr.size, drag.origY + dy));
      setDraft({ ...draft, qr: { ...draft.qr, x: nx, y: ny } });
    } else if (drag.layer === "logo") {
      const nx = Math.max(0, Math.min(draft.width - logoBox.size, drag.origX + dx));
      const ny = Math.max(0, Math.min(draft.height - logoBox.size, drag.origY + dy));
      setDraft({ ...draft, logo: { ...logoBox, x: nx, y: ny } });
    } else {
      const fld = getTextField(drag.layer);
      if (!fld) return;
      const nx = Math.max(0, Math.min(draft.width - 40, drag.origX + dx));
      const ny = Math.max(0, Math.min(draft.height - fld.size, drag.origY + dy));
      updateTextField(drag.layer, { x: nx, y: ny });
    }
  };
  const onBoxPointerUp = () => {
    dragRef.current = null;
  };
  const samplePassId = `${draft.serialPrefix || "PASS-"}DESIGN01`;
  const proofFoot =
    kind === "pass"
      ? `${samplePassId}   //   DESIGN PROOF`
      : "DESIGN PROOF   //   SAMPLE DATA";
  const sampleDates = {
    issued: new Date().toISOString(),
  };
  const addCustomField = () => {
    if (customFields.length >= 12) {
      setErr("Add up to 12 custom fields.");
      return;
    }
    if (newMode === "static" && !newText.trim()) {
      setErr("Enter custom text for the static field.");
      return;
    }
    setErr("");
    const id = "cf_" + Math.random().toString(36).slice(2, 10);
    const defaultSize = kind === "pass" ? 18 : 24;
    const defaultW = kind === "pass" ? 420 : 680;
    const item: CustomField = {
      id,
      mode: newMode,
      ...(newMode === "static"
        ? { text: newText.trim().slice(0, 120) }
        : {
            source: newSource,
            ...(newPrefix.trim() ? { prefix: newPrefix.slice(0, 60) } : {}),
          }),
      x: Math.round(draft.width * 0.06),
      y: Math.min(
        draft.height - defaultSize - 10,
        Math.round(draft.height * 0.12) + customFields.length * (defaultSize + 10),
      ),
      size: defaultSize,
      width: Math.min(draft.width - 40, defaultW),
      font: "Plex",
      color: kind === "pass" ? "#d8cdc5" : "#23372b",
      align: "left",
      visible: true,
    };
    setDraft({ ...draft, customFields: [...customFields, item] });
    setLayer(id);
    setAdding(false);
    setNewText("");
    setNewPrefix("");
    setNote("Custom field inserted. Drag it on the preview or adjust coordinates.");
  };
  return (
    <div className="admin-tool">
      <div className="admin-section-top">
        <div>
          <div className="eyebrow">LATVERIAN PRINT WORKS</div>
          <h3>Credential studio</h3>
          <p>
            Configure the elements rendered on each pass or certificate, or
            insert extra static or dynamic Team/Participant/Event fields.
          </p>
        </div>
        <Palette size={24} />
      </div>
      <div className="admin-subtabs">
        <button
          className={kind === "pass" ? "selected" : ""}
          onClick={() => select("pass")}
        >
          <Ticket size={13} /> Event pass
        </button>
        <button
          className={kind === "certificate" ? "selected" : ""}
          onClick={() => select("certificate")}
        >
          <FileBadge size={13} /> Certificate
        </button>
      </div>
      <div className="studio-layout">
        <div className="studio-stage">
          {kind === "certificate" && !draft.custom && (
            <div className="studio-chip-row" style={{ marginBottom: 10 }}>
              {[
                { id: "participation", label: "Participation badge" },
                { id: "first_place", label: "1st Place badge" },
                { id: "second_place", label: "2nd Place badge" },
                { id: "third_place", label: "3rd Place badge" },
              ].map((b) => (
                <button
                  key={b.id}
                  type="button"
                  className={`chip-btn ${certBadge === b.id ? "selected" : ""}`}
                  onClick={() =>
                    setCertBadge(
                      b.id as
                        | "participation"
                        | "first_place"
                        | "second_place"
                        | "third_place",
                    )
                  }
                >
                  {b.label}
                </button>
              ))}
            </div>
          )}
          <div className="studio-meta">
            <span>
              {kind === "pass"
                ? `PROOF / ID FORMAT: ${samplePassId}`
                : "PROOF / NOT VALID FOR ENTRY"}
            </span>
            <span>
              {draft.paper.label} · {draft.paper.widthMm} ×{" "}
              {draft.paper.heightMm} MM
            </span>
          </div>
          <div className="studio-canvas-wrap" ref={stageRef}>
            <Artwork
              layout={
                kind === "certificate" && !draft.custom
                  ? {
                      ...draft,
                      background:
                        certBadge === "first_place"
                          ? "/art/certificate-1st.jpg?print=4"
                          : certBadge === "second_place"
                            ? "/art/certificate-2nd.jpg?print=4"
                            : certBadge === "third_place"
                              ? "/art/certificate-3rd.jpg?print=4"
                              : draft.background,
                    }
                  : draft
              }
              person={data.sample}
              title={
                kind === "pass"
                  ? draft.awardTitle || "PARTICIPANT CLEARANCE"
                  : draft.awardTitle || "Certificate of participation"
              }
              token="AARAMBH DESIGN PROOF — NOT A VALID CREDENTIAL"
              foot={proofFoot}
              dates={sampleDates}
              event={data.event}
              previewLogoPlaceholder
            />
            {guides &&
              elements.map(({ key, label }) => {
                const b = boxForLayer(key);
                if (!b.visible) return null;
                const active = layer === key;
                return (
                  <div
                    key={key}
                    role="button"
                    tabIndex={0}
                    title={`${label} (${b.x}, ${b.y}) — drag to move`}
                    className={`studio-guide-box ${active ? "active" : ""}`}
                    style={{
                      left: `${(b.x / draft.width) * 100}%`,
                      top: `${(b.y / draft.height) * 100}%`,
                      width: `${(b.w / draft.width) * 100}%`,
                      height: `${(b.h / draft.height) * 100}%`,
                    }}
                    onPointerDown={(e) => onBoxPointerDown(e, key)}
                    onPointerMove={onBoxPointerMove}
                    onPointerUp={onBoxPointerUp}
                    onClick={(e) => {
                      e.stopPropagation();
                      setLayer(key);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setLayer(key);
                      }
                    }}
                  >
                    {active && <span>{label}</span>}
                  </div>
                );
              })}
          </div>
          <div className="studio-stage-foot">
            <p className="small">
              {draft.width} × {draft.height} px · Origin: top left. Background
              adapts uncropped.
            </p>
            <label className="checkbox studio-guide-toggle">
              <input
                type="checkbox"
                checked={guides}
                onChange={(e) => setGuides(e.target.checked)}
              />
              Show layer guides
            </label>
          </div>
        </div>
        <div className="form-panel studio-controls">
          {kind === "pass" ? (
            <label className="release-control">
              <input
                type="checkbox"
                role="switch"
                aria-label="Enable participant passes"
                checked={!!draft.enabled}
                onChange={(e) =>
                  setDraft({ ...draft, enabled: e.target.checked })
                }
              />
              <span>
                Enable participant passes
                <small>
                  Release to every participant profile. No team selection
                  required.
                </small>
              </span>
            </label>
          ) : (
            <label>
              Default award title
              <input
                maxLength={150}
                required
                value={draft.awardTitle || ""}
                onChange={(e) =>
                  setDraft({ ...draft, awardTitle: e.target.value })
                }
              />
              <small>
                This is the preview default. Choose each group&apos;s actual
                award in Certificates.
              </small>
            </label>
          )}

          <div className="studio-inspector-head">
            <div className="eyebrow">
              <SlidersHorizontal size={13} /> LAYER INSPECTOR
            </div>
            <button
              type="button"
              className="chip-btn"
              onClick={() => setAdding((v) => !v)}
            >
              <Plus size={12} /> Insert field
            </button>
          </div>

          {adding && (
            <div className="studio-subgroup">
              <div className="studio-chip-row">
                <button
                  type="button"
                  className={`chip-btn ${newMode === "dynamic" ? "selected" : ""}`}
                  onClick={() => setNewMode("dynamic")}
                >
                  Dynamic attribute
                </button>
                <button
                  type="button"
                  className={`chip-btn ${newMode === "static" ? "selected" : ""}`}
                  onClick={() => setNewMode("static")}
                >
                  Static text
                </button>
              </div>
              {newMode === "static" ? (
                <label>
                  Custom text
                  <input
                    maxLength={120}
                    value={newText}
                    onChange={(e) => setNewText(e.target.value)}
                    placeholder="e.g. ALL ACCESS / IET DDUGU"
                  />
                </label>
              ) : (
                <>
                  <label>
                    Team, Participant, or Event attribute
                    <select
                      value={newSource}
                      onChange={(e) =>
                        setNewSource(e.target.value as DynamicSource)
                      }
                    >
                      {DYNAMIC_GROUPS.map((g) => (
                        <optgroup key={g.group} label={g.group}>
                          {g.items.map((item) => (
                            <option key={item.source} value={item.source}>
                              {item.label}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </label>
                  <label>
                    Label prefix <small>OPTIONAL</small>
                    <input
                      maxLength={60}
                      value={newPrefix}
                      onChange={(e) => setNewPrefix(e.target.value)}
                      placeholder="e.g. TRACK: "
                    />
                  </label>
                </>
              )}
              <div className="studio-chip-row">
                <button
                  type="button"
                  className="btn primary"
                  onClick={addCustomField}
                >
                  Add to {kind}
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setAdding(false)}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          <label>
            Selected element
            <select
              aria-label="Selected element"
              value={layer}
              onChange={(e) => setLayer(e.target.value as SelectableLayer)}
            >
              {elements.map((item) => (
                <option key={item.key} value={item.key}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>

          <label className="checkbox">
            <input
              type="checkbox"
              checked={
                layer === "qr"
                  ? draft.qr.visible !== false
                  : layer === "logo"
                    ? logoBox.visible === true
                    : f?.visible !== false
              }
              onChange={(e) => {
                if (layer === "qr") {
                  setDraft({
                    ...draft,
                    qr: { ...draft.qr, visible: e.target.checked },
                  });
                } else if (layer === "logo") {
                  setDraft({
                    ...draft,
                    logo: { ...logoBox, visible: e.target.checked },
                  });
                } else {
                  updateTextField(layer, { visible: e.target.checked });
                }
              }}
            />
            Show on {kind === "pass" ? "pass" : "certificate"}
          </label>
          {layer === "logo" && (
            <p className="small">
              Optional: renders each team&apos;s uploaded logo (skipped quietly when a team has no logo).
            </p>
          )}

          {kind === "pass" && layer === "award" && (
            <label>
              Pass label text
              <input
                maxLength={150}
                value={draft.awardTitle || ""}
                onChange={(e) =>
                  setDraft({ ...draft, awardTitle: e.target.value })
                }
                placeholder="PARTICIPANT CLEARANCE"
              />
            </label>
          )}

          {layer === "footer" && kind === "pass" && (
            <label>
              Pass ID prefix
              <input
                maxLength={20}
                value={draft.serialPrefix ?? "PASS-"}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    serialPrefix: e.target.value
                      .toUpperCase()
                      .replace(/[^A-Z0-9_-]/g, ""),
                  })
                }
                placeholder="PASS-"
              />
              <small>Generated passes start with {draft.serialPrefix || "PASS-"}</small>
            </label>
          )}

          {(layer === "teamId" || layer === "footer") && (
            <label>
              Label prefix <small>OPTIONAL</small>
              <input
                maxLength={60}
                value={
                  f?.prefix !== undefined
                    ? f.prefix
                    : layer === "teamId"
                      ? "TEAM ID  /  "
                      : ""
                }
                onChange={(e) =>
                  updateTextField(layer, { prefix: e.target.value })
                }
                placeholder={layer === "teamId" ? "TEAM ID  /  " : "e.g. ID · "}
              />
            </label>
          )}

          {customSelected && (
            <div className="studio-subgroup">
              {customSelected.mode === "static" ? (
                <label>
                  Custom text
                  <input
                    maxLength={120}
                    value={customSelected.text || ""}
                    onChange={(e) =>
                      updateTextField(customSelected.id, {
                        text: e.target.value,
                      })
                    }
                  />
                </label>
              ) : (
                <>
                  <label>
                    Dynamic attribute
                    <select
                      value={customSelected.source}
                      onChange={(e) =>
                        updateTextField(customSelected.id, {
                          source: e.target.value as DynamicSource,
                        })
                      }
                    >
                      {DYNAMIC_GROUPS.map((g) => (
                        <optgroup key={g.group} label={g.group}>
                          {g.items.map((item) => (
                            <option key={item.source} value={item.source}>
                              {item.label}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </label>
                  <label>
                    Label prefix <small>OPTIONAL</small>
                    <input
                      maxLength={60}
                      value={customSelected.prefix || ""}
                      onChange={(e) =>
                        updateTextField(customSelected.id, {
                          prefix: e.target.value,
                        })
                      }
                      placeholder="e.g. TRACK: "
                    />
                  </label>
                </>
              )}
              <button
                type="button"
                className="text-link danger-link"
                onClick={() => {
                  setDraft({
                    ...draft,
                    customFields: customFields.filter(
                      (c) => c.id !== customSelected.id,
                    ),
                  });
                  setLayer("footer");
                }}
              >
                <Trash2 size={13} /> Remove custom field
              </button>
            </div>
          )}

          <div className="pixel-inputs">
            {numeric("x", "X (px)")}
            {numeric("y", "Y (px)")}
            {numeric(
              "size",
              layer === "qr"
                ? "QR size (px)"
                : layer === "logo"
                  ? "Logo size (px)"
                  : "Font size (px)",
            )}
          </div>
          {f && (
            <>
              <div className="pixel-inputs">
                {numeric("width", "Text width (px)")}
                <label>
                  Text colour
                  <input
                    type="color"
                    value={f.color}
                    onChange={(e) =>
                      updateTextField(layer, { color: e.target.value })
                    }
                  />
                </label>
              </div>
              <div className="pixel-inputs">
                <label>
                  Font
                  <select
                    aria-label="Font"
                    value={f.font}
                    onChange={(e) =>
                      updateTextField(layer, {
                        font: e.target.value as Field["font"],
                      })
                    }
                  >
                    <option value="Space">Space Grotesk</option>
                    <option value="Plex">IBM Plex Mono</option>
                    <option value="Jersey">Jersey display</option>
                    <option value="Serif">Editorial serif</option>
                  </select>
                </label>
                <label>
                  Text alignment
                  <select
                    aria-label="Text alignment"
                    value={f.align || "left"}
                    onChange={(e) =>
                      updateTextField(layer, {
                        align: e.target.value as Field["align"],
                      })
                    }
                  >
                    <option value="left">Left</option>
                    <option value="center">Center</option>
                    <option value="right">Right</option>
                  </select>
                </label>
              </div>
            </>
          )}

          <label>
            Background image{" "}
            <small>PNG / JPEG / WebP · adapts canvas to image ratio</small>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                setErr("");
                setNote("");
                try {
                  const nextLayout = await adaptiveBackground(file, kind, draft);
                  setImage(nextLayout.background.split(",")[1]);
                  setReset(false);
                  setDraft(nextLayout);
                  setNote(
                    `Canvas adapted to ${nextLayout.width} × ${nextLayout.height} px (uncropped).`,
                  );
                } catch (x) {
                  setErr(msg(x));
                }
              }}
            />
          </label>
          <button
            type="button"
            className="text-link"
            onClick={() => {
              const defW = kind === "pass" ? 1011 : 1782;
              const defH = kind === "pass" ? 638 : 1260;
              const restored = scaleLayoutToSize(draft, defW, defH, kind);
              restored.paper =
                kind === "pass"
                  ? { label: "CR80 / PVC", widthMm: 85.6, heightMm: 53.98 }
                  : { label: "A4 landscape", widthMm: 297, heightMm: 210 };
              restored.custom = false;
              restored.background = "/art/" + kind + "-template.jpg?print=4";
              setImage("");
              setReset(true);
              setDraft(restored);
              setNote("Default background and aspect ratio restored.");
            }}
          >
            <RotateCcw size={13} />
            Restore original background
          </button>
          <div className="actions">
            <button
              className="btn primary"
              disabled={busy || !dirty}
              onClick={async () => {
                setBusy(true);
                setErr("");
                try {
                  const saved = await api("designs", "PUT", {
                    kind,
                    layout: draft,
                    revision: data[kind].revision,
                    image,
                    resetBackground: reset,
                  });
                  setData({ ...data, [kind]: saved });
                  setDraft(saved);
                  setImage("");
                  setReset(false);
                  setNote("Template saved.");
                } catch (e) {
                  setErr(msg(e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              <Save size={14} />
              {busy ? "Saving…" : "Save template"}
            </button>
          </div>
        </div>
      </div>
      <ErrorLine error={err} />
      {note && (
        <div className="success" role="status">
          {note}
        </div>
      )}
      {kind === "certificate" && (
        <div className="form-panel">
          <div className="panel-title">
            <FileBadge size={18} />
            <h3>Assign this certificate</h3>
          </div>
          <p>
            Save the design, then select or import recipients in the
            Certificates table. Their individual documents are prepared in
            parallel on profile access.
          </p>
          <button
            className="btn primary"
            disabled={dirty || busy}
            onClick={onAssign}
          >
            Open recipient table
          </button>
        </div>
      )}
    </div>
  );
}
