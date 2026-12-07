import db from "./db-client.js";
import { randomUUID } from "node:crypto";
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
const layer = (x, y, size, color, font, width) => ({
  x,
  y,
  size,
  color,
  font,
  width,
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
    // Fixed verification text has an independent safe band inside the printed frame.
    footer: pass ? layer(54,566,17,'#bfb0ab','Plex',830) : layer(106,1155,18,'#c5b9b3','Plex',1150),
    qr: {
      x: Math.min(w - size, coord("X", pass ? 704 : 1454, w)),
      y: Math.min(h - size, coord("Y", pass ? 274 : 813, h)),
      size,
    },
    fields: pass
      ? {
          name: layer(65, 326, 60, "#1c1113", "Serif", 565),
          team: layer(67, 417, 29, "#271313", "Space", 562),
          teamId: layer(54, 507, 18, "#cec1ba", "Plex", 335),
          username: layer(400, 507, 18, "#cec1ba", "Plex", 267),
          award: layer(54, 249, 18, "#d8cdc5", "Plex", 580),
        }
      : {
          name: {...layer(131, 535, 91, "#f3675e", "Serif", 1520),align:'center'},
          team: {...layer(191, 665, 38, "#d5cec8", "Serif", 1400),align:'center'},
          teamId: {...layer(188, 731, 19, "#afa6a1", "Plex", 670),align:'right'},
          username: layer(925, 731, 19, "#afa6a1", "Plex", 660),
          award: {...layer(191, 348, 48, "#f0e9df", "Serif", 1400),align:'center'},
        },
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
    const sx = width / d.width,
      sy = height / d.height,
      s = Math.min(sx, sy);
    const fz = Math.max(10, Math.min(40, Math.round(d.footer.size * s)));
    const fx = Math.min(Math.max(0, Math.round(d.footer.x * sx)), width - 40);
    const fy = Math.min(
      Math.max(0, Math.round(d.footer.y * sy)),
      height - fz,
    );
    const fw = Math.max(
      40,
      Math.min(width - fx, Math.round(d.footer.width * sx)),
    );
    out.footer = { ...d.footer, x: fx, y: fy, size: fz, width: fw };
  }
  const size = integer(
    input.qr.size,
    120,
    Math.min(width, height) - 20,
    "QR size",
  );
  out.qr = {
    size,
    x: integer(input.qr.x, 0, width - size, "QR x"),
    y: integer(input.qr.y, 0, height - size, "QR y"),
  };
  for (const k of Object.keys(d.fields)) {
    const f = input.fields[k];
    if (
      !f ||
      !Object.hasOwn(fontFiles, f.font) ||
      !/^#[a-f0-9]{6}$/i.test(f.color)
    )
      fail(400, "Choose a supported font and a six-digit text colour.");
    const x = integer(f.x, 0, width - 40, k + " x"),
      sz = integer(f.size, 10, 150, k + " font size");
    out.fields[k] = {
      x,
      y: integer(f.y, 0, height - sz, k + " y"),
      size: sz,
      width: integer(f.width, 40, width - x, k + " width"),
      font: f.font,
      color: f.color,
      ...(f.align&&['left','center','right'].includes(f.align)?{align:f.align}:{}),
    };
  }
  return out;
}
export async function design(kind) {
  if (!kinds.includes(kind)) fail(400, "Unknown design type.");
  return cached("design:" + kind, 30000, async () => {
    const row = take(
      await db.from("ar_designs").select("*").eq("id", kind).maybeSingle(),
    );
    const base=defaults(kind);
    if(!row)return {layout:base,asset:null,revision:'',enabled:false,awardTitle:'Certificate of participation'};
    const saved=open(row.payload,'design/'+kind),old=saved.layout;
    if(old.edition===3)return {...saved,layout:{...old,paper:old.paper||base.paper,footer:old.footer||base.footer},revision:row.revision};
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
  return {
    ...d.layout,
    revision: d.revision,
    enabled:kind==='pass'?(d.enabled??!!d.revision):undefined,
    awardTitle:kind==='certificate'?(d.awardTitle||'Certificate of participation'):undefined,
    custom: !!d.asset,
    background: d.asset
      ? "/api/designs?image=" + kind + "&v=" + encodeURIComponent(d.revision)
      : "/art/" + kind + "-template.jpg?print=3",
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
  const awardTitle=String(b.layout.awardTitle??cur.awardTitle??'Certificate of participation').trim();
  if(!awardTitle||awardTitle.length>150)fail(400,'Set an award title of 1–150 characters.');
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
    payload = seal({ layout, asset,enabled,awardTitle }, "design/" + kind);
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
  return viewDesign(kind, { layout, asset, revision,enabled,awardTitle });
}
export const printValues = (person, title) => ({
  name: person.name,
  team: person.team,
  teamId: "TEAM ID  /  " + person.teamId,
  username: "@" + person.username + "   ·   BTECH " + person.year,
  award: title,
});
export const certificatePDF=(person,title,url,code)=>printPDF('certificate',person,title,url,code);
export async function printPDF(kind,person, title, url, code, snapshot) {
  const d = snapshot||await design(kind),
    l = d.layout,
    pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(title);
  pdf.setCreator("Aarambh credential desk");
  const page = pdf.addPage([l.width, l.height]);
  const fontKeys = [...new Set([...Object.values(l.fields).map((f) => f.font), "Plex"])];
  const [bgBytes, qr, ...fontBuffers] = await Promise.all([
    art(kind, d),
    QRCode.toBuffer(url, {
      type: "png",
      margin: 4,
      errorCorrectionLevel: "M",
      width: 700,
      color: { dark: "#102016", light: "#ffffff" },
    }),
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
  const values = printValues(person, title),
    fonts = embeddedFonts;
  if(kind==='certificate'&&!(snapshot?d.layout.custom:d.asset)&&d.layout.edition===3)values.award=title.replace(/^certificate\s+/i,'');
  for (const [k, f] of Object.entries(l.fields)) {
    const font = fonts[f.font];
    const str = values[k].replace(/[\x00-\x1f]/g, " ");
    const size = Math.min(
      f.size,
      f.width / Math.max(0.1, font.widthOfTextAtSize(str, 1)),
    );
    const c = f.color
      .slice(1)
      .match(/../g)
      .map((s) => parseInt(s, 16) / 255);
    page.drawText(str, {
      x: f.x+(f.align==='center'?.5:f.align==='right'?1:0)*(f.width-font.widthOfTextAtSize(str,size)),
      y: l.height - f.y - size * 0.84,
      size,
      font,
      color: rgb(...c),
    });
  }
  page.drawImage(await pdf.embedPng(qr), {
    x: l.qr.x,
    y: l.height - l.qr.y - l.qr.size,
    width: l.qr.size,
    height: l.qr.size,
  });
  const foot = fonts.Plex;
  const footer=(person.demo?(kind==='pass'?'DEMO / NOT FOR ADMISSION   ·   ':'SAMPLE ONLY / NOT AN AWARD   ·   '):'')+code;
  const f=l.footer,fs=Math.min(f.size,f.width/Math.max(.1,foot.widthOfTextAtSize(footer,1)));
  const ink=f.color.slice(1).match(/../g).map(v=>parseInt(v,16)/255);
  page.drawText(footer,{x:f.x,y:l.height-f.y-fs*.84,font:foot,size:fs,color:rgb(...ink)});
  // Studio pixels are design units, not PDF points. Scale vectors, QR and trim together.
  page.scale((l.paper.widthMm*72/25.4)/l.width,(l.paper.heightMm*72/25.4)/l.height);
  pdf.catalog.getOrCreateViewerPreferences().setPrintScaling('None');
  return Buffer.from(await pdf.save());
}
