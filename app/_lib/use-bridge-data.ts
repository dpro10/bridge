"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { getSupabase } from "@/lib/supabase-browser";
import { ms } from "./format";
import {
  COMPUTER_COLUMNS,
  INVITE_COLUMNS,
  REQUEST_COLUMNS,
  type BridgeRequest,
  type Computer,
  type InviteRow,
  type Owner,
} from "./types";

function toInvite(row: Record<string, unknown>): InviteRow | null {
  if (typeof row.code !== "string") return null;
  return {
    code: row.code,
    created_at: typeof row.created_at === "string" ? row.created_at : new Date().toISOString(),
    expires_at: typeof row.expires_at === "string" ? row.expires_at : new Date().toISOString(),
    used_at: typeof row.used_at === "string" ? row.used_at : null,
    max_uses: typeof row.max_uses === "number" ? row.max_uses : 1,
    uses: typeof row.uses === "number" ? row.uses : 0,
  };
}

// Open = not full and not expired. Expiry is checked again at render time with the clock.
export function isOpenInvite(i: InviteRow, now: number): boolean {
  return !i.used_at && (ms(i.expires_at) ?? 0) > now && i.uses < i.max_uses;
}

export type RequestChange = {
  prev: BridgeRequest | undefined;
  next: BridgeRequest;
  source: "insert" | "update" | "refetch";
};

type Connection = "connecting" | "live" | "retrying";

type Options = {
  // Keep at most this many requests, newest first.
  limit: number;
  // Only requests made in the last N hours (the live view counts the last 24 hours).
  sinceHours?: number;
};

function toComputer(row: Record<string, unknown>): Computer {
  return {
    id: String(row.id),
    name: typeof row.name === "string" && row.name ? row.name : "Computer",
    person: typeof row.person === "string" ? row.person : null,
    platform: typeof row.platform === "string" ? row.platform : null,
    home_dir: typeof row.home_dir === "string" ? row.home_dir : null,
    version: typeof row.version === "string" ? row.version : null,
    created_at: typeof row.created_at === "string" ? row.created_at : new Date(0).toISOString(),
    last_seen_at: typeof row.last_seen_at === "string" ? row.last_seen_at : null,
  };
}

// Realtime can leave out big fields (rows over 1 MB keep only values up to 64 bytes),
// so an update is laid over what we already know instead of replacing it.
function mergeRequest(prev: BridgeRequest | undefined, patch: Record<string, unknown>): Partial<BridgeRequest> {
  const next: Record<string, unknown> = { ...(prev ?? {}) };
  for (const [k, v] of Object.entries(patch)) {
    if (v !== undefined) next[k] = v;
  }
  return next as Partial<BridgeRequest>;
}

function complete(r: Partial<BridgeRequest>): r is BridgeRequest {
  return Boolean(r.id && r.kind && r.status && r.created_at && r.computer_id && r.input !== undefined);
}

function normalize(r: BridgeRequest): BridgeRequest {
  const progress = Array.isArray(r.progress) ? r.progress.filter((x) => typeof x === "string") : [];
  const input = r.input && typeof r.input === "object" ? r.input : {};
  const result = r.result && typeof r.result === "object" ? r.result : null;
  return { ...r, progress, input, result, reason: r.reason ?? "" };
}

const newestFirst = (a: BridgeRequest, b: BridgeRequest) => (ms(b.created_at) ?? 0) - (ms(a.created_at) ?? 0);

export function useBridgeData(uid: string | null, { limit, sinceHours }: Options) {
  const [owner, setOwner] = useState<Owner | null>(null);
  const [computers, setComputers] = useState<Computer[]>([]);
  const [requests, setRequests] = useState<BridgeRequest[]>([]);
  const [invites, setInvites] = useState<InviteRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [connection, setConnection] = useState<Connection>("connecting");

  const store = useRef(new Map<string, BridgeRequest>());
  const requestListeners = useRef(new Set<(c: RequestChange) => void>());
  const joinListeners = useRef(new Set<(c: Computer) => void>());
  const loadedRef = useRef(false);
  const connectionRef = useRef<Connection>("connecting");

  const publish = useCallback(() => {
    const cutoff = sinceHours ? Date.now() - sinceHours * 3600_000 : null;
    const all = [...store.current.values()].sort(newestFirst);
    const kept: BridgeRequest[] = [];
    for (const r of all) {
      const t = ms(r.created_at) ?? 0;
      if (kept.length < limit && (cutoff === null || t >= cutoff)) kept.push(r);
      else store.current.delete(r.id);
    }
    setRequests(kept);
  }, [limit, sinceHours]);

  const emit = useCallback((change: RequestChange) => {
    requestListeners.current.forEach((l) => {
      try {
        l(change);
      } catch (e) {
        console.error(e);
      }
    });
  }, []);

  const put = useCallback(
    (row: BridgeRequest, source: RequestChange["source"]) => {
      const prev = store.current.get(row.id);
      const next = normalize(row);
      store.current.set(next.id, next);
      publish();
      emit({ prev, next, source });
    },
    [emit, publish],
  );

  const fetchRequest = useCallback(
    async (id: string) => {
      const { data } = await getSupabase().from("requests").select(REQUEST_COLUMNS).eq("id", id).maybeSingle();
      if (data) put(data as unknown as BridgeRequest, "refetch");
    },
    [put],
  );

  const loadRequests = useCallback(
    async (userId: string) => {
      let q = getSupabase()
        .from("requests")
        .select(REQUEST_COLUMNS)
        .eq("owner_id", userId)
        .order("created_at", { ascending: false })
        .limit(limit);
      if (sinceHours) q = q.gte("created_at", new Date(Date.now() - sinceHours * 3600_000).toISOString());
      const { data, error } = await q;
      if (error) throw error;
      const rows = ((data ?? []) as unknown as BridgeRequest[]).map(normalize);
      const before = store.current;
      const fresh = new Map(rows.map((r) => [r.id, r]));
      // Keep rows that arrived through Realtime while this query was in flight.
      for (const [id, r] of before) if (!fresh.has(id)) fresh.set(id, r);
      store.current = fresh;
      publish();
      if (loadedRef.current) {
        // After a reconnect, replay status changes we missed so the views catch up.
        for (const r of rows) {
          const prev = before.get(r.id);
          if (!prev || prev.status !== r.status) emit({ prev, next: r, source: "refetch" });
        }
      }
    },
    [emit, limit, publish, sinceHours],
  );

  const loadComputers = useCallback(async (userId: string) => {
    const { data, error } = await getSupabase()
      .from("computers")
      .select(COMPUTER_COLUMNS)
      .eq("owner_id", userId)
      .order("created_at", { ascending: true });
    if (error) throw error;
    setComputers(((data ?? []) as Record<string, unknown>[]).map(toComputer));
  }, []);

  const loadInvites = useCallback(async (userId: string) => {
    const { data, error } = await getSupabase()
      .from("invites")
      .select(INVITE_COLUMNS)
      .eq("owner_id", userId)
      .is("used_at", null)
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) throw error;
    setInvites(((data ?? []) as Record<string, unknown>[]).map(toInvite).filter((x): x is InviteRow => x !== null));
  }, []);

  useEffect(() => {
    if (!uid) return;
    const supabase = getSupabase();
    let active = true;
    let channel: RealtimeChannel | null = null;
    let subscribedOnce = false;

    const setConn = (c: Connection) => {
      connectionRef.current = c;
      setConnection(c);
    };

    const loadAll = async () => {
      try {
        const [ownerRes] = await Promise.all([
          supabase.from("owners").select("id,name").eq("id", uid).maybeSingle(),
          loadComputers(uid),
          loadRequests(uid),
          loadInvites(uid).catch(() => {}),
        ]);
        if (!active) return;
        if (ownerRes.data) setOwner(ownerRes.data as Owner);
        setLoadError(null);
      } catch (e) {
        if (!active) return;
        setLoadError(e instanceof Error ? e.message : "Could not load your data.");
      } finally {
        if (active) {
          loadedRef.current = true;
          setLoaded(true);
        }
      }
    };

    const onRequest = (source: "insert" | "update", row: Record<string, unknown>) => {
      const id = typeof row.id === "string" ? row.id : null;
      if (!id) return;
      const prev = store.current.get(id);
      const merged = mergeRequest(prev, row);
      if (!complete(merged)) {
        void fetchRequest(id);
        return;
      }
      put(merged, source);
      const finished = merged.status === "done" || merged.status === "failed";
      if (source === "update" && finished && prev?.status !== merged.status) {
        // The final row can be large; read it in full once.
        void fetchRequest(id);
      }
    };

    const onComputer = (row: Record<string, unknown>, isNew: boolean) => {
      if (typeof row.id !== "string") return;
      const c = toComputer(row);
      setComputers((list) => {
        const i = list.findIndex((x) => x.id === c.id);
        if (i === -1) return [...list, c];
        const copy = list.slice();
        copy[i] = { ...copy[i], ...c };
        return copy;
      });
      if (isNew) joinListeners.current.forEach((l) => l(c));
    };

    const onInvite = (raw: Record<string, unknown>) => {
      const row = toInvite(raw ?? {});
      if (!row) return;
      setInvites((list) => {
        const i = list.findIndex((x) => x.code === row.code);
        if (i === -1) return [row, ...list];
        const copy = list.slice();
        copy[i] = { ...copy[i], ...row };
        return copy;
      });
    };

    const start = async () => {
      await loadAll();
      if (!active) return;
      try {
        await supabase.realtime.setAuth();
      } catch {
        // The client also sets the token on its own when the session changes.
      }
      if (!active) return;
      const filter = `owner_id=eq.${uid}`;
      channel = supabase
        .channel(`bridge-${uid}-${Math.random().toString(36).slice(2, 10)}`)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "requests", filter }, (p) =>
          onRequest("insert", p.new as Record<string, unknown>),
        )
        .on("postgres_changes", { event: "UPDATE", schema: "public", table: "requests", filter }, (p) =>
          onRequest("update", p.new as Record<string, unknown>),
        )
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "computers", filter }, (p) =>
          onComputer(p.new as Record<string, unknown>, true),
        )
        .on("postgres_changes", { event: "UPDATE", schema: "public", table: "computers", filter }, (p) =>
          onComputer(p.new as Record<string, unknown>, false),
        )
        .on("postgres_changes", { event: "DELETE", schema: "public", table: "computers" }, (p) => {
          const id = (p.old as { id?: string } | null)?.id;
          if (id) setComputers((list) => list.filter((c) => c.id !== id));
        })
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "invites", filter }, (p) =>
          onInvite(p.new as Record<string, unknown>),
        )
        .on("postgres_changes", { event: "UPDATE", schema: "public", table: "invites", filter }, (p) =>
          onInvite(p.new as Record<string, unknown>),
        )
        .subscribe((status) => {
          if (!active) return;
          if (status === "SUBSCRIBED") {
            setConn("live");
            if (subscribedOnce) void loadAll();
            subscribedOnce = true;
          } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
            setConn("retrying");
          }
        });
    };

    void start();

    // A light safety net: online dots stay right even if a Realtime message is missed.
    const poll = setInterval(() => {
      if (!active) return;
      void loadComputers(uid).catch(() => {});
      if (connectionRef.current !== "live") {
        void loadRequests(uid).catch(() => {});
        void loadInvites(uid).catch(() => {});
      }
    }, 20_000);

    return () => {
      active = false;
      clearInterval(poll);
      if (channel) void supabase.removeChannel(channel);
    };
  }, [uid, fetchRequest, loadComputers, loadInvites, loadRequests, put]);

  // After making a code, show it at once instead of waiting for Realtime.
  const refreshInvites = useCallback(async () => {
    if (uid) await loadInvites(uid).catch(() => {});
  }, [loadInvites, uid]);

  const onRequestChange = useCallback((cb: (c: RequestChange) => void) => {
    requestListeners.current.add(cb);
    return () => {
      requestListeners.current.delete(cb);
    };
  }, []);

  const onComputerJoined = useCallback((cb: (c: Computer) => void) => {
    joinListeners.current.add(cb);
    return () => {
      joinListeners.current.delete(cb);
    };
  }, []);

  // A request sent from this page. Realtime may already have delivered it (or a newer
  // version of it), so it is only added when it is not known yet.
  const addRequest = useCallback(
    (row: BridgeRequest) => {
      if (!store.current.has(row.id)) put(row, "insert");
    },
    [put],
  );

  const dropComputer = useCallback(
    (id: string) => {
      setComputers((list) => list.filter((c) => c.id !== id));
      for (const [rid, r] of store.current) if (r.computer_id === id) store.current.delete(rid);
      publish();
    },
    [publish],
  );

  return {
    owner,
    computers,
    requests,
    invites,
    refreshInvites,
    loaded,
    loadError,
    connection,
    onRequestChange,
    onComputerJoined,
    addRequest,
    dropComputer,
  };
}
