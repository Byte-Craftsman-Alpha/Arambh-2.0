import db from "../_lib/db-client.js";
import { cors, fail, take, text } from "../_lib/access.js";
import { cached } from "../_lib/cache.js";
import { open } from "../_lib/vault.js";
import { teamLogoBytes } from "../_lib/credentials.js";
import { signedDeckDownloadUrl } from "../_lib/presentations.js";
import { SCREEN_CHANNEL } from "../_lib/screen-broadcast.js";
import { DEMO_ID } from "../_lib/portal-session.js";
import { readLeaderboardDoc } from "../_lib/leaderboard.js";
import {
  buildDeckRevMap,
  buildLogoRevMap,
  buildPassOwnerMap,
  formatScreenTeam,
} from "../_lib/screen-teams.js";

export default async function handler(req, res) {
  if (cors(req, res)) return;
  try {
    if (req.method !== "GET") return res.status(405).end();

    if (req.query.logo) {
      const logoTeamId = text(req.query.logo, 64);
      if (!logoTeamId) fail(400, "Missing team id.");
      const logo = await teamLogoBytes(logoTeamId);
      if (!logo) fail(404, "Team logo not found.");
      res.setHeader("Content-Type", logo.mime);
      res.setHeader("Cache-Control", "public, max-age=300, stale-while-revalidate=600");
      res.setHeader("X-Content-Type-Options", "nosniff");
      return res.send(logo.bytes);
    }

    if (req.query.deck) {
      const deckTeamId = text(req.query.deck, 64);
      if (!deckTeamId) fail(400, "Missing team id.");
      const signedUrl = await signedDeckDownloadUrl(deckTeamId);
      return res.redirect(302, signedUrl);
    }

    const snapshot = await cached("screen:snapshot", 4000, async () => {
      let teamsQuery = db
        .from("ar_teams")
        .select("*,ar_tracks(title),ar_team_codes(code)")
        .order("created_at");
      if (DEMO_ID) teamsQuery = teamsQuery.neq("user_id", DEMO_ID);

      const [
        eventRes,
        tracksRes,
        teamsRaw,
        passesRaw,
        logosRaw,
        decksRaw,
        resultsRes,
        leaderboardDoc,
      ] = await Promise.all([
        db.from("ar_event").select("info").eq("id", 1).single(),
        db.from("ar_tracks").select("*").order("id"),
        teamsQuery.then(take),
        db.from("ar_passes").select("owner,team_id,payload").then(take),
        db.from("ar_designs").select("id,revision").like("id", "team-logo:%").then(take),
        db.from("ar_designs").select("id,revision").like("id", "deck-file:%").then(take),
        db
          .from("ar_results")
          .select("rank,project,team_id,ar_teams(name)")
          .order("rank")
          .then(take),
        readLeaderboardDoc().catch(() => ({
          entries: [],
          stage: { currentTeamId: "", nextTeamId: "", stageNote: "", updatedAt: null },
          callout: null,
          updatedAt: null,
        })),
      ]);

      const passByOwner = buildPassOwnerMap(passesRaw);
      const logoRevs = buildLogoRevMap(logosRaw);
      const deckRevs = buildDeckRevMap(decksRaw);

      const teams = teamsRaw
        .map((raw) =>
          formatScreenTeam(
            raw,
            passByOwner,
            logoRevs,
            leaderboardDoc.locked ? [] : leaderboardDoc.entries,
            deckRevs,
          ),
        )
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

      const stage = leaderboardDoc.stage || {
        currentTeamId: "",
        nextTeamId: "",
        stageNote: "",
        updatedAt: null,
      };
      const pickStageTeam = (id) => {
        if (!id) return null;
        const found = teams.find((t) => t.teamId === id);
        if (found) return found;
        const entry = (leaderboardDoc.entries || []).find((e) => e.id === id);
        if (!entry) return null;
        return {
          teamId: entry.teamId || entry.id,
          teamCode: entry.teamCode || "",
          name: entry.teamName || "",
          college: "",
          track: entry.track || "Leaderboard Entry",
          status: "Ranked",
          project: entry.project || "",
          deck: "",
          video: "",
          teamLogo: "",
          leader: "",
          members: [],
          checkedInCount: 0,
          totalMembers: 0,
          latestCheckinAt: null,
          points: leaderboardDoc.locked ? null : entry.points,
          rank: leaderboardDoc.locked ? null : entry.rank,
        };
      };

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
        leaderboardRevision: leaderboardDoc.revision || "",
        stage,
        callout: leaderboardDoc.callout || null,
        currentTeam: pickStageTeam(stage.currentTeamId),
        nextTeam: pickStageTeam(stage.nextTeamId),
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
