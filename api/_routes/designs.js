import db from "../_lib/db-client.js";
import { cors, auth, done, fail } from "../_lib/access.js";
import {
  design,
  viewDesign,
  saveDesign,
  backgroundBytes,
  holder,
  loadTeam,
} from "../_lib/credentials.js";
import { DEMO_ID } from "../_lib/portal-session.js";
export default async function handler(req, res) {
  if (cors(req, res)) return;
  try {
    if (req.method === "GET" && req.query.image) {
      await auth(req);
      const k = req.query.image;
      const d = await design(k);
      res.setHeader("Content-Type", "image/jpeg");
      res.setHeader("Cache-Control", "private, max-age=300, stale-while-revalidate=600");
      res.setHeader("X-Content-Type-Options", "nosniff");
      return res.send(await backgroundBytes(k, d));
    }
    await auth(req, true);
    if (req.method === "GET") {
      const [p, c] = await Promise.all([design("pass"), design("certificate")]);
      const dummy = DEMO_ID
        ? await db
            .from("ar_teams")
            .select("user_id")
            .eq("user_id", DEMO_ID)
            .maybeSingle()
        : { data: null };
      const sample = dummy.data
        ? holder(await loadTeam(DEMO_ID), DEMO_ID)
        : {
            name: "Preview participant",
            team: "Sample squad",
            teamId: "PREVIEW-001",
            username: "preview",
            year: "1",
            demo: true,
          };
      return res.json({
        pass: viewDesign("pass", p),
        certificate: viewDesign("certificate", c),
        sample,
      });
    }
    if (req.method === "PUT")
      return res.json(await saveDesign(req.body?.kind, req.body || {}));
    fail(405, "Method not allowed.");
  } catch (e) {
    done(res, e);
  }
}
