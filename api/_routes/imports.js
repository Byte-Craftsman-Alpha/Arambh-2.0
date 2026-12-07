import db from "../_lib/db-client.js";
import { randomUUID } from "node:crypto";
import { auth, cors, done, fail, take, text, link } from "../_lib/access.js";
import { invalidate, invalidatePrefix } from "../_lib/cache.js";
import { readTeam, seal, storeTeam } from "../_lib/vault.js";
import {
  addRef,
  cleanCode,
  codeValid,
  fallbackCode,
} from "../_lib/credentials.js";
import {
  DEMO_ID,
  ADMIN_USERNAME,
  DEMO_USERNAME,
} from "../_lib/portal-session.js";

const VALID_STATUSES = [
  "Under review",
  "Shortlisted",
  "Not shortlisted",
  "Completed",
];

function normalizeStatus(raw) {
  if (raw === undefined || raw === null) return undefined;
  const s = String(raw).trim();
  if (!s) return undefined;
  const low = s.toLowerCase().replace(/[_-]+/g, " ");
  if (["under review", "review", "in review", "pending"].includes(low))
    return "Under review";
  if (["shortlisted", "shortlist", "approved", "accept", "accepted"].includes(low))
    return "Shortlisted";
  if (["not shortlisted", "not-shortlisted", "rejected", "declined"].includes(low))
    return "Not shortlisted";
  if (["completed", "complete", "done", "finished"].includes(low))
    return "Completed";
  return null;
}

function parsePermission(raw) {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw === "boolean") return raw;
  const s = String(raw).trim().toLowerCase();
  if (!s) return undefined;
  if (["auto", "default", "deadline", "null"].includes(s)) return null;
  if (["true", "yes", "y", "1", "allow", "allowed", "enable", "enabled", "open", "unlock", "unlocked"].includes(s))
    return true;
  if (["false", "no", "n", "0", "deny", "denied", "lock", "locked", "disable", "disabled", "closed"].includes(s))
    return false;
  return "invalid";
}

async function runPool(items, concurrency, worker) {
  const out = new Array(items.length);
  let next = 0;
  const runners = Array.from(
    { length: Math.min(concurrency, items.length) },
    async () => {
      while (next < items.length) {
        const idx = next++;
        out[idx] = await worker(items[idx], idx);
      }
    },
  );
  await Promise.all(runners);
  return out;
}

export default async function handler(req, res) {
  if (cors(req, res)) return;
  try {
    await auth(req, true);
    if (req.method !== "POST") fail(405, "Use POST.");
    const { kind, action, updateExisting } = req.body || {},
      rows = req.body?.rows;
    if (
      !["teams", "submissions", "participants", "results", "posts"].includes(
        kind,
      ) ||
      !["preview", "apply"].includes(action) ||
      !Array.isArray(rows) ||
      !rows.length ||
      rows.length > 25
    )
      fail(400, "Preview or apply 1–25 rows at a time.");

    let teamsQuery = db.from("ar_teams").select("*,ar_team_codes(code)");
    if (DEMO_ID) teamsQuery = teamsQuery.neq("user_id", DEMO_ID);
    const [teamsRaw, tracksRaw, placesRaw, titlesRaw] = await Promise.all([
      teamsQuery.then(take),
      db.from("ar_tracks").select("id").then(take),
      kind === "results"
        ? db.from("ar_results").select("rank,team_id").then(take)
        : Promise.resolve([]),
      kind === "posts"
        ? db.from("ar_posts").select("kind,title").then(take)
        : Promise.resolve([]),
    ]);

    const teams = teamsRaw.map(readTeam);
    const byCode = new Map(
      teams.map((t) => [
        t.ar_team_codes?.[0]?.code || fallbackCode(t.user_id),
        t,
      ]),
    );
    const tracks = new Set(tracksRaw.map((t) => t.id));
    const handles = new Set(
      teams.flatMap((t) => t.members.map((m) => m.username).filter(Boolean)),
    );
    const places = placesRaw;
    const titles = titlesRaw;

    const keys = new Set(),
      seats = new Map(),
      names = new Set(),
      plannedWinners = new Set();

    const review = rows.map((r, i) => {
      const issues = [];
      if (!r || typeof r !== "object" || Array.isArray(r))
        return {
          row: i + 1,
          label: "Invalid row",
          issues: ["Expected a record."],
        };
      const code = cleanCode(r.team_id),
        t = byCode.get(code);
      const key =
        kind === "teams" || kind === "submissions"
          ? code
          : kind === "participants"
            ? String(r.username || "").trim().toLowerCase()
            : kind === "results"
              ? String(r.rank)
              : String(r.kind) + "/" + String(r.title);
      if (keys.has(key)) issues.push("Duplicate key within this file.");
      keys.add(key);

      if (kind === "teams") {
        if (!codeValid(code))
          issues.push(
            "Team ID must be 3–32 letters, numbers, dashes or underscores.",
          );
        if (t && !updateExisting) issues.push("Team ID already exists.");
        if (
          !text(r.name) ||
          !text(r.college) ||
          String(r.name).length > 80 ||
          String(r.college).length > 200
        )
          issues.push("A valid name and college are required.");
        if (!tracks.has(Number(r.track_id))) issues.push("Unknown track ID.");
      }

      if (kind === "submissions") {
        if (!codeValid(code))
          issues.push(
            "Team ID must be 3–32 letters, numbers, dashes or underscores.",
          );
        if (!t) issues.push("Unknown live team ID; import teams first.");
        if (r.name !== undefined && String(r.name).trim() && String(r.name).trim().length > 80)
          issues.push("Team name cannot exceed 80 characters.");
        if (r.college !== undefined && String(r.college).trim() && String(r.college).trim().length > 200)
          issues.push("College cannot exceed 200 characters.");
        if (r.track_id !== undefined && String(r.track_id).trim() && !tracks.has(Number(r.track_id)))
          issues.push("Unknown track ID.");
      }

      if (kind === "teams" || kind === "submissions") {
        if (r.project !== undefined && String(r.project).trim().length > 3000)
          issues.push("Project proposal cannot exceed 3,000 characters.");
        if (r.deck !== undefined && String(r.deck).trim() && !link(String(r.deck).trim()))
          issues.push("Presentation link must use HTTPS.");
        if (r.video !== undefined && String(r.video).trim() && !link(String(r.video).trim()))
          issues.push("Concept video link must use HTTPS.");
        if (parsePermission(r.can_edit) === "invalid")
          issues.push("Permission to edit must be yes/no, true/false, allow/lock, or auto.");
        const st = normalizeStatus(r.status);
        if (st === null)
          issues.push("Status must be Under review, Shortlisted, Not shortlisted, or Completed.");
      }

      if (kind === "participants" || kind === "results") {
        if (!t) issues.push("Unknown live team ID; import teams first.");
      }

      if (kind === "participants") {
        const h = String(r.username || "")
          .trim()
          .toLowerCase();
        if (
          !/^[a-z0-9][a-z0-9._-]{2,31}$/.test(h) ||
          handles.has(h) ||
          [
            "admin",
            "organizer",
            "demo",
            "staff",
            ADMIN_USERNAME,
            DEMO_USERNAME,
          ].includes(h)
        )
          issues.push("Username is invalid, reserved or already assigned.");
        if (
          typeof r.password !== "string" ||
          r.password.length < 12 ||
          r.password.length > 128
        )
          issues.push("Password must contain 12–128 characters.");
        if (
          !text(r.name) ||
          r.name.length > 100 ||
          !["1", "2"].includes(String(r.year))
        )
          issues.push("Enter a full name and year 1 or 2.");
        if (t) {
          const n = (seats.get(code) || 0) + 1;
          seats.set(code, n);
          if (t.members.length + n > 5)
            issues.push("Roster would exceed five members.");
          const name = String(r.name || "")
            .trim()
            .toLowerCase();
          if (
            t.members.some((m) => m.name.toLowerCase() === name) ||
            names.has(code + "/" + name)
          )
            issues.push("Duplicate name in team.");
          names.add(code + "/" + name);
        }
      }

      if (kind === "results") {
        if (![1, 2, 3].includes(Number(r.rank)) || !text(r.project))
          issues.push("Rank 1–3 and a project title are required.");
        if (
          places.some(
            (p) => p.rank === Number(r.rank) || p.team_id === t?.user_id,
          ) ||
          plannedWinners.has(code)
        )
          issues.push("Placement or team already has a result.");
        plannedWinners.add(code);
      }

      if (kind === "posts") {
        if (
          !["Article", "Social"].includes(r.kind) ||
          !text(r.title) ||
          !text(r.body)
        )
          issues.push("Choose Article or Social and provide title and body.");
        if (r.link && !link(r.link))
          issues.push("Source links must use HTTPS.");
        if (titles.some((p) => p.kind === r.kind && p.title === r.title))
          issues.push("Post already exists.");
      }

      return {
        row: i + 1,
        label: text(r.name || r.project || r.title || r.username || code, 100),
        issues,
      };
    });

    if (action === "preview")
      return res.json({ review, ready: review.every((x) => !x.issues.length) });

    if (kind === "teams" || kind === "submissions") {
      const resultsList = await runPool(rows, 6, async (r, i) => {
        if (review[i].issues.length)
          return { row: i + 1, ok: false, message: review[i].issues.join(" ") };
        const code = cleanCode(r.team_id),
          existing = byCode.get(code);
        try {
          const st = normalizeStatus(r.status);
          const perm = parsePermission(r.can_edit);
          if (existing) {
            const patch = {};
            if (r.name !== undefined && text(r.name, 80))
              patch.name = text(r.name, 80);
            if (r.college !== undefined && text(r.college))
              patch.college = text(r.college);
            if (r.track_id !== undefined && String(r.track_id).trim())
              patch.track_id = Number(r.track_id);
            if (r.project !== undefined && String(r.project).trim() !== "")
              patch.project = text(r.project, 3000);
            if (r.deck !== undefined && String(r.deck).trim() !== "")
              patch.deck = link(String(r.deck).trim());
            if (r.video !== undefined) {
              const v = String(r.video).trim();
              patch.video = v ? link(v) : "";
            }
            if (st && VALID_STATUSES.includes(st)) patch.status = st;
            const dbPatch = storeTeam(patch, existing.user_id);
            if (perm !== undefined && perm !== "invalid") dbPatch.can_edit = perm;
            if (!Object.keys(dbPatch).length)
              return { row: i + 1, ok: true, message: "No changes" };
            take(
              await db
                .from("ar_teams")
                .update(dbPatch)
                .eq("user_id", existing.user_id)
                .select("user_id")
                .single(),
            );
            invalidate("team:" + existing.user_id);
            return { row: i + 1, ok: true, message: "Updated" };
          }
          const id = randomUUID();
          const row = storeTeam(
            {
              user_id: id,
              name: text(r.name, 80),
              college: text(r.college),
              track_id: Number(r.track_id),
              members: [],
              email: "",
              project: r.project ? text(r.project, 3000) : "",
              deck: r.deck ? link(String(r.deck).trim()) : "",
              video: r.video ? link(String(r.video).trim()) : "",
              status: st && VALID_STATUSES.includes(st) ? st : "Under review",
            },
            id,
          );
          if (perm !== undefined && perm !== "invalid") row.can_edit = perm;
          take(
            await db.from("ar_teams").insert(row).select("user_id").single(),
          );
          try {
            await addRef(id, code);
          } catch (e) {
            await db.from("ar_teams").delete().eq("user_id", id);
            throw e;
          }
          return { row: i + 1, ok: true, message: "Imported" };
        } catch (err) {
          return {
            row: i + 1,
            ok: false,
            message: err?.message || "Failed to save team.",
          };
        }
      });
      invalidatePrefix("scanner:");
      return res.status(200).json({ results: resultsList });
    }

    if (kind === "participants") {
      // Create Auth users in parallel, then group additions per team so each team row updates atomically.
      const created = await runPool(rows, 5, async (r, i) => {
        if (review[i].issues.length)
          return { row: i + 1, ok: false, message: review[i].issues.join(" ") };
        const code = cleanCode(r.team_id),
          team = byCode.get(code),
          username = String(r.username).trim().toLowerCase(),
          email = username + "@aarambh.events";
        const resAuth = await db.auth.admin.createUser({
          email,
          password: r.password,
          email_confirm: true,
          app_metadata: {
            aarambh_username: username,
            aarambh_access: true,
            aarambh_workspace: team.user_id,
            aarambh_role: "participant",
          },
        });
        if (resAuth.error) {
          return {
            row: i + 1,
            ok: false,
            message:
              resAuth.error.message || "The participant login could not be created.",
          };
        }
        return {
          row: i + 1,
          ok: true,
          teamId: team.user_id,
          member: {
            name: text(r.name, 101),
            year: String(r.year),
            id: resAuth.data.user.id,
            username,
          },
        };
      });

      const byTeam = new Map();
      for (const item of created) {
        if (!item.ok) continue;
        if (!byTeam.has(item.teamId)) byTeam.set(item.teamId, []);
        byTeam.get(item.teamId).push(item);
      }

      const finalResults = new Array(rows.length);
      for (const item of created) {
        if (!item.ok) finalResults[item.row - 1] = item;
      }

      await runPool([...byTeam.entries()], 6, async ([teamId, items]) => {
        const rawTeam = teamsRaw.find((x) => x.user_id === teamId);
        const decoded = readTeam(rawTeam);
        const nextMembers = [...decoded.members, ...items.map((x) => x.member)];
        try {
          const updated = take(
            await db
              .from("ar_teams")
              .update(
                storeTeam(
                  {
                    members: nextMembers,
                    email: nextMembers[0]?.username
                      ? nextMembers[0].username + "@aarambh.events"
                      : decoded.email,
                    status: decoded.status || "Under review",
                  },
                  teamId,
                ),
              )
              .eq("user_id", teamId)
              .eq("members", JSON.stringify(rawTeam.members))
              .select("user_id")
              .maybeSingle(),
          );
          if (!updated) throw new Error("Roster changed in another session.");
          invalidate("team:" + teamId);
          for (const item of items) {
            finalResults[item.row - 1] = {
              row: item.row,
              ok: true,
              message: "Imported",
            };
          }
        } catch (err) {
          await Promise.all(
            items.map((x) =>
              db.auth.admin.deleteUser(x.member.id).catch(() => {}),
            ),
          );
          for (const item of items) {
            finalResults[item.row - 1] = {
              row: item.row,
              ok: false,
              message: err?.message || "Roster update failed.",
            };
          }
        }
      });
      invalidatePrefix("scanner:");
      return res.status(200).json({ results: finalResults });
    }

    if (kind === "results") {
      const resultsList = await runPool(rows, 3, async (r, i) => {
        if (review[i].issues.length)
          return { row: i + 1, ok: false, message: review[i].issues.join(" ") };
        const code = cleanCode(r.team_id),
          team = byCode.get(code),
          rank = Number(r.rank);
        try {
          take(
            await db
              .from("ar_results")
              .insert({
                rank,
                team_id: team.user_id,
                project: seal(text(r.project, 200), `result/${rank}/${team.user_id}`),
              })
              .select("rank")
              .single(),
          );
          return { row: i + 1, ok: true, message: "Imported" };
        } catch (err) {
          return {
            row: i + 1,
            ok: false,
            message: err?.message || "Failed to publish result.",
          };
        }
      });
      return res.status(200).json({ results: resultsList });
    }

    // posts
    const postResults = await runPool(rows, 5, async (r, i) => {
      if (review[i].issues.length)
        return { row: i + 1, ok: false, message: review[i].issues.join(" ") };
      try {
        take(
          await db
            .from("ar_posts")
            .insert({
              kind: r.kind,
              title: text(r.title, 180),
              body: text(r.body, 10000),
              image: "",
              link: r.link ? link(r.link) : "",
            })
            .select("id")
            .single(),
        );
        return { row: i + 1, ok: true, message: "Imported" };
      } catch (err) {
        return {
          row: i + 1,
          ok: false,
          message: err?.message || "Failed to publish post.",
        };
      }
    });
    return res.status(200).json({ results: postResults });
  } catch (e) {
    done(res, e);
  }
}
