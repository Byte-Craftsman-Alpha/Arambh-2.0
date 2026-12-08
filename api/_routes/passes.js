import db from "../_lib/db-client.js";
import { randomUUID } from "node:crypto";
import { auth, cors, take, fail, done } from "../_lib/access.js";
import { invalidatePrefix } from "../_lib/cache.js";
import { open, seal } from "../_lib/vault.js";
import { holder, loadTeam, design, viewDesign, printPDF, createPassRecord, eventMeta } from "../_lib/credentials.js";
import { broadcastScreenEvent } from "../_lib/screen-broadcast.js";
import { DEMO_ID } from "../_lib/portal-session.js";
const prefix = "AR2P:";
const read = (p) => open(p.payload, "pass/" + p.owner);
const uuid = (v) =>
  typeof v === "string" &&
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);

async function ensurePassRecord(ownerId, teamId, designRecord) {
  const existingPass = await db
    .from("ar_passes")
    .select("*")
    .eq("owner", ownerId)
    .maybeSingle();
  let p = take(existingPass);
  if (!p) {
    const data = createPassRecord(designRecord),
      r = await db
        .from("ar_passes")
        .insert({
          owner: ownerId,
          team_id: teamId,
          payload: seal(data, "pass/" + ownerId),
        })
        .select()
        .single();
    if (r.error?.code === "23505")
      p = take(
        await db
          .from("ar_passes")
          .select("*")
          .eq("owner", ownerId)
          .single(),
      );
    else p = take(r);
    invalidatePrefix("scanner:");
  }
  return p;
}

export default async function handler(req, res) {
  if (cors(req, res)) return;
  try {
    const a = await auth(req, req.method !== "GET");
    if (req.method === "GET") {
      const staffTarget = Boolean(req.query.owner);
      let targetOwner = a.user.id;
      let targetTeamId = a.teamId;
      if (staffTarget) {
        if (!a.staff) fail(403, "Organizer clearance required.");
        if (!uuid(req.query.owner) || !uuid(req.query.team_id))
          fail(400, "Select a valid participant and team.");
        if (DEMO_ID && req.query.team_id === DEMO_ID)
          fail(400, "Demo passes cannot be exported in bulk.");
        targetOwner = req.query.owner;
        targetTeamId = req.query.team_id;
      }
      const [designRecord, team, ev] = await Promise.all([
        design("pass"),
        loadTeam(targetTeamId),
        eventMeta(),
      ]);
      const published = viewDesign("pass", designRecord);
      if (!published.enabled && !staffTarget) {
        if (!req.query.format) return res.json({ enabled: false });
        fail(403, "Participant passes are not enabled.");
      }
      const person = holder(team, targetOwner);
      const p = await ensurePassRecord(targetOwner, targetTeamId, designRecord);
      if (p.team_id !== targetTeamId)
        fail(403, "Pass assignment changed. Contact the event desk.");
      const g = read(p);
      if (g.revoked)
        fail(403, "This pass has been revoked. Contact the event desk.");
      if (Date.parse(g.expires) <= Date.now())
        fail(410, "This pass has expired. Contact the event desk.");
      const token=prefix+seal([targetOwner,g.nonce],'gate-qr/v1');
      const passTitle = person.demo
        ? 'SIMULATION ACCESS'
        : published.awardTitle || 'PARTICIPANT CLEARANCE';
      if(req.query.format==='pdf'){
        const bytes=await printPDF('pass',person,passTitle,token,g.serial,null,{issued:g.issued,expires:g.expires},ev);
        res.setHeader('Content-Type','application/pdf');res.setHeader('Content-Disposition',`attachment; filename="${g.serial}.pdf"`);
        return res.status(200).send(bytes);
      }
      return res.json({
        person,
        serial: g.serial,
        issued: g.issued,
        expires: g.expires,
        checkedIn: g.checkedIn,
        token,
        enabled: !!published.enabled,
        layout: published,
        event: ev,
      });
    }
    if (req.method !== "POST") fail(405, "Method not allowed.");
    const b = req.body || {};
    if (b.action === "bulk_prepare") {
      if (!Array.isArray(b.participants) || !b.participants.length || b.participants.length > 500)
        fail(400, "Select 1 to 500 participants to export.");
      const items = [];
      const seenOwners = new Map();
      for (const raw of b.participants) {
        if (!raw || !uuid(raw.owner) || !uuid(raw.team_id))
          fail(400, "Each selected participant must belong to a valid team.");
        if (DEMO_ID && raw.team_id === DEMO_ID)
          fail(400, "Demo passes cannot be exported in bulk.");
        const prevTeam = seenOwners.get(raw.owner);
        if (prevTeam && prevTeam !== raw.team_id)
          fail(400, "Conflicting team assignment for selected participant.");
        if (!prevTeam) {
          seenOwners.set(raw.owner, raw.team_id);
          items.push({ owner: raw.owner, team_id: raw.team_id });
        }
      }
      const [designRecord, ev] = await Promise.all([design("pass"), eventMeta()]);
      const published = viewDesign("pass", designRecord);
      const uniqueTeams = [...new Set(items.map((x) => x.team_id))];
      const loadedTeams = await Promise.all(uniqueTeams.map((id) => loadTeam(id)));
      const teamsById = new Map(uniqueTeams.map((id, i) => [id, loadedTeams[i]]));
      const existingByOwner = new Map();
      for (let i = 0; i < items.length; i += 100) {
        const chunkOwners = items.slice(i, i + 100).map((x) => x.owner);
        const rows = take(
          await db.from("ar_passes").select("*").in("owner", chunkOwners),
        );
        for (const p of rows) existingByOwner.set(p.owner, p);
      }
      const toInsert = [];
      const resolvedByOwner = new Map();
      const skipped = [];
      for (const item of items) {
        const team = teamsById.get(item.team_id);
        const person = holder(team, item.owner);
        const existing = existingByOwner.get(item.owner);
        if (existing) {
          if (existing.team_id !== item.team_id)
            fail(403, "Pass assignment changed. Refresh the participant list.");
          const g = read(existing);
          if (g.revoked) {
            skipped.push({ owner: item.owner, name: person.name, team: person.team, reason: "Revoked" });
            continue;
          }
          if (Date.parse(g.expires) <= Date.now()) {
            skipped.push({ owner: item.owner, name: person.name, team: person.team, reason: "Expired" });
            continue;
          }
          resolvedByOwner.set(item.owner, { owner: item.owner, person, g });
        } else {
          const g = createPassRecord(designRecord);
          toInsert.push({
            item,
            person,
            g,
            row: {
              owner: item.owner,
              team_id: item.team_id,
              payload: seal(g, "pass/" + item.owner),
            },
          });
        }
      }
      if (toInsert.length) {
        for (let i = 0; i < toInsert.length; i += 100) {
          const chunk = toInsert.slice(i, i + 100);
          const inserted = take(
            await db
              .from("ar_passes")
              .upsert(
                chunk.map((x) => x.row),
                { onConflict: "owner", ignoreDuplicates: true },
              )
              .select("owner"),
          );
          if (inserted.length === chunk.length) {
            for (const entry of chunk) {
              resolvedByOwner.set(entry.item.owner, {
                owner: entry.item.owner,
                person: entry.person,
                g: entry.g,
              });
            }
          } else {
            const rows = take(
              await db
                .from("ar_passes")
                .select("*")
                .in("owner", chunk.map((x) => x.item.owner)),
            );
            const rowMap = new Map(rows.map((p) => [p.owner, p]));
            for (const entry of chunk) {
              const dbRow = rowMap.get(entry.item.owner);
              const g = dbRow ? read(dbRow) : entry.g;
              if (g.revoked) {
                skipped.push({ owner: entry.item.owner, name: entry.person.name, team: entry.person.team, reason: "Revoked" });
              } else if (Date.parse(g.expires) <= Date.now()) {
                skipped.push({ owner: entry.item.owner, name: entry.person.name, team: entry.person.team, reason: "Expired" });
              } else {
                resolvedByOwner.set(entry.item.owner, {
                  owner: entry.item.owner,
                  person: entry.person,
                  g,
                });
              }
            }
          }
        }
        invalidatePrefix("scanner:");
      }
      const passes = [];
      for (const item of items) {
        const entry = resolvedByOwner.get(item.owner);
        if (!entry) continue;
        const { person, g } = entry;
        const token = prefix + seal([item.owner, g.nonce], "gate-qr/v1");
        passes.push({
          owner: item.owner,
          person,
          serial: g.serial,
          issued: g.issued,
          expires: g.expires,
          checkedIn: g.checkedIn,
          token,
        });
      }
      return res.json({
        enabled: !!published.enabled,
        layout: published,
        event: ev,
        passes,
        skipped,
      });
    }
    const published = viewDesign("pass", await design("pass"));
    if (!published.enabled) fail(403, "Participant passes are not enabled.");
    if (b.action === "reissue") {
      const t = await loadTeam(b.team_id);
      holder(t, b.owner);
      const passDesign = await design("pass");
      const v = createPassRecord(passDesign);
      take(
        await db
          .from("ar_passes")
          .upsert({
            owner: b.owner,
            team_id: t.user_id,
            payload: seal(v, "pass/" + b.owner),
          })
          .select("owner")
          .single(),
      );
      invalidatePrefix("scanner:");
      return res.json({ ok: true, serial: v.serial });
    }
    if (!["scan", "checkin", "revoke"].includes(b.action))
      fail(400, "Choose a pass action.");
    let claims;
    try {
      if (
        typeof b.token !== "string" ||
        b.token.length > 1800 ||
        !b.token.startsWith(prefix)
      )
        throw Error();
      claims = open(b.token.slice(prefix.length), "gate-qr/v1");
      if (!Array.isArray(claims) || claims.length !== 2) throw Error();
    } catch {
      fail(422, "This is not an authentic Aarambh pass QR.");
    }
    const [id, nonce] = claims;
    const p = take(
      await db.from("ar_passes").select("*").eq("owner", id).maybeSingle(),
    );
    if (!p) fail(404, "Pass no longer exists.");
    const g = read(p);
    if (g.revoked || g.nonce !== nonce || Date.parse(g.expires) <= Date.now())
      fail(410, "This pass is expired, replaced, or revoked.");
    const t = await loadTeam(p.team_id),
      person = holder(t, id);
    if (b.action === "checkin" && g.checkedIn)
      fail(409, "This pass has already been checked in.");
    if (person.demo && b.action !== "scan")
      fail(
        400,
        "Demo passes are for inspection only; no admission or revocation was recorded.",
      );
    if (b.action === "checkin" || b.action === "revoke") {
      if (b.action === "checkin") g.checkedIn = new Date().toISOString();
      else g.revoked = true;
      const changed = take(
        await db
          .from("ar_passes")
          .update({ payload: seal(g, "pass/" + id) })
          .eq("owner", id)
          .eq("payload", p.payload)
          .select("owner")
          .maybeSingle(),
      );
      if (!changed) fail(409, "Pass changed; scan it again.");
      invalidatePrefix("scanner:");
      if (b.action === "checkin") {
        await broadcastScreenEvent("checkin", {
          kind: "checkin",
          teamId: p.team_id,
          teamCode: t.team_code,
          teamName: t.name,
          track: t.ar_tracks?.title || "",
          memberId: person.id,
          memberName: person.name,
          memberYear: person.year,
          serial: g.serial,
          checkedInAt: g.checkedIn,
        });
      }
    }
    return res.json({
      person,
      serial: g.serial,
      issued: g.issued,
      expires: g.expires,
      checkedIn: g.checkedIn,
      revoked: g.revoked,
      teamStatus: t.status,
      project: t.project,
      members: t.members.map((m) => ({
        name: m.name,
        year: m.year,
        username: m.username || "",
      })),
      scanId: randomUUID(),
    });
  } catch (e) {
    done(res, e);
  }
}
