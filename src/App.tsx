import { PasswordControl } from "./components/PasswordControl";
import { useCallback, useEffect, useState } from "react";
import { flushSync } from "react-dom";
import {
  ArrowUpRight,
  CaretRight,
  CaretDown,
  List as Menu,
  X,
  Terminal,
  LockKey as LockKeyhole,
  ShieldCheck,
  Trophy,
  Broadcast as Satellite,
  Command,
  ArrowRight,
  BookOpen,
  Monitor,
  Compass,
  IconContext,
} from "@phosphor-icons/react";
import { api, go, msg } from "./lib/client";
import type { Hub, Track, PortalUser } from "./lib/client";
import { Logo, Load, ErrorLine, SectionHead } from "./components/UI";
import {
  Home,
  Timeline,
  TrackCards,
  TrackDetail,
  Community,
  Results,
  Verify,
  MissionBrief,
  SourceNote,
} from "./components/Public";
import { Portal } from "./components/Account";
import { Organizer } from "./components/Organizer";
import { SmartScreen } from "./components/SmartScreen";
import { LiveLeaderboard } from "./components/LiveLeaderboard";
import {
  MotionControl,
  DotGridBackdrop,
  ConsoleWalkthrough,
} from "./components/UniverseMotion";
import { runRiftNavigation } from "./lib/motionUtils";
const names: Record<string, string> = {
  overview: "Overview",
  leaderboard: "Leaderboard",
  tracks: "Tracks",
  timeline: "Timeline",
  community: "Community",
  screen: "Live display",
  results: "Results",
  verify: "Verification",
  portal: "Participant portal",
  organizer: "Admin panel",
  scanner: "Pass scanner",
};
const route = () => {
  const h = location.hash.slice(1).split("?")[0];
  if (h === "admin") return "organizer";
  if (h === "live") return "screen";
  return h in names ? h : "overview";
};
export default function App() {
  const [page, setPage] = useState(route),
    [data, setData] = useState<Hub | null>(null),
    [err, setErr] = useState(""),
    [user, setUser] = useState<PortalUser | null>(null),
    [sessionReady, setSessionReady] = useState(false),
    [menu, setMenu] = useState(false),
    [more, setMore] = useState(false),
    [brief, setBrief] = useState(false),
    [tour, setTour] = useState(false),
    [track, setTrack] = useState<Track | null>(null);
  const refresh = useCallback(async () => {
    setErr("");
    try {
      setData(await api("event"));
    } catch (x) {
      setErr(msg(x));
    }
  }, []);
  useEffect(() => {
    void refresh();
    const handle = () => {
      runRiftNavigation(() => {
        flushSync(() => {
          setPage(route());
          setMenu(false);
          setMore(false);
          setBrief(false);
          setTour(false);
          setTrack(null);
        });
      });
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", handle);
    let revision=0, expiryTimer=0;
    const ended=()=>{revision++;clearTimeout(expiryTimer);setUser(null);setSessionReady(true)};
    const syncSession=async()=>{const version=++revision;
      try{const state=await api('session');if(version===revision){
        clearTimeout(expiryTimer);setUser(state.user);
        if(state.user)expiryTimer=window.setTimeout(ended,Math.max(0,state.expiresAt-Date.now()));
      }}
      catch{if(version===revision)setUser(null)}
      finally{if(version===revision)setSessionReady(true)}
    };
    const replaced=()=>{ended();setSessionReady(false);void syncSession()};
    const storage=(e:StorageEvent)=>{if(e.key==='aarambh-session-change')replaced()};
    const restore=(e:PageTransitionEvent)=>{if(e.persisted)replaced()};
    const visible=()=>{if(!document.hidden)void syncSession()};
    void syncSession();
    window.addEventListener('portal-session-changed',syncSession);
    window.addEventListener('portal-session-ended',ended);
    window.addEventListener('storage',storage);window.addEventListener('pageshow',restore);
    document.addEventListener('visibilitychange',visible);
    return () => {
      window.removeEventListener("hashchange", handle);
      revision++;clearTimeout(expiryTimer);
      window.removeEventListener('portal-session-changed',syncSession);
      window.removeEventListener('portal-session-ended',ended);
      window.removeEventListener('storage',storage);window.removeEventListener('pageshow',restore);
      document.removeEventListener('visibilitychange',visible);
    };
  }, [refresh]);
  useEffect(() => {
    if (page !== "results" && page !== "community") return;
    const sync = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    sync();
    const timer = window.setInterval(sync, 30000);
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [page, refresh]);
  useEffect(() => {
    document.title = names[page] + " — Aarambh 2.0";
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenu(false);
        setMore(false);
        setTour(false);
      } else if (
        (e.key === "/" || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k")) &&
        !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement)
      ) {
        const searchInput = document.querySelector<HTMLInputElement>('.search input, input[type="search"]');
        if (searchInput) {
          e.preventDefault();
          searchInput.focus();
          searchInput.select();
        }
      }
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [page]);
  const nav = (k: string) => (
    <a
      key={k}
      href={"#" + k}
      className={page === k ? "active" : ""}
      onClick={() => {
        setMenu(false);
        setMore(false);
      }}
    >
      {names[k]}
    </a>
  );
  return (
    <IconContext.Provider value={{ weight: "regular" }}>
      {data && !["portal", "organizer", "scanner", "verify"].includes(page) && <DotGridBackdrop />}
      <header className="topbar">
        <div className="nav-inner">
          <a className="brand-link" href="#overview" aria-label="Aarambh home">
            <Logo />
          </a>
          <nav className="desktop-nav" aria-label="Main navigation">
            {["overview", "tracks", "timeline", "community"].map(nav)}
            <div className="more-wrap">
              <button
                aria-expanded={more}
                className={["leaderboard", "results", "verify", "screen"].includes(page) ? "active" : ""}
                onClick={() => setMore(!more)}
              >
                More <CaretDown size={12} />
              </button>
              {more && (
                <>
                  <button
                    className="menu-scrim"
                    aria-label="Close more menu"
                    onClick={() => setMore(false)}
                  />
                  <div className="dropdown">
                    <div className="dropdown-group-label">LIVE EVENT</div>
                    <a href="#leaderboard"><Trophy size={15} /> Live leaderboard</a>
                    <a href="#screen"><Monitor size={15}/> Live display</a>
                    <a href="#results">
                      <Trophy size={15} /> Results
                    </a>
                    <div className="dropdown-divider" />
                    <div className="dropdown-group-label">TOOLS &amp; ACCESS</div>
                    <a href="#verify">
                      <ShieldCheck size={15} /> Verify certificate
                    </a>
                    <button
                      onClick={() => {
                        setBrief(true);
                        setMore(false);
                      }}
                    >
                      <BookOpen size={15} /> Mission brief
                    </button>
                    <button
                      onClick={() => {
                        setMore(false);
                        if (page !== "overview") go("overview");
                        window.setTimeout(() => setTour(true), page === "overview" ? 40 : 280);
                      }}
                    >
                      <Compass size={15} /> Guided walkthrough
                    </button>
                    <a href="#admin"><LockKeyhole size={15}/> Admin panel</a>
                  </div>
                </>
              )}
            </div>
          </nav>
          <a className="portal-btn" href="#portal">
            <Terminal size={15} />
            <span>Participant portal</span>
            <ArrowUpRight size={14} />
          </a>
          <button
            className="mobile-toggle icon-button"
            aria-label="Toggle navigation"
            aria-expanded={menu}
            onClick={() => setMenu(!menu)}
          >
            {menu ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
        {menu && (
          <nav className="mobile-nav">
            {Object.keys(names)
              .filter((k) => k !== "organizer")
              .map(nav)}
          </nav>
        )}
      </header>
      <main className={"shell" + (page === "screen" ? " screen-shell" : "")}>
        <div className="console-line">
          <span>
            <Command size={12} /> EVENT CONSOLE <CaretRight size={10} />{" "}
            <b>{names[page].toUpperCase()}</b>
          </span>
          <span className="system-state">
            {data && page === "overview" && (
              <button
                type="button"
                className="tour-switch"
                onClick={() => setTour(true)}
                title="Launch guided console walkthrough"
              >
                <Compass size={12} />
                <span>TOUR</span>
              </button>
            )}
            <MotionControl />
            <i className="online-dot" />
            {err ? "RECONNECT REQUIRED" : data ? "SYSTEM ONLINE" : "CONNECTING"}
          </span>
        </div>
        {err && (
          <div className="form-panel">
            <ErrorLine error={err} />
            <button className="btn" onClick={refresh}>
              Retry connection
            </button>
          </div>
        )}
        {!data && !err ? (
          <Load />
        ) : (
          data && (
            <>
              {page === "overview" ? (
                <Home
                  data={data}
                  brief={() => setBrief(true)}
                  track={setTrack}
                />
              ) : (
                <div className={"sub-page"+(["portal","organizer","scanner"].includes(page)?" rr-block":"")} key={page}>
                  <SectionHead
                    n={
                      page === "tracks"
                        ? "01"
                        : page === "timeline"
                          ? "02"
                          : page === "community"
                            ? "03"
                            : "SYS"
                    }
                    kicker={
                      page === "tracks"
                        ? "MISSION SELECT"
                        : page === "timeline"
                          ? "OPERATION SEQUENCE"
                          : page === "community"
                            ? "TRANSMISSION ARCHIVE"
                            : page === "leaderboard"
                              ? "REAL-TIME STANDINGS"
                              : "EVENT TERMINAL"
                    }
                    title={
                      page === "tracks"
                        ? "Doomsday tracks"
                        : page === "timeline"
                          ? "Mission timeline"
                          : page === "community"
                            ? "Community transmissions"
                            : page === "leaderboard"
                              ? "Live leaderboard"
                              : page === "screen"
                                ? "Event day command display"
                                : page === "verify"
                                  ? "Credential verification"
                                  : page === "results"
                                    ? "The final podium"
                                    : names[page]
                    }
                  />
                  {page === "leaderboard" ? (
                    <>
                      <p className="page-lede">
                        Automated live team rankings updated in real time as scores are recorded by the judging desk.
                      </p>
                      <LiveLeaderboard
                        initial={data.leaderboard}
                        tracks={data.tracks}
                      />
                    </>
                  ) : page === "tracks" ? (
                    <>
                      <p className="page-lede">
                        Three real-world threats. Choose one problem statement
                        and build a solution worth deploying.
                      </p>
                      <TrackCards data={data.tracks} open={setTrack} />
                      <div className="info-box">
                        <Satellite size={18} />
                        Each team selects one track. Open a mission file to read
                        the official problem statement.
                      </div>
                    </>
                  ) : page === "timeline" ? (
                    <>
                      <p className="page-lede">
                        From the first submission to the final demonstration.
                        All times are in Indian Standard Time.
                      </p>
                      <Timeline data={data} />
                      <button
                        className="btn top-gap"
                        onClick={() => setBrief(true)}
                      >
                        Read competition rules <ArrowRight size={14} />
                      </button>
                    </>
                  ) : page === "community" ? (
                    <Community data={data} />
                  ) : page === "screen" ? (
                    <SmartScreen />
                  ) : page === "results" ? (
                    <Results data={data} />
                  ) : page === "verify" ? (
                    <Verify />
                  ) : !sessionReady ? (
                    <Load />
                  ) : page === "organizer" || page === "scanner" ? (
                    <Organizer key={user?.id||'signed-out'} data={data} user={user} refresh={refresh} standaloneScanner={page === "scanner"} />
                  ) : (
                    <Portal key={user?.id||'signed-out'} data={data} user={user} />
                  )}
                </div>
              )}
            </>
          )
        )}
        {data && (
          <footer>
            <div className="footer-main">
              <div>
                <Logo />
                <p>Built for the builders of tomorrow.</p>
                <span className="mini">IET TECHSPHERE · DDUGU</span>
              </div>
              <div className="footer-links">
                <a href="#leaderboard">
                  Live leaderboard <ArrowUpRight size={13} />
                </a>
                <a href="#screen">
                  Live display <ArrowUpRight size={13} />
                </a>
                <a href="#results">
                  Event results <ArrowUpRight size={13} />
                </a>
                <a href="#verify">
                  Verify certificate <ShieldCheck size={13} />
                </a>
                <a href={"mailto:" + data.event.info.email}>
                  Contact event desk <ArrowUpRight size={13} />
                </a>
              </div>
            </div>
            <div className="footer-base">
              <SourceNote url={data.event.info.unstop} />
              {user && !user.demo && <PasswordControl />}
              <a
                className="staff-link"
                href="#admin"
                title="Open the admin panel"
                aria-label="Admin panel"
              >
                <LockKeyhole size={13} /> ADMIN PANEL
              </a>
            </div>
          </footer>
        )}
      </main>
      {data && brief && (
        <MissionBrief data={data} close={() => setBrief(false)} />
      )}{" "}
      {track && (
        <TrackDetail
          t={track}
          close={() => setTrack(null)}
        />
      )}
      <ConsoleWalkthrough open={tour} onClose={() => setTour(false)} />
    </IconContext.Provider>
  );
}
