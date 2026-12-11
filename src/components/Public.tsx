import { useState, useEffect } from "react";
import { motion, MotionConfig } from "framer-motion";
import {
  ArrowUpRight,
  ArrowRight,
  CalendarBlank as CalendarDays,
  UsersThree as UsersRound,
  MapPin,
  Ticket,
  BookOpen,
  Flag,
  ArrowSquareOut as ExternalLink,
  ShieldCheck,
  CheckCircle as CheckCircle2,
  Trophy,
  FileText,
  Copy,
  Check,
  Broadcast as Radio,
  Hexagon,
  Stack as Layers3,
} from "@phosphor-icons/react";
import { api, go, msg } from "../lib/client";
import type { Hub, Track, Post } from "../lib/client";
import { Modal, SectionHead, External, Empty, ErrorLine } from "./UI";
import { SlingPortal, KineticWords } from "./UniverseMotion";
import { captureZoomOrigin } from "../lib/motionUtils";
import { LiveLeaderboard } from "./LiveLeaderboard";

/** Postel's Law: liberally normalize pasted certificate IDs, URLs, or bare 20-char hex tokens. */
function normalizeCertCode(raw: string): string {
  let v = raw.trim();
  if (!v) return "";
  try {
    if (v.includes("code=")) {
      const idx = v.indexOf("?");
      const qs = idx >= 0 ? v.slice(idx + 1) : v;
      const extracted = new URLSearchParams(qs).get("code");
      if (extracted) v = extracted.trim();
    }
  } catch {
    // Fallback to raw trimmed value
  }
  v = v.toUpperCase().replace(/\s+/g, "");
  if (/^AR2[_:\s]/.test(v)) v = "AR2-" + v.slice(4);
  if (/^[A-F0-9]{20}$/.test(v)) v = "AR2-" + v;
  return v.slice(0, 80);
}
export function TrackCards({
  data,
  open,
}: {
  data: Track[];
  open: (t: Track) => void;
}) {
  return (
    <div className="track-grid">
      {data.map((t) => (
        <button
          className={"track-card tone-" + t.color}
          key={t.id}
          onClick={(e) => {
            captureZoomOrigin(e.currentTarget);
            open(t);
          }}
        >
          <div className="card-art">
            <img src={t.image} alt={t.title + " — Avengers: Doomsday film still, © Marvel Studios"} />
            <span className="track-tag">TRACK_0{t.id}</span>
            <span className="corner-cross">+</span>
          </div>
          <div className="card-copy">
            <span className="card-kicker">{t.tag}</span>
            <div className="card-title">
              <h3>{t.title}</h3>
              <ArrowUpRight size={21} />
            </div>
            <p>{t.subtitle}</p>
          </div>
        </button>
      ))}
    </div>
  );
}
export function TrackDetail({
  t,
  close,
}: {
  t: Track;
  close: () => void;
}) {
  return (
    <Modal
      title={t.title}
      label={"MISSION FILE // TRACK_0" + t.id}
      close={close}
    >
      <img className="detail-art" src={t.image} alt={t.title} />
      <div className="eyebrow">{t.tag}</div>
      <h3>{t.subtitle}</h3>
      <p>{t.body}</p>
      <div className="divider" />
      <div className="mini">DELIVERABLE</div>
      <p>
        A working software prototype and a presentation of no more than five
        slides. Show your problem understanding, features, technology,
        feasibility, and impact.
      </p>
      <button
        className="btn primary"
        onClick={() => {
          close();
          go('portal');
        }}
      >
        Open participant portal <ArrowRight size={16} />
      </button>
    </Modal>
  );
}
export function MissionBrief({
  data,
  close,
}: {
  data: Hub;
  close: () => void;
}) {
  const e = data.event.info;
  return (
    <Modal
      title="Mission briefing"
      label="CLASSIFIED FILE // AR–02"
      close={close}
    >
      <p className="lead">{e.tagline}</p>
      <p>{e.brief}</p>
      {[
        ["Eligibility & teams", e.eligibility],
        ["Submission protocol", e.shortlisting],
        ["Fees & recognition", e.rewards],
      ].map(([t, b]) => (
        <section className="brief-section" key={t}>
          <h3>{t}</h3>
          <p>{b}</p>
        </section>
      ))}
      <div className="info-box">
        <MapPin size={18} />
        <span>
          {e.venue} · {e.organizer}
        </span>
      </div>
      <p className="small">
        Event contact: {e.contact} · <a href={"mailto:" + e.email}>{e.email}</a>{" "}
        · <a href={"tel:" + e.phone}>{e.phone}</a>
      </p>
      <div className="actions">
        <External href={e.unstop}>Official event listing</External>
        <External href="/documents/aarambh-problem-statements.pdf">
          Problem statement pack
        </External>
      </div>
    </Modal>
  );
}
export function Timeline({ data }: { data: Hub }) {
  return (
    <div className="timeline-list">
      {data.event.info.timeline.map((p, i) => (
        <div className="timeline-row" key={p.title}>
          <div className="phase">0{i + 1}</div>
          <div className="time-date">
            <strong>{p.date}</strong>
            <small>{p.time}</small>
          </div>
          <div>
            <h3>{p.title}</h3>
            <p>{p.body}</p>
          </div>
          <Flag size={18} />
        </div>
      ))}
    </div>
  );
}
export function Home({
  data,
  brief,
  track,
}: {
  data: Hub;
  brief: () => void;
  track: (t: Track) => void;
}) {
  const [leaderboardLocked, setLeaderboardLocked] = useState(
    data.leaderboard?.locked === true,
  );
  const e = data.event.info;
  const title=e.title.match(/^(.*?)\s+(\d+(?:\.\d+)+)$/);
  return (
    <>
      <section className="hero-frame">
        <div className="hero">
          <img
            className="hero-art"
            src="/art/hero.webp"
            alt="Doctor Doom in his green cloak and armor, from Marvel Studios’ official Avengers: Doomsday poster"
          />
          <SlingPortal />
          <div className="hero-fade" />
          <div className="hero-text">
            <div className="hero-label">
              <span className="label-stroke" /> {e.organizer.split('·')[0].trim().toUpperCase()} PRESENTS
            </div>
            <h1>
              {title?<>{title[1].toUpperCase()} <em>{title[2]}</em></>:e.title.toUpperCase()}
            </h1>
            <div className="edition">
              <span /> THE DOOMSDAY PROTOCOL
            </div>
            <h2>
              <KineticWords text={e.tagline} staggerMs={30} />
            </h2>
            <p>{e.description}</p>
            <div className="hero-actions">
              <button className="btn primary" onClick={()=>go('portal')}>
                Participant login <ArrowUpRight size={17} />
              </button>
              <button className="btn ghost" onClick={brief}>
                <BookOpen size={15} /> Mission brief
              </button>
            </div>
          </div>
          <a className="art-label" href="https://www.marvel.com/movies/avengers-doomsday" target="_blank" rel="noreferrer" aria-label="Artwork source: Marvel Studios’ official Avengers: Doomsday gallery">
            <i /> FILM ART // © MARVEL STUDIOS
          </a>
          <span className="frame-corner tl" />
          <span className="frame-corner tr" />
          <span className="frame-corner bl" />
          <span className="frame-corner br" />
        </div>
        <div className="facts">
          {[
            [CalendarDays, "HACKATHON DAY", e.day],
            [MapPin, "LOCATION", e.venue],
            [UsersRound, "SQUAD SIZE", e.team_size],
            [Ticket, "ENTRY FEE", e.fee],
          ].map(([Icon, label, value]) => {
            const I = Icon as typeof CalendarDays;
            return (
              <div className="fact" key={String(label)}>
                <I size={21} />
                <div>
                  <span>{String(label)}</span>
                  <strong>{String(value)}</strong>
                </div>
              </div>
            );
          })}
        </div>
      </section>
      <div className="transmission">
        <div className="feed-label">
          <Radio size={14} /> LIVE FEED
        </div>
        <span className="feed-separator" />
        <div className="feed-text">
          Participant workspaces are online. <i>//</i> <span>Sign in with your assigned credentials.</span>
        </div>
        <span className="feed-bars">▂▃▅▇▅▃</span>
      </div>
      <section
        className="section"
        id="live-leaderboard"
        hidden={leaderboardLocked}
      >
        <SectionHead
          n="LIVE"
          kicker="REAL-TIME STANDINGS"
          title="Live leaderboard"
          right={
            <button className="text-link" onClick={() => go("leaderboard")}>
              Full leaderboard <ArrowUpRight size={14} />
            </button>
          }
        />
        <LiveLeaderboard
          initial={data.leaderboard}
          tracks={data.tracks}
          compact
          onLockChange={setLeaderboardLocked}
        />
      </section>
      <section className="section" id="tracks-section">
        <SectionHead
          n="01"
          kicker="MISSION SELECT"
          title="Doomsday tracks"
          right={
            <button className="text-link" onClick={() => go("tracks")}>
              Explore tracks <ArrowUpRight size={14} />
            </button>
          }
        />
        <TrackCards data={data.tracks} open={track} />
      </section>
      <section className="section" id="timeline-section">
        <SectionHead
          n="02"
          kicker="OPERATION SEQUENCE"
          title="Mission timeline"
          right={<span className="mini">ALL TIMES IN IST</span>}
        />
        <Timeline data={data} />
      </section>
      <section className="section">
        <SectionHead
          n="03"
          kicker="COMMUNICATIONS"
          title="From the event desk"
          right={
            <button className="text-link" onClick={() => go("community")}>
              All transmissions <ArrowRight size={14} />
            </button>
          }
        />
        <Community data={data} compact />
      </section>
    </>
  );
}
export function Community({
  data,
  compact = false,
}: {
  data: Hub;
  compact?: boolean;
}) {
  const [tab, setTab] = useState("All");
  const [view, setView] = useState<Post | null>(null);
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState("");
  const posts = compact
    ? data.posts.filter((p) => p.kind !== "Media").slice(0, 3)
    : data.posts.filter((p) => tab === "All" || p.kind === tab);
  async function share() {
    try {
      await navigator.clipboard.writeText(
        view!.title + "\n\n" + view!.body + "\n" + data.event.info.unstop,
      );
      setCopied(true);
    } catch {
      setErr("Clipboard unavailable. Select and copy the text above.");
    }
  }
  return (
    <MotionConfig reducedMotion="user">
      {!compact && (
        <div className="tab-bar" role="tablist" aria-label="Filter transmissions">
          {["All", "Social", "Article", "Media"].map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              className={tab === t ? "selected" : ""}
              onClick={() => setTab(t)}
            >
              {tab === t && (
                <motion.span
                  layoutId="community-tab-pill"
                  className="tab-liquid-pill"
                  transition={{ type: "spring", stiffness: 420, damping: 32 }}
                  aria-hidden="true"
                />
              )}
              <span className="tab-label">
                {t === "All"
                  ? "All transmissions"
                  : t === "Social"
                    ? "Social posts"
                    : t === "Article"
                      ? "Articles"
                      : "Media gallery"}
              </span>
            </button>
          ))}
        </div>
      )}
      <div className="post-grid">
        {posts.map((p) => (
          <button
            className="post-card"
            key={p.id}
            onClick={(e) => {
              captureZoomOrigin(e.currentTarget);
              setView(p);
              setCopied(false);
              setErr("");
            }}
          >
            {p.image && (
              <img
                loading="lazy"
                className="post-thumb"
                src={p.image}
                alt={p.title}
              />
            )}
            <div className="post-copy">
              <span className="eyebrow">
                {p.kind === "Media" ? (
                  <Layers3 size={12} />
                ) : p.kind === "Social" ? (
                  <Radio size={12} />
                ) : (
                  <FileText size={12} />
                )}{" "}
                {p.kind.toUpperCase()} / EVENT DESK
              </span>
              <h3>{p.title}</h3>
              <p>{p.body.split("\n")[0]}</p>
              <span className="text-link">
                {p.kind === "Media" ? "View image" : "Read transmission"}{" "}
                <ArrowUpRight size={14} />
              </span>
            </div>
          </button>
        ))}
      </div>
      {!posts.length && (
        <Empty title="Channel standing by">
          New transmissions will appear here when published.
        </Empty>
      )}
      {view && (
        <Modal
          title={view.title}
          label={view.kind.toUpperCase() + " // EVENT DESK"}
          close={() => setView(null)}
        >
          {view.image && (
            <img className="post-full" src={view.image} alt={view.title} />
          )}
          <p className="preserve">{view.body}</p>
          <div className="actions">
            {view.link && <External href={view.link}>View source</External>}
            <button className="btn" onClick={share}>
              {copied ? <Check size={15} /> : <Copy size={15} />}{" "}
              {copied ? "Copied" : "Copy post"}
            </button>
          </div>
          <ErrorLine error={err} />
        </Modal>
      )}
    </MotionConfig>
  );
}
export function Results({ data }: { data: Hub }) {
  return (
    <>
      <div className="intro">
        <Trophy size={24} />
        <p>
          The official podium for Aarambh 2.0. Placements appear only after an
          organizer publishes the judging decision.
        </p>
      </div>
      <div className="prize-grid">
        {data.event.info.awards.map((a, i) => {
          let r = data.results.find((x) => x.rank === i + 1);
          return (
            <div className="prize" key={a}>
              <span className="prize-number">0{i + 1}</span>
              <div className="mini">
                {i === 0
                  ? "WINNER"
                  : i === 1
                    ? "FIRST RUNNER-UP"
                    : "SECOND RUNNER-UP"}
              </div>
              <h3>{a}</h3>
              <p>{r ? r.team : "Awaiting declaration"}</p>
              {r && <strong>{r.project}</strong>}
              <div className="prize-foot">
                <Trophy size={13} /> Trophy · Goodies · Certificate
              </div>
            </div>
          );
        })}
      </div>
      <div className="info-box">
        <ShieldCheck size={17} />
        {data.event.info.rewards}
      </div>
    </>
  );
}
export function Verify() {
  const [code, setCode] = useState("");
  const [holderName,setHolderName]=useState('');
  const [file, setFile] = useState<File | null>(null);
  const [res, setRes] = useState<{
    id: string;
    valid: boolean;
    revoked: boolean;
    digest: string;
    match: boolean | null;
    usernameBound?:boolean;
    awardTitle?:string;certificateType?:string;superseded?:boolean;holderMatched?:boolean;pending?:boolean;
  } | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(()=>{let version=0;const follow=async()=>{const request=++version;const q=new URLSearchParams(location.hash.split('?')[1]||'');const id=q.get('code');if(!id||!location.hash.startsWith('#verify'))return;setCode(id.slice(0,80));setRes(null);setErr('');setBusy(true);try{if(!/^AR2-[A-F0-9]{20}$/i.test(id))throw Error('Invalid verification ID.');const r=await api('certificates?code='+encodeURIComponent(id)+(q.has('username')?'&username='+encodeURIComponent(q.get('username')||'invalid'):''));if(request===version)setRes({...r,match:null})}catch(e){if(request===version)setErr(msg(e))}finally{if(request===version)setBusy(false)}};void follow();window.addEventListener('hashchange',follow);return()=>{version++;window.removeEventListener('hashchange',follow)}},[]);
  return (
    <div className="verify-grid">
      <div className="form-panel">
        <div className="panel-title">
          <motion.span
            key={busy ? "busy" : res ? (res.valid && !res.revoked && res.match !== false ? "ok" : "bad") : "idle"}
            initial={{ scale: 0.72, rotate: -18, opacity: 0 }}
            animate={{ scale: 1, rotate: 0, opacity: 1 }}
            transition={{ type: "spring", stiffness: 460, damping: 22 }}
            style={{ display: "inline-flex" }}
          >
            {res && res.valid && !res.revoked && res.match !== false ? (
              <CheckCircle2 size={21} />
            ) : (
              <ShieldCheck size={21} />
            )}
          </motion.span>
          <h3>Certificate lookup</h3>
        </div>
        <p>Enter the verification ID supplied with your event certificate.</p>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setErr("");
            setRes(null);
            try {
              const normalizedCode = normalizeCertCode(code);
              if (normalizedCode !== code) setCode(normalizedCode);
              const q=new URLSearchParams(location.hash.split('?')[1]||'');
              const r=await api('certificates?code='+encodeURIComponent(normalizedCode)+(q.get('code')===normalizedCode&&q.has('username')?'&username='+encodeURIComponent(q.get('username')||'invalid'):'')+(holderName.trim()?'&holder='+encodeURIComponent(holderName.trim()):''));
              let match = null;
              if (file && !r.pending) {
                const bytes = await crypto.subtle.digest(
                  "SHA-256",
                  await file.arrayBuffer(),
                );
                match =
                  Array.from(new Uint8Array(bytes))
                    .map((x) => x.toString(16).padStart(2, "0"))
                    .join("") === r.digest;
              }
              setRes({ ...r, match });
            } catch (x) {
              setErr(msg(x));
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            Certificate ID
            <input
              required
              value={code}
              maxLength={200}
              placeholder="AR2-… (or paste full verify link)"
              onBlur={() => {
                const n = normalizeCertCode(code);
                if (n && n !== code) setCode(n);
              }}
              onChange={(e) => {
                setCode(e.target.value);
                setRes(null);
              }}
            />
          </label>
          <label>Match participant username <small>OPTIONAL</small><input value={holderName} maxLength={32} onChange={e=>{setHolderName(e.target.value);setRes(null)}} placeholder="Known participant username"/></label>
          <label>
            Compare original PDF <small>OPTIONAL</small>
            <input
              type="file"
              accept="application/pdf"
              onChange={(e) => {
                setFile(e.target.files?.[0] || null);
                setRes(null);
              }}
            />
          </label>
          <button className="btn primary" disabled={busy}>
            {busy ? "Verifying…" : "Verify certificate"}{" "}
            <ArrowRight size={16} />
          </button>
        </form>
        <ErrorLine error={err} />
        {res && (
          <div
            className={
              res.valid && !res.revoked && res.match !== false
                ? "success"
                : "error-block"
            }
            role="status"
          >
            <strong>
              {res.superseded?'Certificate superseded — no longer current':res.revoked
                ? "Certificate revoked"
                : !res.valid
                  ? "Invalid issuer signature"
                  : res.match === false
                    ? "File does not match"
                    : res.pending?'Signed award assignment verified':'Issuer signature verified'}
            </strong>
            {res.valid&&res.awardTitle&&<div className="verified-award"><span className="mini">{res.superseded?'PREVIOUS AWARD':res.revoked?'REVOKED AWARD':'SIGNED AWARD'} / {res.certificateType}</span><h3>{res.awardTitle}</h3><small>{res.id}</small></div>}
            <p>{res.holderMatched?'Participant username matched. ':res.usernameBound?'Encrypted username binding verified. ':''}Recipient details are private.</p>
            <div className="small">
              {res.pending?'The PDF and its fingerprint are prepared when the recipient opens their profile.':res.match === null
                ? "Record checked. No PDF was compared."
                : res.match
                  ? "The PDF matches the issued SHA-256 fingerprint."
                  : "The supplied PDF differs from the issued file."}
            </div>
          </div>
        )}
      </div>
      <div className="explain">
        <Hexagon size={32} />
        <div className="eyebrow">TRUST PROTOCOL</div>
        <h3>A record is not a signature.</h3>
        <p>
          The console validates an Ed25519 signature over the issued credential
          and its file fingerprint. Uploading the original PDF also checks its
          contents without sending the file to the server.
        </p>
        <p>
          This verifies this portal’s issuer record, not an embedded PDF
          signature, a government eSign, or the identity of an external signer.
        </p>
      </div>
    </div>
  );
}
export function SourceNote({ url }: { url: string }) {
  return (
    <a className="source" href={url} target="_blank" rel="noreferrer">
      <CheckCircle2 size={13} /> Event details sourced from Unstop{" "}
      <ExternalLink size={11} />
    </a>
  );
}
