import db from "./db-client.js";
import { createHmac } from "node:crypto";
import { fail, take } from "./access.js";
import { open, seal, readTeam } from "./vault.js";
import { DEMO_ID } from "./portal-session.js";

// An immutable participant has exactly one authoritative, authenticated pointer.
// Historical signed PDFs are untouched, but no longer confer a current award.
export const awardTitles = Object.freeze({
  participation: "Certificate of Participation",
  first_place: "Certificate of Achievement — First Place",
  second_place: "Certificate of Achievement — Second Place",
  third_place: "Certificate of Achievement — Third Place",
  appreciation: "Certificate of Appreciation",
  merit: "Certificate of Merit",
});
export function chooseAward(body, fallback) {
  const kind = body.certificateType;
  if (kind === undefined) {
    return describeAward(fallback);
  }
  if (typeof kind === "string" && Object.hasOwn(awardTitles, kind))
    return { kind, title: awardTitles[kind] };
  if (kind !== "custom")
    fail(400, "Choose Participation, Appreciation, Merit, or Custom.");
  if (typeof body.customTitle !== "string")
    fail(400, "Enter a custom certificate title.");
  const title = body.customTitle.trim();
  if (!title || title.length > 150 || /[\u0000-\u001f\u007f]/.test(title))
    fail(400, "Use a single-line custom title of 1–150 characters.");
  return describeAward(title);
}
export function describeAward(title) {
  const key = String(title).trim().toLowerCase();
  const kind =
    Object.keys(awardTitles).find(
      (k) => awardTitles[k].toLowerCase() === key,
    ) || "custom";
  return { kind, title: kind === "custom" ? title : awardTitles[kind] };
}
export const slotId = (owner) =>
  createHmac("sha256", process.env.SUPABASE_SERVICE_ROLE_KEY)
    .update("aarambh/one-award/" + owner)
    .digest("hex");
export function slotRow(owner, certId) {
  const id = slotId(owner);
  return { id, cert_id: certId, proof: seal(certId, "award-slot/" + id) };
}
const verifiedSlot = (r) => {
  if (open(r.proof, "award-slot/" + r.id) !== r.cert_id)
    fail(503, "The award registry needs an integrity check.");
  return r;
};
// Legacy name-only records are matched only within their original encrypted team roster.
export async function ownersFor(rows, helpers) {
  const owners = new Map(),
    unknown = [];
  for (const row of rows) {
    const r = helpers.record(row);
    const owner =
      r.recipientId ||
      r.person?.id ||
      (DEMO_ID && row.team_id === DEMO_ID ? DEMO_ID : null);
    if (owner) owners.set(row.id, owner);
    else unknown.push([row, r]);
  }
  if (unknown.length) {
    const ids = [...new Set(unknown.map(([r]) => r.team_id))];
    const teams = new Map(
      take(
        await db.from("ar_teams").select("user_id,members").in("user_id", ids),
      ).map((raw) => [raw.user_id, readTeam(raw)]),
    );
    for (const [row, r] of unknown) {
      const members = teams.get(row.team_id)?.members || [];
      const matches = members.filter((m) => m.name === r.recipient);
      if (matches.length === 1) {
        const m = matches[0];
        if (m.id || m === members[0]) owners.set(row.id, m.id || row.team_id);
      }
    }
  }
  return owners;
}
async function fetchSlots(ids) {
  const map = new Map();
  for (let i = 0; i < ids.length; i += 75) {
    const rows = take(
      await db
        .from("ar_award_slots")
        .select("*")
        .in("id", ids.slice(i, i + 75)),
    );
    for (const r of rows) map.set(r.id, verifiedSlot(r));
  }
  return map;
}
export async function currentSlots(people, helpers) {
  const ids = [...new Set(people.map((p) => slotId(p.owner)))];
  if (!ids.length) return new Map();
  let slots = await fetchSlots(ids);
  const missing = people.filter((p) => !slots.has(slotId(p.owner)));
  if (!missing.length) return slots;
  // First access imports existing assignments without generating new documents or verification IDs.
  const teamIds = [...new Set(missing.map((p) => p.teamId))],
    needed = new Set(missing.map((p) => p.owner)),
    candidates = new Map(),
    key = await helpers.issuer();
  if (!key) return slots;
  for (let i = 0; i < teamIds.length; i += 50) {
    for (let offset = 0; ; offset += 200) {
      const raw = take(
        await db
          .from("ar_certs")
          .select("*")
          .in("team_id", teamIds.slice(i, i + 50))
          .order("created_at", { ascending: false })
          .order("id")
          .range(offset, offset + 199),
      );
      const rows = raw.filter(
        (r) => helpers.signed(r, key) && !helpers.record(r).singleAward,
      );
      const owners = await ownersFor(rows, helpers);
      for (const r of rows) {
        const owner = owners.get(r.id);
        if (!needed.has(owner)) continue;
        const prior = candidates.get(owner);
        if (!prior || (prior.revoked && !r.revoked)) candidates.set(owner, r);
      }
      if (raw.length < 200) break;
    }
  }
  if (candidates.size) {
    take(
      await db
        .from("ar_award_slots")
        .upsert(
          [...candidates].map(([owner, r]) => slotRow(owner, r.id)),
          { onConflict: "id", ignoreDuplicates: true },
        )
        .select("id"),
    );
    slots = await fetchSlots(ids);
  }
  return slots;
}
export async function currentRecords(rows, helpers, knownOwners) {
  const owners = knownOwners || (await ownersFor(rows, helpers));
  const people = rows
    .filter((r) => owners.has(r.id))
    .map((r) => ({ owner: owners.get(r.id), teamId: r.team_id }));
  const slots = await currentSlots(people, helpers);
  return new Set(
    rows
      .filter(
        (r) =>
          owners.has(r.id) &&
          slots.get(slotId(owners.get(r.id)))?.cert_id === r.id,
      )
      .map((r) => r.id),
  );
}
