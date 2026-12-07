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
  format?: string;
  shadow?: boolean;
  uppercase?: boolean;
};
export type LayerKey =
  | "name"
  | "team"
  | "teamId"
  | "username"
  | "award"
  | "institution"
  | "track";
export type SelectableLayer = "qr" | LayerKey | "footer";
export type QRConfig = {
  x: number;
  y: number;
  size: number;
  visible?: boolean;
  dark?: string;
  light?: string;
  margin?: number;
};
export type Layout = {
  edition?: number;
  enabled?: boolean;
  awardTitle?: string;
  demoTitle?: string;
  serialPrefix?: string;
  serialLength?: number;
  validDays?: number;
  proofFooter?: string;
  width: number;
  height: number;
  paper: { label: string; widthMm: number; heightMm: number };
  footer: Field;
  qr: QRConfig;
  fields: Record<LayerKey, Field>;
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

const cachedQR = (token: string, dark = "#102016", light = "#ffffff", margin = 4) => {
  const key = `${token}|${dark}|${light}|${margin}`;
  let p = qrCache.get(key);
  if (!p) {
    p = QRCode.toDataURL(token, {
      margin,
      width: 650,
      errorCorrectionLevel: "M",
      color: { dark, light },
    })
      .then(loadImage)
      .catch((err) => {
        qrCache.delete(key);
        throw err;
      });
    if (qrCache.size > 40) {
      const first = qrCache.keys().next().value;
      if (first) qrCache.delete(first);
    }
    qrCache.set(key, p);
  }
  return p;
};

async function ensureFonts(layout: Layout) {
  const missing: Promise<FontFace[]>[] = [];
  const allFields = [...Object.values(layout.fields), layout.footer].filter(Boolean);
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

const resolveTemplate = (
  tpl: string | undefined,
  fallback: string,
  ctx: Record<string, string>,
) => {
  const raw = tpl !== undefined && tpl !== null && tpl.length > 0 ? tpl : fallback;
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

export async function paint(
  canvas: HTMLCanvasElement,
  layout: Layout,
  p: Person,
  title: string,
  token: string,
  footer: string,
  dates?: { issued?: string; expires?: string },
) {
  const off = document.createElement("canvas");
  off.width = layout.width;
  off.height = layout.height;
  const ctx = off.getContext("2d");
  if (!ctx) throw new Error("Canvas is unavailable in this browser.");
  const qrOn = layout.qr.visible !== false;
  const [bg, qr] = await Promise.all([
    cachedImage(layout.background),
    qrOn
      ? cachedQR(
          token,
          layout.qr.dark || "#102016",
          layout.qr.light || "#ffffff",
          layout.qr.margin ?? 4,
        )
      : Promise.resolve(null),
    ensureFonts(layout),
  ]);
  ctx.drawImage(bg, 0, 0, off.width, off.height);
  const templateCtx = {
    name: p.name || "",
    team: p.team || "",
    teamId: p.teamId || "",
    username: p.username || "",
    year: String(p.year || ""),
    institution: p.institution || "",
    track: p.track || "",
    title: title || "",
    code: footer || "",
    issued: dates?.issued ? String(dates.issued).slice(0, 10) : "",
    expires: dates?.expires ? String(dates.expires).slice(0, 10) : "",
  };
  const awardText = resolveTemplate(layout.fields.award?.format, "{title}", templateCtx);
  const legacyStripAward =
    layout.paper.label === "A4 landscape" &&
    !layout.custom &&
    layout.edition === 3 &&
    (!layout.fields.award?.format || layout.fields.award.format === "{title}");
  const values: Record<LayerKey, string> = {
    name: resolveTemplate(layout.fields.name?.format, "{name}", templateCtx),
    team: resolveTemplate(layout.fields.team?.format, "{team}", templateCtx),
    teamId: resolveTemplate(layout.fields.teamId?.format, "TEAM ID  /  {teamId}", templateCtx),
    username: resolveTemplate(
      layout.fields.username?.format,
      "@{username}   ·   BTECH {year}",
      templateCtx,
    ),
    award: legacyStripAward
      ? awardText.replace(/^certificate\s+/i, "")
      : awardText,
    institution: resolveTemplate(
      layout.fields.institution?.format,
      "{institution}",
      templateCtx,
    ),
    track: resolveTemplate(layout.fields.track?.format, "{track}", templateCtx),
  };

  const drawTextLayer = (f: Field | undefined, rawText: string, legacyNameGlow = false) => {
    if (!f || f.visible === false) return;
    const textVal = f.uppercase ? rawText.toUpperCase() : rawText;
    if (!textVal) return;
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
    if (f.shadow) {
      ctx.shadowColor = "rgba(0, 0, 0, 0.52)";
      ctx.shadowOffsetX = Math.max(1, Math.round(f.size * ratio * 0.03));
      ctx.shadowOffsetY = Math.max(1, Math.round(f.size * ratio * 0.03));
      ctx.shadowBlur = Math.max(3, Math.round(f.size * ratio * 0.08));
    } else if (legacyNameGlow) {
      ctx.shadowColor = f.color + "70";
      ctx.shadowBlur = 9;
    }
    ctx.fillText(textVal, x, f.y + f.size * ratio * 0.84);
    ctx.restore();
  };

  for (const k of Object.keys(values) as LayerKey[]) {
    const f = layout.fields[k];
    const legacyGlow =
      k === "name" &&
      layout.paper.label === "A4 landscape" &&
      !layout.custom &&
      f?.shadow === undefined;
    drawTextLayer(f, values[k], legacyGlow);
  }
  if (qr && qrOn) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(qr, layout.qr.x, layout.qr.y, layout.qr.size, layout.qr.size);
  }
  const footText = resolveTemplate(layout.footer?.format, "{code}", templateCtx);
  drawTextLayer(layout.footer, footText);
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
    60,
    Math.min(Math.min(width, height) - 10, Math.round(current.qr.size * s)),
  );
  const qr = {
    ...current.qr,
    size: qrSize,
    x: Math.max(0, Math.min(width - qrSize, Math.round(current.qr.x * sx))),
    y: Math.max(0, Math.min(height - qrSize, Math.round(current.qr.y * sy))),
  };
  const fields = {} as Record<LayerKey, Field>;
  for (const k of Object.keys(current.fields) as LayerKey[]) {
    const f = current.fields[k];
    if (!f) continue;
    const size = Math.max(8, Math.min(220, Math.round(f.size * s)));
    const x = Math.max(0, Math.min(width - 20, Math.round(f.x * sx)));
    const y = Math.max(0, Math.min(height - size, Math.round(f.y * sy)));
    const w = Math.max(20, Math.min(width - x, Math.round(f.width * sx)));
    fields[k] = { ...f, x, y, size, width: w };
  }
  const fz = Math.max(8, Math.min(220, Math.round(current.footer.size * s)));
  const fx = Math.max(0, Math.min(width - 20, Math.round(current.footer.x * sx)));
  const fy = Math.max(0, Math.min(height - fz, Math.round(current.footer.y * sy)));
  const fw = Math.max(20, Math.min(width - fx, Math.round(current.footer.width * sx)));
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
    fields,
    footer: { ...current.footer, x: fx, y: fy, size: fz, width: fw },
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
