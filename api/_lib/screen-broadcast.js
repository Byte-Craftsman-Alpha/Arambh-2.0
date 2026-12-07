import { randomUUID } from "node:crypto";
import db from "./db-client.js";
import { invalidate } from "./cache.js";

export const SCREEN_CHANNEL = "aarambh-screen";

/**
 * Broadcasts a live check-in or result update over Supabase Realtime WebSockets
 * without blocking or failing the primary API mutation if Realtime is unreachable.
 */
export async function broadcastScreenEvent(event, payload) {
  invalidate("screen:snapshot");
  try {
    const ch = db.channel(SCREEN_CHANNEL);
    await Promise.race([
      ch.httpSend(event, { id: randomUUID(), ts: Date.now(), ...payload }),
      new Promise((resolve) => setTimeout(resolve, 1200)),
    ]);
  } catch {
    // Primary DB mutation succeeded; clients resync via snapshot fallback if needed.
  }
}
