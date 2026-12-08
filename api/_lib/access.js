import db from "./db-client.js";
import {resolveSession,requireWriteOrigin,STAFF_ID} from './portal-session.js';
export function cors(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader(
    "Access-Control-Allow-Methods",
    "GET, POST, PUT, DELETE, OPTIONS",
  );
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Aarambh-Request");
  res.setHeader("Cache-Control", "private, no-store, max-age=0");
  res.setHeader("Vary", "Cookie, Origin");
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return true;
  }
  return false;
}
export function fail(code, message) {
  throw Object.assign(new Error(message), { status: code });
}
export async function auth(req, staff = false, allowIndividual = false) {
  const session=await resolveSession(req);
  if(!session)fail(401,"Please sign in with your assigned username and password.");
  const data={user:session.user};
  if(req.method!=='GET'){
    requireWriteOrigin(req);
    if(session.info.demo)fail(403,'The demo workspace is read-only.');
    if(session.info.individual && !allowIndividual)fail(403,'Changes to assigned participant records require an administrator.');
  }
  const { data: role, error: re } = await db
    .from("ar_staff")
    .select("user_id")
    .eq("user_id", data.user.id)
    .maybeSingle();
  if (re) throw re;
  // A database roster entry alone never grants organizer privileges. app_metadata is administrator-controlled.
  const authorized =
    !session.info.demo && !session.info.individual && !!role &&
    ((STAFF_ID && data.user.id === STAFF_ID) ||
      data.user.app_metadata?.aarambh_role === "organizer");
  if (staff && !authorized)
    fail(403, "This account does not have organizer clearance.");
  return {user:data.user,staff:authorized,demo:session.info.demo,individual:!!session.info.individual,teamId:session.info.individual?data.user.app_metadata.aarambh_workspace:data.user.id};
}
export function take(result) {
  if (result.error) throw result.error;
  return result.data;
}
export function text(val, max = 200) {
  return typeof val === "string" ? val.trim().slice(0, max) : "";
}
export function link(val) {
  try {
    let u = new URL(val);
    return u.protocol === "https:" ? u.href : "";
  } catch {
    return "";
  }
}
export function done(res, e) {
  console.error("Event console:", e.message);
  res
    .status(e.status || 500)
    .json({
      error: e.status
        ? e.message
        : "The event database could not complete this request. Please try again.",
    });
}
