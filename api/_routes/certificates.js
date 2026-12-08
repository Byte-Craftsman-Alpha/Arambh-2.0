import db from "../_lib/db-client.js";
import {
  randomUUID,
  createHash,
  generateKeyPairSync,
  createPublicKey,
  sign,
  verify,
} from "node:crypto";
import { cors, auth, take, done, fail, text } from "../_lib/access.js";
import { seal, open, sealBytes, openBytes } from "../_lib/vault.js";
import {BUCKET,backgroundBytes,eventMeta} from '../_lib/credentials.js';
import {assignRecipients,prepareAssigned} from '../_lib/award-assignments.js';
import {currentRecords,describeAward,ownersFor} from '../_lib/award-slots.js';
import {DEMO_ID} from '../_lib/portal-session.js';
const SAMPLE_DIGEST='f991b081f534d9321613aa41982b7716c5357511ea852ab085de019a0c096280';
const hash = (value) => createHash("sha256").update(value).digest("hex");
const payload = (c) =>
  Buffer.from(
    JSON.stringify([
      c.id,
      c.recipient,
      c.title,
      c.team_id,
      c.digest,
      c.path,
      c.revoked,
      new Date(c.created_at).toISOString(),
    ]),
  );
async function issuer(create = false) {
  let row = take(
    await db.from("ar_signer").select("private_key").eq("id", 1).maybeSingle(),
  );
  if (!row && create) {
    const pair = generateKeyPairSync("ed25519", {
      publicKeyEncoding: { type: "spki", format: "pem" },
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
    });
    const result = await db
      .from("ar_signer")
      .insert({
        id: 1,
        public_key: pair.publicKey,
        private_key: seal(pair.privateKey, "issuer/ed25519/v1"),
      })
      .select("id")
      .single();
    if (result.error && result.error.code !== "23505") throw result.error;
    row = take(
      await db.from("ar_signer").select("private_key").eq("id", 1).single(),
    );
  }
  if (!row) return null;
  const privateKey = open(row.private_key, "issuer/ed25519/v1");
  return { privateKey, publicKey: createPublicKey(privateKey) };
}
function record(c) {
  const person=open(c.recipient,'certificate/'+c.id+'/recipient');
  return {
    ...c,
    title:c.title.startsWith('v1.')?open(c.title,'certificate/'+c.id+'/title'):c.title,
    recipient:typeof person==='string'?person:person.name,
    recipientId:typeof person==='object'?person.id:null,
    ...open(c.path, "certificate/" + c.id + "/file"),
  };
}
function signed(c, key) {
  return (
    key &&
    verify(null, payload(c), key.publicKey, Buffer.from(c.signature, "base64"))
  );
}
export default async function handler(req, res) {
  if (cors(req, res)) return;
  try {
    const b = req.body || {};
    const helpers={issuer,signed,record,payload};
    if (req.method === "GET" && req.query.code) {
      const code = text(req.query.code, 80).toUpperCase();
      const c = take(
        await db
          .from("ar_certs")
          .select("*")
          .eq("id", hash(code))
          .maybeSingle(),
      );
      if (!c)
        fail(
          404,
          "No certificate matches this ID. Check the code supplied with your certificate.",
        );
      const key = await issuer();
      const valid = signed(c, key);
      if(req.query.username){let username;try{username=open(text(req.query.username,700),'cert-username/'+c.id)}catch{fail(422,'This QR username binding is not valid.');}if(!valid||!username||username!==record(c).username)fail(422,'The QR does not match this issued certificate.');}
      if (!valid)
        return res.json({
          id: code,
          valid: false,
          revoked: false,
          digest: "",
        });
      const saved=record(c),activeSlot=(await currentRecords([c],helpers)).has(c.id);
      const holderInput=req.query.holder;
      if(holderInput!==undefined&&(typeof holderInput!=='string'||!saved.username||holderInput.trim().toLowerCase()!==saved.username.toLowerCase()))fail(422,'The supplied username does not match this certificate.');
      return res.json({
        id: code,
        digest: c.digest,
        revoked: c.revoked||!activeSlot,
        superseded:!activeSlot,
        active:activeSlot&&!c.revoked,
        pending:!c.digest,
        awardTitle:saved.title,
        certificateType:saved.awardType||describeAward(saved.title).kind,
        holderMatched:holderInput!==undefined,
        created_at: c.created_at,
        valid: true,
        usernameBound:!!req.query.username,
      });
    }
    const a = await auth(req, req.method !== "GET");
    if(req.method==='GET' && (req.query.download||req.query.prepare||req.query.artwork||req.query.logo)){
      const code=text(req.query.download||req.query.prepare||req.query.artwork||req.query.logo,80).toUpperCase();
      if(!/^AR2-[A-F0-9]{20}$/.test(code))fail(404,'Credential not found.');
      let query=db.from('ar_certs').select('*').eq('id',hash(code));
      if(!a.staff)query=query.eq('team_id',a.teamId);
      const c=take(await query.maybeSingle());
      if(!c||c.revoked||!signed(c,await issuer()))fail(404,'Credential not found.');
      const recordData=record(c);
      const owners=await ownersFor([c],helpers);
      if(!a.staff&&owners.get(c.id)!==a.user.id)fail(404,'Credential not found.');
      if(a.demo&&c.digest!==SAMPLE_DIGEST&&!recordData.demoGenerated)fail(404,'Credential not found.');
      if(!(await currentRecords([c],helpers,owners)).has(c.id))fail(410,'This certificate was superseded by a different award.');
      if(req.query.prepare){if(!recordData.assigned||recordData.recipientId!==a.user.id)fail(403,'Only the assigned recipient may prepare this certificate.');const ready=await prepareAssigned(c,helpers);return res.json({id:code,ready:!!ready.digest});}
      if(!c.digest)fail(409,'The participant’s profile has not prepared this document yet.');
      if(req.query.artwork){if(!recordData.edition)fail(404,'No template preview is available.');res.setHeader('Content-Type','image/jpeg');res.setHeader('Cache-Control','private, max-age=300, stale-while-revalidate=600');return res.send(await backgroundBytes('certificate',recordData.edition));}
      if(req.query.logo){if(!recordData.teamLogoAsset?.asset)fail(404,'No team logo preview is available.');const logoBlob=take(await db.storage.from(BUCKET).download(recordData.teamLogoAsset.asset));res.setHeader('Content-Type',recordData.teamLogoAsset.mime||'image/png');res.setHeader('Cache-Control','private, max-age=300, stale-while-revalidate=600');return res.send(openBytes(Buffer.from(await logoBlob.arrayBuffer()),'design-image/'+recordData.teamLogoAsset.asset));}
      const pdf=take(await db.storage.from(recordData.secure?BUCKET:'aarambh-certificates').download(recordData.path));
      const stored=Buffer.from(await pdf.arrayBuffer());const bytes=recordData.secure?openBytes(stored,'certificate-file/'+c.id):stored;
      if(hash(bytes)!==c.digest)fail(422,'The stored PDF no longer matches its signed record.');
      res.setHeader('Content-Type','application/pdf');
      res.setHeader('X-Content-Type-Options','nosniff');
      res.setHeader('Content-Disposition',`attachment; filename="${code}.pdf"`);
      return res.status(200).send(bytes);
    }
    if (req.method === "GET") {
      let q = db
        .from("ar_certs")
        .select("*")
        .order("created_at", { ascending: false });
      if(req.query.all==='1'&&!a.staff)fail(403,'Organizer clearance required.');
      if(req.query.team_id && !a.staff && req.query.team_id!==a.teamId)fail(403,'You can only access your own credentials.');
      if (req.query.all!=='1') q = q.eq("team_id", a.teamId);
      const rows = take(await q);
      if (!rows.length) return res.json([]);
      const key = await issuer();
      const trusted=rows.filter(c=>signed(c,key));
      const [recipients, ev] = await Promise.all([
        ownersFor(trusted, helpers),
        eventMeta(),
      ]);
      const active = await currentRecords(trusted, helpers, recipients);
      return res.json(
        trusted
          .filter(c=>active.has(c.id))
          .filter(c=>a.staff||recipients.get(c.id)===a.user.id)
          .map((c) => {
            const r = record(c);
            if (a.demo && c.digest !== SAMPLE_DIGEST && !r.demoGenerated) return null;
            return {
              id: r.code,
              recipient: r.recipient,
              title: r.title,
              team_id: r.team_id,
              revoked: r.revoked,
              created_at: r.created_at,
              verification:r.verification||'',
              assigned:!!r.assigned,pending:!r.digest,recipientId:recipients.get(c.id),certificateType:r.awardType||describeAward(r.title).kind,
              preview:r.assigned&&r.digest&&!r.revoked&&req.query.all!=='1'?{person:{...r.person,teamLogo:r.teamLogoAsset?'/api/certificates?logo='+encodeURIComponent(r.code):''},event:ev,layout:{...r.edition.layout,revision:r.edition.revision,background:'/api/certificates?artwork='+encodeURIComponent(r.code)}}:null,
              url: r.revoked||!r.digest ? "" : '/api/certificates?download='+encodeURIComponent(r.code),
            };
          })
          .filter(Boolean),
      );
    }
    if (req.method === "PUT") {
      const id = hash(text(b.id, 80).toUpperCase());
      const c = take(
        await db.from("ar_certs").select("*").eq("id", id).single(),
      );
      const key = await issuer();
      if (!signed(c, key))
        fail(422, "This issuer record has an invalid signature.");
      if(!(await currentRecords([c],helpers)).has(c.id))fail(409,'A superseded certificate cannot be restored. Manage the current award instead.');
      c.revoked = !!b.revoked;
      const updated=take(
        await db
          .from("ar_certs")
          .update({
            revoked: c.revoked,
            signature: sign(null, payload(c), key.privateKey).toString(
              "base64",
            ),
          })
          .eq("id", id)
          .eq('signature',c.signature)
          .select("id")
          .maybeSingle(),
      );
      if(!updated)fail(409,'Credential changed. Refresh the registry and try again.');
      return res.json({ id: b.id, revoked: c.revoked });
    }
    if (req.method !== "POST") return res.status(405).end();
    if(b.action==='assign')return res.status(201).json(await assignRecipients(req,helpers));
    if(b.action==='protect-legacy'){
      const list=take(await db.from('ar_certs').select('*').order('created_at').limit(1000)),key=await issuer();let upgraded=0;
      for(const c of list){if(upgraded>=3)break;if(!signed(c,key))continue;const r=record(c);if(r.secure)continue;const old=take(await db.storage.from('aarambh-certificates').download(r.path));const bytes=Buffer.from(await old.arrayBuffer());if(hash(bytes)!==c.digest)fail(422,'A legacy file does not match its signed digest.');const path='certificates/'+randomUUID()+'.bin';take(await db.storage.from(BUCKET).upload(path,sealBytes(bytes,'certificate-file/'+c.id),{contentType:'application/octet-stream'}));const updated={...c,path:seal({path,code:r.code,secure:true},'certificate/'+c.id+'/file'),title:seal(r.title,'certificate/'+c.id+'/title')};const sig=sign(null,payload(updated),key.privateKey).toString('base64');const saved=await db.from('ar_certs').update({path:updated.path,title:updated.title,signature:sig}).eq('id',c.id).eq('signature',c.signature).select('id').maybeSingle();if(saved.error||!saved.data){await db.storage.from(BUCKET).remove([path]);fail(409,'Credential changed; retry the upgrade.');}take(await db.storage.from('aarambh-certificates').remove([r.path]));upgraded++;}
      return res.json({upgraded});
    }
    return res.status(405).json({error:'Use the certificate recipient table to issue assignments.'});
  } catch (e) {
    done(res, e);
  }
}
