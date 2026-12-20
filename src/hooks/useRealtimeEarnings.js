import { useCallback, useEffect, useRef, useState } from 'react';
import { buildEarningsRecord } from '../utils/earningsPipeline';

const PENDING_INTERVAL_MS = 5 * 60 * 1000; // 5분
const IDLE_INTERVAL_MS = 30 * 60 * 1000; // 30분
const VISIBILITY_MIN_GAP_MS = 5 * 60 * 1000; // 탭 복귀 재조회 최소 간격

export function useRealtimeEarnings({ fetchCalendarFn, fetchRevenuePatchFn }) {
  const [records, setRecords] = useState([]);
  const [isSyncing, setIsSyncing] = useState(false);

  const abortRef = useRef(null);
  const inFlightRef = useRef(false);
  const lastSyncAtRef = useRef(0);
  const fetchCalendarRef = useRef(fetchCalendarFn);
  const fetchRevenuePatchRef = useRef(fetchRevenuePatchFn);

  fetchCalendarRef.current = fetchCalendarFn;
  fetchRevenuePatchRef.current = fetchRevenuePatchFn;

  const syncEarnings = useCallback(async ({ forceFresh = false, bypassGap = false } = {}) => {
    const now = Date.now();
    if (inFlightRef.current) return;
    if (!bypassGap && lastSyncAtRef.current && now - lastSyncAtRef.current < 15_000) {
      return;
    }

    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    inFlightRef.current = true;
    setIsSyncing(true);

    try {
      const fn = fetchCalendarRef.current;
      if (typeof fn !== 'function') return;

      const rawList = await fn({
        forceFresh,
        signal: controller.signal,
      });

      let merged = (rawList || []).map((item) => buildEarningsRecord(item));

      const patchTargets = merged.filter((item) => item.needsFastSync);
      const patchFn = fetchRevenuePatchRef.current;

      if (patchTargets.length > 0 && typeof patchFn === 'function') {
        const patchMap = await patchFn(patchTargets, {
          signal: controller.signal,
        });
        if (patchMap && typeof patchMap === 'object') {
          merged = merged.map((item) =>
            patchMap[item.ticker] ? buildEarningsRecord(item, patchMap[item.ticker]) : item
          );
        }
      }

      lastSyncAtRef.current = Date.now();
      setRecords(merged);
    } catch (err) {
      if (err?.name !== 'AbortError') {
        console.error('실적 동기화 오류:', err);
      }
    } finally {
      inFlightRef.current = false;
      setIsSyncing(false);
    }
  }, []);

  // 초기 마운트 시 1회만 동기화
  useEffect(() => {
    syncEarnings({ forceFresh: false, bypassGap: true });
    return () => abortRef.current?.abort();
  }, [syncEarnings]);

  // 백그라운드 폴링 및 탭 복귀 제어
  useEffect(() => {
    const hasPending = records.some((r) => r.needsFastSync);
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
