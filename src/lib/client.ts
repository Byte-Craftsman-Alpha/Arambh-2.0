export type PortalUser = {id:string;username:string;demo:boolean;individual?:boolean};
export function sessionChanged(ended=false){
  window.dispatchEvent(new Event(ended?'portal-session-ended':'portal-session-changed'));
  // These are invalidation notices only; identity always comes from the server.
  try{localStorage.setItem('aarambh-session-change',`${ended?'ended':'changed'}:${Date.now()}`)}catch{/* Cookies do not depend on local storage. */}
}
export async function api(path: string, method = "GET", body?: unknown) {
  let r: Response;
  try {
    r = await fetch("/api/" + path, {
      method,
      credentials:"same-origin",
      cache:path==='event'&&method==='GET'?'default':'no-store',
      headers: {
        "Content-Type": "application/json",
        "X-Aarambh-Request":"portal",
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new Error("Connection interrupted. Please try again.");
  }
  const data = await r
    .json()
    .catch(() => ({ error: "The event console is temporarily unavailable." }));
  if(r.status===401 && path!=='session')sessionChanged(true);
  if (!r.ok) throw new Error(data.error || "Request failed. Please try again.");
  return data;
}
export async function signIn(username:string,password:string){
  await api('session','POST',{username,password});
  if(!(await api('session')).user)throw new Error('Please allow session cookies for this site, then sign in again.');
  sessionChanged();
}
export async function signOut(){
  await api('session','DELETE',{});
  sessionChanged(true);
}
export const msg = (e: unknown) =>
  e instanceof Error ? e.message : "Something went wrong. Please retry.";
export function go(s: string) {
  window.location.hash = s;
  window.scrollTo({ top: 0, behavior: "instant" });
}
export async function runPool<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await worker(items[i], i);
      }
    }),
  );
  return out;
}
export async function downloadFile(url: string, fallbackName: string) {
  const r = await fetch(url, { credentials: "same-origin" });
  if (!r.ok) {
    const body = await r.json().catch(() => null);
    throw new Error(body?.error || "Download failed. Please try again.");
  }
  const blob = await r.blob();
  const disp = r.headers.get("content-disposition") || "";
  const match = disp.match(/filename="?([^"]+)"?/i);
  const name = match?.[1] || fallbackName;
  const href = URL.createObjectURL(blob);
  try {
    const a = document.createElement("a");
    a.href = href;
    a.download = name;
    a.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(href), 1500);
  }
}
export const file64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    if (file.size > 2500000) {
      reject(new Error("The maximum file size is 2.5 MB."));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(new Error("The file could not be read."));
    reader.readAsDataURL(file);
  });
export type Track = {
  id: number;
  title: string;
  subtitle: string;
  body: string;
  image: string;
  tag: string;
  color: string;
};
export type Post = {
  id: number;
  kind: string;
  title: string;
  body: string;
  image: string;
  link: string;
  created_at: string;
};
export type Result = { rank: number; team: string; project: string };
export type StageMember = {
  id: string;
  name: string;
  year: string;
  serial: string;
  isLeader?: boolean;
  checkedIn: string | null;
};
export type StageTeamDetail = {
  teamId: string;
  teamCode: string;
  name: string;
  college: string;
  track: string;
  status: string;
  project: string;
  deck: string;
  video: string;
  teamLogo: string;
  leader: string;
  members: StageMember[];
  checkedInCount: number;
  totalMembers: number;
  latestCheckinAt: string | null;
  points: number | null;
  rank: number | null;
};
export type StageState = {
  currentTeamId: string;
  nextTeamId: string;
  stageNote: string;
  updatedAt: string | null;
};
export type StageCallout = {
  id: string;
  kind: "team" | "participant";
  title: string;
  subtitle: string;
  message: string;
  teamId: string;
  memberId: string;
  memberName: string;
  teamName: string;
  teamCode: string;
  track: string;
  createdAt: string;
};
export type LeaderboardEntry = {
  id: string;
  teamName: string;
  points: number;
  track: string;
  project: string;
  teamCode: string;
  teamId?: string;
  rank: number;
  tied: boolean;
  createdAt: string;
  updatedAt: string;
  pointsUpdatedAt: string;
};
export type LeaderboardRealtimeConfig = {
  url: string;
  key: string;
  channel: string;
};
export type LeaderboardPayload = {
  entries: LeaderboardEntry[];
  stage?: StageState;
  callout?: StageCallout | null;
  currentTeam?: StageTeamDetail | null;
  nextTeam?: StageTeamDetail | null;
  updatedAt: string | null;
  revision: string;
  locked?: boolean;
  realtime?: LeaderboardRealtimeConfig;
};
export function notifyLeaderboardUpdate(payload: LeaderboardPayload) {
  window.dispatchEvent(new CustomEvent("aarambh-leaderboard-update", { detail: payload }));
  try {
    if (typeof BroadcastChannel !== "undefined") {
      const ch = new BroadcastChannel("aarambh-leaderboard");
      ch.postMessage(payload);
      ch.close();
    }
  } catch {
    /* Ignore BroadcastChannel unavailability. */
  }
}
export type EventInfo = {
  _revision?:string;
  title: string;
  tagline: string;
  description: string;
  organizer: string;
  venue: string;
  day: string;
  team_size: string;
  fee: string;
  deadline: string;
  unstop: string;
  brief: string;
  eligibility: string;
  shortlisting: string;
  rewards: string;
  email: string;
  phone: string;
  contact: string;
  timeline: { date: string; time: string; title: string; body: string }[];
  awards: string[];
};
export type Hub = {
  event: { info: EventInfo };
  tracks: Track[];
  posts: Post[];
  results: Result[];
  leaderboard?: LeaderboardPayload;
};
export type TeamEditScope = "none" | "leader" | "all";
export type DeckFile = {
  filename: string;
  size: number;
  mime: string;
  url: string;
  updatedAt?: string;
};
export type Team = {
  user_id: string;
  team_code: string;
  name: string;
  email: string;
  college: string;
  track_id: number;
  project: string;
  deck: string;
  deck_file?: DeckFile | null;
  video: string;
  status: string;
  can_edit?: boolean | null;
  team_unlocked?: boolean;
  can_modify?: boolean;
  is_leader?: boolean;
  edit_scope?: TeamEditScope;
  team_logo?: string;
  members: { name: string; year: string; id?:string;username?:string }[];
};
export type Cert = {
  assigned?:boolean;pending?:boolean;recipientId?:string;created_at?:string;
  preview?:{person:import('./credentialCanvas').Person;event?:import('./credentialCanvas').EventMeta;layout:import('./credentialCanvas').Layout}|null;
  id: string;
  recipient: string;
  title: string;
  revoked: boolean;
  url: string;
  verification?:string;
};
