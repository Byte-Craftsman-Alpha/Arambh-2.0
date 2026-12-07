import db from "./db-client.js";
import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { PDFDocument, rgb } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import QRCode from "qrcode";
import { fail, take } from "./access.js";
import { cached, invalidate, invalidatePrefix } from "./cache.js";
import { open, seal, sealBytes, openBytes, readTeam } from "./vault.js";
import { DEMO_ID, DEMO_USERNAME } from "./portal-session.js";
export const BUCKET = "aarambh-secure-files";
export const fallbackCode = (id) =>
  "AR2-" + id.replaceAll("-", "").slice(0, 12).toUpperCase();
export const cleanCode = (v) =>
  String(v || "")
    .trim()
    .toUpperCase();
export function codeValid(code) {
  return /^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(code);
}
export async function addRef(teamId, code) {
  const r = await db
    .from("ar_team_codes")
    .insert({ code, workspace_id: teamId })
    .select("code")
    .single();
  if (r.error?.code === "23505") fail(409, "That team ID is already assigned.");
  take(r);
}
export async function loadTeam(id) {
  return cached("team:" + id, 15000, async () => {
    const r = take(
      await db
        .from("ar_teams")
        .select("*,ar_tracks(title),ar_team_codes(code)")
        .eq("user_id", id)
        .maybeSingle(),
    );
    if (!r) fail(404, "Team not found.");
    return {
      ...readTeam(r),
      team_code: r.ar_team_codes?.[0]?.code || fallbackCode(id),
    };
  });
}
export function holder(t, id) {
  const m =
    t.members.find((x) => x.id === id) ||
    (id === t.user_id ? t.members[0] : null);
  if (!m) fail(404, "No current roster entry matches this participant.");
  return {
    id,
    name: m.name,
    year: m.year,
    username:
      DEMO_ID && id === DEMO_ID
        ? DEMO_USERNAME
        : m.username || String(t.email).split("@")[0],
    team: t.name,
    teamId: t.team_code,
    workspace: t.user_id,
    institution: t.college,
    track: t.ar_tracks?.title || "",
    demo: Boolean(DEMO_ID && id === DEMO_ID),
  };
}
const fontFiles = {
  Space: "spacebold.ttf",
  Plex: "mono.ttf",
  Jersey: "jersey.ttf",
  Serif: "serif.ttf",
};
export const kinds = ["pass", "certificate"];
const layer = (x, y, size, color, font, width, extra = {}) => ({
  x,
  y,
  size,
  color,
  font,
  width,
  visible: true,
  shadow: false,
  uppercase: false,
  ...extra,
});
function coordinate(key, fallback, max) {
  const raw = process.env[key];
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 && n <= max ? n : fallback;
}
export function defaults(kind) {
  const pass = kind === "pass";
  const w = pass ? 1011 : 1782,
    h = pass ? 638 : 1260,
    prefix = pass ? "PASS_QR_" : "CERT_QR_";
  const oldQr = pass ? [909,398,232] : [1295,688,230];
  const oldPreset = ['X','Y','SIZE'].every((key,i)=>Number(process.env[prefix+key])===oldQr[i]);
  const coord=(key,value,max)=>oldPreset?value:coordinate(prefix+key,value,max);
  let size = coord("SIZE", pass ? 250 : 222, Math.min(w, h)-20);
  size = Math.max(120, size);
  return {
    edition:3,
    width: w,
    height: h,
    paper: pass ? {label:'CR80 / PVC',widthMm:85.6,heightMm:53.98} : {label:'A4 landscape',widthMm:297,heightMm:210},
    // Verification ID / proof band defaults inside the safe frame; fully configurable in studio.
    footer: pass
      ? layer(54, 566, 17, '#bfb0ab', 'Plex', 830, { align: 'left', format: '{code}' })
      : layer(106, 1155, 18, '#c5b9b3', 'Plex', 1150, { align: 'left', format: '{code}' }),
    qr: {
      x: Math.min(w - size, coord("X", pass ? 704 : 1454, w)),
      y: Math.min(h - size, coord("Y", pass ? 274 : 813, h)),
      size,
      visible: true,
      dark: "#102016",
      light: "#ffffff",
      margin: 4,
    },
    fields: pass
      ? {
          name: layer(65, 326, 60, "#1c1113", "Serif", 565, { align: "left", format: "{name}" }),
          team: layer(67, 417, 29, "#271313", "Space", 562, { align: "left", format: "{team}" }),
          teamId: layer(54, 507, 18, "#cec1ba", "Plex", 335, { align: "left", format: "TEAM ID  /  {teamId}" }),
          username: layer(400, 507, 18, "#cec1ba", "Plex", 267, { align: "left", format: "@{username}   ·   BTECH {year}" }),
          award: layer(54, 249, 18, "#d8cdc5", "Plex", 580, { align: "left", format: "{title}" }),
          institution: layer(54, 464, 15, "#cec1ba", "Plex", 580, { align: "left", visible: false, format: "{institution}" }),
          track: layer(54, 214, 15, "#bafb8b", "Space", 580, { align: "left", visible: false, format: "{track}" }),
        }
      : {
          name: layer(131, 535, 91, "#f3675e", "Serif", 1520, { align: "center", format: "{name}" }),
          team: layer(191, 665, 38, "#d5cec8", "Serif", 1400, { align: "center", format: "{team}" }),
          teamId: layer(188, 731, 19, "#afa6a1", "Plex", 670, { align: "right", format: "TEAM ID  /  {teamId}" }),
          username: layer(925, 731, 19, "#afa6a1", "Plex", 660, { align: "left", format: "@{username}   ·   BTECH {year}" }),
          award: layer(191, 348, 48, "#f0e9df", "Serif", 1400, { align: "center", format: "{title}" }),
          institution: layer(191, 775, 22, "#bfb5ae", "Plex", 1220, { align: "center", visible: false, format: "{institution}" }),
          track: layer(191, 435, 24, "#bafb8b", "Space", 1400, { align: "center", visible: false, format: "{track}" }),
        },
  };
}
function validateFieldLayer(f, fallback, width, height, label) {
  const integer = (v, min, max, lbl) => {
    if (!Number.isInteger(v) || v < min || v > max)
      fail(400, `${lbl} must be an integer from ${min} to ${max}.`);
    return v;
  };
  if (
    !f ||
    !Object.hasOwn(fontFiles, f.font) ||
    !/^#[a-f0-9]{6}$/i.test(f.color)
  )
    fail(400, "Choose a supported font and a six-digit text colour.");
  const x = integer(f.x, 0, width - 20, label + " x"),
    sz = integer(f.size, 8, 220, label + " font size");
  const format =
    f.format !== undefined ? String(f.format).slice(0, 120) : fallback.format;
  return {
    x,
    y: integer(f.y, 0, Math.max(0, height - sz), label + " y"),
    size: sz,
    width: integer(f.width, 20, width - x, label + " width"),
    font: f.font,
    color: f.color,
    align: ["left", "center", "right"].includes(f.align) ? f.align : "left",
    visible: f.visible !== false,
    format,
    shadow: Boolean(f.shadow),
    uppercase: Boolean(f.uppercase),
  };
}
export function validateLayout(kind, input) {
  const d = defaults(kind),
    out = structuredClone(d),
    pass = kind === "pass";
  const integer = (v, min, max, label) => {
    if (!Number.isInteger(v) || v < min || v > max)
      fail(400, `${label} must be an integer from ${min} to ${max}.`);
    return v;
  };
  if (!input?.qr || !input?.fields) fail(400, "Layout fields are missing.");
  const width =
    input.width !== undefined
      ? integer(input.width, 360, 2800, "Canvas width")
      : d.width;
  const height =
    input.height !== undefined
      ? integer(input.height, 360, 2800, "Canvas height")
      : d.height;
  out.width = width;
  out.height = height;
  if (input.paper && typeof input.paper === "object") {
    const label = String(input.paper.label || "").trim().slice(0, 40) || d.paper.label;
    const widthMm = Number(input.paper.widthMm);
    const heightMm = Number(input.paper.heightMm);
    if (!Number.isFinite(widthMm) || widthMm < 20 || widthMm > 1000 || !Number.isFinite(heightMm) || heightMm < 20 || heightMm > 1000)
      fail(400, "Paper dimensions must be between 20 and 1000 mm.");
    out.paper = {
      label,
      widthMm: Number(widthMm.toFixed(2)),
      heightMm: Number(heightMm.toFixed(2)),
    };
  } else if (width !== d.width || height !== d.height) {
    const maxMm = pass ? 85.6 : 297;
    out.paper = {
      label: pass ? "Custom pass" : "Custom certificate",
      widthMm:
        width >= height
          ? maxMm
          : Number(((maxMm * width) / height).toFixed(2)),
      heightMm:
        height >= width
          ? maxMm
          : Number(((maxMm * height) / width).toFixed(2)),
    };
  }
  const size = integer(
    input.qr.size,
    60,
    Math.min(width, height) - 10,
    "QR size",
  );
  const qrDark = /^#[a-f0-9]{6}$/i.test(input.qr.dark || "") ? input.qr.dark : "#102016";
  const qrLight = /^#[a-f0-9]{6}$/i.test(input.qr.light || "") ? input.qr.light : "#ffffff";
  const qrMargin = input.qr.margin !== undefined ? integer(input.qr.margin, 0, 10, "QR margin") : 4;
  out.qr = {
    size,
    x: integer(input.qr.x, 0, width - size, "QR x"),
    y: integer(input.qr.y, 0, height - size, "QR y"),
    visible: input.qr.visible !== false,
    dark: qrDark,
    light: qrLight,
    margin: qrMargin,
  };
  if (input.footer) {
    out.footer = validateFieldLayer(input.footer, d.footer, width, height, "footer");
  } else if (width !== d.width || height !== d.height) {
    const sx = width / d.width,
      sy = height / d.height,
      s = Math.min(sx, sy);
    const fz = Math.max(8, Math.min(220, Math.round(d.footer.size * s)));
    const fx = Math.min(Math.max(0, Math.round(d.footer.x * sx)), width - 20);
    const fy = Math.min(Math.max(0, Math.round(d.footer.y * sy)), height - fz);
    const fw = Math.max(20, Math.min(width - fx, Math.round(d.footer.width * sx)));
    out.footer = { ...d.footer, x: fx, y: fy, size: fz, width: fw };
  }
  for (const k of Object.keys(d.fields)) {
    const fallback = d.fields[k];
    const supplied = input.fields[k];
    if (!supplied && (k === "institution" || k === "track")) {
      const sx = width / d.width,
        sy = height / d.height,
        s = Math.min(sx, sy);
      const sz = Math.max(8, Math.min(220, Math.round(fallback.size * s)));
      const x = Math.min(Math.max(0, Math.round(fallback.x * sx)), width - 20);
      out.fields[k] = {
        ...fallback,
        x,
        y: Math.min(Math.max(0, Math.round(fallback.y * sy)), height - sz),
        size: sz,
        width: Math.max(20, Math.min(width - x, Math.round(fallback.width * sx))),
      };
      continue;
    }
    out.fields[k] = validateFieldLayer(supplied, fallback, width, height, k);
  }
  return out;
}
function normalizeLayout(kind, layout) {
  const base = defaults(kind);
  const fields = { ...base.fields };
  for (const [k, fallback] of Object.entries(base.fields)) {
    if (layout?.fields?.[k]) {
      fields[k] = { ...fallback, ...layout.fields[k] };
    }
  }
  return {
    ...base,
    ...layout,
    paper: layout?.paper || base.paper,
    footer: { ...base.footer, ...(layout?.footer || {}) },
    qr: { ...base.qr, ...(layout?.qr || {}) },
    fields,
  };
}
export async function design(kind) {
  if (!kinds.includes(kind)) fail(400, "Unknown design type.");
  return cached("design:" + kind, 30000, async () => {
    const row = take(
      await db.from("ar_designs").select("*").eq("id", kind).maybeSingle(),
    );
    const base=defaults(kind);
    if(!row)return {
      layout: base,
      asset: null,
      revision: '',
      enabled: false,
      awardTitle: kind === 'pass' ? 'PARTICIPANT CLEARANCE' : 'Certificate of participation',
      demoTitle: kind === 'pass' ? 'SIMULATION ACCESS' : undefined,
      serialPrefix: kind === 'pass' ? 'PASS-' : undefined,
      serialLength: kind === 'pass' ? 10 : undefined,
      validDays: kind === 'pass' ? 90 : undefined,
      proofFooter: 'DESIGN PROOF   //   SAMPLE DATA',
    };
    const saved=open(row.payload,'design/'+kind),old=saved.layout;
    if(old.edition===3)return {
      ...saved,
      awardTitle: saved.awardTitle || (kind === 'pass' ? 'PARTICIPANT CLEARANCE' : 'Certificate of participation'),
      demoTitle: kind === 'pass' ? (saved.demoTitle || 'SIMULATION ACCESS') : undefined,
      serialPrefix: kind === 'pass' ? (saved.serialPrefix || 'PASS-') : undefined,
      serialLength: kind === 'pass' ? (saved.serialLength || 10) : undefined,
      validDays: kind === 'pass' ? (saved.validDays || 90) : undefined,
      proofFooter: saved.proofFooter ?? 'DESIGN PROOF   //   SAMPLE DATA',
      layout: normalizeLayout(kind, old),
      revision: row.revision,
    };
  // Move legacy defaults to the new grid. Keep deliberately edited positions proportional,
  // including the entire arrangement when the administrator supplied custom artwork.
  const oldFields=kind==='pass'?{name:[54,300,65,790],team:[56,422,35,800],teamId:[57,485,23,790],username:[57,551,23,790],award:[55,213,22,770]}:{name:[95,391,73,1320],team:[98,511,40,1300],teamId:[100,653,23,1080],username:[100,716,23,1080],award:[96,211,63,1385]};
  const sx=base.width/old.width,sy=base.height/old.height,s=Math.min(sx,sy);
  const lastFields=kind==='pass'?{name:[52,201,62,564],team:[54,289,33,562],teamId:[54,398,22,562],username:[54,448,22,562],award:[54,145,19,562]}:{name:[104,542,86,1104],team:[108,673,39,1100],teamId:[108,832,23,1100],username:[108,891,23,1100],award:[104,302,64,1544]};
  const oldColors=kind==='pass'?{name:'#edf5e8',team:'#bafb8b',teamId:'#aaba9e',username:'#dae6d3',award:'#d1e1c7'}:{name:'#23372b',team:'#486448',teamId:'#5e6c59',username:'#405643',award:'#182e23'};
  for(const [k,f] of Object.entries(old.fields)){
    const standard=!saved.asset&&[oldFields[k],lastFields[k]].some(vals=>['x','y','size','width'].every((p,i)=>f[p]===vals[i]));
    if(!standard){const size=Math.max(10,Math.min(150,Math.round(f.size*s))),x=Math.min(base.width-40,Math.round(f.x*sx));
      Object.assign(base.fields[k],{x,y:Math.min(base.height-size,Math.round(f.y*sy)),size,width:Math.max(40,Math.min(base.width-x,Math.round(f.width*sx)))});}
    const standardFont=['teamId','username'].includes(k)||(kind==='pass'&&k==='award')?'Plex':'Space';
    if(!standard||f.font!==standardFont)base.fields[k].font=f.font;
    if(!standard||oldColors[k]!==f.color)base.fields[k].color=f.color;
    if(!standard)base.fields[k].align=f.align||'left';
  }
  const originalQr=kind==='pass'?[909,398,232]:[1295,688,230];
  if(saved.asset||!['x','y','size'].every((p,i)=>old.qr[p]===originalQr[i])){
    const size=Math.max(120,Math.min(base.height-20,Math.round(old.qr.size*s)));base.qr={size,x:Math.min(base.width-size,Math.round(old.qr.x*sx)),y:Math.min(base.height-size,Math.round(old.qr.y*sy))};
  }
  return {...saved,layout:base,revision:row.revision};
  });
}
export function viewDesign(kind, d) {
  const pass = kind === "pass";
  return {
    ...normalizeLayout(kind, d.layout),
    revision: d.revision,
    enabled: pass ? (d.enabled ?? !!d.revision) : undefined,
    awardTitle: d.awardTitle || (pass ? "PARTICIPANT CLEARANCE" : "Certificate of participation"),
    demoTitle: pass ? (d.demoTitle || "SIMULATION ACCESS") : undefined,
    serialPrefix: pass ? (d.serialPrefix || "PASS-") : undefined,
    serialLength: pass ? (d.serialLength || 10) : undefined,
    validDays: pass ? (d.validDays || 90) : undefined,
    proofFooter: d.proofFooter ?? "DESIGN PROOF   //   SAMPLE DATA",
    custom: !!d.asset,
    background: d.asset
      ? "/api/designs?image=" + kind + "&v=" + encodeURIComponent(d.revision)
      : "/art/" + kind + "-template.jpg?print=3",
  };
}
export function createPassRecord(d, checkedIn = null) {
  const prefix = d?.serialPrefix || "PASS-";
  const len = Math.max(6, Math.min(16, Number(d?.serialLength || 10)));
  const validDays = Math.max(1, Math.min(3650, Number(d?.validDays || 90)));
  return {
    nonce: randomBytes(12).toString("base64url"),
    serial: prefix + randomBytes(Math.ceil(len / 2)).toString("hex").slice(0, len).toUpperCase(),
    issued: new Date().toISOString(),
    expires: new Date(Date.now() + validDays * 86400000).toISOString(),
    revoked: false,
    checkedIn,
  };
}
const assetRoot = () =>
  typeof __dirname === "string"
    ? join(__dirname, "render-assets")
    : join(process.cwd(), "public");
const staticFiles = new Map();
function readStatic(filePath) {
  let p = staticFiles.get(filePath);
  if (!p) {
    p = readFile(filePath).catch((err) => {
      staticFiles.delete(filePath);
      throw err;
    });
    staticFiles.set(filePath, p);
  }
  return p;
}
async function art(kind, d) {
  if (d.asset) {
    return cached("asset:" + d.asset, 120000, async () => {
      const blob = take(await db.storage.from(BUCKET).download(d.asset));
      return openBytes(
        Buffer.from(await blob.arrayBuffer()),
        "design-image/" + d.asset,
      );
    });
  }
  return readStatic(join(assetRoot(), "art", kind + "-template.jpg"));
}
export const backgroundBytes = art;
export async function saveDesign(kind, b) {
  const cur = await design(kind);
  if (cur.revision !== (b.revision || ""))
    fail(409, "This template changed. Reload the studio before saving.");
  const layout = validateLayout(kind, b.layout);
  const enabled=kind==='pass'?(b.layout.enabled??cur.enabled??!!cur.revision):false;
  if(typeof enabled!=='boolean')fail(400,'Choose an enabled or disabled pass release state.');
  const defaultTitle = kind === 'pass' ? 'PARTICIPANT CLEARANCE' : 'Certificate of participation';
  const awardTitle=String(b.layout.awardTitle??cur.awardTitle??defaultTitle).trim();
  if(!awardTitle||awardTitle.length>150)fail(400,'Set a title of 1–150 characters.');
  let demoTitle = cur.demoTitle || 'SIMULATION ACCESS';
  let serialPrefix = cur.serialPrefix || 'PASS-';
  let serialLength = cur.serialLength || 10;
  let validDays = cur.validDays || 90;
  if (kind === 'pass') {
    demoTitle = String(b.layout.demoTitle ?? demoTitle).trim();
    if (!demoTitle || demoTitle.length > 150) fail(400, 'Set a demo pass title of 1–150 characters.');
    serialPrefix = String(b.layout.serialPrefix ?? serialPrefix).trim().toUpperCase();
    if (!/^[A-Z0-9_-]{1,20}$/.test(serialPrefix)) fail(400, 'Pass ID prefix must be 1–20 letters, numbers, dashes or underscores.');
    serialLength = b.layout.serialLength !== undefined ? Number(b.layout.serialLength) : serialLength;
    if (!Number.isInteger(serialLength) || serialLength < 6 || serialLength > 16) fail(400, 'Pass ID random length must be 6–16 characters.');
    validDays = b.layout.validDays !== undefined ? Number(b.layout.validDays) : validDays;
    if (!Number.isInteger(validDays) || validDays < 1 || validDays > 3650) fail(400, 'Pass validity must be 1–3650 days.');
  }
  const proofFooter = String(b.layout.proofFooter ?? cur.proofFooter ?? 'DESIGN PROOF   //   SAMPLE DATA').trim().slice(0, 120) || 'DESIGN PROOF   //   SAMPLE DATA';
  let asset = b.resetBackground ? null : cur.asset;
  let path;
  if (b.image) {
    const bytes = Buffer.from(b.image, "base64");
    if (bytes.length > 1600000 || bytes[0] !== 255 || bytes[1] !== 216)
      fail(
        400,
        "Use a JPG/PNG background resized to the template (max 1.6 MB).",
      );
    try {
      const p = await PDFDocument.create();
      const im = await p.embedJpg(bytes);
      if (im.width !== layout.width || im.height !== layout.height)
        throw Error();
    } catch {
      fail(400, "The uploaded background must match the canvas dimensions.");
    }
    path = "designs/" + randomUUID() + ".bin";
    take(
      await db.storage
        .from(BUCKET)
        .upload(path, sealBytes(bytes, "design-image/" + path), {
          contentType: "application/octet-stream",
        }),
    );
    asset = path;
  }
  const revision = randomUUID(),
    payload = seal({ layout, asset, enabled, awardTitle, demoTitle, serialPrefix, serialLength, validDays, proofFooter }, "design/" + kind);
  let q = cur.revision
    ? db
        .from("ar_designs")
        .update({ revision, payload })
        .eq("id", kind)
        .eq("revision", cur.revision)
    : db.from("ar_designs").insert({ id: kind, revision, payload });
  const r = await q.select("id").maybeSingle();
  if (r.error || !r.data) {
    if (path) await db.storage.from(BUCKET).remove([path]);
    if (r.error?.code === "23505" || !r.error)
      fail(409, "Template changed; reload before saving.");
    throw r.error;
  }
  if (cur.asset && cur.asset !== asset)
    await db.storage.from(BUCKET).remove([cur.asset]);
  invalidate("design:" + kind);
  invalidatePrefix("scanner:");
  return viewDesign(kind, { layout, asset, revision, enabled, awardTitle, demoTitle, serialPrefix, serialLength, validDays, proofFooter });
}
const resolveTemplate = (tpl, fallback, ctx) => {
  const raw = tpl !== undefined && tpl !== null && String(tpl).length > 0 ? String(tpl) : fallback;
  return raw
    .replaceAll("{name}", ctx.name)
    .replaceAll("{team}", ctx.team)
    .replaceAll("{teamId}", ctx.teamId)
    .replaceAll("{username}", ctx.username)
    .replaceAll("{year}", ctx.year)
    .replaceAll("{institution}", ctx.institution)
    .replaceAll("{track}", ctx.track)
    .replaceAll("{title}", ctx.title)
    .replaceAll("{code}", ctx.code)
    .replaceAll("{serial}", ctx.code)
    .replaceAll("{issued}", ctx.issued)
    .replaceAll("{expires}", ctx.expires);
};
export const printValues = (person, title, layout = null, code = "", dates = null) => {
  const ctx = {
    name: person.name || "",
    team: person.team || "",
    teamId: person.teamId || "",
    username: person.username || "",
    year: String(person.year || ""),
    institution: person.institution || "",
    track: person.track || "",
    title: title || "",
    code: code || "",
    issued: dates?.issued ? String(dates.issued).slice(0, 10) : "",
    expires: dates?.expires ? String(dates.expires).slice(0, 10) : "",
  };
  const f = layout?.fields || {};
  return {
    name: resolveTemplate(f.name?.format, "{name}", ctx),
    team: resolveTemplate(f.team?.format, "{team}", ctx),
    teamId: resolveTemplate(f.teamId?.format, "TEAM ID  /  {teamId}", ctx),
    username: resolveTemplate(f.username?.format, "@{username}   ·   BTECH {year}", ctx),
    award: resolveTemplate(f.award?.format, "{title}", ctx),
    institution: resolveTemplate(f.institution?.format, "{institution}", ctx),
    track: resolveTemplate(f.track?.format, "{track}", ctx),
  };
};
export const certificatePDF=(person,title,url,code)=>printPDF('certificate',person,title,url,code);
export async function printPDF(kind, person, title, url, code, snapshot, dates = null) {
  const d = snapshot || await design(kind),
    l = normalizeLayout(kind, d.layout),
    pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(title);
  pdf.setCreator("Aarambh credential desk");
  const page = pdf.addPage([l.width, l.height]);
  const fontKeys = [...new Set([...Object.values(l.fields).map((f) => f.font), l.footer?.font || "Plex", "Plex"])];
  const [bgBytes, qr, ...fontBuffers] = await Promise.all([
    art(kind, d),
    l.qr.visible !== false
      ? QRCode.toBuffer(url, {
          type: "png",
          margin: l.qr.margin ?? 4,
          errorCorrectionLevel: "M",
          width: 700,
          color: { dark: l.qr.dark || "#102016", light: l.qr.light || "#ffffff" },
        })
      : Promise.resolve(null),
    ...fontKeys.map((fk) => readStatic(join(assetRoot(), "fonts", fontFiles[fk]))),
  ]);
  const embeddedFonts = {};
  await Promise.all([
    pdf.embedJpg(bgBytes).then((img) => {
      page.drawImage(img, {
        x: 0,
        y: 0,
        width: l.width,
        height: l.height,
      });
    }),
    ...fontKeys.map((fk, idx) =>
      pdf.embedFont(fontBuffers[idx], { subset: true }).then((ef) => {
        embeddedFonts[fk] = ef;
      }),
    ),
  ]);
  const values = printValues(person, title, l, code, dates),
    fonts = embeddedFonts;
  if (kind === 'certificate' && !(snapshot ? d.layout.custom : d.asset) && d.layout.edition === 3 && (!l.fields.award?.format || l.fields.award.format === '{title}')) {
    values.award = title.replace(/^certificate\s+/i, '');
  }
  const drawLayer = (f, rawStr) => {
    if (!f || f.visible === false) return;
    const font = fonts[f.font] || fonts.Plex;
    let str = String(rawStr || "").replace(/[\x00-\x1f]/g, " ");
    if (f.uppercase) str = str.toUpperCase();
    if (!str) return;
    const size = Math.min(
      f.size,
      f.width / Math.max(0.1, font.widthOfTextAtSize(str, 1)),
    );
    const c = f.color
      .slice(1)
      .match(/../g)
      .map((s) => parseInt(s, 16) / 255);
    const alignOffset = f.align === 'center' ? 0.5 : f.align === 'right' ? 1 : 0;
    const x = f.x + alignOffset * (f.width - font.widthOfTextAtSize(str, size));
    const y = l.height - f.y - size * 0.84;
    if (f.shadow) {
      page.drawText(str, { x: x + Math.max(1, size * 0.025), y: y - Math.max(1, size * 0.025), size, font, color: rgb(0, 0, 0), opacity: 0.42 });
    }
    page.drawText(str, { x, y, size, font, color: rgb(...c) });
  };
  for (const [k, f] of Object.entries(l.fields)) {
    drawLayer(f, values[k]);
  }
  if (qr && l.qr.visible !== false) {
    page.drawImage(await pdf.embedPng(qr), {
      x: l.qr.x,
      y: l.height - l.qr.y - l.qr.size,
      width: l.qr.size,
      height: l.qr.size,
    });
  }
  const footCtx = {
    name: person.name || "",
    team: person.team || "",
    teamId: person.teamId || "",
    username: person.username || "",
    year: String(person.year || ""),
    institution: person.institution || "",
    track: person.track || "",
    title: title || "",
    code: code || "",
    issued: dates?.issued ? String(dates.issued).slice(0, 10) : "",
    expires: dates?.expires ? String(dates.expires).slice(0, 10) : "",
  };
  const baseFoot = resolveTemplate(l.footer?.format, "{code}", footCtx);
  const footerText = (person.demo ? (kind === 'pass' ? 'DEMO / NOT FOR ADMISSION   ·   ' : 'SAMPLE ONLY / NOT AN AWARD   ·   ') : '') + baseFoot;
  drawLayer(l.footer, footerText);
  // Studio pixels are design units, not PDF points. Scale vectors, QR and trim together.
  page.scale((l.paper.widthMm*72/25.4)/l.width,(l.paper.heightMm*72/25.4)/l.height);
  pdf.catalog.getOrCreateViewerPreferences().setPrintScaling('None');
  return Buffer.from(await pdf.save());
}
