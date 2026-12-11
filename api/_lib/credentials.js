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
    const [res, logo] = await Promise.all([
      db
        .from("ar_teams")
        .select("*,ar_tracks(title),ar_team_codes(code)")
        .eq("user_id", id)
        .maybeSingle(),
      teamLogoMeta(id),
    ]);
    const r = take(res);
    if (!r) fail(404, "Team not found.");
    return {
      ...readTeam(r),
      team_code: r.ar_team_codes?.[0]?.code || fallbackCode(id),
      team_logo: logo ? teamLogoUrl(id, logo.revision) : "",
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
    status: t.status || "",
    teamLogo: t.team_logo || "",
    demo: Boolean(DEMO_ID && id === DEMO_ID),
  };
}
export async function eventMeta() {
  return cached("event:meta", 30000, async () => {
    const r = await db.from("ar_event").select("info").eq("id", 1).maybeSingle();
    const info = r.data?.info || {};
    return {
      title: String(info.title || "Aarambh 2.0"),
      day: String(info.day || ""),
      venue: String(info.venue || ""),
      organizer: String(info.organizer || ""),
      tagline: String(info.tagline || ""),
    };
  });
}
const fontFiles = {
  Space: "spacebold.ttf",
  Plex: "mono.ttf",
  Jersey: "jersey.ttf",
  Serif: "serif.ttf",
};
export const kinds = ["pass", "certificate"];
export const DYNAMIC_SOURCES = [
  "participant.name",
  "participant.username",
  "participant.year",
  "credential.code",
  "credential.issued",
  "team.name",
  "team.teamId",
  "team.college",
  "team.track",
  "team.status",
  "event.title",
  "event.day",
  "event.venue",
  "event.organizer",
  "event.tagline",
];
const layer = (x, y, size, color, font, width, extra = {}) => ({
  x,
  y,
  size,
  color,
  font,
  width,
  visible: true,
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
    // Verification ID / design proof band inside the printed frame; configurable in studio.
    footer: pass
      ? layer(54, 566, 17, '#bfb0ab', 'Plex', 830, { align: 'left' })
      : layer(176, 1177, 15, '#1e293b', 'Plex', 650, { align: 'left' }),
    qr: {
      x: Math.min(w - size, coord("X", pass ? 704 : 93, w)),
      y: Math.min(h - size, coord("Y", pass ? 274 : 720, h)),
      size: pass ? size : Math.min(size, 162),
      visible: true,
    },
    logo: pass
      ? { x: 820, y: 54, size: 136, visible: false }
      : { x: 100, y: 530, size: 148, visible: true },
    fields: pass
      ? {
          name: layer(65, 326, 60, "#1c1113", "Serif", 565, { align: "left" }),
          team: layer(67, 417, 29, "#271313", "Space", 562, { align: "left" }),
          teamId: layer(54, 507, 18, "#cec1ba", "Plex", 335, { align: "left" }),
          username: layer(400, 507, 18, "#cec1ba", "Plex", 267, { align: "left" }),
          award: layer(54, 249, 18, "#d8cdc5", "Plex", 580, { align: "left" }),
        }
      : {
          name: layer(331, 404, 70, "#152b3c", "Serif", 1120, { align: "center" }),
          team: layer(331, 916, 24, "#14532d", "Space", 1120, { align: "center" }),
          teamId: layer(340, 946, 17, "#475569", "Plex", 530, { align: "right" }),
          username: layer(910, 946, 17, "#475569", "Plex", 530, { align: "left" }),
          award: layer(331, 274, 42, "#152b3c", "Space", 1120, { align: "center", visible: false }),
        },
    customFields: pass
      ? []
      : [
          {
            id: "issue_date",
            mode: "dynamic",
            source: "credential.issued",
            x: 982,
            y: 1177,
            size: 15,
            width: 220,
            font: "Plex",
            color: "#1e293b",
            align: "left",
            visible: true,
          },
        ],
  };
}
function validateFieldLayer(f, width, height, label) {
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
  const x = integer(f.x, 0, width - 40, label + " x"),
    sz = integer(f.size, 8, 220, label + " font size");
  const out = {
    x,
    y: integer(f.y, 0, Math.max(0, height - sz), label + " y"),
    size: sz,
    width: integer(f.width, 40, width - x, label + " width"),
    font: f.font,
    color: f.color,
    align: ["left", "center", "right"].includes(f.align) ? f.align : "left",
    visible: f.visible !== false,
  };
  if (f.prefix !== undefined && String(f.prefix).length > 0) {
    out.prefix = String(f.prefix).slice(0, 60);
  }
  return out;
}
function validateCustomField(cf, width, height, index) {
  if (!cf || typeof cf !== "object") fail(400, "Invalid custom field.");
  const id = String(cf.id || "").trim();
  if (!/^[a-z0-9_-]{3,40}$/i.test(id))
    fail(400, `Custom field ${index + 1} needs a valid identifier.`);
  const mode = cf.mode === "static" ? "static" : cf.mode === "dynamic" ? "dynamic" : null;
  if (!mode) fail(400, "Custom field mode must be static or dynamic.");
  let text = "";
  let source = "";
  if (mode === "static") {
    text = String(cf.text || "").trim().slice(0, 120);
    if (!text) fail(400, `Custom static field ${index + 1} requires text.`);
  } else {
    source = String(cf.source || "");
    if (!DYNAMIC_SOURCES.includes(source))
      fail(400, `Custom dynamic field ${index + 1} uses an unsupported attribute.`);
  }
  const base = validateFieldLayer(cf, width, height, `Custom field ${index + 1}`);
  return {
    id,
    mode,
    ...(mode === "static" ? { text } : { source }),
    ...(base.prefix !== undefined ? { prefix: base.prefix } : {}),
    x: base.x,
    y: base.y,
    size: base.size,
    width: base.width,
    font: base.font,
    color: base.color,
    align: base.align,
    visible: base.visible,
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
  if (width !== d.width || height !== d.height) {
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
    120,
    Math.min(width, height) - 20,
    "QR size",
  );
  out.qr = {
    x: integer(input.qr.x, 0, width - size, "QR x"),
    y: integer(input.qr.y, 0, height - size, "QR y"),
    size,
    visible: input.qr.visible !== false,
  };
  if (input.logo !== undefined) {
    const logoSize = integer(
      input.logo.size,
      40,
      Math.min(width, height) - 20,
      "Team logo size",
    );
    out.logo = {
      x: integer(input.logo.x, 0, width - logoSize, "Team logo x"),
      y: integer(input.logo.y, 0, height - logoSize, "Team logo y"),
      size: logoSize,
      visible: input.logo.visible === true,
    };
  } else if (width !== d.width || height !== d.height) {
    const sx = width / d.width,
      sy = height / d.height,
      s = Math.min(sx, sy);
    const logoSize = Math.max(
      40,
      Math.min(Math.min(width, height) - 20, Math.round(d.logo.size * s)),
    );
    out.logo = {
      x: Math.max(0, Math.min(width - logoSize, Math.round(d.logo.x * sx))),
      y: Math.max(0, Math.min(height - logoSize, Math.round(d.logo.y * sy))),
      size: logoSize,
      visible: false,
    };
  }
  if (input.footer) {
    out.footer = validateFieldLayer(input.footer, width, height, "footer");
  } else if (width !== d.width || height !== d.height) {
    const sx = width / d.width,
      sy = height / d.height,
      s = Math.min(sx, sy);
    const fz = Math.max(8, Math.min(220, Math.round(d.footer.size * s)));
    const fx = Math.min(Math.max(0, Math.round(d.footer.x * sx)), width - 40);
    const fy = Math.min(Math.max(0, Math.round(d.footer.y * sy)), height - fz);
    const fw = Math.max(40, Math.min(width - fx, Math.round(d.footer.width * sx)));
    out.footer = { ...d.footer, x: fx, y: fy, size: fz, width: fw };
  }
  for (const k of Object.keys(d.fields)) {
    out.fields[k] = validateFieldLayer(input.fields[k], width, height, k);
  }
  if (input.customFields !== undefined) {
    if (!Array.isArray(input.customFields) || input.customFields.length > 12)
      fail(400, "Add up to 12 custom fields.");
    out.customFields = input.customFields.map((cf, i) =>
      validateCustomField(cf, width, height, i),
    );
  }
  return out;
}
function normalizeLayout(kind, layout) {
  const base = defaults(kind);
  const fields = {};
  for (const [k, fallback] of Object.entries(base.fields)) {
    fields[k] = { ...fallback, ...(layout?.fields?.[k] || {}) };
  }
  return {
    ...base,
    ...layout,
    paper: layout?.paper || base.paper,
    footer: { ...base.footer, ...(layout?.footer || {}) },
    qr: { ...base.qr, ...(layout?.qr || {}) },
    logo: { ...base.logo, ...(layout?.logo || {}) },
    fields,
    customFields: Array.isArray(layout?.customFields) ? layout.customFields : [],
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
      serialPrefix: kind === 'pass' ? 'PASS-' : undefined,
    };
    const saved=open(row.payload,'design/'+kind),old=saved.layout;
    if(old.edition===3)return {
      ...saved,
      awardTitle: saved.awardTitle || (kind === 'pass' ? 'PARTICIPANT CLEARANCE' : 'Certificate of participation'),
      serialPrefix: kind === 'pass' ? (saved.serialPrefix || 'PASS-') : undefined,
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
    serialPrefix: pass ? (d.serialPrefix || "PASS-") : undefined,
    custom: !!d.asset,
    background: d.asset
      ? "/api/designs?image=" + kind + "&v=" + encodeURIComponent(d.revision)
      : "/art/" + kind + "-template.jpg?print=4",
  };
}
export function createPassRecord(d, checkedIn = null) {
  const prefix = d?.serialPrefix || "PASS-";
  return {
    nonce: randomBytes(12).toString("base64url"),
    serial: prefix + randomBytes(5).toString("hex").toUpperCase(),
    issued: new Date().toISOString(),
    expires: new Date(Date.now() + 90 * 86400000).toISOString(),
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
export function certificateArtFile(awardType) {
  if (awardType === "first_place") return "certificate-1st.jpg";
  if (awardType === "second_place") return "certificate-2nd.jpg";
  if (awardType === "third_place") return "certificate-3rd.jpg";
  return "certificate-template.jpg";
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
  const file =
    kind === "certificate"
      ? certificateArtFile(d.awardType)
      : kind + "-template.jpg";
  return readStatic(join(assetRoot(), "art", file));
}
export const backgroundBytes = art;
export const teamLogoKey = (teamId) => "team-logo:" + teamId;
export const teamLogoUrl = (teamId, revision) =>
  "/api/teams?logo=1&team_id=" +
  encodeURIComponent(teamId) +
  "&v=" +
  encodeURIComponent(revision);
export async function teamLogoMeta(teamId) {
  if (!teamId) return null;
  return cached("team-logo:" + teamId, 30000, async () => {
    const row = take(
      await db
        .from("ar_designs")
        .select("*")
        .eq("id", teamLogoKey(teamId))
        .maybeSingle(),
    );
    if (!row) return null;
    try {
      const saved = open(row.payload, "team-logo/" + teamId);
      if (!saved?.asset || !saved?.mime) return null;
      return { ...saved, revision: row.revision };
    } catch {
      return null;
    }
  });
}
export async function teamLogoBytes(teamId) {
  const meta = await teamLogoMeta(teamId);
  if (!meta?.asset) return null;
  const bytes = await cached("asset:" + meta.asset, 120000, async () => {
    const blob = take(await db.storage.from(BUCKET).download(meta.asset));
    return openBytes(
      Buffer.from(await blob.arrayBuffer()),
      "team-logo-image/" + meta.asset,
    );
  });
  return { bytes, mime: meta.mime, asset: meta.asset, revision: meta.revision };
}
export async function saveTeamLogo(teamId, b) {
  const cur = await teamLogoMeta(teamId);
  if (b?.remove === true) {
    take(await db.from("ar_designs").delete().eq("id", teamLogoKey(teamId)));
    if (cur?.asset) {
      await db.storage.from(BUCKET).remove([cur.asset]);
    }
    invalidate("team-logo:" + teamId);
    invalidate("team:" + teamId);
    invalidatePrefix("scanner:");
    return { logo: "" };
  }
  if (!b?.image || typeof b.image !== "string")
    fail(400, "Choose a PNG or JPEG team logo to upload.");
  const bytes = Buffer.from(b.image, "base64");
  if (bytes.length < 32 || bytes.length > 800000)
    fail(400, "Use a PNG or JPEG team logo under 800 KB.");
  const isPng =
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47;
  const isJpg = bytes[0] === 0xff && bytes[1] === 0xd8;
  if (!isPng && !isJpg)
    fail(400, "Team logo must be a valid PNG or JPEG image.");
  const mime = isPng ? "image/png" : "image/jpeg";
  try {
    const p = await PDFDocument.create();
    const im = isPng ? await p.embedPng(bytes) : await p.embedJpg(bytes);
    if (im.width < 16 || im.height < 16 || im.width > 1024 || im.height > 1024)
      throw Error();
  } catch {
    fail(400, "The uploaded team logo image could not be verified.");
  }
  const path = "team-logos/" + teamId + "/" + randomUUID() + ".bin";
  take(
    await db.storage
      .from(BUCKET)
      .upload(path, sealBytes(bytes, "team-logo-image/" + path), {
        contentType: "application/octet-stream",
      }),
  );
  const revision = randomUUID();
  const payload = seal({ asset: path, mime, revision }, "team-logo/" + teamId);
  const saved = await db
    .from("ar_designs")
    .upsert({ id: teamLogoKey(teamId), revision, payload }, { onConflict: "id" })
    .select("id")
    .maybeSingle();
  if (saved.error || !saved.data) {
    await db.storage.from(BUCKET).remove([path]);
    if (saved.error) throw saved.error;
    fail(409, "Could not save team logo; please retry.");
  }
  if (cur?.asset && cur.asset !== path) {
    await db.storage.from(BUCKET).remove([cur.asset]);
  }
  invalidate("team-logo:" + teamId);
  invalidate("team:" + teamId);
  invalidatePrefix("scanner:");
  return { logo: teamLogoUrl(teamId, revision), revision };
}
export async function deleteTeamLogo(teamId) {
  const cur = await teamLogoMeta(teamId);
  await db.from("ar_designs").delete().eq("id", teamLogoKey(teamId));
  if (cur?.asset) {
    await db.storage.from(BUCKET).remove([cur.asset]);
  }
  invalidate("team-logo:" + teamId);
}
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
  let serialPrefix = cur.serialPrefix || 'PASS-';
  if (kind === 'pass') {
    serialPrefix = String(b.layout.serialPrefix ?? serialPrefix).trim().toUpperCase();
    if (!/^[A-Z0-9_-]{1,20}$/.test(serialPrefix)) fail(400, 'Pass ID prefix must be 1–20 letters, numbers, dashes or underscores.');
  }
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
    payload = seal({ layout, asset, enabled, awardTitle, serialPrefix }, "design/" + kind);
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
  return viewDesign(kind, { layout, asset, revision, enabled, awardTitle, serialPrefix });
}
const resolveDynamicAttribute = (source, person, code, ev, dates) => {
  switch (source) {
    case "participant.name": return person.name || "";
    case "participant.username": return person.username ? "@" + person.username : "";
    case "participant.year": return person.year ? "BTech Year " + person.year : "";
    case "credential.code": return code || "";
    case "credential.issued": return dates?.issued ? String(dates.issued).slice(0, 10) : "";
    case "team.name": return person.team || "";
    case "team.teamId": return person.teamId || "";
    case "team.college": return person.institution || "";
    case "team.track": return person.track || "";
    case "team.status": return person.status || "";
    case "event.title": return ev?.title || "Aarambh 2.0";
    case "event.day": return ev?.day || "";
    case "event.venue": return ev?.venue || "";
    case "event.organizer": return ev?.organizer || "";
    case "event.tagline": return ev?.tagline || "";
    default: return "";
  }
};
export const printValues = (person, title, layout = null) => {
  const f = layout?.fields || {};
  const idPrefix = f.teamId?.prefix !== undefined ? f.teamId.prefix : "TEAM ID  /  ";
  return {
    name: person.name || "",
    team: person.team || "",
    teamId: idPrefix + (person.teamId || ""),
    username: "@" + (person.username || "") + "   ·   BTECH " + (person.year || ""),
    award: title || "",
  };
};
export const certificatePDF=(person,title,url,code)=>printPDF('certificate',person,title,url,code);
export async function printPDF(kind, person, title, url, code, snapshot, dates = null, ev = null, logoData = null) {
  const d = snapshot || await design(kind),
    l = normalizeLayout(kind, d.layout),
    needEvent = (l.customFields || []).some((cf) => cf.visible !== false && cf.mode === "dynamic" && cf.source?.startsWith("event."));
  const eventData = ev || (needEvent ? await eventMeta() : null);
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(title);
  pdf.setCreator("Aarambh credential desk");
  const page = pdf.addPage([l.width, l.height]);
  const customFonts = (l.customFields || []).map((cf) => cf.font);
  const fontKeys = [...new Set([...Object.values(l.fields).map((f) => f.font), ...customFonts, l.footer?.font || "Plex", "Plex"])];
  const wantLogo = l.logo?.visible === true && (logoData || person.workspace);
  const [bgBytes, qr, resolvedLogo, ...fontBuffers] = await Promise.all([
    art(kind, d),
    l.qr.visible !== false
      ? QRCode.toBuffer(url, {
          type: "png",
          margin: 4,
          errorCorrectionLevel: "M",
          width: 700,
          color: { dark: "#102016", light: "#ffffff" },
        })
      : Promise.resolve(null),
    wantLogo
      ? (logoData ? Promise.resolve(logoData) : teamLogoBytes(person.workspace).catch(() => null))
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
  const values = printValues(person, title, l),
    fonts = embeddedFonts;
  if (kind === 'certificate' && !(snapshot ? d.layout.custom : d.asset) && d.layout.edition === 3) {
    values.award = title.replace(/^certificate\s+/i, '');
  }
  const drawLayer = (f, rawStr) => {
    if (!f || f.visible === false) return;
    const font = fonts[f.font] || fonts.Plex;
    const str = String(rawStr || "").replace(/[\x00-\x1f]/g, " ");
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
  if (resolvedLogo?.bytes && l.logo?.visible === true) {
    const logoImg =
      resolvedLogo.mime === "image/png"
        ? await pdf.embedPng(resolvedLogo.bytes)
        : await pdf.embedJpg(resolvedLogo.bytes);
    const scale = Math.min(
      l.logo.size / logoImg.width,
      l.logo.size / logoImg.height,
    );
    const dw = logoImg.width * scale;
    const dh = logoImg.height * scale;
    const dx = l.logo.x + (l.logo.size - dw) / 2;
    const dy = l.height - l.logo.y - l.logo.size + (l.logo.size - dh) / 2;
    page.drawImage(logoImg, { x: dx, y: dy, width: dw, height: dh });
  }
  const footPrefix = l.footer?.prefix || "";
  const footerText = (person.demo ? (kind === 'pass' ? 'DEMO / NOT FOR ADMISSION   ·   ' : 'SAMPLE ONLY / NOT AN AWARD   ·   ') : '') + footPrefix + code;
  drawLayer(l.footer, footerText);
  for (const cf of l.customFields || []) {
    if (cf.visible === false) continue;
    const val = cf.mode === "static"
      ? (cf.text || "")
      : (cf.prefix || "") + resolveDynamicAttribute(cf.source, person, code, eventData, dates);
    drawLayer(cf, val);
  }
  // Studio pixels are design units, not PDF points. Scale vectors, QR and trim together.
  page.scale((l.paper.widthMm*72/25.4)/l.width,(l.paper.heightMm*72/25.4)/l.height);
  pdf.catalog.getOrCreateViewerPreferences().setPrintScaling('None');
  return Buffer.from(await pdf.save());
}
