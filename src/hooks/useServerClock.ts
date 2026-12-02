import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toPKTDateString, getNextLeaveBoundaryMs, type LeaveRequestLike } from "@/lib/hourlyLeave";

/**
 * Provides a live server-synchronized clock in Asia/Karachi (PKT).
 * - Syncs offset from PostgreSQL `get_server_time_pkt()` so device clock drift cannot bypass leave windows.
 * - Automatically schedules exact re-renders at upcoming hourly leave start/end boundaries without page refresh.
 */
export function useServerClock(leavesForBoundaryWatch: LeaveRequestLike[] = []) {
  const { data: offsetMs = 0 } = useQuery({
    queryKey: ["server-clock-offset-pkt"],
    queryFn: async () => {
      const before = Date.now();
      const { data, error } = await (supabase.rpc as any)("get_server_time_pkt");
      const after = Date.now();
      if (error || !data) return 0;
      const row = Array.isArray(data) ? data[0] : data;
      if (!row?.server_now) return 0;
      const serverMs = new Date(row.server_now).getTime();
      if (Number.isNaN(serverMs)) return 0;
      const clientMid = Math.round((before + after) / 2);
      return serverMs - clientMid;
    },
    staleTime: 5 * 60 * 1000,
    refetchInterval: 5 * 60 * 1000,
  });

  const [nowMs, setNowMs] = useState(() => Date.now() + offsetMs);

  useEffect(() => {
    setNowMs(Date.now() + offsetMs);
  }, [offsetMs]);

  // Periodic 15s tick + exact boundary timeout for leave start/end transitions
  useEffect(() => {
    const interval = setInterval(() => {
      setNowMs(Date.now() + offsetMs);
    }, 15000);

    const currentServerMs = Date.now() + offsetMs;
    const nextBoundary = getNextLeaveBoundaryMs(leavesForBoundaryWatch, currentServerMs);
    let boundaryTimeout: ReturnType<typeof setTimeout> | null = null;

    if (nextBoundary !== null) {
      const delay = Math.max(50, nextBoundary - currentServerMs + 100);
      // Cap setTimeout at 1 hour to avoid 32-bit overflow
      if (delay <= 3600000) {
        boundaryTimeout = setTimeout(() => {
          setNowMs(Date.now() + offsetMs);
        }, delay);
      }
    }

    return () => {
      clearInterval(interval);
      if (boundaryTimeout) clearTimeout(boundaryTimeout);
    };
  }, [offsetMs, leavesForBoundaryWatch, nowMs]);

  const pktDateStr = toPKTDateString(nowMs);
  return { serverNowMs: nowMs, pktDateStr, offsetMs };
}
