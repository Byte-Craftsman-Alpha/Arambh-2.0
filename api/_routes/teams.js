import { randomUUID } from "node:crypto";
import db from "../_lib/db-client.js";
import { cors, auth, take, fail, done, text, link } from "../_lib/access.js";
import { invalidate, invalidatePrefix } from "../_lib/cache.js";
import { storeTeam, readTeam, open, seal } from "../_lib/vault.js";
import { DEMO_ID } from '../_lib/portal-session.js';
import {
  fallbackCode,
  teamLogoBytes,
  teamLogoUrl,
  teamLogoKey,
  saveTeamLogo,
  deleteTeamLogo,
} from '../_lib/credentials.js';

const TEAM_EDIT_POLICY_ID = "policy:team-edit";
const VALID_EDIT_SCOPES = new Set(["none", "leader", "all"]);

async function getTeamEditScope() {
  const row = take(
    await db
      .from("ar_designs")
      .select("payload")
      .eq("id", TEAM_EDIT_POLICY_ID)
      .maybeSingle(),
  );
  if (!row?.payload) return "none";
  try {
    const data = open(row.payload, "policy/team-edit");
    return VALID_EDIT_SCOPES.has(data?.scope) ? data.scope : "none";
  } catch {
    return "none";
  }
}

export default async function handler(req, res) {
  if (cors(req, res)) return;
  try {
    const a = await auth(req, false, true),
      b = req.body || {};
    if (
      req.method !== "GET" &&
      a.individual &&
      !(req.method === "PUT" && (!b.action || b.action === "logo"))
    )
      fail(403, "Changes to assigned participant records require an administrator.");
    if(!a.staff && ((req.query.user_id && req.query.user_id!==a.teamId) || (req.query.team_id && req.query.team_id!==a.teamId) || (b.user_id && b.user_id!==a.teamId)))
      fail(403,'You can only access your assigned workspace.');
    if(req.method==='POST')return res.status(405).json({error:'Self-service registration is not available.'});
    if (req.method === "GET" && req.query.logo === "1") {
      const logoTeamId = a.staff && req.query.team_id ? String(req.query.team_id) : a.teamId;
      const logo = await teamLogoBytes(logoTeamId);
      if (!logo) fail(404, "Team logo not found.");
      res.setHeader("Content-Type", logo.mime);
      res.setHeader("Cache-Control", "private, max-age=300, stale-while-revalidate=600");
      res.setHeader("X-Content-Type-Options", "nosniff");
      return res.send(logo.bytes);
    }
    if (req.method === "GET") {
      if (req.query.all === "1" && !a.staff)
        fail(403, "Organizer clearance required.");
      let q = db
        .from("ar_teams")
        .select("*,ar_tracks(title),ar_team_codes(code)")
        .order("created_at", { ascending: false });
      if (req.query.all !== "1") q = q.eq("user_id", a.teamId);
      else if (DEMO_ID) q=q.neq('user_id',DEMO_ID);
      const logoQuery = req.query.all === "1"
        ? db.from("ar_designs").select("id,revision").like("id", "team-logo:%")
        : db.from("ar_designs").select("id,revision").eq("id", teamLogoKey(a.teamId));
      const [teamsRows, logosRows, evRow, editScope] = await Promise.all([
        q.then(take),
        logoQuery.then(take),
        db.from("ar_event").select("info").eq("id", 1).maybeSingle().then(take),
        getTeamEditScope(),
      ]);
      const logoRevs = new Map(
        (logosRows || []).map((r) => [r.id.slice("team-logo:".length), r.revision]),
      );
      const deadlineMs = Date.parse(evRow?.info?.deadline || "");
      const beforeDeadline = Number.isFinite(deadlineMs) && Date.now() <= deadlineMs;
      const teams=teamsRows.map(readTeam).map(t=>{
        const rev=logoRevs.get(t.user_id)||"";
        const isLeader=!a.individual||t.members[0]?.id===a.user.id;
        const teamUnlocked=t.can_edit===true||(t.can_edit!==false&&beforeDeadline);
        const roleAllowed=editScope==="all"||(editScope==="leader"&&isLeader);
        const canModify=teamUnlocked&&roleAllowed;
        const base={
          ...t,
          team_code:t.ar_team_codes?.[0]?.code||fallbackCode(t.user_id),
          team_logo:rev?teamLogoUrl(t.user_id,rev):"",
          is_leader:isLeader,
          team_unlocked:teamUnlocked,
          can_modify:canModify,
          edit_scope:editScope,
        };
        return a.individual?{...base,email:'',members:base.members.filter(m=>m.id===a.user.id)}:base;
      });
      return res.json({teams,staff:a.staff,team_edit_scope:editScope});
    }
    if (req.method === "PUT" && b.action === "bulk_permission") {
      if (!a.staff) fail(403, "Organizer clearance required.");
      const canEdit =
        b.can_edit === true || b.can_edit === false ? b.can_edit : null;
      let uq = db.from("ar_teams").update({ can_edit: canEdit });
      if (DEMO_ID) uq = uq.neq("user_id", DEMO_ID);
      else uq = uq.not("user_id", "is", null);
      const updated = take(await uq.select("user_id"));
      invalidatePrefix("team:");
      invalidatePrefix("scanner:");
      return res.json({ ok: true, can_edit: canEdit, updated: updated.length });
    }
    if (req.method === "PUT" && b.action === "edit_scope") {
      if (!a.staff) fail(403, "Organizer clearance required.");
      const scope = typeof b.scope === "string" ? b.scope.trim().toLowerCase() : "";
      if (!VALID_EDIT_SCOPES.has(scope))
        fail(400, "Select a valid team editor scope (none, leader, or all).");
      const payload = seal({ scope }, "policy/team-edit");
      take(
        await db
          .from("ar_designs")
          .upsert(
            { id: TEAM_EDIT_POLICY_ID, revision: randomUUID(), payload },
            { onConflict: "id" },
          )
          .select("id")
          .single(),
      );
      invalidate("policy:team-edit");
      invalidatePrefix("team:");
      invalidatePrefix("scanner:");
      return res.json({ ok: true, team_edit_scope: scope });
    }
    const target = a.staff && b.user_id ? b.user_id : a.teamId;
    if(DEMO_ID && target===DEMO_ID)fail(403,'The fictional demo roster cannot be changed.');
    if (req.method === "DELETE") {
      const current=take(await db.from('ar_teams').select('user_id,members').eq('user_id',target).maybeSingle());
      if(!current)fail(404,'Team not found.');
      if(readTeam(current).members.some(m=>m.id))fail(409,'Remove assigned participant accounts before deleting the team.');
      const certs = take(
        await db.from("ar_certs").select("id,path").eq("team_id", target),
      );
      const files=certs.map(c=>open(c.path,'certificate/'+c.id+'/file'));
      for(const bucket of ['aarambh-certificates','aarambh-secure-files']){const paths=files.filter(f=>f.path&&(f.secure?'aarambh-secure-files':'aarambh-certificates')===bucket).map(f=>f.path);if(paths.length)take(await db.storage.from(bucket).remove(paths));}
      await deleteTeamLogo(target);
      take(await db.from("ar_teams").delete().eq("user_id", target));
      invalidate("team:" + target);
      invalidatePrefix("scanner:");
      return res.json({ ok: true });
    }
    if (req.method === "PUT" && b.action === "logo") {
      const [event, original, editScope] = await Promise.all([
        db.from("ar_event").select("info").eq("id", 1).single().then(take),
        db.from("ar_teams").select("user_id,members,can_edit").eq("user_id", target).maybeSingle().then(take),
        getTeamEditScope(),
      ]);
      if (!original) fail(404, "Team not found.");
      if (!a.staff) {
        const members = readTeam(original).members;
        const isLeader = !a.individual || members[0]?.id === a.user.id;
        if (editScope === "none")
          fail(403, "Team detail modification is disabled by the organizer.");
        if (editScope === "leader" && !isLeader)
          fail(403, "Only the team leader can configure the team logo.");
        if (original.can_edit === false)
          fail(403, "Team detail modification is locked by the organizer.");
        if (
          original.can_edit !== true &&
          Date.now() > Date.parse(event.info.deadline)
        )
          fail(403, "Team detail modification has not been enabled by the organizer.");
      }
      const saved = await saveTeamLogo(target, b);
      return res.json({ ok: true, team_logo: saved.logo });
    }
    if (req.method === "PUT" && b.action === "permission") {
      if (!a.staff) fail(403, "Organizer clearance required.");
      const canEdit =
        b.can_edit === true || b.can_edit === false ? b.can_edit : null;
      const saved = readTeam(
        take(
          await db
            .from("ar_teams")
            .update({ can_edit: canEdit })
            .eq("user_id", target)
            .select()
            .single(),
        ),
      );
      invalidate("team:" + target);
      invalidatePrefix("scanner:");
      return res.json(saved);
    }
    if (req.method === "PUT" && b.action === "review") {
      if (!a.staff) fail(403, "Organizer clearance required.");
      if(['Shortlisted','Completed'].includes(b.status)){
        const t=take(await db.from('ar_teams').select('user_id,members').eq('user_id',target).single());
        if(readTeam(t).members.length!==5)fail(400,'Complete the five-member roster before approving this team.');
      }
      if (
        ![
          "Under review",
          "Shortlisted",
          "Not shortlisted",
          "Completed",
        ].includes(b.status)
      )
        fail(400, "Select a valid review status.");
      const saved = readTeam(
        take(
          await db
            .from("ar_teams")
            .update(storeTeam({ status: b.status }, target))
            .eq("user_id", target)
            .select()
            .single(),
        ),
      );
      invalidate("team:" + target);
      invalidatePrefix("scanner:");
      return res.json(saved);
    }
    if (req.method!=="PUT") return res.status(405).end();
    const [event, original, editScope] = await Promise.all([
      db.from("ar_event").select("info").eq("id", 1).single().then(take),
      db.from("ar_teams").select("user_id,members,can_edit").eq("user_id", target).single().then(take),
      getTeamEditScope(),
    ]);
    const previous=readTeam(original).members;
    const isLeader = !a.individual || previous[0]?.id === a.user.id;
    if (!a.staff) {
      if (editScope === "none")
        fail(403, "Team detail editing is disabled by the organizer.");
      if (editScope === "leader" && !isLeader)
        fail(403, "Only the team leader can edit team details.");
      if (original.can_edit === false)
        fail(
          403,
          "Editing is currently locked for your team. Contact the organizer.",
        );
      if (
        original.can_edit !== true &&
        Date.now() > Date.parse(event.info.deadline)
      )
        fail(
          400,
          "Registration has closed. Contact the organizer for roster changes.",
        );
    }
    if (
      !text(b.name) ||
      !text(b.college) ||
      !link(b.deck) ||
      !text(b.project, 3000)
    )
      fail(
        400,
        "Team name, institution, proposal and an HTTPS presentation link are required.",
      );
    const preserveMembers = !a.staff && a.individual;
    if (!preserveMembers) {
      if (
        !Array.isArray(b.members) ||
        (a.staff?b.members.length>5:b.members.length!==5) ||
        b.members.some((m) => !m || !text(m.name) || !["1", "2"].includes(m.year))
      )
        fail(400, "Add five BTech participants in year 1 or 2.");
      if(previous.length!==b.members.length)fail(409,'Use the participant directory to add or remove members.');
      if(new Set(b.members.map(m=>text(m.name,100).toLowerCase())).size!==b.members.length)fail(400,'Use a distinct full name for each participant.');
    }
    if (b.video && !link(b.video)) fail(400, "Use an HTTPS video link.");
    if (
      !take(
        await db
          .from("ar_tracks")
          .select("id")
          .eq("id", Number(b.track_id))
          .maybeSingle(),
      )
    )
      fail(400, "Select an official track.");
    const canEdit =
      a.staff && (b.can_edit === true || b.can_edit === false || b.can_edit === null)
        ? b.can_edit
        : undefined;
    const row = {
      name: text(b.name, 80),
      college: text(b.college),
      project: text(b.project, 3000),
      track_id: Number(b.track_id),
      members: preserveMembers
        ? previous
        : b.members.map((m,i) => ({
            ...previous[i],
            name: text(m.name, 100),
            year: m.year,
          })),
      deck: link(b.deck),
      video: link(b.video),
      status: a.staff && b.status && ["Under review","Shortlisted","Not shortlisted","Completed"].includes(b.status) ? b.status : "Under review",
      ...(canEdit !== undefined ? { can_edit: canEdit } : {}),
    };
    const saved = readTeam(
      take(
        await db
          .from("ar_teams")
          .update(storeTeam(row, target))
          .eq("user_id", target)
          .eq('members',JSON.stringify(original.members))
          .select()
          .single(),
      ),
    );
    invalidate("team:" + target);
    invalidatePrefix("scanner:");
    return res.json(saved);
  } catch (e) {
    done(res, e);
  }
}
