import db from "../_lib/db-client.js";
import { randomBytes, randomUUID } from "node:crypto";
import { auth, cors, take, fail, done } from "../_lib/access.js";
import { cached, invalidatePrefix } from "../_lib/cache.js";
import { open, seal, readTeam } from "../_lib/vault.js";
import {
  design,
  viewDesign,
  holder,
  loadTeam,
  fallbackCode,
  createPassRecord,
} from "../_lib/credentials.js";
import { broadcastScreenEvent } from "../_lib/screen-broadcast.js";
import { DEMO_ID } from "../_lib/portal-session.js";

const prefix = "AR2P:";
const readPass = (p) => open(p.payload, "pass/" + p.owner);
const uuid = (v) =>
  typeof v === "string" &&
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);

async function loadTeamPasses(teamId) {
  return cached("scanner:team:" + teamId, 15000, async () => {
    const rows = take(
      await db.from("ar_passes").select("*").eq("team_id", teamId),
    );
    const byOwner = new Map();
    for (const p of rows) {
      try {
        byOwner.set(p.owner, { raw: p, data: readPass(p) });
      } catch {
        // Skip unreadable pass payloads cleanly.
      }
    }
    return byOwner;
  });
}

function formatMembers(team, passMap) {
  return team.members.map((m) => {
    const entry = m.id ? passMap.get(m.id) : null;
    const d = entry?.data;
    return {
      id: m.id || "",
      name: m.name,
      year: m.year,
      username: m.username || "",
      serial: d?.serial || "",
      issued: d?.issued || "",
      expires: d?.expires || "",
      checkedIn: d?.checkedIn || null,
      revoked: !!d?.revoked,
      hasPass: !!d,
    };
  });
}

function teamSummary(t) {
  return {
    user_id: t.user_id,
    team_code: t.team_code,
    name: t.name,
    college: t.college,
    track: t.ar_tracks?.title || "",
    status: t.status,
    project: t.project,
    deck: t.deck,
    video: t.video,
    can_edit: t.can_edit ?? null,
  };
}

export default async function handler(req, res) {
  if (cors(req, res)) return;
  try {
    const a = await auth(req, true);
    if (!a.staff) fail(403, "Organizer clearance required.");

    if (req.method === "GET") {
      const payload = await cached("scanner:index", 15000, async () => {
        const [designRecord, teamsRes, passesRes] = await Promise.all([
          design("pass"),
          db
            .from("ar_teams")
            .select("*,ar_tracks(title),ar_team_codes(code)")
            .order("created_at", { ascending: false }),
          db.from("ar_passes").select("*"),
        ]);
        const published = viewDesign("pass", designRecord);
        const passesByTeam = new Map();
        for (const p of take(passesRes)) {
          try {
            const d = readPass(p);
            if (!passesByTeam.has(p.team_id)) passesByTeam.set(p.team_id, new Map());
            passesByTeam.get(p.team_id).set(p.owner, { raw: p, data: d });
          } catch {
            // Skip malformed records.
          }
        }
        const teams = take(teamsRes)
          .filter((t) => !DEMO_ID || t.user_id !== DEMO_ID)
          .map((raw) => {
            const t = {
              ...readTeam(raw),
              team_code:
                raw.ar_team_codes?.[0]?.code || fallbackCode(raw.user_id),
            };
            const passMap = passesByTeam.get(t.user_id) || new Map();
            return {
              ...teamSummary(t),
              members: formatMembers(t, passMap),
            };
          });
        return {
          enabled: !!published.enabled,
          teams,
          serverTime: new Date().toISOString(),
        };
      });
      return res.json(payload);
    }

    if (req.method !== "POST") fail(405, "Method not allowed.");
    const published = viewDesign("pass", await design("pass"));
    if (!published.enabled) fail(403, "Participant passes are not enabled.");
    const b = req.body || {};

    if (b.action === "lookup") {
      if (!uuid(b.team_id)) fail(400, "Select a valid team.");
      if (DEMO_ID && b.team_id === DEMO_ID)
        fail(400, "Demo team cannot be checked in.");
      const [t, passMap, passDesign] = await Promise.all([
        loadTeam(b.team_id),
        loadTeamPasses(b.team_id),
        design("pass"),
      ]);
      const targetId =
        uuid(b.owner) && t.members.some((m) => m.id === b.owner)
          ? b.owner
          : t.members.find((m) => m.id)?.id || t.user_id;
      const person = t.members.length
        ? holder(t, targetId)
        : {
            id: "",
            name: t.name,
            year: "1",
            username: "",
            team: t.name,
            teamId: t.team_code,
            workspace: t.user_id,
            institution: t.college,
            track: t.ar_tracks?.title || "",
            demo: false,
          };
      const entry = targetId ? passMap.get(targetId)?.data : null;
      return res.json({
        person,
        team: teamSummary(t),
        serial: entry?.serial || "DIRECT-LOOKUP",
        issued: entry?.issued || new Date().toISOString(),
        expires: entry?.expires || new Date(Date.now() + 86400000).toISOString(),
        checkedIn: entry?.checkedIn || null,
        revoked: !!entry?.revoked,
        teamStatus: t.status,
        project: t.project,
        members: formatMembers(t, passMap),
        scanId: randomUUID(),
      });
    }

    if (b.action === "checkin_member") {
      if (!uuid(b.team_id) || !uuid(b.member_id))
        fail(400, "Select a valid team and participant.");
      if (DEMO_ID && b.team_id === DEMO_ID)
        fail(400, "Demo passes cannot be checked in.");
      const [t, existing] = await Promise.all([
        loadTeam(b.team_id),
        db
          .from("ar_passes")
          .select("*")
          .eq("owner", b.member_id)
          .maybeSingle()
          .then(take),
      ]);
      const member = t.members.find((m) => m.id === b.member_id);
      if (!member) fail(404, "Participant not found on this team.");
      const undo = b.undo === true;
      let g;
      if (existing) {
        if (existing.team_id !== b.team_id)
          fail(403, "Pass assignment changed. Refresh the scanner.");
        g = readPass(existing);
        if (g.revoked)
          fail(409, "This member's pass is revoked. Reissue it before check-in.");
        if (Date.parse(g.expires) <= Date.now())
          fail(410, "This member's pass has expired.");
        g.checkedIn = undo ? null : g.checkedIn || new Date().toISOString();
        const changed = take(
          await db
            .from("ar_passes")
            .update({ payload: seal(g, "pass/" + b.member_id) })
            .eq("owner", b.member_id)
            .eq("payload", existing.payload)
            .select("owner")
            .maybeSingle(),
        );
        if (!changed) fail(409, "Pass updated in another session; retry.");
      } else {
        const passDesign = await design("pass");
        g = createPassRecord(passDesign, undo ? null : new Date().toISOString());
        const r = await db
          .from("ar_passes")
          .insert({
            owner: b.member_id,
            team_id: b.team_id,
            payload: seal(g, "pass/" + b.member_id),
          })
          .select("owner")
          .single();
        if (r.error?.code === "23505")
          fail(409, "Pass updated in another session; retry.");
        take(r);
      }
      invalidatePrefix("scanner:");
      await broadcastScreenEvent("checkin", {
        kind: undo ? "checkout" : "checkin",
        teamId: b.team_id,
        teamCode: t.team_code,
        teamName: t.name,
        track: t.ar_tracks?.title || "",
        memberId: member.id,
        memberName: member.name,
        memberYear: member.year,
        serial: g.serial,
        checkedInAt: g.checkedIn,
      });
      return res.json({
        ok: true,
        team_id: b.team_id,
        member_id: b.member_id,
        serial: g.serial,
        checkedIn: g.checkedIn,
        revoked: false,
      });
    }

    if (b.action === "checkin_team") {
      if (!uuid(b.team_id)) fail(400, "Select a valid team.");
      if (DEMO_ID && b.team_id === DEMO_ID)
        fail(400, "Demo passes cannot be checked in.");
      const [t, passMap, passDesign] = await Promise.all([
        loadTeam(b.team_id),
        loadTeamPasses(b.team_id),
        design("pass"),
      ]);
      const now = new Date().toISOString();
      const targets = t.members.filter((m) => m.id);
      const updated = await Promise.all(
        targets.map(async (m) => {
          const entry = passMap.get(m.id);
          if (entry) {
            const g = { ...entry.data };
            if (g.revoked || Date.parse(g.expires) <= Date.now()) {
              return { member_id: m.id, ok: false, checkedIn: g.checkedIn, revoked: g.revoked };
            }
            if (g.checkedIn) {
              return { member_id: m.id, ok: true, serial: g.serial, checkedIn: g.checkedIn, revoked: false };
            }
            g.checkedIn = now;
            const changed = take(
              await db
                .from("ar_passes")
                .update({ payload: seal(g, "pass/" + m.id) })
                .eq("owner", m.id)
                .eq("payload", entry.raw.payload)
                .select("owner")
                .maybeSingle(),
            );
            return {
              member_id: m.id,
              ok: !!changed,
              serial: g.serial,
              checkedIn: changed ? g.checkedIn : null,
              revoked: false,
            };
          }
          const g = createPassRecord(passDesign, now);
          const r = await db
            .from("ar_passes")
            .insert({
              owner: m.id,
              team_id: b.team_id,
              payload: seal(g, "pass/" + m.id),
            })
            .select("owner")
            .single();
          if (r.error) {
            return { member_id: m.id, ok: false, checkedIn: null, revoked: false };
          }
          return {
            member_id: m.id,
            ok: true,
            serial: g.serial,
            checkedIn: g.checkedIn,
            revoked: false,
          };
        }),
      );
      invalidatePrefix("scanner:");
      const checkedNames = targets
        .filter((_, idx) => updated[idx]?.ok && updated[idx]?.checkedIn)
        .map((m) => m.name);
      if (checkedNames.length) {
        await broadcastScreenEvent("checkin", {
          kind: "checkin_team",
          teamId: b.team_id,
          teamCode: t.team_code,
          teamName: t.name,
          track: t.ar_tracks?.title || "",
          memberName:
            checkedNames.length === 1
              ? checkedNames[0]
              : `${checkedNames[0]} + ${checkedNames.length - 1} teammates`,
          count: checkedNames.length,
          memberIds: updated.filter((u) => u.ok).map((u) => u.member_id),
          checkedInAt: now,
        });
      }
      return res.json({ ok: true, team_id: b.team_id, updated });
    }

    if (!["scan", "checkin", "revoke"].includes(b.action))
      fail(400, "Choose a scanner action.");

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
    const g = readPass(p);
    if (g.revoked || g.nonce !== nonce || Date.parse(g.expires) <= Date.now())
      fail(410, "This pass is expired, replaced, or revoked.");

    const [t, passMap] = await Promise.all([
      loadTeam(p.team_id),
      loadTeamPasses(p.team_id),
    ]);
    const person = holder(t, id);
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
      passMap.set(id, { raw: { ...p, payload: seal(g, "pass/" + id) }, data: g });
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
      team: teamSummary(t),
      serial: g.serial,
      issued: g.issued,
      expires: g.expires,
      checkedIn: g.checkedIn,
      revoked: g.revoked,
      teamStatus: t.status,
      project: t.project,
      members: formatMembers(t, passMap),
      scanId: randomUUID(),
    });
  } catch (e) {
    done(res, e);
  }
}
