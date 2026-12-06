import db from "../_lib/db-client.js";
import { cors, auth, take, done, fail, text, link } from "../_lib/access.js";
import { randomUUID } from "node:crypto";
export default async function handler(req, res) {
  if (cors(req, res)) return;
  try {
    if (req.method === "GET")
      return res.json(
        take(
          await db
            .from("ar_posts")
            .select("*")
            .order("id", { ascending: false }),
        ),
      );
    await auth(req, true);
    const b = req.body || {};
    if (req.method === "DELETE") {
      take(await db.from("ar_posts").delete().eq("id", b.id));
      return res.json({ ok: true });
    }
    if (!["POST", "PUT"].includes(req.method)) return res.status(405).end();
    if (
      !["Article", "Social", "Media"].includes(b.kind) ||
      !text(b.title) ||
      !text(b.body, 10000)
    )
      fail(400, "Add a category, title, and description.");
    let image =
      link(b.image) ||
      (/^\/art\/[a-z0-9-]+\.(webp|png)$/.test(b.image) ? b.image : "");
    if (b.file) {
      const bytes = Buffer.from(b.file, "base64");
      const png = bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a";
      const jpg = bytes[0] === 255 && bytes[1] === 216;
      if (bytes.length > 2500000 || (!png && !jpg))
        fail(400, "Choose a JPG or PNG image under 2.5 MB.");
      const path = randomUUID() + (png ? ".png" : ".jpg");
      take(
        await db.storage
          .from("aarambh-media")
          .upload(path, bytes, {
            contentType: png ? "image/png" : "image/jpeg",
          }),
      );
      image = db.storage.from("aarambh-media").getPublicUrl(path)
        .data.publicUrl;
    }
    if (b.kind === "Media" && !image)
      fail(400, "Upload an image or provide its HTTPS URL.");
    const row = {
      kind: b.kind,
      title: text(b.title, 180),
      body: text(b.body, 10000),
      image,
      link: link(b.link),
    };
    return res
      .status(req.method === "POST" ? 201 : 200)
      .json(
        take(
          await (
            req.method === "POST"
              ? db.from("ar_posts").insert(row)
              : db.from("ar_posts").update(row).eq("id", b.id)
          )
            .select()
            .single(),
        ),
      );
  } catch (e) {
    done(res, e);
  }
}
