import QRCode from "qrcode";
export type Field = {
  x: number;
  y: number;
  size: number;
  color: string;
  font: "Space" | "Plex" | "Jersey" | "Serif";
  align?:'left'|'center'|'right';
  width: number;
};
export type LayerKey = "name" | "team" | "teamId" | "username" | "award";
export type Layout = {
  edition?:number;enabled?:boolean;awardTitle?:string;
  width: number;
  height: number;
  paper:{label:string;widthMm:number;heightMm:number};
  footer:Field;
  qr: { x: number; y: number; size: number };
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
const image = (url: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () =>
      reject(new Error("The credential background could not be loaded."));
    im.src = url;
  });
export async function paint(
  canvas: HTMLCanvasElement,
  layout: Layout,
  p: Person,
  title: string,
  token: string,
  footer: string,
) {
  const off = document.createElement("canvas");
  off.width = layout.width;
  off.height = layout.height;
  const ctx = off.getContext("2d");
  if (!ctx) throw new Error("Canvas is unavailable in this browser.");
  const [bg, qr] = await Promise.all([
    image(layout.background),
    QRCode.toDataURL(token, {
      margin: 4,
      width: 650,
      errorCorrectionLevel: "M",
      color: { dark: "#102016", light: "#ffffff" },
    }).then(image),
  ]);
  await Promise.all(
    Object.values(layout.fields).map((f) =>
      document.fonts.load(
        `${f.font === "Space" ? "600" : "400"} ${f.size}px ${f.font==='Serif'?'AwardSerif':f.font}`,
      ),
    ),
  );
  ctx.drawImage(bg, 0, 0, off.width, off.height);
  const values = {
    name: p.name,
    team: p.team,
    teamId: "TEAM ID  /  " + p.teamId,
    username: "@" + p.username + "   ·   BTECH " + p.year,
    award: layout.paper.label==='A4 landscape'&&!layout.custom&&layout.edition===3?title.replace(/^certificate\s+/i,''):title,
  };
  for (const k of Object.keys(values) as LayerKey[]) {
    const f = layout.fields[k];
    const family=f.font==='Serif'?'AwardSerif':f.font;
    ctx.font = `${f.font === "Space" ? "600" : "400"} ${f.size}px ${family}`;
    ctx.fillStyle = f.color;
    ctx.textBaseline = "alphabetic";
    const ratio = Math.min(
      1,
      f.width / Math.max(1, ctx.measureText(values[k]).width),
    );
    ctx.font = `${f.font === "Space" ? "600" : "400"} ${f.size * ratio}px ${family}`;
    const x=f.x+(f.align==='center'?.5:f.align==='right'?1:0)*(f.width-ctx.measureText(values[k]).width);
    ctx.save();if(k==='name'&&layout.paper.label==='A4 landscape'&&!layout.custom){ctx.shadowColor=f.color+'70';ctx.shadowBlur=9;}
    ctx.fillText(values[k], x, f.y + f.size * ratio * 0.84);ctx.restore();
  }
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(qr, layout.qr.x, layout.qr.y, layout.qr.size, layout.qr.size);
  const fixed=layout.footer;ctx.font=`${fixed.size}px Plex`;
  const footerSize=fixed.size*Math.min(1,fixed.width/Math.max(1,ctx.measureText(footer).width));
  ctx.font=`${footerSize}px Plex`;ctx.fillStyle=fixed.color;
  ctx.fillText(footer,fixed.x,fixed.y+footerSize*.84);
  canvas.width = off.width;
  canvas.height = off.height;
  canvas.getContext("2d")!.drawImage(off, 0, 0);
}
// Canvas PNG defaults to screen density. Set pHYs so print software sees the CR80 trim.
export async function printPng(canvas:HTMLCanvasElement,layout:Layout){
  const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('Could not export the pass.')),'image/png'));
  const bytes=new Uint8Array(await blob.arrayBuffer()),source=new DataView(bytes.buffer);
  const chunk=new Uint8Array(21),v=new DataView(chunk.buffer);v.setUint32(0,9);chunk.set([112,72,89,115],4);
  v.setUint32(8,Math.round(canvas.width*1000/layout.paper.widthMm));v.setUint32(12,Math.round(canvas.height*1000/layout.paper.heightMm));chunk[16]=1;
  let crc=0xffffffff;for(const b of chunk.subarray(4,17)){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}v.setUint32(17,(crc^0xffffffff)>>>0);
  const parts:BlobPart[]=[bytes.slice(0,8)];for(let p=8;p<bytes.length;){const len=source.getUint32(p),end=p+len+12;const kind=String.fromCharCode(...bytes.subarray(p+4,p+8));if(kind!=='pHYs')parts.push(bytes.slice(p,end));if(kind==='IHDR')parts.push(chunk);p=end;}
  return new Blob(parts,{type:'image/png'});
}
export async function resizedBackground(
  file: File,
  width: number,
  height: number,
) {
  if (!["image/jpeg", "image/png"].includes(file.type) || file.size > 5000000)
    throw new Error("Choose a PNG or JPEG under 5 MB.");
  const url = URL.createObjectURL(file);
  try {
    const im = await image(url);
    const c = document.createElement("canvas");
    c.width = width;
    c.height = height;
    const g = c.getContext("2d")!;
    const z = Math.max(width / im.width, height / im.height);
    g.fillStyle = "#0c160f";
    g.fillRect(0, 0, width, height);
    g.drawImage(
      im,
      (width - im.width * z) / 2,
      (height - im.height * z) / 2,
      im.width * z,
      im.height * z,
    );
    const src = c.toDataURL("image/jpeg", 0.86);
    if (src.length > 1600000)
      throw new Error("Background is too detailed. Use a smaller image.");
    return src;
  } finally {
    URL.revokeObjectURL(url);
  }
}
