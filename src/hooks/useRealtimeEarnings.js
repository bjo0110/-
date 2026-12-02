import { useCallback, useEffect, useRef, useState } from 'react';
import { buildEarningsRecord } from '../utils/earningsPipeline';

export function useRealtimeEarnings({ fetchCalendarFn, fetchRevenuePatchFn }) {
  const [records, setRecords] = useState([]);
  const [isSyncing, setIsSyncing] = useState(false);
  const abortRef = useRef(null);

  const syncEarnings = useCallback(
    async ({ forceFresh = false } = {}) => {
      if (abortRef.current) abortRef.current.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setIsSyncing(true);
      try {
        const rawList = await fetchCalendarFn({
          forceFresh,
          signal: controller.signal,
        });

        let merged = (rawList || []).map((item) => buildEarningsRecord(item));

        const missingTickers = merged
          .filter((item) => item.needsFastSync)
          .map((item) => item.ticker);

        if (missingTickers.length > 0 && typeof fetchRevenuePatchFn === 'function') {
          const patchMap = await fetchRevenuePatchFn(missingTickers, {
            signal: controller.signal,
          });
          merged = merged.map((item) =>
            patchMap[item.ticker] ? buildEarningsRecord(item, patchMap[item.ticker]) : item
          );
        }

        setRecords(merged);
      } catch (err) {
        if (err.name !== 'AbortError') {
          console.error('실적 동기화 오류:', err);
        }
      } finally {
        setIsSyncing(false);
      }
    },
    [fetchCalendarFn, fetchRevenuePatchFn]
  );

  useEffect(() => {
    syncEarnings({ forceFresh: true });
    return () => abortRef.current?.abort();
  }, [syncEarnings]);

  useEffect(() => {
    const hasPending = records.some((r) => r.needsFastSync);
    const intervalMs = hasPending ? 60_000 : 900_000;

    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        syncEarnings({ forceFresh: hasPending });
      }
    }, intervalMs);

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible' && hasPending) {
        syncEarnings({ forceFresh: true });
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [records, syncEarnings]);

  return { records, isSyncing, refreshNow: () => syncEarnings({ forceFresh: true }) };
}
