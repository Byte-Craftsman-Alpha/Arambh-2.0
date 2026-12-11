import db from "../_lib/db-client.js";
import { cors, take, done, auth } from "../_lib/access.js";
import {updateEvent} from '../_lib/event-settings.js';
import { open } from "../_lib/vault.js";
import { readLeaderboardDoc } from "../_lib/leaderboard.js";
import { SCREEN_CHANNEL } from "../_lib/screen-broadcast.js";
export default async function handler(req, res) {
  if (cors(req, res)) return;
  try {
    if(req.method==='PUT'){await auth(req,true);return res.json(await updateEvent(req.body||{}));}
    if(req.method!=='GET')return res.status(405).end();
    const [event, tracks, posts, results, leaderboardDoc] = await Promise.all([
      db.from("ar_event").select("*").eq("id", 1).single(),
      db.from("ar_tracks").select("*").order("id"),
      db.from("ar_posts").select("*").order("id", { ascending: false }),
      db
        .from("ar_results")
        .select("rank,project,team_id,ar_teams(name)")
        .order("rank"),
      readLeaderboardDoc().catch(() => ({ entries: [], updatedAt: null, revision: "" })),
    ]);
    const podium = take(results).flatMap((r) => {
      try {
        return [
          {
            rank: r.rank,
            project: open(r.project, `result/${r.rank}/${r.team_id}`),
            team: open(r.ar_teams.name, `team/${r.team_id}/name`),
          },
        ];
      } catch {
        return [];
      }
    });
    const publicView={
      event: take(event),
      tracks: take(tracks),
      posts: take(posts),
      results: podium,
      leaderboard: {
        entries: leaderboardDoc.locked ? [] : leaderboardDoc.entries,
        updatedAt: leaderboardDoc.updatedAt,
        revision: leaderboardDoc.revision,
        locked: leaderboardDoc.locked === true,
        realtime: {
          url: process.env.NEXT_PUBLIC_SUPABASE_URL || "",
          key: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "",
          channel: SCREEN_CHANNEL,
        },
      },
    };
    res.setHeader("Cache-Control", "no-store, max-age=0");
    return res.json(publicView);
  } catch (e) {
    done(res, e);
  }
}
