import { randomUUID } from "node:crypto";
import db from "../_lib/db-client.js";
import { auth, cors, done, fail, take, text } from "../_lib/access.js";
import { readTeam } from "../_lib/vault.js";
import { fallbackCode } from "../_lib/credentials.js";
import {
  cleanTeamFields,
  emptyStage,
  getPublicLeaderboard,
  mutateLeaderboard,
  parsePoints,
  readLeaderboardDoc,
  roundPoints,
} from "../_lib/leaderboard.js";

async function hydrateCalloutFromDb(b) {
  const kind = b.kind === "team" ? "team" : "participant";
  const teamId = text(b.teamId || "", 64);
  const memberId = text(b.memberId || "", 64);
  let teamName = text(b.teamName || "", 80);
  let teamCode = text(b.teamCode || "", 32).toUpperCase();
  let track = text(b.track || "", 80);
  let memberName = text(b.memberName || "", 80);

  if (teamId) {
    const raw = take(
      await db
        .from("ar_teams")
        .select("*,ar_tracks(title),ar_team_codes(code)")
        .eq("user_id", teamId)
        .maybeSingle(),
    );
    if (raw) {
      const t = readTeam(raw);
      teamName = teamName || t.name || "";
      teamCode = teamCode || t.ar_team_codes?.[0]?.code || fallbackCode(t.user_id);
      track = track || t.ar_tracks?.title || "Open Innovation";
      if (kind === "participant" && !memberName) {
        const idx = memberId.startsWith(`${t.user_id}:m:`)
          ? Number(memberId.split(":m:")[1])
          : -1;
        const found =
          (t.members || []).find((m) => m.id && m.id === memberId) ||
          (idx >= 0 ? (t.members || [])[idx] : null);
        if (found) memberName = found.name || "";
      }
    }
  }

  const title =
    text(b.title || "", 100) ||
    (kind === "participant" ? memberName : teamName) ||
    teamName;
  if (!title) fail(400, "Select a participant or team for the callout.");

  const subtitleParts =
    kind === "participant"
      ? [teamName, teamCode, track].filter(Boolean)
      : [teamCode, track].filter(Boolean);
  const subtitle = text(b.subtitle || "", 160) || subtitleParts.join(" · ");
  const message =
    text(b.message || "", 200) ||
    (kind === "participant"
      ? "Please report to the main stage / presentation desk."
      : "Get ready — your team is called for stage presentation.");

  return {
    id: randomUUID(),
    kind,
    title,
    subtitle,
    message,
    teamId,
    memberId,
    memberName,
    teamName,
    teamCode,
    track,
    createdAt: new Date().toISOString(),
  };
}

export default async function handler(req, res) {
  if (cors(req, res)) return;
  try {
    if (req.method === "GET") {
      let data;
      if (req.query?.admin === "1") {
        await auth(req, true);
        data = await readLeaderboardDoc();
      } else {
        data = await getPublicLeaderboard();
      }
      res.setHeader("Cache-Control", "no-store, max-age=0");
      return res.json(data);
    }

    await auth(req, true);
    const b = req.body || {};

    if (req.method === "POST") {
      const fields = cleanTeamFields(b);
      const teamId = text(b.teamId || "", 64);
      const points = parsePoints(b.points, 0);
      const now = new Date().toISOString();

      const saved = await mutateLeaderboard((entries) => {
        const dup = entries.some(
          (e) => e.teamName.toLowerCase() === fields.teamName.toLowerCase(),
        );
        if (dup) {
          fail(
            409,
            "That team is already on the leaderboard. Update its points instead.",
          );
        }
        const entry = {
          id: randomUUID(),
          ...fields,
          teamId,
          points,
          createdAt: now,
          updatedAt: now,
          pointsUpdatedAt: now,
        };
        return { entries: [...entries, entry], entry };
      });

      return res.status(201).json({ ok: true, ...saved });
    }

    if (req.method === "PUT") {
      const now = new Date().toISOString();

      if (b.action === "lock") {
        if (typeof b.locked !== "boolean") {
          fail(400, "Choose whether to lock or unlock the leaderboard.");
        }
        const saved = await mutateLeaderboard((entries) => ({
          entries,
          entry: null,
          locked: b.locked,
        }));
        return res.json({ ok: true, ...saved });
      }

      if (b.action === "stage") {
        const currentTeamId = text(b.currentTeamId || "", 64);
        const nextTeamId = text(b.nextTeamId || "", 64);
        const stageNote = text(b.stageNote || "", 120);
        const saved = await mutateLeaderboard((entries) => ({
          entries,
          stage: {
            currentTeamId,
            nextTeamId,
            stageNote,
            updatedAt: now,
          },
          entry: null,
        }));
        return res.json({ ok: true, ...saved });
      }

      if (b.action === "advance") {
        const saved = await mutateLeaderboard((entries, meta) => {
          const prevStage = meta.stage || emptyStage();
          const promotedId = prevStage.nextTeamId || "";
          const suppliedNext = text(b.nextTeamId || "", 64);
          return {
            entries,
            stage: {
              currentTeamId: promotedId,
              nextTeamId: suppliedNext === promotedId ? "" : suppliedNext,
              stageNote:
                b.stageNote !== undefined
                  ? text(b.stageNote, 120)
                  : prevStage.stageNote,
              updatedAt: now,
            },
            entry: null,
          };
        });
        return res.json({ ok: true, ...saved });
      }

      if (b.action === "callout") {
        const callout = await hydrateCalloutFromDb(b);
        const saved = await mutateLeaderboard((entries) => ({
          entries,
          callout,
          entry: null,
        }));
        return res.json({ ok: true, ...saved });
      }

      if (b.action === "clear_callout") {
        const saved = await mutateLeaderboard((entries) => ({
          entries,
          callout: null,
          entry: null,
        }));
        return res.json({ ok: true, ...saved });
      }

      const id = text(b.id, 64);
      if (!id) fail(400, "Select a leaderboard entry to update.");

      const saved = await mutateLeaderboard((entries) => {
        const idx = entries.findIndex((e) => e.id === id);
        if (idx === -1) fail(404, "Leaderboard team not found.");
        const current = entries[idx];

        let nextPoints = current.points;
        if (b.action === "adjust") {
          const delta = Number(b.delta);
          if (!Number.isFinite(delta) || Math.abs(delta) > 100000) {
            fail(400, "Enter a valid point adjustment.");
          }
          nextPoints = roundPoints(Math.max(0, current.points + delta));
        } else if (b.points !== undefined) {
          nextPoints = parsePoints(b.points);
        }

        const fields =
          b.teamName !== undefined
            ? cleanTeamFields(b, current)
            : {
                teamName: current.teamName,
                track:
                  b.track !== undefined ? text(b.track, 80) : current.track,
                project:
                  b.project !== undefined
                    ? text(b.project, 160)
                    : current.project,
                teamCode:
                  b.teamCode !== undefined
                    ? text(b.teamCode, 32).toUpperCase()
                    : current.teamCode,
              };

        if (
          fields.teamName.toLowerCase() !== current.teamName.toLowerCase() &&
          entries.some(
            (e, i) =>
              i !== idx &&
              e.teamName.toLowerCase() === fields.teamName.toLowerCase(),
          )
        ) {
          fail(409, "Another leaderboard entry already uses that team name.");
        }

        const updated = {
          ...current,
          ...fields,
          points: nextPoints,
          updatedAt: now,
          pointsUpdatedAt:
            nextPoints !== current.points ? now : current.pointsUpdatedAt,
        };

        const nextList = entries.map((e, i) => (i === idx ? updated : e));
        return { entries: nextList, entry: updated };
      });

      return res.json({ ok: true, ...saved });
    }

    if (req.method === "DELETE") {
      const now = b.clear === true;
      if (now) {
        const saved = await mutateLeaderboard(() => ({
          entries: [],
          entry: null,
        }));
        return res.json({ ok: true, ...saved });
      }
      const id = text(b.id, 64);
      if (!id) fail(400, "Select a leaderboard entry to remove.");
      const saved = await mutateLeaderboard((entries) => {
        if (!entries.some((e) => e.id === id)) {
          fail(404, "Leaderboard team not found.");
        }
        return { entries: entries.filter((e) => e.id !== id), entry: null };
      });
      return res.json({ ok: true, ...saved });
    }

    return res.status(405).json({ error: "Method not allowed." });
  } catch (e) {
    done(res, e);
  }
}
