import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@supabase/supabase-js";
import { api, msg } from "./client";
import type {
  LeaderboardEntry,
  LeaderboardPayload,
  StageCallout,
  StageState,
  StageTeamDetail,
} from "./client";

export type LeaderboardDelta = {
  rankDelta: number; // positive = moved up in rank
  pointDelta: number;
};

const EMPTY_STAGE: StageState = {
  currentTeamId: "",
  nextTeamId: "",
  stageNote: "",
  updatedAt: null,
};

type BroadcastLeaderboard = {
  entries?: LeaderboardEntry[] | null;
  stage?: StageState;
  callout?: StageCallout | null;
  currentTeam?: StageTeamDetail | null;
  nextTeam?: StageTeamDetail | null;
  updatedAt?: string | null;
  revision?: string;
  locked?: boolean;
};

export function useLiveLeaderboard(initial?: LeaderboardPayload) {
  const [entries, setEntries] = useState<LeaderboardEntry[]>(
    () => initial?.entries || [],
  );
  const [stage, setStage] = useState<StageState>(
    () => initial?.stage || EMPTY_STAGE,
  );
  const [callout, setCallout] = useState<StageCallout | null>(
    () => initial?.callout || null,
  );
  const [currentTeam, setCurrentTeam] = useState<StageTeamDetail | null>(
    () => initial?.currentTeam || null,
  );
  const [nextTeam, setNextTeam] = useState<StageTeamDetail | null>(
    () => initial?.nextTeam || null,
  );
  const [updatedAt, setUpdatedAt] = useState<string | null>(
    () => initial?.updatedAt || null,
  );
  const [revision, setRevision] = useState<string>(
    () => initial?.revision || "",
  );
  const [locked, setLocked] = useState(initial?.locked === true);
  const [realtime, setRealtime] = useState(initial?.realtime);
  const [loading, setLoading] = useState(!initial);
  const [err, setErr] = useState("");
  const [socketState, setSocketState] = useState<
    "connecting" | "live" | "sync"
  >("connecting");
  const [deltas, setDeltas] = useState<Record<string, LeaderboardDelta>>({});
  const [pulseId, setPulseId] = useState(0);

  const prevEntriesRef = useRef<LeaderboardEntry[]>(initial?.entries || []);
  const revisionRef = useRef<string>(initial?.revision || "");
  const deltaTimerRef = useRef<number>(0);

  const applySnapshot = useCallback(
    (
      nextEntries: LeaderboardEntry[],
      nextUpdatedAt: string | null,
      nextRevision: string,
      highlightChanges = true,
      nextLocked = false,
      nextStage?: StageState,
      nextCallout?: StageCallout | null,
      nextCurrent?: StageTeamDetail | null,
      nextUp?: StageTeamDetail | null,
    ) => {
      if (nextStage !== undefined) setStage(nextStage);
      if (nextCallout !== undefined) setCallout(nextCallout);
      if (nextCurrent !== undefined) setCurrentTeam(nextCurrent);
      if (nextUp !== undefined) setNextTeam(nextUp);

      const visibleEntries = nextLocked ? [] : nextEntries;
      if (nextRevision && nextRevision === revisionRef.current) {
        setLocked(nextLocked);
        return;
      }

      if (highlightChanges && !nextLocked && prevEntriesRef.current.length > 0) {
        const prevMap = new Map(
          prevEntriesRef.current.map((e) => [e.id, e]),
        );
        const nextDeltas: Record<string, LeaderboardDelta> = {};
        for (const item of visibleEntries) {
          const old = prevMap.get(item.id);
          if (!old) {
            nextDeltas[item.id] = { rankDelta: 0, pointDelta: item.points };
          } else {
            const rankDelta = old.rank - item.rank;
            const pointDelta =
              Math.round((item.points - old.points) * 100) / 100;
            if (rankDelta !== 0 || pointDelta !== 0) {
              nextDeltas[item.id] = { rankDelta, pointDelta };
            }
          }
        }
        if (Object.keys(nextDeltas).length > 0) {
          setDeltas(nextDeltas);
          setPulseId((k) => k + 1);
          window.clearTimeout(deltaTimerRef.current);
          deltaTimerRef.current = window.setTimeout(() => setDeltas({}), 5500);
        }
      }

      prevEntriesRef.current = visibleEntries;
      revisionRef.current = nextRevision;
      setEntries(visibleEntries);
      setUpdatedAt(nextUpdatedAt);
      setRevision(nextRevision);
      setLocked(nextLocked);
    },
    [],
  );

  const fetchSnapshot = useCallback(
    async (highlightChanges = true) => {
      try {
        const res = (await api("leaderboard")) as LeaderboardPayload;
        if (res.realtime) setRealtime(res.realtime);
        applySnapshot(
          res.entries || [],
          res.updatedAt || null,
          res.revision || "",
          highlightChanges,
          res.locked === true,
          res.stage || EMPTY_STAGE,
          res.callout ?? null,
          res.currentTeam ?? null,
          res.nextTeam ?? null,
        );
        setErr("");
      } catch (e) {
        setErr(msg(e));
      } finally {
        setLoading(false);
      }
    },
    [applySnapshot],
  );

  useEffect(() => {
    void fetchSnapshot(false);
  }, [fetchSnapshot]);

  // Same-browser instant sync (Window event + BroadcastChannel)
  useEffect(() => {
    const onPayload = (payload: LeaderboardPayload | undefined) => {
      if (!payload || !Array.isArray(payload.entries)) return;
      applySnapshot(
        payload.entries,
        payload.updatedAt || null,
        payload.revision || "",
        true,
        payload.locked === true,
        payload.stage,
        payload.callout,
        payload.currentTeam,
        payload.nextTeam,
      );
      setLoading(false);
      setErr("");
    };
    const onCustom = (ev: Event) => {
      onPayload((ev as CustomEvent<LeaderboardPayload>).detail);
    };
    window.addEventListener("aarambh-leaderboard-update", onCustom);

    let bc: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== "undefined") {
        bc = new BroadcastChannel("aarambh-leaderboard");
        bc.onmessage = (ev) => onPayload(ev.data as LeaderboardPayload);
      }
    } catch {
      /* Ignore BroadcastChannel failures. */
    }

    return () => {
      window.removeEventListener("aarambh-leaderboard-update", onCustom);
      bc?.close();
    };
  }, [applySnapshot]);

  // Supabase Realtime WebSocket subscription
  const rtUrl = realtime?.url || "";
  const rtKey = realtime?.key || "";
  const rtChannel = realtime?.channel || "";
  const hasRealtime = Boolean(rtUrl && rtKey && rtChannel);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void fetchSnapshot(true);
      }
    };
    document.addEventListener("visibilitychange", onVisible);

    if (!hasRealtime) {
      const poll = window.setInterval(() => {
        if (document.visibilityState === "visible") void fetchSnapshot(true);
      }, 15000);
      return () => {
        window.clearInterval(poll);
        document.removeEventListener("visibilitychange", onVisible);
      };
    }

    const sb = createClient(rtUrl, rtKey, {
      realtime: { params: { eventsPerSecond: 10 } },
    });
    const channel = sb.channel(rtChannel);

    channel
      .on("broadcast", { event: "leaderboard" }, ({ payload }) => {
        const ev = (payload || {}) as BroadcastLeaderboard;
        if (Array.isArray(ev.entries)) {
          applySnapshot(
            ev.entries,
            ev.updatedAt || new Date().toISOString(),
            ev.revision || "",
            true,
            ev.locked === true,
            ev.stage,
            ev.callout,
            ev.currentTeam,
            ev.nextTeam,
          );
          setLoading(false);
          setErr("");
        } else {
          void fetchSnapshot(true);
        }
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") setSocketState("live");
        else if (
          status === "CLOSED" ||
          status === "CHANNEL_ERROR" ||
          status === "TIMED_OUT"
        ) {
          setSocketState("sync");
        }
      });

    // Lightweight safety resync while visible
    const resync = window.setInterval(() => {
      if (document.visibilityState === "visible") void fetchSnapshot(true);
    }, 20000);

    return () => {
      window.clearInterval(resync);
      document.removeEventListener("visibilitychange", onVisible);
      void sb.removeChannel(channel);
    };
  }, [hasRealtime, rtUrl, rtKey, rtChannel, applySnapshot, fetchSnapshot]);

  useEffect(() => {
    return () => window.clearTimeout(deltaTimerRef.current);
  }, []);

  return {
    entries,
    locked,
    stage,
    callout,
    currentTeam,
    nextTeam,
    updatedAt,
    revision,
    loading,
    err,
    socketState: hasRealtime ? socketState : "sync",
    deltas,
    pulseId,
    refresh: () => fetchSnapshot(true),
  };
}
