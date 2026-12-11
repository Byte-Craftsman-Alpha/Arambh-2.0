import { randomUUID } from "node:crypto";
import db from "./db-client.js";
import { fail, take, text } from "./access.js";
import { invalidate } from "./cache.js";
import { open, seal } from "./vault.js";
import { broadcastScreenEvent, SCREEN_CHANNEL } from "./screen-broadcast.js";
import { resolveStageTeams } from "./screen-teams.js";

export const LEADERBOARD_KEY = "leaderboard:v1";
const LEADERBOARD_CONTEXT = "leaderboard/v1";
const MAX_ENTRIES = 250;
const MAX_POINTS = 1000000;

export function emptyStage() {
  return {
    currentTeamId: "",
    nextTeamId: "",
    stageNote: "",
    updatedAt: null,
  };
}

export function normalizeStage(raw) {
  if (!raw || typeof raw !== "object") return emptyStage();
  return {
    currentTeamId: text(raw.currentTeamId || "", 64),
    nextTeamId: text(raw.nextTeamId || "", 64),
    stageNote: text(raw.stageNote || "", 120),
    updatedAt: raw.updatedAt ? String(raw.updatedAt) : null,
  };
}

export function normalizeCallout(raw) {
  if (!raw || typeof raw !== "object") return null;
  const title = text(raw.title || "", 100);
  if (!title) return null;
  const kind = raw.kind === "team" ? "team" : "participant";
  return {
    id: text(raw.id || "", 64) || randomUUID(),
    kind,
    title,
    subtitle: text(raw.subtitle || "", 160),
    message: text(raw.message || "", 200),
    teamId: text(raw.teamId || "", 64),
    memberId: text(raw.memberId || "", 64),
    memberName: text(raw.memberName || "", 80),
    teamName: text(raw.teamName || "", 80),
    teamCode: text(raw.teamCode || "", 32).toUpperCase(),
    track: text(raw.track || "", 80),
    createdAt: raw.createdAt ? String(raw.createdAt) : new Date().toISOString(),
  };
}

function withoutStageScore(team) {
  return team ? { ...team, points: null, rank: null } : null;
}

export function roundPoints(value) {
  return Math.round(value * 100) / 100;
}

export function parsePoints(raw, fallback = undefined) {
  if (raw === undefined || raw === null) {
    if (fallback !== undefined) return fallback;
    fail(400, "Enter a valid non-negative point value.");
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) {
      if (fallback !== undefined) return fallback;
      fail(400, "Enter a valid non-negative point value.");
    }
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num < 0 || num > MAX_POINTS) {
      fail(400, `Points must be between 0 and ${MAX_POINTS.toLocaleString()}.`);
    }
    return roundPoints(num);
  }
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0 || raw > MAX_POINTS) {
    fail(400, `Points must be between 0 and ${MAX_POINTS.toLocaleString()}.`);
  }
  return roundPoints(raw);
}

/**
 * Sorts leaderboard entries by points descending (ties broken deterministically by
 * earliest achievement timestamp, then creation time, then team name) and assigns
 * automated competition ranks. Positive-point ties share the same rank; 0-point
 * entries sit sequentially after scored teams without podium medals.
 */
export function rankLeaderboard(rawEntries) {
  const list = Array.isArray(rawEntries)
    ? rawEntries.map((e) => ({
        id: String(e.id || ""),
        teamName: String(e.teamName || "").trim(),
        points: roundPoints(Math.max(0, Number(e.points) || 0)),
        track: String(e.track || "").trim(),
        project: String(e.project || "").trim(),
        teamCode: String(e.teamCode || "").trim(),
        teamId: String(e.teamId || "").trim(),
        createdAt: String(e.createdAt || ""),
        updatedAt: String(e.updatedAt || ""),
        pointsUpdatedAt: String(e.pointsUpdatedAt || e.createdAt || ""),
      }))
    : [];

  list.sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    const at = Date.parse(a.pointsUpdatedAt || a.createdAt || "0") || 0;
    const bt = Date.parse(b.pointsUpdatedAt || b.createdAt || "0") || 0;
    if (at !== bt) return at - bt;
    const byName = a.teamName.localeCompare(b.teamName, undefined, {
      sensitivity: "base",
    });
    if (byName !== 0) return byName;
    return a.id.localeCompare(b.id);
  });

  const positiveCounts = new Map();
  for (const item of list) {
    if (item.points > 0) {
      positiveCounts.set(item.points, (positiveCounts.get(item.points) || 0) + 1);
    }
  }

  let currentRank = 0;
  let lastPoints = null;
  return list.map((item, idx) => {
    let rank;
    let tied = false;
    if (item.points > 0) {
      if (lastPoints !== item.points) {
        rank = idx + 1;
        currentRank = rank;
        lastPoints = item.points;
      } else {
        rank = currentRank;
      }
      tied = (positiveCounts.get(item.points) || 0) > 1;
    } else {
      rank = idx + 1;
    }
    return {
      ...item,
      rank,
      tied,
    };
  });
}

export async function readLeaderboardDoc() {
  const row = take(
    await db
      .from("ar_designs")
      .select("id,revision,payload")
      .eq("id", LEADERBOARD_KEY)
      .maybeSingle(),
  );
  if (!row) {
    return {
      entries: [],
      stage: emptyStage(),
      callout: null,
      revision: "",
      updatedAt: null,
      locked: false,
    };
  }
  const saved = open(row.payload, LEADERBOARD_CONTEXT);
  const entries = rankLeaderboard(saved?.entries || []);
  return {
    entries,
    stage: normalizeStage(saved?.stage),
    callout: normalizeCallout(saved?.callout),
    revision: row.revision || "",
    updatedAt: saved?.updatedAt || null,
    locked: saved?.locked === true,
  };
}

export async function getPublicLeaderboard() {
  const doc = await readLeaderboardDoc();
  const resolved = await resolveStageTeams(doc.stage, doc.entries).catch(() => ({
    currentTeam: null,
    nextTeam: null,
  }));
  return {
    entries: doc.locked ? [] : doc.entries,
    stage: doc.stage,
    callout: doc.callout,
    currentTeam: doc.locked
      ? withoutStageScore(resolved.currentTeam)
      : resolved.currentTeam,
    nextTeam: doc.locked
      ? withoutStageScore(resolved.nextTeam)
      : resolved.nextTeam,
    updatedAt: doc.updatedAt,
    revision: doc.revision,
    locked: doc.locked,
    realtime: {
      url: process.env.NEXT_PUBLIC_SUPABASE_URL || "",
      key: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "",
      channel: SCREEN_CHANNEL,
    },
  };
}

export async function mutateLeaderboard(mutator) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const current = await readLeaderboardDoc();
    const result = mutator(
      current.entries.map((e) => ({ ...e })),
      current,
    );
    const nextEntries = rankLeaderboard(
      result.entries !== undefined ? result.entries : current.entries,
    );
    if (nextEntries.length > MAX_ENTRIES) {
      fail(400, `Leaderboard supports up to ${MAX_ENTRIES} teams.`);
    }
    const nextStage = normalizeStage(
      result.stage !== undefined ? result.stage : current.stage,
    );
    const nextCallout =
      result.callout !== undefined
        ? normalizeCallout(result.callout)
        : current.callout;
    const locked =
      typeof result.locked === "boolean" ? result.locked : current.locked;

    const now = new Date().toISOString();
    const nextRevision = randomUUID();
    const payload = seal(
      {
        entries: nextEntries,
        stage: nextStage,
        callout: nextCallout,
        updatedAt: now,
        locked,
      },
      LEADERBOARD_CONTEXT,
    );

    if (!current.revision) {
      const inserted = await db
        .from("ar_designs")
        .insert({ id: LEADERBOARD_KEY, revision: nextRevision, payload })
        .select("id")
        .maybeSingle();
      if (inserted.error?.code === "23505") continue;
      take(inserted);
    } else {
      const updated = take(
        await db
          .from("ar_designs")
          .update({ revision: nextRevision, payload })
          .eq("id", LEADERBOARD_KEY)
          .eq("revision", current.revision)
          .select("id")
          .maybeSingle(),
      );
      if (!updated) continue;
    }

    invalidate("leaderboard:snapshot");
    invalidate("screen:snapshot");
    invalidate("event:meta");

    const resolved = await resolveStageTeams(nextStage, nextEntries).catch(() => ({
      currentTeam: null,
      nextTeam: null,
    }));

    const wsPayload = {
      updatedAt: now,
      revision: nextRevision,
      locked,
      entries: locked ? [] : nextEntries,
      stage: nextStage,
      callout: nextCallout,
      currentTeam: locked
        ? withoutStageScore(resolved.currentTeam)
        : resolved.currentTeam,
      nextTeam: locked
        ? withoutStageScore(resolved.nextTeam)
        : resolved.nextTeam,
    };
    const serializedSize = Buffer.byteLength(JSON.stringify(wsPayload));
    await broadcastScreenEvent(
      "leaderboard",
      serializedSize < 56000
        ? wsPayload
        : {
            updatedAt: now,
            revision: nextRevision,
            locked,
            entries: null,
            stage: nextStage,
            callout: nextCallout,
          },
    );

    return {
      entries: nextEntries,
      stage: nextStage,
      callout: nextCallout,
      currentTeam: locked
        ? withoutStageScore(resolved.currentTeam)
        : resolved.currentTeam,
      nextTeam: locked
        ? withoutStageScore(resolved.nextTeam)
        : resolved.nextTeam,
      updatedAt: now,
      revision: nextRevision,
      locked,
      entry: result.entry
        ? nextEntries.find((x) => x.id === result.entry.id) || result.entry
        : null,
    };
  }
  fail(409, "Leaderboard updated in another session. Please retry.");
}

export function cleanTeamFields(body, existing = null) {
  const teamName = text(body.teamName, 80);
  if (!teamName) fail(400, "Enter a team name.");
  const track =
    body.track !== undefined ? text(body.track, 80) : existing?.track || "";
  const project =
    body.project !== undefined
      ? text(body.project, 160)
      : existing?.project || "";
  const teamCode =
    body.teamCode !== undefined
      ? text(body.teamCode, 32).toUpperCase()
      : existing?.teamCode || "";
  return { teamName, track, project, teamCode };
}
