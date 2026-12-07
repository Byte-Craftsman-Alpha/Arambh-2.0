import db from "../_lib/db-client.js";
import { cors, auth, take, fail, done, text, link } from "../_lib/access.js";
import { invalidate, invalidatePrefix } from "../_lib/cache.js";
import { storeTeam, readTeam, open } from "../_lib/vault.js";
import { DEMO_ID } from '../_lib/portal-session.js';
import {fallbackCode} from '../_lib/credentials.js';
export default async function handler(req, res) {
  if (cors(req, res)) return;
  try {
    const a = await auth(req),
      b = req.body || {};
    if(!a.staff && ((req.query.user_id && req.query.user_id!==a.teamId) || (b.user_id && b.user_id!==a.teamId)))
      fail(403,'You can only access your assigned workspace.');
    if(req.method==='POST')return res.status(405).json({error:'Self-service registration is not available.'});
    if (req.method === "GET") {
      if (req.query.all === "1" && !a.staff)
        fail(403, "Organizer clearance required.");
      let q = db
        .from("ar_teams")
        .select("*,ar_tracks(title),ar_team_codes(code)")
        .order("created_at", { ascending: false });
      if (req.query.all !== "1") q = q.eq("user_id", a.teamId);
      else if (DEMO_ID) q=q.neq('user_id',DEMO_ID);
      const teams=take(await q).map(readTeam).map(t=>({...t,team_code:t.ar_team_codes?.[0]?.code||fallbackCode(t.user_id)})).map(t=>a.individual?{...t,email:'',members:t.members.filter(m=>m.id===a.user.id)}:t);
      return res.json({teams,staff:a.staff});
    }
    const target = a.staff && b.user_id ? b.user_id : a.user.id;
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
      take(await db.from("ar_teams").delete().eq("user_id", target));
      invalidate("team:" + target);
      invalidatePrefix("scanner:");
      return res.json({ ok: true });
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
    const [event, original] = await Promise.all([
      db.from("ar_event").select("info").eq("id", 1).single().then(take),
      db.from("ar_teams").select("user_id,members,can_edit").eq("user_id", target).single().then(take),
    ]);
    if (!a.staff && original.can_edit === false)
      fail(
        403,
        "Editing is currently locked for your team. Contact the organizer.",
      );
    if (
      !a.staff &&
      original.can_edit !== true &&
      Date.now() > Date.parse(event.info.deadline)
    )
      fail(
        400,
        "Registration has closed. Contact the organizer for roster changes.",
      );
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
    if (
      !Array.isArray(b.members) ||
      (a.staff?b.members.length>5:b.members.length!==5) ||
      b.members.some((m) => !m || !text(m.name) || !["1", "2"].includes(m.year))
    )
      fail(400, "Add five BTech participants in year 1 or 2.");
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
    const previous=readTeam(original).members;
    if(previous.length!==b.members.length)fail(409,'Use the participant directory to add or remove members.');
    if(new Set(b.members.map(m=>text(m.name,100).toLowerCase())).size!==b.members.length)fail(400,'Use a distinct full name for each participant.');
    const canEdit =
      a.staff && (b.can_edit === true || b.can_edit === false || b.can_edit === null)
        ? b.can_edit
        : undefined;
    const row = {
      name: text(b.name, 80),
      college: text(b.college),
      project: text(b.project, 3000),
      track_id: Number(b.track_id),
      members: b.members.map((m,i) => ({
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
