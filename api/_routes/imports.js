import db from "../_lib/db-client.js";
import { randomUUID } from "node:crypto";
import { auth, cors, done, fail, take, text, link } from "../_lib/access.js";
import { readTeam, storeTeam } from "../_lib/vault.js";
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
import participants from "./participants.js";
import results from "./results.js";
import posts from "./posts.js";
export default async function handler(req, res) {
  if (cors(req, res)) return;
  try {
    await auth(req, true);
    if (req.method !== "POST") fail(405, "Use POST.");
    const { kind, action } = req.body || {},
      rows = req.body?.rows;
    if (
      !["teams", "participants", "results", "posts"].includes(kind) ||
      !["preview", "apply"].includes(action) ||
      !Array.isArray(rows) ||
      !rows.length ||
      rows.length > 25 ||
      (action === "apply" && rows.length !== 1)
    )
      fail(400, "Preview up to 25 rows and apply one validated row at a time.");
    let teamsQuery = db
      .from("ar_teams")
      .select("*,ar_team_codes(code)");
    if (DEMO_ID) teamsQuery = teamsQuery.neq("user_id", DEMO_ID);
    const teams = take(await teamsQuery).map(readTeam);
    const byCode = new Map(
      teams.map((t) => [
        t.ar_team_codes?.[0]?.code || fallbackCode(t.user_id),
        t,
      ]),
    );
    const tracks = new Set(
      take(await db.from("ar_tracks").select("id")).map((t) => t.id),
    );
    const handles = new Set(
      teams.flatMap((t) => t.members.map((m) => m.username).filter(Boolean)),
    );
    const places =
      kind === "results"
        ? take(await db.from("ar_results").select("rank,team_id"))
        : [];
    const titles =
      kind === "posts"
        ? take(await db.from("ar_posts").select("kind,title"))
        : [];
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
        kind === "teams"
          ? code
          : kind === "participants"
            ? String(r.username || "").toLowerCase()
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
        if (t) issues.push("Team ID already exists.");
        if (
          !text(r.name) ||
          !text(r.college) ||
          String(r.name).length > 80 ||
          String(r.college).length > 200
        )
          issues.push("A valid name and college are required.");
        if (!tracks.has(Number(r.track_id))) issues.push("Unknown track ID.");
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
    if (review[0].issues.length) fail(409, review[0].issues.join(" "));
    const r = rows[0],
      code = cleanCode(r.team_id),
      t = byCode.get(code);
    if (kind === "teams") {
      const id = randomUUID();
      take(
        await db
          .from("ar_teams")
          .insert(
            storeTeam(
              {
                user_id: id,
                name: text(r.name, 80),
                college: text(r.college),
                track_id: Number(r.track_id),
                members: [],
                email: "",
                project: "",
                deck: "",
                video: "",
                status: "Under review",
              },
              id,
            ),
          )
          .select("user_id")
          .single(),
      );
      try {
        await addRef(id, code);
      } catch (e) {
        await db.from("ar_teams").delete().eq("user_id", id);
        throw e;
      }
      return res.status(201).json({ team_id: code });
    }
    // Reuse the normal protected mutation paths, including their uniqueness and authorization checks.
    if (kind === "participants") {
      req.body = {
        team_id: t.user_id,
        name: r.name,
        username: r.username,
        year: String(r.year),
        password: r.password,
      };
      return await participants(req, res);
    }
    if (kind === "results") {
      req.body = {
        team_id: t.user_id,
        rank: Number(r.rank),
        project: r.project,
      };
      return await results(req, res);
    }
    req.body = {
      kind: r.kind,
      title: r.title,
      body: r.body,
      link: r.link || "",
      image: "",
    };
    return await posts(req, res);
  } catch (e) {
    done(res, e);
  }
}
