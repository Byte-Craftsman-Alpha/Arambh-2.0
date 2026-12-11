import db from "../_lib/db-client.js";
import { cors, take, done } from "../_lib/access.js";
import { cached } from "../_lib/cache.js";
import { open, readTeam } from "../_lib/vault.js";
import { fallbackCode } from "../_lib/credentials.js";
import { SCREEN_CHANNEL } from "../_lib/screen-broadcast.js";
import { DEMO_ID } from "../_lib/portal-session.js";
import { readLeaderboardDoc } from "../_lib/leaderboard.js";

export default async function handler(req, res) {
  if (cors(req, res)) return;
  try {
    if (req.method !== "GET") return res.status(405).end();

    const snapshot = await cached("screen:snapshot", 4000, async () => {
      let teamsQuery = db
        .from("ar_teams")
        .select("*,ar_tracks(title),ar_team_codes(code)")
        .order("created_at");
      if (DEMO_ID) teamsQuery = teamsQuery.neq("user_id", DEMO_ID);

      const [eventRes, tracksRes, teamsRaw, passesRaw, resultsRes, leaderboardDoc] =
        await Promise.all([
          db.from("ar_event").select("info").eq("id", 1).single(),
          db.from("ar_tracks").select("*").order("id"),
          teamsQuery.then(take),
          db.from("ar_passes").select("owner,team_id,payload").then(take),
          db
            .from("ar_results")
            .select("rank,project,team_id,ar_teams(name)")
            .order("rank")
            .then(take),
          readLeaderboardDoc().catch(() => ({ entries: [], updatedAt: null })),
        ]);

      const passByOwner = new Map();
      for (const p of passesRaw) {
        try {
          passByOwner.set(p.owner, open(p.payload, "pass/" + p.owner));
        } catch {
          // Ignore malformed pass payloads cleanly.
        }
      }

      const teams = teamsRaw
        .map(readTeam)
        .map((t) => {
          const code = t.ar_team_codes?.[0]?.code || fallbackCode(t.user_id);
          const members = (t.members || []).map((m) => {
            const p = m.id ? passByOwner.get(m.id) : null;
            return {
              id: m.id || "",
              name: m.name,
              year: m.year,
              serial: p?.serial || "",
              checkedIn: p && !p.revoked ? p.checkedIn || null : null,
            };
          });
          const checkedInTimes = members
            .map((m) => m.checkedIn)
            .filter(Boolean)
            .sort();
          const checkedInCount = checkedInTimes.length;
          const latestCheckinAt = checkedInTimes.length
            ? checkedInTimes[checkedInTimes.length - 1]
            : null;
          return {
            teamId: t.user_id,
            teamCode: code,
            name: t.name,
            college: t.college,
            track: t.ar_tracks?.title || "Open Innovation",
            status: t.status,
            project: (t.project || "").slice(0, 220),
            members,
            checkedInCount,
            totalMembers: members.length,
            latestCheckinAt,
          };
        })
        .sort((a, b) => a.teamCode.localeCompare(b.teamCode));

      const recentCheckins = [];
      let totalParticipants = 0;
      let checkedInParticipants = 0;
      let checkedInTeams = 0;

      for (const t of teams) {
        totalParticipants += t.totalMembers;
        if (t.checkedInCount > 0) {
          checkedInTeams += 1;
          checkedInParticipants += t.checkedInCount;
        }
        for (const m of t.members) {
          if (m.checkedIn) {
            recentCheckins.push({
              id: `${t.teamCode}:${m.id || m.name}:${m.checkedIn}`,
              memberName: m.name,
              memberYear: m.year,
              teamId: t.teamId,
              teamCode: t.teamCode,
              teamName: t.name,
              track: t.track,
              serial: m.serial,
              checkedInAt: m.checkedIn,
            });
          }
        }
      }

      recentCheckins.sort(
        (a, b) => Date.parse(b.checkedInAt) - Date.parse(a.checkedInAt),
      );

      const podium = resultsRes.flatMap((r) => {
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

      const info = take(eventRes).info || {};
      return {
        stats: {
          totalTeams: teams.length,
          checkedInTeams,
          totalParticipants,
          checkedInParticipants,
          updatedAt: new Date().toISOString(),
        },
        teams,
        recentCheckins: recentCheckins.slice(0, 20),
        results: podium,
        leaderboard: leaderboardDoc.locked ? [] : leaderboardDoc.entries,
        leaderboardUpdatedAt: leaderboardDoc.updatedAt,
        leaderboardLocked: leaderboardDoc.locked === true,
        tracks: take(tracksRes),
        event: {
          title: info.title || "Aarambh 2.0",
          tagline: info.tagline || "",
          venue: info.venue || "",
          day: info.day || "",
          organizer: info.organizer || "",
          teamSize: info.team_size || "5 members",
          eligibility: info.eligibility || "",
          shortlisting: info.shortlisting || "",
          rewards: info.rewards || "",
          awards: Array.isArray(info.awards)
            ? info.awards
            : ["The Dawnbringers", "The Survivors", "The Last Hope"],
          timeline: Array.isArray(info.timeline) ? info.timeline : [],
        },
        realtime: {
          url: process.env.NEXT_PUBLIC_SUPABASE_URL,
          key: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
          channel: SCREEN_CHANNEL,
        },
      };
    });

    res.setHeader("Cache-Control", "no-store, max-age=0");
    return res.json(snapshot);
  } catch (e) {
    done(res, e);
  }
}
