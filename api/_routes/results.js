import db from "../_lib/db-client.js";
import { cors, auth, take, done, fail, text } from "../_lib/access.js";
import { seal, open } from "../_lib/vault.js";
import { broadcastScreenEvent } from "../_lib/screen-broadcast.js";
import {DEMO_ID} from '../_lib/portal-session.js';
export default async function handler(req, res) {
  if (cors(req, res)) return;
  try {
    await auth(req, true);
    const b = req.body || {};
    if (req.method === "GET")
      return res.json(
        take(await db.from("ar_results").select("*").order("rank")).map(
          (r) => ({
            ...r,
            project: open(r.project, `result/${r.rank}/${r.team_id}`),
          }),
        ),
      );
    if (req.method === "DELETE") {
      take(await db.from("ar_results").delete().eq("rank", b.rank));
      await broadcastScreenEvent("results", { rank: b.rank });
      return res.json({ ok: true });
    }
    if (req.method !== "POST") return res.status(405).end();
    if(DEMO_ID && b.team_id===DEMO_ID)fail(400,'Demo workspaces are not eligible for event results.');
    const rank = Number(b.rank);
    if (![1, 2, 3].includes(rank) || !text(b.project))
      fail(400, "Choose a podium place and enter a project title.");
    const exists = take(
      await db
        .from("ar_teams")
        .select("user_id")
        .eq("user_id", b.team_id)
        .maybeSingle(),
    );
    if (!exists) fail(400, "Choose a registered team.");
    const all = take(await db.from("ar_results").select("rank,team_id"));
    if (all.some((x) => x.rank === rank || x.team_id === b.team_id))
      fail(
        409,
        "This place or team already has a result. Retract it before republishing.",
      );
    const r = take(
      await db
        .from("ar_results")
        .insert({
          rank,
          team_id: b.team_id,
          project: seal(text(b.project), `result/${rank}/${b.team_id}`),
        })
        .select()
        .single(),
    );
    return res.status(201).json(await (async () => {
      await broadcastScreenEvent("results", { rank });
      return { ...r, project: text(b.project) };
    })());
  } catch (e) {
    done(res, e);
  }
}
