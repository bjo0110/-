import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  Search,
  Sparkles,
  RefreshCw,
  CheckCircle2,
  Clock,
  Globe,
  TrendingUp,
  AlertCircle,
  X,
  Plus,
  Star,
  ShieldCheck,
  ArrowLeft,
  Megaphone,
} from 'lucide-react';
import { SP500_ALL_CONSTITUENTS } from './sp500All';
import { AUTO_EARNINGS_FEED } from './earningsFeed';
import { buildEarningsRecord, formatMoneyCompact } from './utils/earningsPipeline';
import { useRealtimeEarnings } from './hooks/useRealtimeEarnings';

const WATCHLIST_STORAGE_KEY = 'sp500_earnings_watchlist_v1';
const PATCH_CACHE_STORAGE_KEY = 'sp500_earnings_live_patch_v2';
const CALENDAR_SESSION_CACHE_KEY = 'sp500_earnings_calendar_session_v1';
const CALENDAR_SESSION_TTL_MS = 15 * 60 * 1000; // 15분 세션 캐시
const BG_PATCH_MIN_INTERVAL_MS = 15 * 60 * 1000; // 백그라운드 패치 최소 15분 간격
const SUMMARY_CACHE_STORAGE_KEY = 'sp500_earnings_ai_summary_cache_v2';
const SUMMARY_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_SUMMARY_CACHE_ITEMS = 40;
const RESET_COOLDOWN_STORAGE_KEY = 'sp500_earnings_reset_until_v1';
const DEEP_REFRESH_COOLDOWN_STORAGE_KEY = 'sp500_earnings_deep_refresh_until_v1';
const UPSTREAM_COOLDOWN_STORAGE_KEY = 'sp500_earnings_upstream_until_v1';
const SUMMARY_QUOTA_COOLDOWN_STORAGE_KEY = 'sp500_earnings_summary_quota_until_v1';
const ACTION_DEBOUNCE_MS = 1000;
const DEEP_REFRESH_COOLDOWN_MS = 60000;
const RESET_COOLDOWN_MS = 60000;
const LIMIT_PER_STATUS = 30;
const MAX_WATCHLIST = 50;
const MAX_REVENUE_PATCH_PER_RUN = 2;
const REVENUE_ATTEMPT_COOLDOWN_MS = 90 * 60 * 1000;
const PRIORITY_PENDING_PATCH_LIMIT = 2;
const INITIAL_EARNINGS = Array.isArray(AUTO_EARNINGS_FEED) ? AUTO_EARNINGS_FEED : [];
const CONTACT_EMAIL = 'bjo0110@gmail.com';
const PROXY_URL = (import.meta.env.VITE_API_PROXY_URL || '').replace(/\/+$/, '');

const inflightRangeRequests = new Map();
const inflightSymbolRequests = new Map();
const inflightSummaryRequests = new Map();

function readPersistedTimestamp(key) {
  try {
    const until = Number(localStorage.getItem(key) || 0);
    return Number.isFinite(until) && until > Date.now() ? until : 0;
  } catch {
    return 0;
  }
}

function writePersistedTimestamp(key, untilMs) {
  try {
    if (untilMs > Date.now()) {
      localStorage.setItem(key, String(untilMs));
    } else {
      localStorage.removeItem(key);
    }
  } catch {
    // ignore storage errors
  }
}

function getQuotaCooldownUntil() {
  return readPersistedTimestamp(SUMMARY_QUOTA_COOLDOWN_STORAGE_KEY);
}

function setQuotaCooldownSec(sec) {
  const safeSec = Math.max(15, Number(sec) || 60);
  writePersistedTimestamp(SUMMARY_QUOTA_COOLDOWN_STORAGE_KEY, Date.now() + safeSec * 1000);
}

function getEarningsUpstreamCooldownUntil() {
  return readPersistedTimestamp(UPSTREAM_COOLDOWN_STORAGE_KEY);
}

function setEarningsUpstreamCooldownSec(sec) {
  const safeSec = Math.max(15, Number(sec) || 45);
  writePersistedTimestamp(UPSTREAM_COOLDOWN_STORAGE_KEY, Date.now() + safeSec * 1000);
}

function readResetCooldownUntil() {
  return readPersistedTimestamp(RESET_COOLDOWN_STORAGE_KEY);
}

function writeResetCooldownUntil(untilMs) {
  writePersistedTimestamp(RESET_COOLDOWN_STORAGE_KEY, untilMs);
}

function readDeepRefreshCooldownMap() {
  try {
    const raw = JSON.parse(localStorage.getItem(DEEP_REFRESH_COOLDOWN_STORAGE_KEY) || '{}');
    if (!raw || typeof raw !== 'object') return {};
    const now = Date.now();
    const cleaned = {};
    Object.entries(raw).forEach(([k, v]) => {
      const until = Number(v || 0);
      if (Number.isFinite(until) && until > now) {
        cleaned[k] = until;
      }
    });
    return cleaned;
  } catch {
    return {};
  }
}

function writeDeepRefreshCooldownUntil(cacheKey, untilMs) {
  if (!cacheKey) return;
  try {
    const map = readDeepRefreshCooldownMap();
    if (untilMs > Date.now()) {
      map[cacheKey] = untilMs;
    } else {
      delete map[cacheKey];
    }
    const entries = Object.entries(map).slice(-MAX_SUMMARY_CACHE_ITEMS);
    localStorage.setItem(
      DEEP_REFRESH_COOLDOWN_STORAGE_KEY,
      JSON.stringify(Object.fromEntries(entries))
    );
  } catch {
    // ignore storage quota errors
  }
}

function normalizePrompt(raw) {
  return String(raw || '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const UI_TEXT = {
  ko: {
    title: 'S&P 500 실시간 실적발표 허브',
    subtitle: '실적 일정 조회 · GICS 섹터 필터 · 다국어 AI 어닝콜 심층 요약',
    searchPlaceholder:
      '미국 주식 실시간 검색 (S&P 500 외 종목도 조회 가능 · 예: JOBY, INTC, LLY, PLTR)',
    searchBtn: '실시간 조회',
    searching: '조회 중...',
    nonSp500Notice:
      '안내 · S&P 500 외 종목은 자동 범위 갱신에서 제외되므로 관심종목 추가 후 단건 재조회(집계중 배지 클릭 또는 실시간 조회) 시 업데이트됩니다.',
    all: '전체',
    upcoming: '예정 (빠른 순 30개)',
    reported: '발표완료 (최근 순 30개)',
    watchlistTab: (count) => `관심목록 (${count}/${MAX_WATCHLIST})`,
    allSectors: '전체 섹터',
    refreshAll: '일정 초기화',
    resetting: '초기화 중...',
    epsEst: 'EPS 예상',
    epsAct: 'EPS 실제',
    revEst: '매출 예상',
    revAct: '매출 실제',
    aiSummaryBtn: 'AI 어닝콜 요약',
    aiSummaryTitle: '어닝콜(Earnings Call) AI 심층 요약',
    aiLoading: '실적 수치와 핵심 사업부 전략을 심층 분석 중입니다...',
    noProxyUrl:
      'VITE_API_PROXY_URL이 설정되지 않았습니다. Cloudflare Pages / Vercel 환경변수에 Worker 프록시 주소를 저장한 뒤 다시 배포해 주세요.',
    watchlistFull: `관심목록은 최대 ${MAX_WATCHLIST}개까지 등록할 수 있습니다. 기존 종목을 해제한 뒤 추가해 주세요.`,
    addWatchlist: '관심 추가',
    inWatchlist: '관심 등록됨',
    regenerate: '다시 심층 분석',
    close: '닫기',
    noResults: '조건에 맞는 실적 발표 일정이 없습니다.',
    extraResultsTitle: 'S&P 500 외·추가 검색 결과 (자동동기화·기록보존)',
    emptyWatchlist: `관심목록이 비어 있습니다. 카드의 별 아이콘을 눌러 최대 ${MAX_WATCHLIST}개까지 추가해 보세요.`,
    addTickerHint: '상단 검색창에 미국 주식 티커나 기업명을 입력하면 즉시 검색됩니다.',
    statusUpcoming: '발표예정',
    statusPending: '발표완료 (집계중)',
    statusRetrying: '재조회 중...',
    statusReported: '발표완료',
    pendingMetric: '집계중...',
    timeBMO: '장 시작 전 (BMO)',
    timeAMC: '장 마감 후 (AMC)',
    noticeTitle: '공지 · 실적 범위 및 수치 반영 안내',
    noticeBody:
      '발표완료 30일, 발표예정 60일 범위만 검색 및 캘린더에 표시됩니다. 집계중 배지를 누르거나 실시간 조회시 해당 종목을 단건 재조회하며, 프록시 폴백 및 기기 저장 캐시를 통해 EPS·매출 수치가 동기화됩니다.',
    countBadge: (upCount, repCount, watchCount, todayStr, totalSp500) =>
      `기준 ${todayStr} · 예정 ${upCount}개 · 발표완료 ${repCount}개 · 관심 ${watchCount}/${MAX_WATCHLIST} · S&P500 ${totalSp500}종목`,
    disclaimer:
      '※ 본 앱의 일정 및 AI 요약은 참고용이며, 최종 공시 및 투자 판단의 책임은 이용자 본인에게 있습니다.',
    privacyPolicyBtn: '개인정보처리방침 (Privacy Policy)',
  },
  en: {
    title: 'S&P 500 Earnings Hub',
    subtitle: 'Earnings Schedule · Sector Filter · Multilingual AI Call Summaries',
    searchPlaceholder:
      'Live US stock lookup (non-S&P 500 tickers supported · e.g. JOBY, INTC, LLY, PLTR)',
    searchBtn: 'Live Lookup',
    searching: 'Looking up...',
    nonSp500Notice:
      'Note · Non-S&P 500 stocks are excluded from automatic range refreshes; add them to Watchlist and run a single-ticker refresh (tap Syncing or Live Lookup) to update.',
    all: 'All',
    upcoming: 'Upcoming (Earliest 30)',
    reported: 'Reported (Latest 30)',
    watchlistTab: (count) => `Watchlist (${count}/${MAX_WATCHLIST})`,
    allSectors: 'All Sectors',
    refreshAll: 'Reset Schedule',
    resetting: 'Resetting...',
    epsEst: 'EPS Est.',
    epsAct: 'EPS Act.',
    revEst: 'Rev. Est.',
    revAct: 'Rev. Act.',
    aiSummaryBtn: 'AI Call Summary',
    aiSummaryTitle: 'AI Earnings Call Deep Summary',
    aiLoading: 'Analyzing earnings metrics and key conference call takeaways...',
    noProxyUrl:
      'VITE_API_PROXY_URL is not configured. Save your Worker proxy URL in Cloudflare Pages / Vercel Environment Variables and redeploy.',
    watchlistFull: `Watchlist supports up to ${MAX_WATCHLIST} stocks. Remove an item before adding another.`,
    addWatchlist: 'Watch',
    inWatchlist: 'Watching',
    regenerate: 'Re-analyze',
    close: 'Close',
    noResults: 'No earnings events match your current filters.',
    extraResultsTitle: 'Non-S&P 500 & Instant Matches (Auto-Synced)',
    emptyWatchlist: `Your watchlist is empty. Click the star button on any card to save up to ${MAX_WATCHLIST} stocks.`,
    addTickerHint: 'Type any US stock ticker or company name above for instant search.',
    statusUpcoming: 'Upcoming',
    statusPending: 'Reported (Syncing)',
    statusRetrying: 'Syncing...',
    statusReported: 'Reported',
    pendingMetric: 'Syncing...',
    timeBMO: 'Before Market Open',
    timeAMC: 'After Market Close',
    noticeTitle: 'Notice · Coverage Window & Earnings Sync',
    noticeBody:
      'Only earnings reported within 30 days and upcoming within 60 days are searched and shown on the calendar. Tapping the syncing badge or running Live Lookup refreshes that ticker directly via proxy fallback and cache.',
    countBadge: (upCount, repCount, watchCount, todayStr, totalSp500) =>
      `As of ${todayStr} · Upcoming ${upCount} · Reported ${repCount} · Watch ${watchCount}/${MAX_WATCHLIST} · S&P500 ${totalSp500}`,
    disclaimer:
      '※ Earnings dates and AI summaries are for informational purposes only. Always verify official filings.',
    privacyPolicyBtn: 'Privacy Policy',
  },
  ja: {
    title: 'S&P 500 決算スケジュールハブ',
    subtitle: '決算日程検索 · セクター絞り込み · 多言語AI決算コール詳細要約',
    searchPlaceholder:
      '米国株リアルタイム検索（S&P 500以外の銘柄も可 · 例: JOBY, INTC, LLY, PLTR）',
    searchBtn: 'リアルタイム検索',
    searching: '検索中...',
    nonSp500Notice:
      '案内 · S&P 500以外の銘柄は自動範囲更新の対象外のため、ウォッチリスト追加後に単件再取得（集計中バッジ押下またはリアルタイム検索）で更新されます。',
    all: 'すべて',
    upcoming: '予定（早い順 30件）',
    reported: '発表済（最新順 30件）',
    watchlistTab: (count) => `ウォッチリスト (${count}/${MAX_WATCHLIST})`,
    allSectors: '全セクター',
    refreshAll: '日程リセット',
    resetting: 'リセット中...',
    epsEst: 'EPS 予想',
    epsAct: 'EPS 実績',
    revEst: '売上 予想',
    revAct: '売上 実績',
    aiSummaryBtn: 'AI 決算コール要約',
    aiSummaryTitle: 'AI 決算コール詳細要約',
    aiLoading: '決算数値と主要事業の戦略ポイントを分析中...',
    noProxyUrl:
      'VITE_API_PROXY_URL が未設定です。Cloudflare Pages / Vercel の環境変数に Worker プロキシ URL を保存して再デプロイしてください。',
    watchlistFull: `ウォッチリストは最大${MAX_WATCHLIST}件まで登録できます。解除してから追加してください。`,
    addWatchlist: 'お気に入り',
    inWatchlist: '登録済み',
    regenerate: '再分析',
    close: '閉じる',
    noResults: '条件に一致する決算発表がありません。',
    extraResultsTitle: 'S&P 500外・即時検索結果（自動同期・履歴保持）',
    emptyWatchlist: `ウォッチリストが空です。カードの星マークから最大${MAX_WATCHLIST}件まで追加できます。`,
    addTickerHint: '上の検索バーに米国株ティッカーまたは企業名を入力すると即座に表示されます。',
    statusUpcoming: '発表予定',
    statusPending: '発表済 (集計中)',
    statusRetrying: '再取得中...',
    statusReported: '発表済',
    pendingMetric: '集計中...',
    timeBMO: '寄り付き前 (BMO)',
    timeAMC: '引け後 (AMC)',
    noticeTitle: 'お知らせ · 対象期間と決算数値の反映について',
    noticeBody:
      '発表済30日、発表予定60日の範囲のみ検索およびカレンダーに表示されます。集計中バッジを押すかリアルタイム検索を行うと銘柄単位で再取得し、プロキシフォールバックとキャッシュで同期します。',
    countBadge: (upCount, repCount, watchCount, todayStr, totalSp500) =>
      `${todayStr}基準 · 予定 ${upCount}件 · 発表済 ${repCount}件 · 注目 ${watchCount}/${MAX_WATCHLIST} · S&P500 ${totalSp500}社`,
    disclaimer:
      '※ 決算日程およびAI要約は参考情報です。最終的な投資判断はご自身の責任で行ってください。',
    privacyPolicyBtn: 'プライバシーポリシー (Privacy Policy)',
  },
  zh: {
    title: '标普500财报日历中心',
    subtitle: '财报日程查询 · 行业筛选 · 多语言AI电话会议深度摘要',
    searchPlaceholder:
      '美股实时查询（支持标普500以外股票 · 如 JOBY, INTC, LLY, PLTR）',
    searchBtn: '实时查询',
    searching: '查询中...',
    nonSp500Notice:
      '提示 · 标普500以外股票不参与自动范围更新，加入自选股后需通过单股重查（点击统计中徽章或实时查询）更新。',
    all: '全部',
    upcoming: '即将发布（最早30条）',
    reported: '已发布（最新30条）',
    watchlistTab: (count) => `自选股 (${count}/${MAX_WATCHLIST})`,
    allSectors: '全部行业',
    refreshAll: '重置日程',
    resetting: '重置中...',
    epsEst: 'EPS 预期',
    epsAct: 'EPS 实际',
    revEst: '营收 预期',
    revAct: '营收 实际',
    aiSummaryBtn: 'AI 电话会深度摘要',
    aiSummaryTitle: '财报电话会议 AI 深度摘要',
    aiLoading: '正在深度分析财报数据与核心业务要点...',
    noProxyUrl:
      '尚未配置 VITE_API_PROXY_URL。请在 Cloudflare Pages / Vercel 环境变量中保存 Worker 代理地址后重新部署。',
    watchlistFull: `自选股最多支持${MAX_WATCHLIST}只股票，请先取消一项后再添加。`,
    addWatchlist: '加自选',
    inWatchlist: '已自选',
    regenerate: '重新分析',
    close: '关闭',
    noResults: '没有符合当前筛选条件的财报日程。',
    extraResultsTitle: '非标普500·即时匹配结果（自动同步·保留记录）',
    emptyWatchlist: `自选股为空。点击卡片上的星标最多可添加${MAX_WATCHLIST}只股票。`,
    addTickerHint: '在上方搜索框输入美股代码或公司名称即可立即搜索。',
    statusUpcoming: '即将发布',
    statusPending: '已发布 (统计中)',
    statusRetrying: '重查中...',
    statusReported: '已发布',
    pendingMetric: '统计中...',
    timeBMO: '盘前 (BMO)',
    timeAMC: '盘后 (AMC)',
    noticeTitle: '公告 · 检索范围与财报数据说明',
    noticeBody:
      '仅检索并在日历显示已发布30天及即将发布60天范围。点击统计中徽章或实时查询可单股重查，并通过代理回退与缓存同步 EPS 及营收数据。',
    countBadge: (upCount, repCount, watchCount, todayStr, totalSp500) =>
      `截至${todayStr} · 即将 ${upCount} · 已发 ${repCount} · 自选 ${watchCount}/${MAX_WATCHLIST} · 标普500 ${totalSp500}`,
    disclaimer:
      '※ 财报日期与 AI 摘要仅供参考，请以官方披露为准并审慎决策。',
    privacyPolicyBtn: '隐私政策 (Privacy Policy)',
  },
  es: {
    title: 'Centro de Resultados S&P 500',
    subtitle: 'Calendario de Ganancias · Filtros por Sector · Análisis IA Multilingüe',
    searchPlaceholder:
      'Consulta en vivo EE. UU. (incluye tickers fuera del S&P 500 · ej. JOBY, INTC, LLY, PLTR)',
    searchBtn: 'Consulta en vivo',
    searching: 'Consultando...',
    nonSp500Notice:
      'Aviso · Los valores fuera del S&P 500 no se actualizan en el refresco automático por rango; añádelos a Seguimiento y reconsulta ese ticker (insignia de sincronización o Consulta en vivo).',
    all: 'Todos',
    upcoming: 'Próximos (Primeros 30)',
    reported: 'Reportados (Últimos 30)',
    watchlistTab: (count) => `Seguimiento (${count}/${MAX_WATCHLIST})`,
    allSectors: 'Todos los sectores',
    refreshAll: 'Restablecer agenda',
    resetting: 'Restableciendo...',
    epsEst: 'BPA Est.',
    epsAct: 'BPA Real',
    revEst: 'Ing. Est.',
    revAct: 'Ing. Real',
    aiSummaryBtn: 'Resumen IA Detallado',
    aiSummaryTitle: 'Análisis Profundo IA de la Llamada',
    aiLoading: 'Analizando métricas de resultados y puntos clave de la llamada...',
    noProxyUrl:
      'VITE_API_PROXY_URL no está configurada. Guarda la URL del proxy en Cloudflare Pages / Vercel y vuelve a desplegar.',
    watchlistFull: `La lista de seguimiento admite hasta ${MAX_WATCHLIST} acciones. Quita una antes de añadir otra.`,
    addWatchlist: 'Seguir',
    inWatchlist: 'Siguiendo',
    regenerate: 'Reanalizar',
    close: 'Cerrar',
    noResults: 'No hay eventos que coincidan con los filtros actuales.',
    extraResultsTitle: 'Fuera del S&P 500 y Coincidencias (Sincronizado)',
    emptyWatchlist: `Tu lista de seguimiento está vacía. Toca la estrella en cualquier tarjeta para guardar hasta ${MAX_WATCHLIST}.`,
    addTickerHint: 'Escribe cualquier ticker o empresa de EE. UU. arriba para buscar al instante.',
    statusUpcoming: 'Próximo',
    statusPending: 'Reportado (Sincronizando)',
    statusRetrying: 'Actualizando...',
    statusReported: 'Reportado',
    pendingMetric: 'Sincronizando...',
    timeBMO: 'Antes de apertura',
    timeAMC: 'Tras el cierre',
    noticeTitle: 'Aviso · Ventana de Consulta y Sincronización',
    noticeBody:
      'Solo se buscan y muestran en el calendario 30 días reportados y 60 días próximos. Toca la insignia de sincronización o usa Consulta en vivo para reconsultar ese ticker.',
    countBadge: (upCount, repCount, watchCount, todayStr, totalSp500) =>
      `Al ${todayStr} · Próximos ${upCount} · Reportados ${repCount} · Seguimiento ${watchCount}/${MAX_WATCHLIST} · S&P500 ${totalSp500}`,
    disclaimer:
      '※ Las fechas y resúmenes generados por IA son informativos. Verifique siempre los comunicados oficiales.',
    privacyPolicyBtn: 'Política de Privacidad (Privacy Policy)',
  },
};

function PrivacyPolicyView({ onBack }) {
  return (
    <main className="min-h-screen bg-slate-950 px-4 py-8 text-slate-100 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-3xl rounded-2xl border border-slate-800 bg-slate-900/90 p-6 shadow-xl sm:p-8">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="h-6 w-6 text-emerald-400" />
            <div>
              <h1 className="text-xl font-bold text-white">개인정보처리방침 (Privacy Policy)</h1>
              <p className="text-xs text-slate-400">
                S&amp;P 500 Earnings (S&amp;P 500 실시간 실적발표 허브)
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-100 transition hover:bg-slate-700"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>앱으로 돌아가기</span>
          </button>
        </div>

        <div className="space-y-6 text-sm leading-relaxed text-slate-300">
          <p>
            <strong>S&amp;P 500 Earnings</strong>(이하 &ldquo;본 앱&rdquo;)는 이용자의 개인정보
            보호를 중요하게 생각하며, 관련 법령 및 Google Play 개발자 정책을 준수합니다. 본
            방침은 앱 이용 과정에서 처리되는 정보의 범위와 보호 방법을 안내합니다.
          </p>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-white">1. 수집 및 저장하는 정보</h2>
            <ul className="list-disc space-y-1.5 pl-5">
              <li>
                <strong>회원가입 및 서버 수집 없음:</strong> 본 앱은 별도의 회원가입이나 로그인
                기능을 제공하지 않으며, 이용자의 성명, 전화번호, 이메일, 위치정보, 기기
                고유식별자 등 개인정보를 외부 서버로 수집하거나 저장하지 않습니다.
              </li>
              <li>
                <strong>기기 내 로컬 저장소(Local Storage) 이용:</strong> 이용자가 등록한
                관심종목(Watchlist) 목록은 이용자 본인의 브라우저 및 기기 내부 저장소에만
                보관되며, 외부 서버로 전송되지 않습니다. 이용자가 브라우저 데이터를 삭제하거나
                앱을 제거하면 즉시 파기됩니다.
              </li>
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-white">2. 외부 API 연동 안내</h2>
            <p>
              본 앱은 프록시 서버를 통해 실적 캘린더 및 수치 정보를 조회하며, AI 어닝콜 요약
              실행 시에는 선택된 종목 티커와 공개된 실적 수치 정보만이 요약 생성을 위해 프록시를
              거쳐 AI 모델로 전달됩니다.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-white">
              3. 개인정보의 제3자 제공 및 광고
            </h2>
            <p>
              본 앱은 이용자의 개인정보를 제3자에게 판매하거나 제공하지 않으며, 별도의 맞춤형
              광고 추적 SDK를 포함하지 않습니다.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-white">4. 문의처 (Contact)</h2>
            <p>
              개인정보 보호 및 서비스 이용과 관련한 문의 사항은 아래 연락처로 접수해 주시기
              바랍니다.
            </p>
            <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3.5 text-xs text-slate-300">
              <p>앱 이름: S&amp;P 500 Earnings</p>
              <p className="mt-1">
                문의 이메일: <span className="font-medium text-emerald-400">{CONTACT_EMAIL}</span>
              </p>
            </div>
          </section>

          <div className="border-t border-slate-800 pt-4 text-xs text-slate-400">
            시행일자 (Effective Date): 2026-12-01
          </div>
        </div>
      </div>
    </main>
  );
}

function getTodayDateStr() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getQuarterBucket(dateStr) {
  const parts = String(dateStr || '').split('-');
  const year = Number(parts[0]) || new Date().getFullYear();
  const month = Number(parts[1]) || 1;
  const quarter = Math.floor((month - 1) / 3) + 1;
  return `${year}-Q${quarter}`;
}

function isMeaningfulText(val) {
  if (val === null || val === undefined) return false;
  const s = String(val).trim();
  return (
    s !== '' &&
    s !== '-' &&
    s.toUpperCase() !== 'N/A' &&
    !s.includes('집계중') &&
    !s.includes('Syncing')
  );
}

function mergeSafely(olderItem, newerItem) {
  const older = olderItem && typeof olderItem === 'object' ? olderItem : {};
  const newer = newerItem && typeof newerItem === 'object' ? newerItem : {};
  return {
    ...older,
    ...newer,
    date: newer.date || older.date,
    timing: newer.timing || older.timing,
    status:
      newer.status === 'reported' || older.status === 'reported'
        ? 'reported'
        : 'upcoming',
    detailedStatus:
      newer.detailedStatus === 'REPORTED' || older.detailedStatus === 'REPORTED'
        ? 'REPORTED'
        : newer.detailedStatus || older.detailedStatus,
    epsEstimate: newer.epsEstimate ?? older.epsEstimate ?? null,
    epsActual: newer.epsActual ?? older.epsActual ?? null,
    revenueEstimate: newer.revenueEstimate ?? older.revenueEstimate ?? null,
    revenueActual: newer.revenueActual ?? older.revenueActual ?? null,
    epsEst: isMeaningfulText(newer.epsEst) ? newer.epsEst : older.epsEst,
    epsAct: isMeaningfulText(newer.epsAct) ? newer.epsAct : older.epsAct,
    revEst: isMeaningfulText(newer.revEst) ? newer.revEst : older.revEst,
    revAct: isMeaningfulText(newer.revAct) ? newer.revAct : older.revAct,
  };
}

function shiftDateStr(dateStr, deltaDays) {
  const [y, m, d] = String(dateStr || '').split('-').map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, (d || 1) + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function parseNumericMetric(val) {
  if (val === null || val === undefined || val === '' || val === '-') return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  const str = String(val).replace(/[\s$,]/g, '').trim();
  if (!str || str === '-' || str.toUpperCase() === 'N/A') return null;
  const suffix = str.slice(-1).toUpperCase();
  const numPart = Number(str.replace(/[BMKT]$/i, ''));
  if (!Number.isFinite(numPart)) return null;
  if (suffix === 'T') return numPart * 1e12;
  if (suffix === 'B') return numPart * 1e9;
  if (suffix === 'M') return numPart * 1e6;
  if (suffix === 'K') return numPart * 1e3;
  return numPart;
}

function formatEpsDisplay(numVal, rawFallback, isPending, pendingText) {
  if (numVal !== null && numVal !== undefined && Number.isFinite(numVal)) {
    return `$${Number(numVal).toFixed(2)}`;
  }
  if (rawFallback && rawFallback !== '-') return rawFallback;
  return isPending ? pendingText : '-';
}

function getActualMetricColorClass(actualNum, estimateNum, isPending) {
  if (isPending && (actualNum === null || actualNum === undefined)) {
    return 'text-amber-300';
  }
  if (
    actualNum !== null &&
    actualNum !== undefined &&
    Number.isFinite(actualNum) &&
    estimateNum !== null &&
    estimateNum !== undefined &&
    Number.isFinite(estimateNum)
  ) {
    if (actualNum > estimateNum) return 'text-emerald-300';
    if (actualNum < estimateNum) return 'text-rose-400';
  }
  return 'text-slate-100';
}

function normalizeFeedItem(item, todayStr) {
  const safeItem = item && typeof item === 'object' ? item : {};
  const epsEstNum = parseNumericMetric(safeItem.epsEstimate ?? safeItem.epsEst);
  const epsActNum = parseNumericMetric(safeItem.epsActual ?? safeItem.epsAct);
  const revEstNum = parseNumericMetric(safeItem.revenueEstimate ?? safeItem.revEst);
  const revActNum = parseNumericMetric(safeItem.revenueActual ?? safeItem.revAct);

  let pipelineRecord = {};
  try {
    pipelineRecord =
      buildEarningsRecord({
        ...safeItem,
        symbol: safeItem.ticker || safeItem.symbol,
        hour: safeItem.timing || safeItem.hour,
        epsEstimate: epsEstNum,
        epsActual: epsActNum,
        revenueEstimate: revEstNum,
        revenueActual: revActNum,
      }) || {};
  } catch {
    pipelineRecord = {};
  }

  const finalEpsEst = pipelineRecord.epsEstimate ?? epsEstNum;
  const finalEpsAct = pipelineRecord.epsActual ?? epsActNum;
  const finalRevEst = pipelineRecord.revenueEstimate ?? revEstNum;
  const finalRevAct = pipelineRecord.revenueActual ?? revActNum;

  const dateVal = safeItem.date || pipelineRecord.date || todayStr;
  const isFutureDate = Boolean(dateVal && todayStr && dateVal > todayStr);

  const isAnnouncedOrPast =
    !isFutureDate &&
    (pipelineRecord.status === 'REPORTED' ||
      pipelineRecord.status === 'ANNOUNCED_PENDING' ||
      (dateVal && todayStr && dateVal < todayStr));

  const detailedStatus = isFutureDate
    ? 'UPCOMING'
    : pipelineRecord.status === 'REPORTED' || finalEpsAct !== null
    ? 'REPORTED'
    : isAnnouncedOrPast
    ? 'ANNOUNCED_PENDING'
    : 'UPCOMING';

  return {
    ...safeItem,
    ...pipelineRecord,
    date: dateVal,
    epsEstimate: finalEpsEst,
    epsActual: finalEpsAct,
    revenueEstimate: finalRevEst,
    revenueActual: finalRevAct,
    ticker: String(pipelineRecord.ticker || safeItem.ticker || safeItem.symbol || '').toUpperCase(),
    status: isAnnouncedOrPast ? 'reported' : 'upcoming',
    detailedStatus,
    needsFastSync:
      detailedStatus === 'ANNOUNCED_PENDING' ||
      (isAnnouncedOrPast && finalRevAct === null) ||
      finalRevEst === null,
  };
}

function getPendingSymbolsFromRows(rows = [], todayStr = '') {
  const seen = new Set();
  const pending = [];

  for (const row of rows || []) {
    const sym = String(row?.ticker || row?.symbol || '').trim().toUpperCase();
    if (!sym || seen.has(sym)) continue;

    const normalized = row?.detailedStatus ? row : normalizeFeedItem(row, todayStr);
    const revActNum = parseNumericMetric(normalized.revenueActual ?? normalized.revAct);
    const epsActNum = parseNumericMetric(normalized.epsActual ?? normalized.epsAct);

    const hasBothActuals =
      revActNum !== null &&
      Number.isFinite(revActNum) &&
      epsActNum !== null &&
      Number.isFinite(epsActNum);

    if (normalized.detailedStatus === 'REPORTED' && hasBothActuals) {
      continue;
    }

    const statusText = `${normalized.status || ''} ${normalized.detailedStatus || ''} ${
      normalized.revAct || ''
    } ${normalized.epsAct || ''}`.toLowerCase();

    const isPendingItem =
      normalized.detailedStatus === 'ANNOUNCED_PENDING' ||
      statusText.includes('pending') ||
      statusText.includes('집계') ||
      (normalized.status === 'reported' && !hasBothActuals);

    if (isPendingItem) {
      seen.add(sym);
      pending.push(sym);
    }
  }

  return pending;
}

function curateEarningsList(items, todayStr) {
  const dedupedMap = new Map();

  (Array.isArray(items) ? items : []).forEach((item) => {
    const normalized = normalizeFeedItem(item, todayStr);
    if (!normalized.ticker) return;
    const key = `${normalized.ticker}_${getQuarterBucket(normalized.date)}`;
    const prev = dedupedMap.get(key);

    if (!prev) {
      dedupedMap.set(key, normalized);
    } else {
      const prevHasActual = prev.epsActual !== null || prev.revenueActual !== null;
      const currHasActual = normalized.epsActual !== null || normalized.revenueActual !== null;
      const currIsNewer =
        (!prevHasActual && currHasActual) ||
        (prevHasActual === currHasActual &&
          String(normalized.date || '') >= String(prev.date || ''));

      const merged = currIsNewer
        ? mergeSafely(prev, normalized)
        : mergeSafely(normalized, prev);

      dedupedMap.set(key, merged);
    }
  });

  const allUnique = Array.from(dedupedMap.values());

  const upcomingSorted = allUnique
    .filter((item) => item.status === 'upcoming')
    .sort((a, b) => {
      const dateDiff = String(a.date || '').localeCompare(String(b.date || ''));
      if (dateDiff !== 0) return dateDiff;
      const timeWeightA = a.timing === 'BMO' ? 0 : 1;
      const timeWeightB = b.timing === 'BMO' ? 0 : 1;
      if (timeWeightA !== timeWeightB) return timeWeightA - timeWeightB;
      return String(a.ticker || '').localeCompare(String(b.ticker || ''));
    })
    .slice(0, LIMIT_PER_STATUS);

  const reportedSorted = allUnique
    .filter((item) => item.status === 'reported')
    .sort((a, b) => {
      const dateDiff = String(b.date || '').localeCompare(String(a.date || ''));
      if (dateDiff !== 0) return dateDiff;
      const timeWeightA = a.timing === 'AMC' ? 0 : 1;
      const timeWeightB = b.timing === 'AMC' ? 0 : 1;
      if (timeWeightA !== timeWeightB) return timeWeightA - timeWeightB;
      return String(a.ticker || '').localeCompare(String(b.ticker || ''));
    })
    .slice(0, LIMIT_PER_STATUS);

  return {
    upcoming: upcomingSorted,
    reported: reportedSorted,
    combined: [...upcomingSorted, ...reportedSorted],
  };
}

function buildSummaryCacheKey(item, lang) {
  return [
    String(item?.ticker || '').toUpperCase(),
    item?.date || '',
    item?.status || 'upcoming',
    lang || 'ko',
  ].join('|');
}

function readCachedSummary(cacheKey) {
  try {
    const raw = JSON.parse(localStorage.getItem(SUMMARY_CACHE_STORAGE_KEY) || '{}');
    const entry = raw[cacheKey];
    if (!entry || !entry.text) return null;
    if (Date.now() - Number(entry.savedAt || 0) > SUMMARY_CACHE_TTL_MS) {
      return null;
    }
    return entry.text;
  } catch {
    return null;
  }
}

function writeCachedSummary(cacheKey, text) {
  if (!cacheKey || !text) return;
  try {
    const raw = JSON.parse(localStorage.getItem(SUMMARY_CACHE_STORAGE_KEY) || '{}');
    raw[cacheKey] = { text, savedAt: Date.now() };
    const entries = Object.entries(raw)
      .sort((a, b) => Number(b[1]?.savedAt || 0) - Number(a[1]?.savedAt || 0))
      .slice(0, MAX_SUMMARY_CACHE_ITEMS);
    localStorage.setItem(SUMMARY_CACHE_STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // ignore storage quota errors
  }
}

async function generateSummaryViaProxy(prompt, cacheKey, forceRefresh = false) {
  if (!PROXY_URL) {
    throw new Error('VITE_API_PROXY_URL이 설정되지 않았습니다.');
  }

  const now = Date.now();
  const cooldownUntil = getQuotaCooldownUntil();
  if (now < cooldownUntil) {
    const remainSec = Math.ceil((cooldownUntil - now) / 1000);
    throw new Error(
      `AI 요약 API 요청 한도(429) 대기 중입니다. 약 ${remainSec}초 후 다시 시도해 주세요.`
    );
  }

  const inflightKey = `${cacheKey}|${forceRefresh ? '1' : '0'}`;
  if (inflightSummaryRequests.has(inflightKey)) {
    return inflightSummaryRequests.get(inflightKey);
  }

  const task = (async () => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 25000);

    try {
      const res = await fetch(`${PROXY_URL}/summary`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          prompt: normalizePrompt(prompt),
          cacheKey,
          forceRefresh,
          preferredModels: ['gemini-3.1-flash-lite-preview', 'gemini-3-flash-preview'],
        }),
      });

      clearTimeout(timeoutId);
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        if (res.status === 429) {
          const retrySec =
            Number(res.headers.get('Retry-After')) || Number(data?.retryAfterSec) || 60;
          setQuotaCooldownSec(retrySec);
          throw new Error(
            `AI 요약 요청 한도(429)에 도달했습니다. 약 ${retrySec}초 후 다시 시도해 주세요.`
          );
        }
        throw new Error(data?.error || `요약 프록시 오류 (HTTP ${res.status})`);
      }

      const text = String(data?.text || '').trim();
      if (!text) {
        throw new Error('요약 응답 본문이 비어 있습니다.');
      }
      return text;
    } catch (err) {
      clearTimeout(timeoutId);
      if (err?.name === 'AbortError') {
        throw new Error('요약 응답 시간이 초과되었습니다.');
      }
      throw err;
    } finally {
      inflightSummaryRequests.delete(inflightKey);
    }
  })();

  inflightSummaryRequests.set(inflightKey, task);
  return task;
}

function readCachedPatchMap() {
  try {
    const parsed = JSON.parse(localStorage.getItem(PATCH_CACHE_STORAGE_KEY) || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeCachedPatchEntries(entriesObj) {
  if (!entriesObj || typeof entriesObj !== 'object') return;
  try {
    const prevCache = readCachedPatchMap();
    Object.entries(entriesObj).forEach(([sym, val]) => {
      if (!val || typeof val !== 'object') return;
      const epsEst = parseNumericMetric(val.epsEstimate ?? val.epsEst);
      const epsAct = parseNumericMetric(val.epsActual ?? val.epsAct);
      const revEst = parseNumericMetric(val.revenueEstimate ?? val.revEst);
      const revAct = parseNumericMetric(val.revenueActual ?? val.revAct);

      if (epsEst === null && epsAct === null && revEst === null && revAct === null) {
        return;
      }
      const upper = sym.toUpperCase();
      const prev = prevCache[upper] || {};
      prevCache[upper] = {
        ...prev,
        epsEstimate: epsEst ?? prev.epsEstimate ?? null,
        epsActual: epsAct ?? prev.epsActual ?? null,
        revenueEstimate: revEst ?? prev.revenueEstimate ?? null,
        revenueActual: revAct ?? prev.revenueActual ?? null,
        epsEst: epsEst !== null ? epsEst : prev.epsEst ?? '-',
        epsAct: epsAct !== null ? epsAct : prev.epsAct ?? '-',
        revEst: revEst !== null ? revEst : prev.revEst ?? '-',
        revAct: revAct !== null ? revAct : prev.revAct ?? '-',
      };
    });
    localStorage.setItem(PATCH_CACHE_STORAGE_KEY, JSON.stringify(prevCache));
  } catch {
    // ignore storage quota errors
  }
}

function readSessionCalendarCache(cacheKey) {
  try {
    const raw = JSON.parse(sessionStorage.getItem(CALENDAR_SESSION_CACHE_KEY) || '{}');
    if (raw?.key === cacheKey && Array.isArray(raw?.rows)) {
      if (Date.now() - Number(raw.savedAt || 0) < CALENDAR_SESSION_TTL_MS) {
        return raw.rows;
      }
    }
  } catch {
    // ignore
  }
  return null;
}

function writeSessionCalendarCache(cacheKey, rows) {
  try {
    sessionStorage.setItem(
      CALENDAR_SESSION_CACHE_KEY,
      JSON.stringify({ key: cacheKey, rows, savedAt: Date.now() })
    );
  } catch {
    // ignore
  }
}

async function fetchEarningsRangeViaProxy(fromDate, toDate, sp500MetaMap, baseFeedMap) {
  if (!PROXY_URL) return [];
  if (Date.now() < getEarningsUpstreamCooldownUntil()) return [];

  const sessionKey = `${fromDate}_${toDate}`;
  const sessionHit = readSessionCalendarCache(sessionKey);
  if (sessionHit) {
    return sessionHit;
  }

  if (inflightRangeRequests.has(sessionKey)) {
    return inflightRangeRequests.get(sessionKey);
  }

  const task = (async () => {
    try {
      const params = new URLSearchParams({ from: fromDate, to: toDate });
      const res = await fetch(`${PROXY_URL}/earnings?${params.toString()}`);
      if (res.status === 429) {
        const retrySec = Number(res.headers.get('Retry-After')) || 45;
        setEarningsUpstreamCooldownSec(retrySec);
        return [];
      }
      if (!res.ok) {
        throw new Error(`프록시 캘린더 조회 실패 (HTTP ${res.status})`);
      }

      const data = await res.json().catch(() => ({}));
      if (data?.rateLimited) {
        const retrySec = Number(data.retryAfterSec) || 45;
        setEarningsUpstreamCooldownSec(retrySec);
        return [];
      }

      const rows = Array.isArray(data?.earningsCalendar) ? data.earningsCalendar : [];

      const mapped = rows
        .filter((row) => {
          const sym = String(row?.symbol || '').toUpperCase();
          return sym && (sp500MetaMap.has(sym) || baseFeedMap.has(sym));
        })
        .map((row, idx) => {
          const sym = String(row.symbol || '').toUpperCase();
          const meta = sp500MetaMap.get(sym) || {};
          const base = baseFeedMap.get(sym) || {};
          const timing = String(row.hour || '').toLowerCase() === 'bmo' ? 'BMO' : 'AMC';

          return {
            id: base.id || `px-${sym}-${row.date || fromDate}-${idx}`,
            ticker: sym,
            symbol: sym,
            company: base.company || meta.company || sym,
            sector: base.sector || meta.sector || 'Information Technology',
            date: row.date || base.date || fromDate,
            timing,
            hour: timing,
            epsEstimate: row.epsEstimate ?? base.epsEstimate ?? base.epsEst ?? null,
            epsActual: row.epsActual ?? base.epsActual ?? base.epsAct ?? null,
            revenueEstimate: row.revenueEstimate ?? base.revenueEstimate ?? base.revEst ?? null,
            revenueActual: row.revenueActual ?? base.revenueActual ?? base.revAct ?? null,
          };
        });

      if (mapped.length > 0) {
        writeSessionCalendarCache(sessionKey, mapped);
      }
      return mapped;
    } finally {
      inflightRangeRequests.delete(sessionKey);
    }
  })();

  inflightRangeRequests.set(sessionKey, task);
  return task;
}

export default function App() {
  const [isPrivacyPage, setIsPrivacyPage] = useState(
    () => typeof window !== 'undefined' && window.location.pathname === '/privacy'
  );
  const [lang, setLang] = useState('ko');
  const [todayStr, setTodayStr] = useState(() => getTodayDateStr());
  const [earnings, setEarnings] = useState(() => {
    const cached = readCachedPatchMap();
    return INITIAL_EARNINGS.map((item) => {
      const upper = (item.ticker || '').toUpperCase();
      return cached[upper] ? mergeSafely(item, cached[upper]) : item;
    });
  });
  const [customLookups, setCustomLookups] = useState([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [sectorFilter, setSectorFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [retryingTicker, setRetryingTicker] = useState('');
  const [isResetting, setIsResetting] = useState(false);
  const [resetCooldownRemainSec, setResetCooldownRemainSec] = useState(() => {
    const until = readResetCooldownUntil();
    return until > Date.now() ? Math.ceil((until - Date.now()) / 1000) : 0;
  });
  const [deepRefreshRemainSec, setDeepRefreshRemainSec] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');

  const [watchlist, setWatchlist] = useState(() => {
    try {
      const raw = localStorage.getItem(WATCHLIST_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.slice(0, MAX_WATCHLIST) : [];
    } catch {
      return [];
    }
  });

  const [selectedItem, setSelectedItem] = useState(null);
  const [summaryText, setSummaryText] = useState('');
  const [summaryError, setSummaryError] = useState('');
  const [isSummarizing, setIsSummarizing] = useState(false);

  const lookupLockRef = useRef(false);
  const lastLookupAtRef = useRef(0);
  const summaryLockRef = useRef(false);
  const lastSummaryAtRef = useRef(0);
  const lastDeepRefreshAtRef = useRef(new Map());
  const lastBgPatchAtRef = useRef(0);
  const lastResetAtRef = useRef((() => {
    const until = readResetCooldownUntil();
    return until > Date.now() ? until - RESET_COOLDOWN_MS : 0;
  })());
  const resetRunningRef = useRef(false);
  const attemptedRevenueRef = useRef(new Map());

  const t = UI_TEXT[lang] || UI_TEXT.ko;

  useEffect(() => {
    const syncRemaining = () => {
      const now = Date.now();
      const until = readResetCooldownUntil();
      if (until > now) {
        lastResetAtRef.current = until - RESET_COOLDOWN_MS;
        setResetCooldownRemainSec(Math.ceil((until - now) / 1000));
      } else {
        writeResetCooldownUntil(0);
        setResetCooldownRemainSec(0);
      }

      if (selectedItem) {
        const cacheKey = buildSummaryCacheKey(selectedItem, lang);
        const persistedMap = readDeepRefreshCooldownMap();
        const persistedUntil = Number(persistedMap[cacheKey] || 0);
        const memLastAt = lastDeepRefreshAtRef.current.get(cacheKey) || 0;
        const memUntil = memLastAt ? memLastAt + DEEP_REFRESH_COOLDOWN_MS : 0;
        const quotaUntil = getQuotaCooldownUntil();
        const effectiveUntil = Math.max(persistedUntil, memUntil, quotaUntil);
        setDeepRefreshRemainSec(
          effectiveUntil > now ? Math.ceil((effectiveUntil - now) / 1000) : 0
        );
      } else {
        setDeepRefreshRemainSec(0);
      }
    };

    syncRemaining();
    const timer = setInterval(syncRemaining, 1000);
    return () => clearInterval(timer);
  }, [selectedItem, lang]);

  const sp500MetaMap = useMemo(() => {
    const map = new Map();
    (SP500_ALL_CONSTITUENTS || []).forEach(([ticker, company, sector]) => {
      const upper = String(ticker || '').toUpperCase();
      if (upper) {
        map.set(upper, {
          company: company || upper,
          sector: sector || 'Information Technology',
        });
      }
    });
    return map;
  }, []);

  const baseFeedMap = useMemo(() => {
    const map = new Map();
    INITIAL_EARNINGS.forEach((item) => {
      const upper = String(item.ticker || '').toUpperCase();
      if (upper) map.set(upper, item);
    });
    return map;
  }, []);

  const upsertEarningsItems = useCallback((incomingItems) => {
    if (!Array.isArray(incomingItems) || incomingItems.length === 0) return;
    setEarnings((prev) => {
      const map = new Map();
      prev.forEach((item) => {
        const key = `${(item.ticker || '').toUpperCase()}_${item.date || ''}`;
        map.set(key, item);
      });
      incomingItems.forEach((item) => {
        const key = `${(item.ticker || '').toUpperCase()}_${item.date || ''}`;
        const existing = map.get(key);
        map.set(key, existing ? mergeSafely(existing, item) : item);
      });
      return Array.from(map.values());
    });
  }, []);

  const applyPatchedMetrics = useCallback((patchedMap) => {
    if (!patchedMap || typeof patchedMap !== 'object' || Object.keys(patchedMap).length === 0) {
      return;
    }
    writeCachedPatchEntries(patchedMap);

    setEarnings((prev) =>
      prev.map((item) => {
        const upper = (item.ticker || '').toUpperCase();
        const p = patchedMap[upper];
        if (!p) return item;
        return mergeSafely(item, p);
      })
    );

    setCustomLookups((prev) =>
      prev.map((item) => {
        const upper = (item.ticker || '').toUpperCase();
        const p = patchedMap[upper];
        if (!p) return item;
        return mergeSafely(item, p);
      })
    );

    setWatchlist((prev) =>
      prev.map((w) => {
        const upper = (w.ticker || '').toUpperCase();
        const p = patchedMap[upper];
        if (!p) return w;
        return mergeSafely(w, p);
      })
    );
  }, []);

  const fetchSingleSymbolViaProxy = useCallback(
    async (sym, currentTodayStr, forceRefresh = false) => {
      if (!PROXY_URL || !sym) return null;
      if (!forceRefresh && Date.now() < getEarningsUpstreamCooldownUntil()) return null;

      const upper = String(sym).toUpperCase();
      const fromDate = shiftDateStr(currentTodayStr, -30);
      const toDate = shiftDateStr(currentTodayStr, 60);
      const reqKey = `${upper}_${fromDate}_${toDate}_${forceRefresh ? '1' : '0'}`;

      if (inflightSymbolRequests.has(reqKey)) {
        return inflightSymbolRequests.get(reqKey);
      }

      const task = (async () => {
        try {
          const params = new URLSearchParams({
            from: fromDate,
            to: toDate,
            symbol: upper,
          });
          if (forceRefresh) {
            params.set('refresh', '1');
          }

          const res = await fetch(`${PROXY_URL}/earnings?${params.toString()}`);
          if (res.status === 429) {
            const retrySec = Number(res.headers.get('Retry-After')) || 45;
            setEarningsUpstreamCooldownSec(retrySec);
            return null;
          }
          if (!res.ok) return null;

          const data = await res.json().catch(() => ({}));
          if (data?.rateLimited) {
            const retrySec = Number(data.retryAfterSec) || 45;
            setEarningsUpstreamCooldownSec(retrySec);
            return null;
          }

          const rows = Array.isArray(data?.earningsCalendar) ? data.earningsCalendar : [];
          const matched =
            rows.find((r) => String(r?.symbol || '').toUpperCase() === upper) || rows[0];
          if (!matched) return null;

          const meta = sp500MetaMap.get(upper) || {};
          const base = baseFeedMap.get(upper) || {};
          const parsedDate = matched.date || base.date || currentTodayStr;
          const timing = String(matched.hour || '').toLowerCase() === 'bmo' ? 'BMO' : 'AMC';
          const isSp500 = sp500MetaMap.has(upper);

          return normalizeFeedItem(
            {
              id: base.id || `px-${upper}-${parsedDate}`,
              ticker: upper,
              symbol: upper,
              company: base.company || meta.company || matched.name || upper,
              sector:
                base.sector ||
                meta.sector ||
                (isSp500 ? 'Information Technology' : 'Other US Stocks'),
              date: parsedDate,
              timing,
              hour: timing,
              epsEstimate: matched.epsEstimate ?? base.epsEstimate ?? base.epsEst ?? null,
              epsActual: matched.epsActual ?? base.epsActual ?? base.epsAct ?? null,
              revenueEstimate:
                matched.revenueEstimate ?? base.revenueEstimate ?? base.revEst ?? null,
              revenueActual:
                matched.revenueActual ?? base.revenueActual ?? base.revAct ?? null,
            },
            currentTodayStr
          );
        } finally {
          inflightSymbolRequests.delete(reqKey);
        }
      })();

      inflightSymbolRequests.set(reqKey, task);
      return task;
    },
    [sp500MetaMap, baseFeedMap]
  );

  const handleRetryPendingBadge = useCallback(
    async (item) => {
      const sym = String(item?.ticker || item?.symbol || '').trim().toUpperCase();
      if (!sym || retryingTicker === sym) return;

      if (!PROXY_URL) {
        setErrorMsg(t.noProxyUrl);
        return;
      }

      const upstreamUntil = getEarningsUpstreamCooldownUntil();
      if (Date.now() < upstreamUntil) {
        const waitSec = Math.ceil((upstreamUntil - Date.now()) / 1000);
        setErrorMsg(
          `실적 데이터 API 요청 한도(429) 회복 대기 중입니다. 약 ${waitSec}초 후 다시 시도해 주세요.`
        );
        return;
      }

      setErrorMsg('');
      setRetryingTicker(sym);
      try {
        const fetched = await fetchSingleSymbolViaProxy(sym, todayStr, true);
        if (!fetched) {
          setErrorMsg(`${sym} 단건 재조회 결과가 아직 없습니다. 잠시 후 다시 시도해 주세요.`);
          return;
        }
        applyPatchedMetrics({
          [sym]: {
            epsEstimate: fetched.epsEstimate,
            epsActual: fetched.epsActual,
            revenueEstimate: fetched.revenueEstimate,
            revenueActual: fetched.revenueActual,
          },
        });
        upsertEarningsItems([fetched]);
      } catch (err) {
        setErrorMsg(err?.message || `${sym} 단건 재조회 중 오류가 발생했습니다.`);
      } finally {
        setRetryingTicker('');
      }
    },
    [
      retryingTicker,
      t.noProxyUrl,
      fetchSingleSymbolViaProxy,
      todayStr,
      applyPatchedMetrics,
      upsertEarningsItems,
    ]
  );

  const fetchCalendarFn = useCallback(async () => {
    const cachedPatch = readCachedPatchMap();
    const fallbackList = INITIAL_EARNINGS.map((item) => {
      const ticker = (item.ticker || '').toUpperCase();
      const patch = cachedPatch[ticker];
      const baseWithPatch = patch ? mergeSafely(item, patch) : item;
      return { ...baseWithPatch, symbol: ticker, hour: baseWithPatch.timing };
    });

    if (!PROXY_URL) {
      return fallbackList;
    }

    // ④ 백그라운드 탭 숨김 상태에서는 불필요한 폴링 중단
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      return fallbackList;
    }

    try {
      const fromDate = shiftDateStr(todayStr, -30);
      const toDate = shiftDateStr(todayStr, 60);
      const rows = await fetchEarningsRangeViaProxy(
        fromDate,
        toDate,
        sp500MetaMap,
        baseFeedMap
      );

      if (!Array.isArray(rows) || rows.length === 0) {
        return fallbackList;
      }

      const patchToSave = {};
      rows.forEach((row) => {
        const sym = row.ticker.toUpperCase();
        const epsEst = parseNumericMetric(row.epsEstimate);
        const epsAct = parseNumericMetric(row.epsActual);
        const revEst = parseNumericMetric(row.revenueEstimate);
        const revAct = parseNumericMetric(row.revenueActual);
        if (epsEst !== null || epsAct !== null || revEst !== null || revAct !== null) {
          patchToSave[sym] = {
            epsEstimate: epsEst,
            epsActual: epsAct,
            revenueEstimate: revEst,
            revenueActual: revAct,
          };
        }
      });
      writeCachedPatchEntries(patchToSave);

      const mergedByKey = new Map();
      fallbackList.forEach((item) => {
        mergedByKey.set(`${item.ticker}_${item.date}`, item);
      });

      rows.forEach((row) => {
        const key = `${row.ticker}_${row.date}`;
        const prev = mergedByKey.get(key) || {};
        const cached = cachedPatch[row.ticker] || {};
        const withCached = mergeSafely(prev, cached);
        mergedByKey.set(key, mergeSafely(withCached, row));
      });

      return Array.from(mergedByKey.values());
    } catch {
      return fallbackList;
    }
  }, [todayStr, sp500MetaMap, baseFeedMap]);

  const fetchRevenuePatchFn = useCallback(
    async (records = []) => {
      if (!PROXY_URL || !Array.isArray(records) || records.length === 0) {
        return {};
      }
      // ④ 백그라운드 탭 숨김 상태 또는 15분 내 중복 자동 패치 차단
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return {};
      }
      const now = Date.now();
      if (now < getEarningsUpstreamCooldownUntil()) {
        return {};
      }
      if (now - lastBgPatchAtRef.current < BG_PATCH_MIN_INTERVAL_MS) {
        return {};
      }

      const targets = records
        .filter((rec) => {
          const sym = String(rec?.ticker || '').toUpperCase();
          if (!sym) return false;
          const lastTried = attemptedRevenueRef.current.get(sym) || 0;
          if (now - lastTried < REVENUE_ATTEMPT_COOLDOWN_MS) return false;

          const revEstNum = parseNumericMetric(rec.revenueEstimate ?? rec.revEst);
          const revActNum = parseNumericMetric(rec.revenueActual ?? rec.revAct);
          const isReported =
            rec.status === 'reported' ||
            rec.status === 'REPORTED' ||
            rec.detailedStatus === 'REPORTED';
          return revEstNum === null || (isReported && revActNum === null);
        })
        .slice(0, MAX_REVENUE_PATCH_PER_RUN);

      if (targets.length === 0) {
        return {};
      }

      lastBgPatchAtRef.current = now;
      const patched = {};

      for (const target of targets) {
        if (Date.now() < getEarningsUpstreamCooldownUntil()) break;

        const sym = String(target.ticker || '').toUpperCase();
        attemptedRevenueRef.current.set(sym, Date.now());

        try {
          const fetched = await fetchSingleSymbolViaProxy(sym, todayStr, false);
          if (fetched) {
            const { epsEstimate, epsActual, revenueEstimate, revenueActual } = fetched;
            if (
              revenueEstimate !== null ||
              revenueActual !== null ||
              epsEstimate !== null ||
              epsActual !== null
            ) {
              patched[sym] = {
                epsEstimate,
                epsActual,
                revenueEstimate,
                revenueActual,
              };
            }
          }
        } catch {
          // ignore individual lookup error
        }

        await new Promise((r) => setTimeout(r, 900));
      }

      if (Object.keys(patched).length > 0) {
        writeCachedPatchEntries(patched);
      }

      return patched;
    },
    [todayStr, fetchSingleSymbolViaProxy]
  );

  const { records: syncedRecords, refreshNow } = useRealtimeEarnings({
    fetchCalendarFn,
    fetchRevenuePatchFn,
  });

  const handleResetScheduleWithPendingFocus = useCallback(async () => {
    if (resetRunningRef.current) return;

    const now = Date.now();
    const persistedUntil = readResetCooldownUntil();
    const effectiveUntil = Math.max(
      persistedUntil,
      lastResetAtRef.current ? lastResetAtRef.current + RESET_COOLDOWN_MS : 0
    );

    if (now < effectiveUntil) {
      const remainSec = Math.ceil((effectiveUntil - now) / 1000);
      lastResetAtRef.current = effectiveUntil - RESET_COOLDOWN_MS;
      setResetCooldownRemainSec(remainSec);
      setErrorMsg(
        `일정 초기화는 ${remainSec}초 후에 다시 시도할 수 있습니다. (요청 한도 보호 쿨다운)`
      );
      return;
    }

    resetRunningRef.current = true;
    setIsResetting(true);
    const nextUntil = now + RESET_COOLDOWN_MS;
    lastResetAtRef.current = now;
    writeResetCooldownUntil(nextUntil);
    setResetCooldownRemainSec(Math.ceil(RESET_COOLDOWN_MS / 1000));

    try {
      const nextToday = getTodayDateStr();
      const pendingTargets = getPendingSymbolsFromRows(earnings, nextToday).slice(
        0,
        PRIORITY_PENDING_PATCH_LIMIT
      );

      attemptedRevenueRef.current.clear();
      lastDeepRefreshAtRef.current.clear();

      const cachedPatch = readCachedPatchMap();
      const restoredInitial = INITIAL_EARNINGS.map((item) => {
        const upper = (item.ticker || '').toUpperCase();
        return cachedPatch[upper] ? mergeSafely(item, cachedPatch[upper]) : item;
      });

      setTodayStr(nextToday);
      setEarnings(restoredInitial);
      setStatusFilter('all');
      setSectorFilter('all');
      setSearchQuery('');
      setErrorMsg('');
      refreshNow();

      if (!PROXY_URL || pendingTargets.length === 0) return;
      if (Date.now() < getEarningsUpstreamCooldownUntil()) return;

      const patchedMap = {};
      const updatedItems = [];

      for (let i = 0; i < pendingTargets.length; i += 1) {
        if (Date.now() < getEarningsUpstreamCooldownUntil()) break;
        if (i > 0) {
          await new Promise((r) => setTimeout(r, 1200));
        }
        if (Date.now() < getEarningsUpstreamCooldownUntil()) break;

        const sym = pendingTargets[i];
        attemptedRevenueRef.current.set(sym, Date.now());

        try {
          const fetched = await fetchSingleSymbolViaProxy(sym, nextToday, false);
          if (fetched) {
            updatedItems.push(fetched);
            patchedMap[sym] = {
              epsEstimate: fetched.epsEstimate,
              epsActual: fetched.epsActual,
              revenueEstimate: fetched.revenueEstimate,
              revenueActual: fetched.revenueActual,
            };
          }
        } catch {
          // ignore individual pending lookup error
        }
      }

      if (Object.keys(patchedMap).length > 0) {
        applyPatchedMetrics(patchedMap);
      }
      if (updatedItems.length > 0) {
        upsertEarningsItems(updatedItems);
      }
    } finally {
      setIsResetting(false);
      resetRunningRef.current = false;
    }
  }, [earnings, refreshNow, fetchSingleSymbolViaProxy, applyPatchedMetrics, upsertEarningsItems]);

  useEffect(() => {
    if (syncedRecords && syncedRecords.length > 0) {
      upsertEarningsItems(syncedRecords);
    }
  }, [syncedRecords, upsertEarningsItems]);

  useEffect(() => {
    const handlePopState = () => {
      setIsPrivacyPage(window.location.pathname === '/privacy');
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const openPrivacyPage = (e) => {
    if (e) e.preventDefault();
    window.history.pushState({}, '', '/privacy');
    setIsPrivacyPage(true);
    window.scrollTo(0, 0);
  };

  const closePrivacyPage = () => {
    window.history.pushState({}, '', '/');
    setIsPrivacyPage(false);
    window.scrollTo(0, 0);
  };

  useEffect(() => {
    const interval = setInterval(() => {
      const nextToday = getTodayDateStr();
      setTodayStr((prev) => (prev === nextToday ? prev : nextToday));
    }, 60000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(WATCHLIST_STORAGE_KEY, JSON.stringify(watchlist.slice(0, MAX_WATCHLIST)));
    } catch {
      // ignore storage errors
    }
  }, [watchlist]);

  const curated = useMemo(() => curateEarningsList(earnings, todayStr), [earnings, todayStr]);

  const coreTickersSet = useMemo(
    () => new Set(curated.combined.map((item) => item.ticker.toUpperCase())),
    [curated.combined]
  );

  const preservedRecordsMap = useMemo(() => {
    const map = new Map();
    const initialSet = new Set(INITIAL_EARNINGS.map((i) => `${i.ticker}_${i.date}`));
    const cachedPatch = readCachedPatchMap();

    Object.entries(cachedPatch).forEach(([upper, patch]) => {
      map.set(upper, mergeSafely({}, { ...patch, ticker: upper }));
    });

    watchlist.forEach((wItem) => {
      const upper = (wItem.ticker || '').toUpperCase();
      if (!upper) return;
      const prev = map.get(upper) || {};
      map.set(upper, mergeSafely(prev, { ...wItem, ticker: upper }));
    });

    customLookups.forEach((cItem) => {
      const upper = (cItem.ticker || '').toUpperCase();
      if (!upper) return;
      const prev = map.get(upper) || {};
      map.set(upper, mergeSafely(prev, { ...cItem, ticker: upper }));
    });

    earnings.forEach((item) => {
      const upper = (item.ticker || '').toUpperCase();
      if (!upper) return;
      const key = `${upper}_${item.date}`;
      if (!initialSet.has(key)) {
        const prev = map.get(upper) || {};
        map.set(upper, mergeSafely(prev, { ...item, ticker: upper }));
      }
    });

    return map;
  }, [earnings, watchlist, customLookups]);

  const extraMatchedItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];

    const combinedMasterMap = new Map();

    (SP500_ALL_CONSTITUENTS || []).forEach(([ticker, company, sector], idx) => {
      const upper = (ticker || '').toUpperCase();
      if (!upper) return;
      const monthOffset = (idx % 3) + 1;
      const dayNum = String((idx % 25) + 1).padStart(2, '0');
      const fallbackDate =
        monthOffset === 1 ? `2026-12-${dayNum}` : `2027-0${monthOffset}-${dayNum}`;
      combinedMasterMap.set(upper, {
        id: `sp500-${upper}`,
        ticker: upper,
        company: company || upper,
        sector: sector || 'Information Technology',
        date: fallbackDate,
        timing: idx % 2 === 0 ? 'AMC' : 'BMO',
        epsEst: '-',
        epsAct: '-',
        revEst: '-',
        revAct: '-',
      });
    });

    preservedRecordsMap.forEach((rec, upper) => {
      const prev = combinedMasterMap.get(upper) || {};
      combinedMasterMap.set(upper, {
        ...mergeSafely(prev, rec),
        id: rec.id || `preserved-${upper}`,
        ticker: upper,
      });
    });

    const matches = [];
    combinedMasterMap.forEach((entry, upper) => {
      if (coreTickersSet.has(upper)) return;
      const hit =
        upper.toLowerCase().includes(q) ||
        (entry.company || '').toLowerCase().includes(q) ||
        (entry.sector || '').toLowerCase().includes(q);
      if (hit) {
        matches.push(normalizeFeedItem(entry, todayStr));
      }
    });

    return matches.slice(0, 60);
  }, [searchQuery, coreTickersSet, preservedRecordsMap, todayStr]);

  const watchlistSet = useMemo(
    () => new Set(watchlist.map((w) => w.ticker.toUpperCase())),
    [watchlist]
  );

  const toggleWatchlist = (item) => {
    const tickerKey = item.ticker.toUpperCase();
    setErrorMsg('');

    setWatchlist((prev) => {
      const exists = prev.some((w) => w.ticker.toUpperCase() === tickerKey);
      if (exists) {
        return prev.filter((w) => w.ticker.toUpperCase() !== tickerKey);
      }
      if (prev.length >= MAX_WATCHLIST) {
        setErrorMsg(t.watchlistFull);
        return prev;
      }
      const normalized = normalizeFeedItem(item, todayStr);
      return [
        {
          id: normalized.id || `watch-${tickerKey}-${Date.now()}`,
          ticker: tickerKey,
          company: normalized.company,
          sector: normalized.sector,
          date: normalized.date,
          timing: normalized.timing,
          status: normalized.status,
          detailedStatus: normalized.detailedStatus,
          epsEstimate: normalized.epsEstimate,
          epsActual: normalized.epsActual,
          revenueEstimate: normalized.revenueEstimate,
          revenueActual: normalized.revenueActual,
          epsEst: normalized.epsEst,
          epsAct: normalized.epsAct,
          revEst: normalized.revEst,
          revAct: normalized.revAct,
        },
        ...prev,
      ];
    });
  };

  const sectors = useMemo(() => {
    const pool = [...curated.combined, ...extraMatchedItems, ...customLookups, ...watchlist];
    const set = new Set(pool.map((item) => item.sector).filter(Boolean));
    return ['all', ...Array.from(set)];
  }, [curated.combined, extraMatchedItems, customLookups, watchlist]);

  const filteredItems = useMemo(() => {
    let baseList = curated.combined;
    if (statusFilter === 'upcoming') {
      baseList = curated.upcoming;
    } else if (statusFilter === 'reported') {
      baseList = curated.reported;
    } else if (statusFilter === 'watchlist') {
      baseList = watchlist.slice(0, MAX_WATCHLIST).map((w) => normalizeFeedItem(w, todayStr));
    }

    return baseList.filter((item) => {
      const matchesSector = sectorFilter === 'all' || item.sector === sectorFilter;
      const q = searchQuery.trim().toLowerCase();
      const matchesQuery =
        !q ||
        item.ticker.toLowerCase().includes(q) ||
        item.company.toLowerCase().includes(q) ||
        item.sector.toLowerCase().includes(q);
      return matchesSector && matchesQuery;
    });
  }, [curated, statusFilter, sectorFilter, searchQuery, watchlist, todayStr]);

  const filteredExtraItems = useMemo(() => {
    if (statusFilter === 'watchlist') return [];
    const q = searchQuery.trim().toLowerCase();

    const matchedCustom = customLookups
      .filter((item) => {
        if (coreTickersSet.has(item.ticker.toUpperCase())) return false;
        if (!q) return true;
        return (
          item.ticker.toLowerCase().includes(q) ||
          (item.company || '').toLowerCase().includes(q) ||
          (item.sector || '').toLowerCase().includes(q)
        );
      })
      .map((item) => normalizeFeedItem(item, todayStr));

    const combinedExtra = [...matchedCustom];
    const seen = new Set(combinedExtra.map((item) => item.ticker.toUpperCase()));

    extraMatchedItems.forEach((item) => {
      const upper = item.ticker.toUpperCase();
      if (!seen.has(upper)) {
        seen.add(upper);
        combinedExtra.push(item);
      }
    });

    return combinedExtra.filter((item) => {
      const matchesSector = sectorFilter === 'all' || item.sector === sectorFilter;
      const matchesStatus = statusFilter === 'all' || item.status === statusFilter;
      return matchesSector && matchesStatus;
    });
  }, [
    customLookups,
    extraMatchedItems,
    coreTickersSet,
    searchQuery,
    sectorFilter,
    statusFilter,
    todayStr,
  ]);

  const handleLiveLookup = async (e) => {
    e.preventDefault();
    const rawQuery = searchQuery.trim();
    if (!rawQuery) return;

    const now = Date.now();
    if (lookupLockRef.current || now - lastLookupAtRef.current < ACTION_DEBOUNCE_MS) {
      return;
    }

    const upstreamUntil = getEarningsUpstreamCooldownUntil();
    if (now < upstreamUntil) {
      const waitSec = Math.ceil((upstreamUntil - now) / 1000);
      setErrorMsg(
        `실적 데이터 API 요청 한도(429) 회복 대기 중입니다. 약 ${waitSec}초 후 다시 시도해 주세요.`
      );
      return;
    }

    lookupLockRef.current = true;
    lastLookupAtRef.current = now;

    setErrorMsg('');
    if (!PROXY_URL) {
      setErrorMsg(t.noProxyUrl);
      lookupLockRef.current = false;
      return;
    }

    const upperQuery = rawQuery.toUpperCase();
    setIsSearching(true);
    try {
      const normalized = await fetchSingleSymbolViaProxy(upperQuery, todayStr, true);

      if (!normalized) {
        const postUntil = getEarningsUpstreamCooldownUntil();
        if (Date.now() < postUntil) {
          const retrySec = Math.ceil((postUntil - Date.now()) / 1000);
          throw new Error(
            `실시간 조회 한도(429)에 도달했습니다. 약 ${retrySec}초 후 다시 시도해 주세요.`
          );
        }
        throw new Error(
          `${upperQuery} 종목의 실적 일정 데이터를 찾지 못했습니다. (발표완료 30일·발표예정 60일 범위 기준)`
        );
      }

      const sym = normalized.ticker.toUpperCase();
      const isSp500 = sp500MetaMap.has(sym);

      applyPatchedMetrics({
        [sym]: {
          epsEstimate: normalized.epsEstimate,
          epsActual: normalized.epsActual,
          revenueEstimate: normalized.revenueEstimate,
          revenueActual: normalized.revenueActual,
        },
      });

      if (!isSp500) {
        setCustomLookups((prev) =>
          [normalized, ...prev.filter((item) => item.ticker.toUpperCase() !== sym)].slice(0, 30)
        );
      }

      upsertEarningsItems([normalized]);
      if (statusFilter === 'watchlist') {
        setStatusFilter('all');
      }
    } catch (err) {
      setErrorMsg(err?.message || '종목 조회 중 오류가 발생했습니다.');
    } finally {
      setIsSearching(false);
      lookupLockRef.current = false;
    }
  };

  const handleOpenSummary = async (item, forceRefresh = false) => {
    const now = Date.now();
    if (summaryLockRef.current || now - lastSummaryAtRef.current < ACTION_DEBOUNCE_MS) {
      return;
    }

    const liveItem = item?.detailedStatus ? item : normalizeFeedItem(item, todayStr);
    setSelectedItem(liveItem);
    setSummaryError('');

    const cacheKey = buildSummaryCacheKey(liveItem, lang);

    if (forceRefresh) {
      const persistedMap = readDeepRefreshCooldownMap();
      const persistedUntil = Number(persistedMap[cacheKey] || 0);
      const memLastAt = lastDeepRefreshAtRef.current.get(cacheKey) || 0;
      const memUntil = memLastAt ? memLastAt + DEEP_REFRESH_COOLDOWN_MS : 0;
      const effectiveUntil = Math.max(persistedUntil, memUntil);

      if (now < effectiveUntil) {
        const remainSec = Math.ceil((effectiveUntil - now) / 1000);
        setDeepRefreshRemainSec(remainSec);
        setSummaryError(
          `다시 심층 분석은 ${remainSec}초 후에 다시 시도할 수 있습니다. (중복 호출 방지 쿨다운)`
        );
        return;
      }
    }

    if (!forceRefresh) {
      const cachedText = readCachedSummary(cacheKey);
      if (cachedText) {
        setSummaryText(cachedText);
        setIsSummarizing(false);
        return;
      }
    }

    summaryLockRef.current = true;
    lastSummaryAtRef.current = now;
    if (forceRefresh) {
      const nextUntil = now + DEEP_REFRESH_COOLDOWN_MS;
      lastDeepRefreshAtRef.current.set(cacheKey, now);
      writeDeepRefreshCooldownUntil(cacheKey, nextUntil);
      setDeepRefreshRemainSec(Math.ceil(DEEP_REFRESH_COOLDOWN_MS / 1000));
    }
    setSummaryText('');

    if (!PROXY_URL) {
      setSummaryError(t.noProxyUrl);
      summaryLockRef.current = false;
      return;
    }

    setIsSummarizing(true);
    try {
      const langConfigs = {
        ko: {
          name: 'Korean (한국어)',
          reportedSections: [
            '1. [실적 핵심 수치 및 컨센서스 대비 해석]',
            '2. [핵심 사업부별 매출 동인 및 수요 흐름]',
            '3. [경영진 어닝콜 핵심 전략 및 마진 포인트]',
            '4. [차기 분기 가이던스 및 중장기 체크포인트]',
            '5. [월가 애널리스트 Q&A 핵심 쟁점 및 리스크]',
          ],
          upcomingSections: [
            '1. [컨센서스 기대치 및 실적 눈높이 분석]',
            '2. [핵심 사업부별 관전 포인트]',
            '3. [경영진 어닝콜 주요 주목 발언 예상]',
            '4. [가이던스 상향/하향 시나리오]',
            '5. [주요 리스크 요인 및 애널리스트 Q&A 쟁점]',
          ],
        },
        en: {
          name: 'English',
          reportedSections: [
            '1. [Key Financial Results & Consensus Comparison]',
            '2. [Core Segment Revenue Drivers & Demand Trends]',
            '3. [Management Call Strategy & Margin Highlights]',
            '4. [Next-Quarter Guidance & Medium-Term Checkpoints]',
            '5. [Wall Street Analyst Q&A Key Issues & Risks]',
          ],
          upcomingSections: [
            '1. [Consensus Expectations & Earnings Bar Analysis]',
            '2. [Key Segment Watchpoints]',
            '3. [Expected Management Call Focus Areas]',
            '4. [Guidance Upside / Downside Scenarios]',
            '5. [Key Risk Factors & Analyst Q&A Topics]',
          ],
        },
        ja: {
          name: 'Japanese (日本語)',
          reportedSections: [
            '1. [決算の主要数値とコンセンサス比較]',
            '2. [主要事業別の売上要因と需要動向]',
            '3. [経営陣の決算コール戦略と利益率のポイント]',
            '4. [次四半期ガイダンスと中長期チェックポイント]',
            '5. [アナリストQ&Aの主要論点とリスク]',
          ],
          upcomingSections: [
            '1. [コンセンサス予想と市場期待値の分析]',
            '2. [主要事業別の注目ポイント]',
            '3. [経営陣の発言注目テーマ予想]',
            '4. [ガイダンス上方・下方修正シナリオ]',
            '5. [主要リスク要因とQ&Aの焦点]',
          ],
        },
        zh: {
          name: 'Simplified Chinese (简体中文)',
          reportedSections: [
            '1. [核心财务数据与市场预期对比]',
            '2. [核心业务板块营收驱动与需求趋势]',
            '3. [管理层电话会战略与利润率亮点]',
            '4. [下季度业绩指引与中长期关注点]',
            '5. [华尔街分析师问答焦点与风险]',
          ],
          upcomingSections: [
            '1. [市场一致预期与业绩门槛分析]',
            '2. [核心业务板块看点]',
            '3. [管理层电话会重点关注方向]',
            '4. [业绩指引上调/下调情景]',
            '5. [主要风险因素与分析师问答焦点]',
          ],
        },
        es: {
          name: 'Spanish (Español)',
          reportedSections: [
            '1. [Resultados Clave y Comparación con el Consenso]',
            '2. [Motores de Ingresos por Segmento y Demanda]',
            '3. [Estrategia de la Directiva y Márgenes]',
            '4. [Guía del Próximo Trimestre y Puntos Clave]',
            '5. [Preguntas de Analistas y Riesgos Principales]',
          ],
          upcomingSections: [
            '1. [Expectativas del Consenso y Nivel de Exigencia]',
            '2. [Puntos Clave por Segmento de Negocio]',
            '3. [Temas Esperados en la Llamada de la Directiva]',
            '4. [Escenarios de Guía al Alza o a la Baja]',
            '5. [Factores de Riesgo y Temas de Q&A]',
          ],
        },
      };

      const activeLangCfg = langConfigs[lang] || langConfigs.ko;
      const sectionsText = (
        liveItem.status === 'reported'
          ? activeLangCfg.reportedSections
          : activeLangCfg.upcomingSections
      ).join('\n');

      const epsEstStr = formatEpsDisplay(liveItem.epsEstimate, liveItem.epsEst, false, '-');
      const epsActStr = formatEpsDisplay(liveItem.epsActual, liveItem.epsAct, false, '-');
      const revEstStr = formatMoneyCompact(
        liveItem.revenueEstimate,
        liveItem.revEst && liveItem.revEst !== '-' ? liveItem.revEst : '-'
      );
      const revActStr = formatMoneyCompact(
        liveItem.revenueActual,
        liveItem.revAct && liveItem.revAct !== '-' ? liveItem.revAct : '-'
      );

      // ① Worker Cron 선생성과 해시가 일치하도록 표준화된 컨텍스트 사용
      const metricsContext = `Company: ${liveItem.ticker} (${liveItem.ticker}), Date: ${liveItem.date}, Timing: ${liveItem.timing}, Status: ${liveItem.status}, EPS Est: ${epsEstStr}, EPS Act: ${epsActStr}, Rev Est: ${revEstStr}, Rev Act: ${revActStr}.`;

      const rawPrompt =
        liveItem.status === 'reported'
          ? `You are an equity research analyst. Respond strictly in ${activeLangCfg.name} only (do not mix other languages). Summarize the earnings release and call takeaways for:
${metricsContext}
Write concisely with these 5 bullet sections:
${sectionsText}`
          : `You are an equity research analyst. Respond strictly in ${activeLangCfg.name} only (do not mix other languages). Prepare a concise earnings preview for:
${metricsContext}
Write concisely with these 5 bullet sections:
${sectionsText}`;

      const normalizedPrompt = normalizePrompt(rawPrompt);
      const result = await generateSummaryViaProxy(normalizedPrompt, cacheKey, forceRefresh);
      writeCachedSummary(cacheKey, result);
      setSummaryText(result);
    } catch (err) {
      setSummaryError(
        `${err?.message || 'AI 요약 호출 실패'}\n\n※ AI 요약 호출 한도(429) 또는 일시적 지연일 수 있습니다. 안내된 대기 시간 후 [다시 심층 분석]을 눌러 주세요.`
      );
    } finally {
      setIsSummarizing(false);
      summaryLockRef.current = false;
    }
  };

  if (isPrivacyPage) {
    return <PrivacyPolicyView onBack={closePrivacyPage} />;
  }

  const renderCard = (liveItem, keyPrefix) => {
    const isUpcoming = liveItem.detailedStatus === 'UPCOMING';
    const isPending = liveItem.detailedStatus === 'ANNOUNCED_PENDING';
    const isRetrying = retryingTicker === String(liveItem.ticker || '').toUpperCase();
    const isSaved = watchlistSet.has(liveItem.ticker.toUpperCase());

    const epsEstDisplay = formatEpsDisplay(liveItem.epsEstimate, liveItem.epsEst, false, '-');
    const epsActDisplay = formatEpsDisplay(
      liveItem.epsActual,
      liveItem.epsAct,
      isPending,
      t.pendingMetric
    );
    const revEstDisplay = formatMoneyCompact(
      liveItem.revenueEstimate,
      liveItem.revEst && liveItem.revEst !== '-' ? liveItem.revEst : '-'
    );
    const revActDisplay = formatMoneyCompact(
      liveItem.revenueActual,
      liveItem.revAct && liveItem.revAct !== '-'
        ? liveItem.revAct
        : isPending
        ? t.pendingMetric
        : '-'
    );

    const epsColorClass = getActualMetricColorClass(
      liveItem.epsActual,
      liveItem.epsEstimate,
      isPending
    );
    const revColorClass = getActualMetricColorClass(
      liveItem.revenueActual,
      liveItem.revenueEstimate,
      isPending
    );

    return (
      <article
        key={keyPrefix}
        className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900/80 p-5 transition hover:border-slate-700"
      >
        <div>
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-400">
              <Calendar className="h-3.5 w-3.5 text-emerald-400" />
              <span>{liveItem.date}</span>
              <span>·</span>
              <span>{liveItem.timing === 'BMO' ? t.timeBMO : t.timeAMC}</span>
            </div>

            <div className="flex items-center gap-1.5">
              {isUpcoming ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/15 px-2.5 py-0.5 text-xs font-semibold text-sky-300">
                  <Clock className="h-3 w-3" />
                  {t.statusUpcoming}
                </span>
              ) : isPending ? (
                <button
                  type="button"
                  disabled={isRetrying}
                  onClick={() => handleRetryPendingBadge(liveItem)}
                  title="집계중 종목 단건 재조회"
                  className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-semibold text-amber-300 transition hover:bg-amber-500/25 disabled:opacity-60"
                >
                  <RefreshCw className="h-3 w-3 animate-spin" />
                  {isRetrying ? t.statusRetrying : t.statusPending}
                </button>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" />
                  {t.statusReported}
                </span>
              )}

              <button
                type="button"
                onClick={() => toggleWatchlist(liveItem)}
                title={isSaved ? t.inWatchlist : t.addWatchlist}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold transition ${
                  isSaved
                    ? 'bg-amber-400/20 text-amber-300 ring-1 ring-amber-400/40'
                    : 'bg-slate-800 text-slate-400 hover:text-amber-300'
                }`}
              >
                <Star className={`h-3 w-3 ${isSaved ? 'fill-current' : ''}`} />
                <span>{isSaved ? t.inWatchlist : t.addWatchlist}</span>
              </button>
            </div>
          </div>

          <div className="mb-4">
            <div className="flex items-baseline gap-2">
              <h2 className="text-lg font-bold text-white">{liveItem.ticker}</h2>
              <span className="truncate text-sm text-slate-300">{liveItem.company}</span>
            </div>
            <p className="mt-0.5 text-xs text-slate-400">{liveItem.sector}</p>
          </div>

          <div className="mb-4 grid grid-cols-2 gap-2 rounded-xl bg-slate-950/80 p-3 text-xs">
            <div>
              <span className="text-slate-400">{t.epsEst}</span>
              <p className="mt-0.5 font-semibold text-slate-100">{epsEstDisplay}</p>
            </div>
            <div>
              <span className="text-slate-400">{t.epsAct}</span>
              <p className={`mt-0.5 font-semibold ${epsColorClass}`}>{epsActDisplay}</p>
            </div>
            <div>
              <span className="text-slate-400">{t.revEst}</span>
              <p className="mt-0.5 font-semibold text-slate-100">{revEstDisplay}</p>
            </div>
            <div>
              <span className="text-slate-400">{t.revAct}</span>
              <p className={`mt-0.5 font-semibold ${revColorClass}`}>{revActDisplay}</p>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end border-t border-slate-800 pt-3">
          <button
            type="button"
            disabled={isSummarizing}
            onClick={() => handleOpenSummary(liveItem)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/25 disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>{t.aiSummaryBtn}</span>
          </button>
        </div>
      </article>
    );
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
        <header className="mb-6 flex flex-col justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900/90 p-5 sm:flex-row sm:items-center">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <TrendingUp className="h-6 w-6 text-emerald-400" />
              <h1 className="text-xl font-bold tracking-tight text-white sm:text-2xl">
                {t.title}
              </h1>
              <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
                {t.countBadge(
                  curated.upcoming.length,
                  curated.reported.length,
                  watchlist.length,
                  todayStr,
                  (SP500_ALL_CONSTITUENTS || []).length
                )}
              </span>
            </div>
            <p className="mt-1 text-sm text-slate-400">{t.subtitle}</p>
          </div>

          <div className="flex items-center gap-2">
            <Globe className="h-4 w-4 text-slate-400" />
            <select
              aria-label="Language selector"
              value={lang}
              onChange={(e) => setLang(e.target.value)}
              className="rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-slate-100 outline-none focus:border-emerald-400"
            >
              <option value="ko">한국어</option>
              <option value="en">English</option>
              <option value="ja">日本語</option>
              <option value="zh">简体中文</option>
              <option value="es">Español</option>
            </select>
          </div>
        </header>

        {!PROXY_URL && (
          <div className="mb-5 flex items-start gap-3 rounded-xl border border-amber-500/40 bg-amber-950/40 p-4 text-sm text-amber-200">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
            <p>{t.noProxyUrl}</p>
          </div>
        )}

        {errorMsg && (
          <div className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-rose-500/40 bg-rose-950/40 p-4 text-sm text-rose-200">
            <div className="flex items-center gap-2.5">
              <AlertCircle className="h-5 w-5 shrink-0 text-rose-400" />
              <span>{errorMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMsg('')}
              className="text-rose-300 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        <section className="mb-6 space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5">
          <form onSubmit={handleLiveLookup} className="flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1">
              <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t.searchPlaceholder}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2.5 pl-10 pr-4 text-sm text-white placeholder-slate-500 outline-none focus:border-emerald-400"
              />
            </div>
            <button
              type="submit"
              disabled={isSearching}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-60"
            >
              {isSearching ? (
                <>
                  <RefreshCw className="h-4 w-4 animate-spin" />
                  <span>{t.searching}</span>
                </>
              ) : (
                <>
                  <Plus className="h-4 w-4" />
                  <span>{t.searchBtn}</span>
                </>
              )}
            </button>
          </form>

          <div className="flex items-start gap-2 rounded-xl border border-amber-500/25 bg-amber-950/20 px-3.5 py-2 text-xs text-amber-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <p>{t.nonSp500Notice}</p>
          </div>

          <div className="flex flex-col justify-between gap-3 pt-1 md:flex-row md:items-center">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setStatusFilter('all')}
                className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition sm:text-sm ${
                  statusFilter === 'all'
                    ? 'bg-white text-slate-950'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {`${t.all} (${curated.combined.length})`}
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('upcoming')}
                className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition sm:text-sm ${
                  statusFilter === 'upcoming'
                    ? 'bg-sky-400 text-slate-950'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {t.upcoming}
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('reported')}
                className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition sm:text-sm ${
                  statusFilter === 'reported'
                    ? 'bg-emerald-400 text-slate-950'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {t.reported}
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('watchlist')}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition sm:text-sm ${
                  statusFilter === 'watchlist'
                    ? 'bg-amber-400 text-slate-950'
                    : 'bg-slate-800 text-amber-300 hover:bg-slate-700'
                }`}
              >
                <Star className="h-3.5 w-3.5 fill-current" />
                <span>{t.watchlistTab(watchlist.length)}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Sector filter"
                value={sectorFilter}
                onChange={(e) => setSectorFilter(e.target.value)}
                className="rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 outline-none focus:border-emerald-400 sm:text-sm"
              >
                {sectors.map((sec) => (
                  <option key={sec} value={sec}>
                    {sec === 'all' ? t.allSectors : sec}
                  </option>
                ))}
              </select>

              <button
                type="button"
                disabled={isResetting || resetCooldownRemainSec > 0}
                onClick={handleResetScheduleWithPendingFocus}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isResetting ? 'animate-spin' : ''}`} />
                <span>
                  {isResetting
                    ? t.resetting
                    : resetCooldownRemainSec > 0
                    ? `${t.refreshAll} (${resetCooldownRemainSec}s)`
                    : t.refreshAll}
                </span>
              </button>
            </div>
          </div>

          <div className="flex items-start gap-2.5 rounded-xl border border-sky-500/25 bg-sky-950/25 px-3.5 py-2.5 text-xs text-sky-200">
            <Megaphone className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
            <div>
              <span className="font-semibold text-sky-300">{t.noticeTitle}: </span>
              <span>{t.noticeBody}</span>
            </div>
          </div>
        </section>

        {filteredItems.length === 0 && filteredExtraItems.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-900/40 p-10 text-center">
            <p className="text-base font-medium text-slate-300">
              {statusFilter === 'watchlist' ? t.emptyWatchlist : t.noResults}
            </p>
            {statusFilter !== 'watchlist' && (
              <p className="mt-1 text-sm text-slate-500">{t.addTickerHint}</p>
            )}
          </div>
        ) : (
          <div className="space-y-8">
            {filteredItems.length > 0 && (
              <section className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                {filteredItems.map((item, idx) => renderCard(item, `core-${item.id}-${idx}`))}
              </section>
            )}

            {filteredExtraItems.length > 0 && (
              <section className="space-y-3">
                <h2 className="text-sm font-semibold text-emerald-300">
                  {t.extraResultsTitle} ({filteredExtraItems.length})
                </h2>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                  {filteredExtraItems.map((item, idx) =>
                    renderCard(item, `extra-${item.id}-${idx}`)
                  )}
                </div>
              </section>
            )}
          </div>
        )}

        <footer className="mt-8 space-y-2 border-t border-slate-900 pt-5 text-center text-xs text-slate-500">
          <p>{t.disclaimer}</p>
          <div>
            <a
              href="/privacy"
              onClick={openPrivacyPage}
              className="inline-flex items-center gap-1 text-slate-400 underline underline-offset-4 transition hover:text-emerald-300"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>{t.privacyPolicyBtn}</span>
            </a>
          </div>
        </footer>
      </div>

      {selectedItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-2xl rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Sparkles className="h-5 w-5 text-emerald-400" />
                  <h3 className="text-lg font-bold text-white">{t.aiSummaryTitle}</h3>
                </div>
                <p className="mt-0.5 text-sm text-slate-400">
                  {selectedItem.ticker} · {selectedItem.company} ({selectedItem.date})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedItem(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="max-h-96 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950 p-4 text-sm leading-relaxed text-slate-200 whitespace-pre-line">
              {isSummarizing ? (
                <div className="flex items-center gap-2.5 py-6 text-slate-400">
                  <RefreshCw className="h-4 w-4 animate-spin text-emerald-400" />
                  <span>{t.aiLoading}</span>
                </div>
              ) : summaryError ? (
                <div className="rounded-lg border border-rose-500/30 bg-rose-950/30 p-3 text-rose-200">
                  {summaryError}
                </div>
              ) : (
                summaryText
              )}
            </div>

            <div className="mt-5 flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={isSummarizing || deepRefreshRemainSec > 0}
                onClick={() => handleOpenSummary(selectedItem, true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>
                  {deepRefreshRemainSec > 0
                    ? `${t.regenerate} (${deepRefreshRemainSec}s)`
                    : t.regenerate}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setSelectedItem(null)}
                className="rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400"
              >
                {t.close}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
