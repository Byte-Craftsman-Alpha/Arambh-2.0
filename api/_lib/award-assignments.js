import db from "./db-client.js";
import { randomUUID, createHash, sign } from "node:crypto";
import { chooseAward, currentSlots, slotId, slotRow } from "./award-slots.js";
import { fail, take } from "./access.js";
import { seal, sealBytes, readTeam } from "./vault.js";
import {
  BUCKET,
  design,
  holder,
  backgroundBytes,
  teamLogoBytes,
  printPDF,
  fallbackCode,
} from "./credentials.js";
import { DEMO_ID } from "./portal-session.js";
const hash = (x) => createHash("sha256").update(x).digest("hex");
const uuid = (x) =>
  typeof x === "string" &&
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x);

// Issue a selected type to the chosen group; one guarded slot is authoritative per person.
export async function assignRecipients(req, helpers) {
  const picks = req.body?.recipients;
  if (
    !Array.isArray(picks) ||
    !picks.length ||
    picks.length > 100 ||
    picks.some((x) => !uuid(x?.member_id) || !uuid(x?.team_id))
  )
    fail(400, "Select 1–100 assigned participants.");
  const current = await design("certificate");
  if (req.body.revision !== current.revision)
    fail(
      409,
      "The certificate configuration changed. Reload the recipient table.",
    );
  const { kind: awardType, title } = chooseAward(
    req.body,
    current.awardTitle || "Certificate of Participation",
  );
  const raw = take(
    await db
      .from("ar_teams")
      .select("*,ar_tracks(title),ar_team_codes(code)")
      .in("user_id", [...new Set(picks.map((x) => x.team_id))]),
  );
  const teams = new Map(
    raw.map((x) => [
      x.user_id,
      {
        ...readTeam(x),
        team_code: x.ar_team_codes?.[0]?.code || fallbackCode(x.user_id),
      },
    ]),
  );
  const grants = new Map();
  for (const pick of picks) {
    const t = teams.get(pick.team_id);
    if (
      !t ||
      (!t.members.some((x) => x.id === pick.member_id) &&
        !(DEMO_ID && t.user_id === DEMO_ID && pick.member_id === DEMO_ID))
    )
      fail(
        409,
        "A selected participant is no longer on the roster. Reload the table.",
      );
    const person = holder(t, pick.member_id),
      code =
        "AR2-" + randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase();
    grants.set(person.id, {
      person,
      code,
      previous: pick.previousCertificateId || null,
    });
  }
  const total = grants.size;
  const slots = await currentSlots(
    [...grants.values()].map(({ person: p }) => ({
      owner: p.id,
      teamId: p.workspace,
    })),
    helpers,
  );
  const key = await helpers.issuer(true);
  const oldRows = slots.size
    ? take(
        await db
          .from("ar_certs")
          .select("*")
          .in(
            "id",
            [...slots.values()].map((s) => s.cert_id),
          ),
      )
    : [];
  const oldById = new Map(oldRows.map((r) => [r.id, r]));
  for (const [owner, g] of grants) {
    const s = slots.get(slotId(owner));
    if (!s) {
      if (g.previous)
        fail(409, "The recipient registry changed. Reload before issuing.");
      continue;
    }
    const old = oldById.get(s.cert_id);
    if (!old || !helpers.signed(old, key))
      fail(409, "The current certificate could not be validated.");
    const saved = helpers.record(old);
    if (saved.title.trim().toLowerCase() === title.toLowerCase()) {
      grants.delete(owner);
      continue;
    }
    if (req.body.replaceExisting !== true || g.previous !== saved.code)
      fail(
        409,
        "This participant already has a certificate. Review and confirm its replacement.",
      );
  }
  if (!grants.size)
    return { issued: 0, replaced: 0, unchanged: total, conflicts: 0 };
  // Preserve one shared copy of the actual published background. Later studio edits cannot change an issued award.
  const jpg = await backgroundBytes("certificate", { ...current, awardType }),
    asset = "editions/" + hash(jpg) + ".bin";
  const put = await db.storage
    .from(BUCKET)
    .upload(asset, sealBytes(jpg, "design-image/" + asset), {
      contentType: "application/octet-stream",
      upsert: true,
    });
  take(put);
  const edition = {
    layout: { ...current.layout, custom: !!current.asset },
    asset,
    awardType,
    revision: current.revision,
  };
  const issuedAt = new Date().toISOString();
  const rows = [...grants.values()].map(({ person, code }) => {
    const id = hash(code);
    const binding = seal(person.username, "cert-username/" + id);
    const verification =
      "https://" +
      req.headers.host +
      "/#verify?code=" +
      code +
      "&username=" +
      encodeURIComponent(binding);
    const row = {
      id,
      team_id: person.workspace,
      recipient: seal(
        { name: person.name, id: person.id },
        "certificate/" + id + "/recipient",
      ),
      title: seal(title, "certificate/" + id + "/title"),
      path: seal(
        {
          code,
          assigned: true,
          singleAward: true,
          awardType,
          secure: true,
          path: null,
          username: person.username,
          verification,
          demoGenerated: person.demo,
          person,
          edition,
        },
        "certificate/" + id + "/file",
      ),
      digest: "",
      revoked: false,
      created_at: issuedAt,
    };
    return {
      ...row,
      signature: sign(null, helpers.payload(row), key.privateKey).toString(
        "base64",
      ),
    };
  });
  take(await db.from("ar_certs").insert(rows).select("id"));
  const next = [...grants.values()].map((g) =>
    slotRow(g.person.id, hash(g.code)),
  );
  const won = new Set(),
    fresh = next.filter((s) => !slots.has(s.id));
  if (fresh.length) {
    const added = take(
      await db
        .from("ar_award_slots")
        .upsert(fresh, { onConflict: "id", ignoreDuplicates: true })
        .select("cert_id"),
    );
    added.forEach((s) => won.add(s.cert_id));
  }
  const swaps = next.filter((s) => slots.has(s.id));
  let replaced = 0;
  for (let i = 0; i < swaps.length; i += 8) {
    await Promise.all(
      swaps.slice(i, i + 8).map(async (s) => {
        const before = slots.get(s.id);
        const changed = take(
          await db
            .from("ar_award_slots")
            .update({ cert_id: s.cert_id, proof: s.proof })
            .eq("id", s.id)
            .eq("cert_id", before.cert_id)
            .eq("proof", before.proof)
            .select("cert_id")
            .maybeSingle(),
        );
        if (changed) {
          won.add(s.cert_id);
          replaced++;
        }
      }),
    );
  }
  const lost = rows.filter((r) => !won.has(r.id)).map((r) => r.id);
  if (lost.length) take(await db.from("ar_certs").delete().in("id", lost));
  return {
    issued: won.size - replaced,
    replaced,
    unchanged: total - grants.size,
    conflicts: lost.length,
  };
}

// Called by the holder's profile. A compare-and-swap prevents duplicate PDFs on concurrent logins.
export async function prepareAssigned(row, helpers) {
  const key = await helpers.issuer();
  if (!helpers.signed(row, key) || row.revoked)
    fail(404, "Credential not available.");
  if (row.digest) return row;
  const r = helpers.record(row);
  if (!r.assigned || !r.edition || !r.person)
    fail(422, "Incomplete assignment. Please contact the event desk.");
  const logoData =
    r.edition.layout?.logo?.visible === true && r.person.workspace
      ? await teamLogoBytes(r.person.workspace).catch(() => null)
      : null;
  const bytes = await printPDF(
    "certificate",
    r.person,
    r.title,
    r.verification,
    r.code,
    r.edition,
    { issued: row.created_at },
    null,
    logoData,
  );
  if (bytes.length > 2500000)
    fail(
      413,
      "The certificate exceeds the file limit. Contact the event desk.",
    );
  let teamLogoAsset = null;
  if (logoData?.bytes) {
    const logoPath = "editions/logo-" + hash(logoData.bytes) + ".bin";
    take(
      await db.storage
        .from(BUCKET)
        .upload(logoPath, sealBytes(logoData.bytes, "design-image/" + logoPath), {
          contentType: "application/octet-stream",
          upsert: true,
        }),
    );
    teamLogoAsset = { asset: logoPath, mime: logoData.mime };
  }
  const path = "certificates/" + randomUUID() + ".bin";
  take(
    await db.storage
      .from(BUCKET)
      .upload(path, sealBytes(bytes, "certificate-file/" + row.id), {
        contentType: "application/octet-stream",
      }),
  );
  try {
    const file = {
      code: r.code,
      path,
      secure: true,
      assigned: true,
      singleAward: !!r.singleAward,
      awardType: r.awardType || undefined,
      username: r.username,
      verification: r.verification,
      demoGenerated: r.demoGenerated,
      person: r.person,
      edition: r.edition,
      ...(teamLogoAsset ? { teamLogoAsset } : {}),
    };
    const next = {
      ...row,
      digest: hash(bytes),
      path: seal(file, "certificate/" + row.id + "/file"),
    };
    next.signature = sign(null, helpers.payload(next), key.privateKey).toString(
      "base64",
    );
    const saved = take(
      await db
        .from("ar_certs")
        .update({
          digest: next.digest,
          path: next.path,
          signature: next.signature,
        })
        .eq("id", row.id)
        .eq("signature", row.signature)
        .select("*")
        .maybeSingle(),
    );
    if (saved) return saved;
    const winner = take(
      await db.from("ar_certs").select("*").eq("id", row.id).maybeSingle(),
    );
    if (
      !winner ||
      !winner.digest ||
      winner.revoked ||
      !helpers.signed(winner, key)
    )
      fail(409, "The assignment changed. Reload your profile.");
    take(await db.storage.from(BUCKET).remove([path]));
    return winner;
  } catch (e) {
    await db.storage.from(BUCKET).remove([path]);
    throw e;
  }
}
