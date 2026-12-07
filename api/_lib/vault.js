import {
  hkdfSync,
  randomBytes,
  createCipheriv,
  createDecipheriv,
} from "node:crypto";
// Purpose-separated encryption stays server-side. The authenticated context binds each value to its row and field.
let cachedSecret = "";
let cachedKey = null;
function key() {
  const secret = `${process.env.NEXT_PUBLIC_SUPABASE_URL || ""}:${process.env.SUPABASE_SERVICE_ROLE_KEY || ""}`;
  if (cachedKey && cachedSecret === secret) return cachedKey;
  cachedKey = Buffer.from(
    hkdfSync(
      "sha256",
      process.env.SUPABASE_SERVICE_ROLE_KEY,
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      "aarambh/records/aes-gcm/v1",
      32,
    ),
  );
  cachedSecret = secret;
  return cachedKey;
}
export function seal(value, context) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  c.setAAD(Buffer.from(context));
  const ciphertext = Buffer.concat([
    c.update(JSON.stringify(value)),
    c.final(),
  ]);
  return (
    "v1." +
    Buffer.concat([iv, c.getAuthTag(), ciphertext]).toString("base64url")
  );
}
export function sealBytes(bytes,context){
  const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key(),iv);c.setAAD(Buffer.from(context));
  const data=Buffer.concat([c.update(bytes),c.final()]);return Buffer.concat([Buffer.from('ARV1'),iv,c.getAuthTag(),data]);
}
export function openBytes(bytes,context){
  const b=Buffer.from(bytes);if(b.length<32||b.subarray(0,4).toString()!=='ARV1')throw Error('Invalid encrypted file.');
  const c=createDecipheriv('aes-256-gcm',key(),b.subarray(4,16));c.setAAD(Buffer.from(context));c.setAuthTag(b.subarray(16,32));return Buffer.concat([c.update(b.subarray(32)),c.final()]);
}
export function open(value, context) {
  if (typeof value !== "string" || !value.startsWith("v1."))
    throw new Error("Unverified record");
  const b = Buffer.from(value.slice(3), "base64url");
  if(b.length<29||b.toString('base64url')!==value.slice(3))throw new Error('Unverified record encoding');
  const c = createDecipheriv("aes-256-gcm", key(), b.subarray(0, 12));
  c.setAAD(Buffer.from(context));
  c.setAuthTag(b.subarray(12, 28));
  return JSON.parse(
    Buffer.concat([c.update(b.subarray(28)), c.final()]).toString(),
  );
}
export function storeTeam(row, id) {
  const copy = { ...row };
  for (const field of [
    "name",
    "email",
    "college",
    "members",
    "project",
    "deck",
    "video",
    "status",
  ])
    if (Object.hasOwn(copy, field))
      copy[field] = seal(copy[field], "team/" + id + "/" + field);
  return copy;
}
export function readTeam(row) {
  const copy = { ...row };
  for (const field of [
    "name",
    "email",
    "college",
    "members",
    "project",
    "deck",
    "video",
    "status",
  ])
    if (Object.hasOwn(copy, field))
      copy[field] = open(copy[field], "team/" + row.user_id + "/" + field);
  return copy;
}
