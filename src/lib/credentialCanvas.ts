import QRCode from "qrcode";
export type Field = {
  x: number;
  y: number;
  size: number;
  color: string;
  font: "Space" | "Plex" | "Jersey" | "Serif";
  align?: "left" | "center" | "right";
  width: number;
  visible?: boolean;
  prefix?: string;
};
export type LayerKey = "name" | "team" | "teamId" | "username" | "award";
export type DynamicSource =
  | "participant.name"
  | "participant.username"
  | "participant.year"
  | "credential.code"
  | "credential.issued"
  | "team.name"
  | "team.teamId"
  | "team.college"
  | "team.track"
  | "team.status"
  | "event.title"
  | "event.day"
  | "event.venue"
  | "event.organizer"
  | "event.tagline";
export type CustomField = Field & {
  id: string;
  mode: "static" | "dynamic";
  text?: string;
  source?: DynamicSource;
};
export type SelectableLayer = "qr" | "logo" | LayerKey | "footer" | string;
export type EventMeta = {
  title: string;
  day: string;
  venue: string;
  organizer: string;
  tagline: string;
};
export type Layout = {
  edition?: number;
  enabled?: boolean;
  awardTitle?: string;
  serialPrefix?: string;
  width: number;
  height: number;
  paper: { label: string; widthMm: number; heightMm: number };
  footer: Field;
  qr: { x: number; y: number; size: number; visible?: boolean };
  logo?: { x: number; y: number; size: number; visible?: boolean };
  fields: Record<LayerKey, Field>;
  customFields?: CustomField[];
  background: string;
  revision: string;
  custom: boolean;
};
export type Person = {
  id: string;
  name: string;
  year: string;
  username: string;
  team: string;
  teamId: string;
  workspace: string;
  institution: string;
  track: string;
  status?: string;
  teamLogo?: string;
  demo: boolean;
};
export type Pass = {
  person: Person;
  serial: string;
  issued: string;
  expires: string;
  checkedIn: string | null;
  token: string;
  layout: Layout;
  event?: EventMeta;
};

const imageCache = new Map<string, Promise<HTMLImageElement>>();
const qrCache = new Map<string, Promise<HTMLImageElement>>();
const loadedFonts = new Set<string>();

const loadImage = (url: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const im = new Image();
    im.decoding = "async";
    im.onload = () => resolve(im);
    im.onerror = () =>
      reject(new Error("The credential background could not be loaded."));
    im.src = url;
  });

const cachedImage = (url: string) => {
  if (url.startsWith("data:") || url.startsWith("blob:")) return loadImage(url);
  let p = imageCache.get(url);
  if (!p) {
    p = loadImage(url).catch((err) => {
      imageCache.delete(url);
      throw err;
    });
    imageCache.set(url, p);
  }
  return p;
};

const cachedQR = (token: string) => {
  let p = qrCache.get(token);
  if (!p) {
    p = QRCode.toDataURL(token, {
      margin: 4,
      width: 650,
      errorCorrectionLevel: "M",
      color: { dark: "#102016", light: "#ffffff" },
    })
      .then(loadImage)
      .catch((err) => {
        qrCache.delete(token);
        throw err;
      });
    if (qrCache.size > 40) {
      const first = qrCache.keys().next().value;
      if (first) qrCache.delete(first);
    }
    qrCache.set(token, p);
  }
  return p;
};

async function ensureFonts(layout: Layout) {
  const missing: Promise<FontFace[]>[] = [];
  const allFields = [
    ...Object.values(layout.fields),
    ...(layout.customFields || []),
    layout.footer,
  ].filter(Boolean);
  for (const f of allFields) {
    const family = f.font === "Serif" ? "AwardSerif" : f.font;
    const descriptor = `${f.font === "Space" ? "600" : "400"} ${f.size}px ${family}`;
    if (!loadedFonts.has(descriptor)) {
      missing.push(
        document.fonts.load(descriptor).then((faces) => {
          loadedFonts.add(descriptor);
          return faces;
        }),
      );
    }
  }
  if (missing.length) await Promise.all(missing);
}

export function resolveDynamicAttribute(
  source: DynamicSource | undefined,
  person: Person,
  code: string,
  ev?: EventMeta,
  dates?: { issued?: string; expires?: string },
): string {
  switch (source) {
    case "participant.name":
      return person.name || "";
    case "participant.username":
      return person.username ? "@" + person.username : "";
    case "participant.year":
      return person.year ? "BTech Year " + person.year : "";
    case "credential.code":
      return code || "";
    case "credential.issued":
      return dates?.issued ? String(dates.issued).slice(0, 10) : "";
    case "team.name":
      return person.team || "";
    case "team.teamId":
      return person.teamId || "";
    case "team.college":
      return person.institution || "";
    case "team.track":
      return person.track || "";
    case "team.status":
      return person.status || "";
    case "event.title":
      return ev?.title || "Aarambh 2.0";
    case "event.day":
      return ev?.day || "";
    case "event.venue":
      return ev?.venue || "";
    case "event.organizer":
      return ev?.organizer || "";
    case "event.tagline":
      return ev?.tagline || "";
    default:
      return "";
  }
}

export async function paint(
  canvas: HTMLCanvasElement,
  layout: Layout,
  p: Person,
  title: string,
  token: string,
  footer: string,
  dates?: { issued?: string; expires?: string },
  ev?: EventMeta,
  options?: { previewLogoPlaceholder?: boolean },
) {
  const off = document.createElement("canvas");
  off.width = layout.width;
  off.height = layout.height;
  const ctx = off.getContext("2d");
  if (!ctx) throw new Error("Canvas is unavailable in this browser.");
  const qrOn = layout.qr.visible !== false;
  const logoOn = layout.logo?.visible === true;
  const [bg, qr, logoImg] = await Promise.all([
    cachedImage(layout.background),
    qrOn ? cachedQR(token) : Promise.resolve(null),
    logoOn && p.teamLogo
      ? cachedImage(p.teamLogo).catch(() => null)
      : Promise.resolve(null),
    ensureFonts(layout),
  ]);
  ctx.drawImage(bg, 0, 0, off.width, off.height);
  const idPrefix =
    layout.fields.teamId?.prefix !== undefined
      ? layout.fields.teamId.prefix
      : "TEAM ID  /  ";
  const values: Record<LayerKey, string> = {
    name: p.name,
    team: p.team,
    teamId: idPrefix + p.teamId,
    username: "@" + p.username + "   ·   BTECH " + p.year,
    award:
      layout.paper.label === "A4 landscape" &&
      !layout.custom &&
      layout.edition === 3
        ? title.replace(/^certificate\s+/i, "")
        : title,
  };

  const drawTextLayer = (f: Field | undefined, textVal: string, glow = false) => {
    if (!f || f.visible === false || !textVal) return;
    const family = f.font === "Serif" ? "AwardSerif" : f.font;
    const weight = f.font === "Space" ? "600" : "400";
    ctx.font = `${weight} ${f.size}px ${family}`;
    ctx.fillStyle = f.color;
    ctx.textBaseline = "alphabetic";
    const ratio = Math.min(
      1,
      f.width / Math.max(1, ctx.measureText(textVal).width),
    );
    ctx.font = `${weight} ${f.size * ratio}px ${family}`;
    const x =
      f.x +
      (f.align === "center" ? 0.5 : f.align === "right" ? 1 : 0) *
        (f.width - ctx.measureText(textVal).width);
    ctx.save();
    if (glow) {
      ctx.shadowColor = f.color + "70";
      ctx.shadowBlur = 9;
    }
    ctx.fillText(textVal, x, f.y + f.size * ratio * 0.84);
    ctx.restore();
  };

  for (const k of Object.keys(values) as LayerKey[]) {
    const f = layout.fields[k];
    const glow =
      k === "name" &&
      layout.paper.label === "A4 landscape" &&
      !layout.custom;
    drawTextLayer(f, values[k], glow);
  }
  if (qr && qrOn) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(qr, layout.qr.x, layout.qr.y, layout.qr.size, layout.qr.size);
  }
  if (logoOn && layout.logo) {
    const { x: lx, y: ly, size: ls } = layout.logo;
    if (logoImg && logoImg.width > 0 && logoImg.height > 0) {
      const scale = Math.min(ls / logoImg.width, ls / logoImg.height);
      const dw = logoImg.width * scale;
      const dh = logoImg.height * scale;
      const dx = lx + (ls - dw) / 2;
      const dy = ly + (ls - dh) / 2;
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(logoImg, dx, dy, dw, dh);
      ctx.restore();
    } else if (options?.previewLogoPlaceholder) {
      ctx.save();
      ctx.fillStyle = "rgba(185, 247, 128, 0.08)";
      ctx.strokeStyle = "rgba(185, 247, 128, 0.72)";
      ctx.lineWidth = Math.max(2, Math.round(ls * 0.02));
      ctx.setLineDash([Math.max(4, Math.round(ls * 0.06)), Math.max(3, Math.round(ls * 0.04))]);
      ctx.fillRect(lx, ly, ls, ls);
      ctx.strokeRect(lx, ly, ls, ls);
      ctx.setLineDash([]);
      ctx.fillStyle = "#b9f780";
      ctx.font = `600 ${Math.max(10, Math.round(ls * 0.13))}px Plex`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("TEAM LOGO", lx + ls / 2, ly + ls / 2, ls * 0.86);
      ctx.restore();
    }
  }
  const footText = (layout.footer?.prefix || "") + footer;
  drawTextLayer(layout.footer, footText);
  for (const cf of layout.customFields || []) {
    if (cf.visible === false) continue;
    const val =
      cf.mode === "static"
        ? cf.text || ""
        : (cf.prefix || "") +
          resolveDynamicAttribute(cf.source, p, footer, ev, dates);
    drawTextLayer(cf, val);
  }
  canvas.width = off.width;
  canvas.height = off.height;
  canvas.getContext("2d")!.drawImage(off, 0, 0);
}

// Canvas PNG defaults to screen density. Set pHYs so print software sees the trim.
export async function printPng(canvas: HTMLCanvasElement, layout: Layout) {
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Could not export the pass."))),
      "image/png",
    ),
  );
  const bytes = new Uint8Array(await blob.arrayBuffer()),
    source = new DataView(bytes.buffer);
  const chunk = new Uint8Array(21),
    v = new DataView(chunk.buffer);
  v.setUint32(0, 9);
  chunk.set([112, 72, 89, 115], 4);
  v.setUint32(8, Math.round((canvas.width * 1000) / layout.paper.widthMm));
  v.setUint32(12, Math.round((canvas.height * 1000) / layout.paper.heightMm));
  chunk[16] = 1;
  let crc = 0xffffffff;
  for (const b of chunk.subarray(4, 17)) {
    crc ^= b;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  v.setUint32(17, (crc ^ 0xffffffff) >>> 0);
  const parts: BlobPart[] = [bytes.slice(0, 8)];
  for (let p = 8; p < bytes.length; ) {
    const len = source.getUint32(p),
      end = p + len + 12;
    const kind = String.fromCharCode(...bytes.subarray(p + 4, p + 8));
    if (kind !== "pHYs") parts.push(bytes.slice(p, end));
    if (kind === "IHDR") parts.push(chunk);
    p = end;
  }
  return new Blob(parts, { type: "image/png" });
}

export function scaleLayoutToSize(
  current: Layout,
  width: number,
  height: number,
  kind: "pass" | "certificate",
): Layout {
  const sx = width / current.width,
    sy = height / current.height,
    s = Math.min(sx, sy);
  const qrSize = Math.max(
    120,
    Math.min(Math.min(width, height) - 20, Math.round(current.qr.size * s)),
  );
  const qr = {
    visible: current.qr.visible !== false,
    size: qrSize,
    x: Math.max(0, Math.min(width - qrSize, Math.round(current.qr.x * sx))),
    y: Math.max(0, Math.min(height - qrSize, Math.round(current.qr.y * sy))),
  };
  const baseLogo = current.logo || {
    x: kind === "pass" ? 820 : 100,
    y: kind === "pass" ? 54 : 530,
    size: kind === "pass" ? 136 : 148,
    visible: kind === "certificate",
  };
  const logoSize = Math.max(
    40,
    Math.min(Math.min(width, height) - 20, Math.round(baseLogo.size * s)),
  );
  const logo = {
    visible: baseLogo.visible === true,
    size: logoSize,
    x: Math.max(0, Math.min(width - logoSize, Math.round(baseLogo.x * sx))),
    y: Math.max(0, Math.min(height - logoSize, Math.round(baseLogo.y * sy))),
  };
  const scaleBox = (f: Field) => {
    const size = Math.max(8, Math.min(220, Math.round(f.size * s)));
    const x = Math.max(0, Math.min(width - 40, Math.round(f.x * sx)));
    const y = Math.max(0, Math.min(height - size, Math.round(f.y * sy)));
    const w = Math.max(40, Math.min(width - x, Math.round(f.width * sx)));
    return { ...f, x, y, size, width: w };
  };
  const fields = {} as Record<LayerKey, Field>;
  for (const k of Object.keys(current.fields) as LayerKey[]) {
    const f = current.fields[k];
    if (f) fields[k] = scaleBox(f);
  }
  const customFields = (current.customFields || []).map((cf) => ({
    ...cf,
    ...scaleBox(cf),
  }));
  const scaledFooter = scaleBox(current.footer);
  const maxMm = kind === "pass" ? 85.6 : 297;
  const paper = {
    label: kind === "pass" ? "Custom pass" : "Custom certificate",
    widthMm:
      width >= height ? maxMm : Number(((maxMm * width) / height).toFixed(2)),
    heightMm:
      height >= width ? maxMm : Number(((maxMm * height) / width).toFixed(2)),
  };
  return {
    ...current,
    width,
    height,
    paper,
    qr,
    logo,
    fields,
    customFields,
    footer: scaledFooter,
  };
}

export async function adaptiveBackground(
  file: File,
  kind: "pass" | "certificate",
  current: Layout,
) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 8000000)
    throw new Error("Choose a PNG, JPEG, or WebP image under 8 MB.");
  const url = URL.createObjectURL(file);
  try {
    const im = await loadImage(url);
    const maxEdge = kind === "pass" ? 1600 : 2000;
    const minEdge = 380;
    let scale = 1;
    const longest = Math.max(im.width, im.height);
    const shortest = Math.min(im.width, im.height);
    if (longest > maxEdge) scale = maxEdge / longest;
    else if (shortest < minEdge) scale = Math.min(minEdge / shortest, maxEdge / longest);
    const width = Math.max(360, Math.min(2800, Math.round(im.width * scale)));
    const height = Math.max(360, Math.min(2800, Math.round(im.height * scale)));
    const c = document.createElement("canvas");
    c.width = width;
    c.height = height;
    const g = c.getContext("2d")!;
    g.fillStyle = "#0c160f";
    g.fillRect(0, 0, width, height);
    g.drawImage(im, 0, 0, width, height);
    let src = "";
    for (const q of [0.88, 0.8, 0.72, 0.62]) {
      src = c.toDataURL("image/jpeg", q);
      if (src.length <= 1900000) break;
    }
    if (src.length > 1900000)
      throw new Error("Background is too detailed. Use a smaller image.");
    const adapted = scaleLayoutToSize(current, width, height, kind);
    return { ...adapted, custom: true, background: src };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function adaptiveTeamLogo(file: File): Promise<{
  image: string;
  mime: "image/png" | "image/jpeg";
  dataUrl: string;
}> {
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
    file.size > 5000000
  ) {
    throw new Error("Choose a PNG, JPEG, or WebP logo under 5 MB.");
  }
  const url = URL.createObjectURL(file);
  try {
    const im = await loadImage(url);
    const maxEdge = 512;
    const scale = Math.min(1, maxEdge / Math.max(im.width, im.height));
    const width = Math.max(32, Math.min(512, Math.round(im.width * scale)));
    const height = Math.max(32, Math.min(512, Math.round(im.height * scale)));
    const c = document.createElement("canvas");
    c.width = width;
    c.height = height;
    const g = c.getContext("2d")!;
    g.clearRect(0, 0, width, height);
    g.drawImage(im, 0, 0, width, height);
    let mime: "image/png" | "image/jpeg" =
      file.type === "image/jpeg" ? "image/jpeg" : "image/png";
    let dataUrl =
      mime === "image/png"
        ? c.toDataURL("image/png")
        : c.toDataURL("image/jpeg", 0.9);
    if (dataUrl.split(",")[1].length * 0.75 > 760000) {
      mime = "image/jpeg";
      for (const q of [0.88, 0.78, 0.65]) {
        dataUrl = c.toDataURL("image/jpeg", q);
        if (dataUrl.split(",")[1].length * 0.75 <= 760000) break;
      }
    }
    const base64 = dataUrl.split(",")[1];
    if (base64.length * 0.75 > 780000) {
      throw new Error("Logo image is too large. Use a simpler image.");
    }
    return { image: base64, mime, dataUrl };
  } finally {
    URL.revokeObjectURL(url);
  }
}
