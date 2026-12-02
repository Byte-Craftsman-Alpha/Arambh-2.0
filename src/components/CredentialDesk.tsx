import { useEffect, useRef, useState } from "react";
import {
  ScanLine,
  ShieldCheck,
  Download,
  Camera,
  Upload,
  LockKeyhole,
  RefreshCw,
  Save,
  Palette,
  FileBadge,
  Ticket,
  SlidersHorizontal,
} from "lucide-react";
import { api, msg } from "../lib/client";
import type { Team } from "../lib/client";
import { paint, resizedBackground, printPng } from "../lib/credentialCanvas";
import type { Pass, Layout, LayerKey, Person } from "../lib/credentialCanvas";
import { ErrorLine, Load } from "./UI";
import "./credential-desk.css";
export function Artwork({
  layout,
  person,
  title,
  token,
  foot,
  onReady,
}: {
  layout: Layout;
  person: Person;
  title: string;
  token: string;
  foot: string;
  onReady?: (c: HTMLCanvasElement) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    let live = true;
    setErr("");
    const temp = document.createElement("canvas");
    paint(temp, layout, person, title, token, foot)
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
  }, [layout, person, title, token, foot]);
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
export function ParticipantPass() {
  const [pass, setPass] = useState<Pass | null>(null),
    [err, setErr] = useState(""),
    [ready, setReady] = useState(false),
    [disabled, setDisabled] = useState(false);
  const art = useRef<HTMLCanvasElement | null>(null);
  const load = async () => {
    setErr("");
    setPass(null);
    setReady(false);
    try {
      const result=await api('passes');setDisabled(result.enabled===false);if(result.enabled!==false)setPass(result);
    } catch (e) {
      setErr(msg(e));
    }
  };
  useEffect(() => {
    void load();
  }, []);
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
      ) : disabled ? <p>The event desk has not released participant passes. Your personal pass appears here automatically when enabled.</p> : !pass ? (
        <Load />
      ) : (
        <>
          <Artwork
            layout={pass.layout}
            person={pass.person}
            title={
              pass.person.demo ? "SIMULATION ACCESS" : "PARTICIPANT CLEARANCE"
            }
            token={pass.token}
            foot={`${pass.person.demo ? "DEMO / NOT FOR ADMISSION   ·   " : ""}${pass.serial}`}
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
              disabled={!ready}
              onClick={async () => {
                try{const blob=await printPng(art.current!,pass.layout),url=URL.createObjectURL(blob);
                  const a=document.createElement('a');a.href=url;a.download=pass.serial+'.png';a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);
                }catch(e){setErr(msg(e))}
              }}
            >
              <Download size={15} />
              Download pass
            </button>
            <a className="btn" href="/api/passes?format=pdf" download><FileBadge size={15}/>Print-size PDF</a>

          </div>
          <p className="small">
            CR80 PVC card · 85.60 × 53.98 mm. Print the PDF at actual size (100%). Keep your pass private.
          </p>
        </>
      )}
    </section>
  );
}

type ScanResult = {
  person: Person;
  members: { name: string; year: string; username: string }[];
  serial: string;
  expires: string;
  checkedIn: string | null;
  revoked: boolean;
  teamStatus: string;
  project: string;
};
export function PassScanner({ teams }: { teams: Team[] }) {
  const [code, setCode] = useState(""),
    [result, setResult] = useState<ScanResult | null>(null),
    [error, setError] = useState(""),
    [note, setNote] = useState(""),
    [busy, setBusy] = useState(false),
    [camera, setCamera] = useState(false),
    [targets, setTargets] = useState<{ team: string; owner: string }>({
      team: "",
      owner: "",
    });
  const video = useRef<HTMLVideoElement>(null),
    stream = useRef<MediaStream | null>(null),
    loop = useRef(0),
    generation = useRef(0);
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
  const inspect = async (token: string, action = "scan") => {
    setBusy(true);
    setError("");
    setNote("");
    setResult(null);
    setCode(token);
    try {
      const r = await api("passes", "POST", { action, token: token.trim() });
      setResult(r);
      if (action === "revoke")
        setNote("Pass revoked. This QR can no longer be used.");
      if (action === "checkin") setNote("Participant checked in.");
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
    try {
      const decode = (await import("jsqr")).default;
      if (!navigator.mediaDevices?.getUserMedia)
        throw Error(
          "Camera unavailable. Upload a QR image or paste its code instead.",
        );
      const ms = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } },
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
      const tick = (t: number) => {
        if (g !== generation.current) return;
        if (t - last > 140 && v.readyState >= 2 && v.videoWidth) {
          last = t;
          c.width = Math.min(800, v.videoWidth);
          c.height = Math.round((c.width * v.videoHeight) / v.videoWidth);
          ctx.drawImage(v, 0, 0, c.width, c.height);
          const im = ctx.getImageData(0, 0, c.width, c.height),
            found = decode(im.data, c.width, c.height, {
              inversionAttempts: "dontInvert",
            });
          if (found) {
            stop();
            void inspect(found.data);
            return;
          }
        }
        loop.current = requestAnimationFrame(tick);
      };
      loop.current = requestAnimationFrame(tick);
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
      await inspect(found.data);
    } catch (e) {
      setError(msg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="admin-tool">
      <div className="admin-section-top">
        <div>
          <div className="eyebrow">GATE CONTROL // STAFF ONLY</div>
          <h3>Pass scanner</h3>
          <p>
            Read an encrypted pass and cross-check its live identity and team
            assignment.
          </p>
        </div>
        <ScanLine size={26} />
      </div>
      <div className="scanner-layout">
        <div className="form-panel">
          <div className={"camera-field " + (camera ? "on" : "")}>
            <video ref={video} playsInline muted aria-label="Live QR scanner" />
            {!camera && (
              <div>
                <ScanLine size={40} />
                <span>SCANNER STANDBY</span>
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
              {camera ? "Stop camera" : "Start camera"}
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
              />
            </label>
            <button className="btn" disabled={busy}>
              {busy ? "Checking…" : "Inspect pass"}
            </button>
          </form>
        </div>
        <div className="form-panel">
          <div className="eyebrow">IDENTITY RESPONSE</div>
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
              <h3>{result.person.name}</h3>
              <p>
                @{result.person.username} · BTech year {result.person.year}
                <br />
                {result.person.institution}
              </p>
              <div className="mini">
                {result.person.teamId} / {result.teamStatus}
              </div>
              <h3>{result.person.team}</h3>
              <p>
                {result.person.track} ·{" "}
                {result.project || "No proposal submitted."}
              </p>
              <div className="roster">
                {result.members.map((m, i) => (
                  <div key={i}>
                    <span>0{i + 1}</span>
                    <strong>{m.name}</strong>
                    <small>Year {m.year}</small>
                  </div>
                ))}
              </div>
              <p className="small">
                {result.serial} · Valid through {result.expires.slice(0, 10)}
                <br />
                {result.checkedIn
                  ? "Checked in " + new Date(result.checkedIn).toLocaleString()
                  : "Not checked in"}
              </p>
              <div className="actions">
                <button
                  className="btn primary"
                  disabled={
                    busy ||
                    result.revoked ||
                    !!result.checkedIn ||
                    result.person.demo
                  }
                  onClick={() => inspect(code, "checkin")}
                >
                  Confirm check-in
                </button>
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
              </div>
            </>
          ) : (
            <p>
              Scan a pass to see the holder, team ID, track, current roster, and
              admission status.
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
            } catch (e) {
              setError(msg(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>Participant<select aria-label="Reissue participant" required value={targets.owner} onChange={e=>{const team=teams.find(t=>t.members.some(m=>m.id===e.target.value));setTargets({owner:e.target.value,team:team?.user_id||''})}}><option value="">Choose participant</option>{teams.flatMap(t=>t.members.filter(m=>m.id).map(m=><option key={m.id} value={m.id}>{m.name} · @{m.username}</option>))}</select></label>
          <button className="btn" disabled={busy}>
            <RefreshCw size={14} />
            Reissue pass
          </button>
        </form>
      </details>
    </div>
  );
}

type StudioData = { pass: Layout; certificate: Layout; sample: Person };
type DesignKind = "pass" | "certificate";
export function DesignStudio({onAssign}:{onAssign:()=>void}) {
  const [data, setData] = useState<StudioData | null>(null),
    [kind, setKind] = useState<DesignKind>("pass"),
    [draft, setDraft] = useState<Layout | null>(null),
    [layer, setLayer] = useState<LayerKey | "qr">("qr"),
    [image, setImage] = useState(""),
    [reset, setReset] = useState(false),
    [err, setErr] = useState(""),
    [note, setNote] = useState(""),
    [busy, setBusy] = useState(false);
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
  const dirty =
    JSON.stringify(draft) !== JSON.stringify(data[kind]) || !!image || reset;
  const select = (k: DesignKind) => {
    if (dirty && !confirm("Discard unsaved template edits?")) return;
    setKind(k);
    setDraft(data[k]);
    setImage("");
    setReset(false);
    setLayer("qr");
    setErr("");
    setNote("");
  };
  const f = layer === "qr" ? null : draft.fields[layer];
  const numeric = (k: "x" | "y" | "size" | "width", label: string) => (
    <label>
      {label}
      <input
        type="number"
        min={k === "size" ? (layer === "qr" ? 120 : 10) : 0}
        step={1}
        value={layer === "qr" ? draft.qr[k as "x" | "y" | "size"] : f![k]}
        onChange={(e) => {
          const value = Number(e.target.value);
          setDraft(
            layer === "qr"
              ? { ...draft, qr: { ...draft.qr, [k]: value } }
              : {
                  ...draft,
                  fields: { ...draft.fields, [layer]: { ...f, [k]: value } },
                },
          );
          setNote("");
        }}
      />
    </label>
  );
  return (
    <div className="admin-tool">
      <div className="admin-section-top">
        <div>
          <div className="eyebrow">LATVERIAN PRINT WORKS</div>
          <h3>Credential studio</h3>
          <p>
            Design a pass or certificate on a fixed pixel canvas. Passes use the latest saved layout; previously issued PDFs keep their signed design.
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
          <div className="studio-meta">
            <span>PROOF / NOT VALID FOR ENTRY</span>
            <span>
              {draft.paper.label} · {draft.paper.widthMm} × {draft.paper.heightMm} MM
            </span>
          </div>
          <Artwork
            layout={draft}
            person={data.sample}
            title={
              kind === "pass"
                ? "SIMULATION ACCESS"
                : draft.awardTitle||'Certificate of participation'
            }
            token="AARAMBH DESIGN PROOF — NOT A VALID CREDENTIAL"
            foot="DESIGN PROOF   //   SAMPLE DATA"
          />
          <p className="small">
            {draft.width} × {draft.height} px · Origin: top left. Default text and QR zones are inset from the frame; custom layers remain freely positionable.
          </p>
        </div>
        <div className="form-panel studio-controls">
          {kind==='pass'?<label className="release-control"><input type="checkbox" role="switch" aria-label="Enable participant passes" checked={!!draft.enabled} onChange={e=>setDraft({...draft,enabled:e.target.checked})}/><span>Enable participant passes<small>Release to every participant profile. No team selection required.</small></span></label>:<label>Default award title<input maxLength={150} required value={draft.awardTitle||''} onChange={e=>setDraft({...draft,awardTitle:e.target.value})}/><small>This is the preview default. Choose each group's actual award in Certificates.</small></label>}

          <div className="eyebrow">
            <SlidersHorizontal size={13} /> LAYER INSPECTOR
          </div>
          <label>
            Selected layer
            <select
              aria-label="Selected layer"
              value={layer}
              onChange={(e) => setLayer(e.target.value as typeof layer)}
            >
              <option value="qr">QR code</option>
              <option value="name">Participant name</option>
              <option value="team">Team name</option>
              <option value="teamId">Team ID</option>
              <option value="username">Username / year</option>
              <option value="award">Pass label / award title</option>
            </select>
          </label>
          <div className="pixel-inputs">
            {numeric("x", "X (px)")}
            {numeric("y", "Y (px)")}
            {numeric(
              "size",
              layer === "qr" ? "QR size (px)" : "Font size (px)",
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
                      setDraft({
                        ...draft,
                        fields: {
                          ...draft.fields,
                          [layer]: { ...f, color: e.target.value },
                        },
                      })
                    }
                  />
                </label>
              </div>
              <label>
                Font
                <select
                  aria-label="Font"
                  value={f.font}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      fields: {
                        ...draft.fields,
                        [layer]: {
                          ...f,
                          font: e.target.value as typeof f.font,
                        },
                      },
                    })
                  }
                >
                  <option value="Space">Space Grotesk</option>
                  <option value="Plex">IBM Plex Mono</option>
                  <option value="Jersey">Jersey display</option>
                  <option value="Serif">Editorial serif</option>
                </select>
              </label>
              <label>Text alignment<select aria-label="Text alignment" value={f.align||'left'} onChange={e=>setDraft({...draft,fields:{...draft.fields,[layer]:{...f,align:e.target.value as typeof f.align}}})}><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option></select></label>
            </>
          )}
          <label>
            Background image <small>PNG / JPEG · cover-cropped to canvas</small>
            <input
              type="file"
              accept="image/png,image/jpeg"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                setErr("");
                try {
                  const src = await resizedBackground(
                    file,
                    draft.width,
                    draft.height,
                  );
                  setImage(src.split(",")[1]);
                  setReset(false);
                  setDraft({ ...draft, background: src });
                } catch (e) {
                  setErr(msg(e));
                }
              }}
            />
          </label>
          <button
            className="text-link"
            onClick={() => {
              setImage("");
              setReset(true);
              setDraft({
                ...draft,
                background: "/art/" + kind + "-template.jpg?print=3",
              });
            }}
          >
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
              Save template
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
      {kind==='certificate'&&<div className="form-panel"><div className="panel-title"><FileBadge size={18}/><h3>Assign this certificate</h3></div><p>Save the design, then select or import recipients in the Certificates table. Their individual documents are prepared automatically on profile access.</p><button className="btn primary" disabled={dirty||busy} onClick={onAssign}>Open recipient table</button></div>}
    </div>
  );
}
