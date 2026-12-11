import { randomUUID } from "node:crypto";
import { auth, cors, done, fail, text } from "../_lib/access.js";
import {
  cleanTeamFields,
  getPublicLeaderboard,
  mutateLeaderboard,
  parsePoints,
  readLeaderboardDoc,
  roundPoints,
} from "../_lib/leaderboard.js";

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

      const id = text(b.id, 64);
      if (!id) fail(400, "Select a leaderboard entry to update.");
      const now = new Date().toISOString();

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
