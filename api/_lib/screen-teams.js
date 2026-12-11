import db from "./db-client.js";
import { take } from "./access.js";
import { open, readTeam } from "./vault.js";
import { fallbackCode, teamLogoKey } from "./credentials.js";
import { publicTeamDeckUrl } from "./presentations.js";
import { DEMO_ID } from "./portal-session.js";

export function publicTeamLogoUrl(teamId, revision) {
  if (!teamId || !revision) return "";
  return `/api/screen?logo=${encodeURIComponent(teamId)}&v=${encodeURIComponent(revision)}`;
}

export function buildPassOwnerMap(passesRaw) {
  const passByOwner = new Map();
  for (const p of passesRaw || []) {
    try {
      passByOwner.set(p.owner, open(p.payload, "pass/" + p.owner));
    } catch {
      // Ignore malformed pass payloads cleanly.
    }
  }
  return passByOwner;
}

export function buildLogoRevMap(logoRows) {
  return new Map(
    (logoRows || []).map((r) => [
      String(r.id || "").slice("team-logo:".length),
      r.revision || "",
    ]),
  );
}

export function buildDeckRevMap(deckRows) {
  return new Map(
    (deckRows || []).map((r) => [
      String(r.id || "").slice("deck-file:".length),
      r.revision || "",
    ]),
  );
}

export function formatScreenTeam(rawTeam, passByOwner, logoRevs, entries = [], deckRevs = new Map()) {
  const t = readTeam(rawTeam);
  const code = t.ar_team_codes?.[0]?.code || fallbackCode(t.user_id);
  const members = (t.members || []).map((m, idx) => {
    const p = m.id ? passByOwner.get(m.id) : null;
    return {
      id: m.id || `${t.user_id}:m:${idx}`,
      name: m.name || "",
      year: m.year || "",
      serial: p?.serial || "",
      isLeader: idx === 0,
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
  const rev = logoRevs.get(t.user_id) || "";
  const deckRev = deckRevs.get(t.user_id) || "";
  const lb = (entries || []).find(
    (e) =>
      (e.teamCode && e.teamCode.toUpperCase() === code.toUpperCase()) ||
      e.teamName.trim().toLowerCase() === String(t.name || "").trim().toLowerCase(),
  );

  return {
    teamId: t.user_id,
    teamCode: code,
    name: t.name || "",
    college: t.college || "",
    track: t.ar_tracks?.title || "Open Innovation",
    status: t.status || "",
    project: t.project || "",
    deck: publicTeamDeckUrl(t.user_id, deckRev) || t.deck || "",
    video: t.video || "",
    teamLogo: publicTeamLogoUrl(t.user_id, rev),
    leader: members[0]?.name || "",
    members,
    checkedInCount,
    totalMembers: members.length,
    latestCheckinAt,
    points: lb ? lb.points : null,
    rank: lb ? lb.rank : null,
  };
}

function teamFromLeaderboardEntry(entry) {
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
    points: entry.points,
    rank: entry.rank,
  };
}

export async function resolveStageTeams(stage, entries = []) {
  const curId = String(stage?.currentTeamId || "").trim();
  const nextId = String(stage?.nextTeamId || "").trim();
  const rawIds = [curId, nextId].filter(Boolean);
  if (!rawIds.length) return { currentTeam: null, nextTeam: null };

  const lbById = new Map((entries || []).map((e) => [e.id, e]));
  const candidateUserIds = Array.from(
    new Set(
      rawIds.filter(
        (id) =>
          id &&
          (!DEMO_ID || id !== DEMO_ID) &&
          !lbById.has(id),
      ),
    ),
  );

  let teamsMap = new Map();
  if (candidateUserIds.length) {
    const logoKeys = candidateUserIds.map((id) => teamLogoKey(id));
    const [teamsRaw, passesRaw, logosRaw] = await Promise.all([
      db
        .from("ar_teams")
        .select("*,ar_tracks(title),ar_team_codes(code)")
        .in("user_id", candidateUserIds)
        .then(take),
      db
        .from("ar_passes")
        .select("owner,team_id,payload")
        .in("team_id", candidateUserIds)
        .then(take),
      db
        .from("ar_designs")
        .select("id,revision")
        .in("id", logoKeys)
        .then(take),
    ]);
    const passByOwner = buildPassOwnerMap(passesRaw);
    const logoRevs = buildLogoRevMap(logosRaw);
    for (const row of teamsRaw) {
      const formatted = formatScreenTeam(row, passByOwner, logoRevs, entries);
      teamsMap.set(formatted.teamId, formatted);
    }
  }

  const pick = (id) => {
    if (!id) return null;
    if (teamsMap.has(id)) return teamsMap.get(id);
    if (lbById.has(id)) return teamFromLeaderboardEntry(lbById.get(id));
    return null;
  };

  return {
    currentTeam: pick(curId),
    nextTeam: pick(nextId),
  };
}
