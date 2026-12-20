import { useCallback, useEffect, useRef, useState } from 'react';
import { buildEarningsRecord } from '../utils/earningsPipeline';

const PENDING_INTERVAL_MS = 5 * 60 * 1000;
const IDLE_INTERVAL_MS = 30 * 60 * 1000;
const VISIBILITY_MIN_GAP_MS = 5 * 60 * 1000;

export function useRealtimeEarnings({ fetchCalendarFn, fetchRevenuePatchFn }) {
  const [records, setRecords] = useState([]);
  const [isSyncing, setIsSyncing] = useState(false);

  const inFlightRef = useRef(false);
  const mountedRef = useRef(true);
  const lastSyncAtRef = useRef(0);
  const fetchCalendarRef = useRef(fetchCalendarFn);
  const fetchRevenuePatchRef = useRef(fetchRevenuePatchFn);

  fetchCalendarRef.current = fetchCalendarFn;
  fetchRevenuePatchRef.current = fetchRevenuePatchFn;

  const syncEarnings = useCallback(async ({ forceFresh = false, bypassGap = false } = {}) => {
    const now = Date.now();
    if (inFlightRef.current || !mountedRef.current) return;
    if (!bypassGap && lastSyncAtRef.current && now - lastSyncAtRef.current < 15_000) {
      return;
    }

    inFlightRef.current = true;
    setIsSyncing(true);

    try {
      const fn = fetchCalendarRef.current;
      if (typeof fn !== 'function') return;

      const rawList = await fn({ forceFresh });
      if (!mountedRef.current) return;

      let merged = (Array.isArray(rawList) ? rawList : [])
        .filter(Boolean)
        .map((item) => {
          try {
            return buildEarningsRecord(item);
          } catch {
            return item;
          }
        });

      const patchTargets = merged.filter((item) => item?.needsFastSync);
      const patchFn = fetchRevenuePatchRef.current;

      if (patchTargets.length > 0 && typeof patchFn === 'function') {
        try {
          const patchMap = await patchFn(patchTargets);
          if (mountedRef.current && patchMap && typeof patchMap === 'object') {
            merged = merged.map((item) => {
              if (!patchMap[item.ticker]) return item;
              try {
                return buildEarningsRecord(item, patchMap[item.ticker]);
              } catch {
                return { ...item, ...patchMap[item.ticker] };
              }
            });
          }
        } catch {
          // 패치 실패로 앱이 크래시하지 않도록 격리
        }
      }

      if (mountedRef.current) {
        lastSyncAtRef.current = Date.now();
        setRecords(merged);
      }
    } catch (err) {
      if (err?.name !== 'AbortError') {
        console.error('실적 동기화 오류:', err);
      }
    } finally {
      inFlightRef.current = false;
      if (mountedRef.current) {
        setIsSyncing(false);
      }
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    syncEarnings({ forceFresh: false, bypassGap: true });
    return () => {
      mountedRef.current = false;
    };
  }, [syncEarnings]);

  useEffect(() => {
    const hasPending = records.some((r) => r?.needsFastSync);
    const intervalMs = hasPending ? PENDING_INTERVAL_MS : IDLE_INTERVAL_MS;

    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        syncEarnings({ forceFresh: false });
      }
    }, intervalMs);

    const onVisibilityChange = () => {
      if (
        document.visibilityState === 'visible' &&
        hasPending &&
        Date.now() - lastSyncAtRef.current >= VISIBILITY_MIN_GAP_MS
      ) {
        syncEarnings({ forceFresh: false });
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [records, syncEarnings]);

  const refreshNow = useCallback(
    () => syncEarnings({ forceFresh: false, bypassGap: true }),
    [syncEarnings]
  );

  return { records, isSyncing, refreshNow };
}
