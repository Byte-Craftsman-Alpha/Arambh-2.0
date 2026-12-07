import db from "../_lib/db-client.js";
import { randomUUID } from "node:crypto";
import { auth, cors, take, fail, done } from "../_lib/access.js";
import { invalidatePrefix } from "../_lib/cache.js";
import { open, seal } from "../_lib/vault.js";
import { holder, loadTeam, design, viewDesign, printPDF, createPassRecord, eventMeta } from "../_lib/credentials.js";
import { broadcastScreenEvent } from "../_lib/screen-broadcast.js";
const prefix = "AR2P:";
const read = (p) => open(p.payload, "pass/" + p.owner);
export default async function handler(req, res) {
  if (cors(req, res)) return;
  try {
    const a = await auth(req, req.method !== "GET");
    if (req.method === "GET") {
      const [designRecord, team, existingPass, ev] = await Promise.all([
        design("pass"),
        loadTeam(a.teamId),
        db
          .from("ar_passes")
          .select("*")
          .eq("owner", a.user.id)
          .maybeSingle(),
        eventMeta(),
      ]);
      const published = viewDesign("pass", designRecord);
      if (!published.enabled) {
        if (!req.query.format) return res.json({ enabled: false });
        fail(403, "Participant passes are not enabled.");
      }
      const person = holder(team, a.user.id);
      let p = take(existingPass);
      if (!p) {
        const data = createPassRecord(designRecord),
          r = await db
            .from("ar_passes")
            .insert({
              owner: a.user.id,
              team_id: a.teamId,
              payload: seal(data, "pass/" + a.user.id),
            })
            .select()
            .single();
        if (r.error?.code === "23505")
          p = take(
            await db
              .from("ar_passes")
              .select("*")
              .eq("owner", a.user.id)
              .single(),
          );
        else p = take(r);
        invalidatePrefix("scanner:");
      }
      if (p.team_id !== a.teamId)
        fail(403, "Pass assignment changed. Contact the event desk.");
      const g = read(p);
      if (g.revoked)
        fail(403, "This pass has been revoked. Contact the event desk.");
      if (Date.parse(g.expires) <= Date.now())
        fail(410, "This pass has expired. Contact the event desk.");
      const token=prefix+seal([a.user.id,g.nonce],'gate-qr/v1');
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
        enabled:true,layout:published,event:ev,
      });
    }
    if (req.method !== "POST") fail(405, "Method not allowed.");
    const published = viewDesign("pass", await design("pass"));
    if (!published.enabled) fail(403, "Participant passes are not enabled.");
    const b = req.body || {};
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
