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
} from 'lucide-react';
import { SP500_ALL_CONSTITUENTS } from './sp500All';
import { AUTO_EARNINGS_FEED } from './earningsFeed';
import { buildEarningsRecord, formatMoneyCompact } from './utils/earningsPipeline';
import { useRealtimeEarnings } from './hooks/useRealtimeEarnings';

const WATCHLIST_STORAGE_KEY = 'sp500_earnings_watchlist_v1';
const PATCH_CACHE_STORAGE_KEY = 'sp500_earnings_live_patch_v1';
const LIMIT_PER_STATUS = 30;
const MAX_WATCHLIST = 50;
const INITIAL_EARNINGS = AUTO_EARNINGS_FEED;
const CONTACT_EMAIL = 'bjo0110@gmail.com';

const UI_TEXT = {
  ko: {
    title: 'S&P 500 실시간 실적발표 허브',
    subtitle: '실적 일정 조회 · GICS 섹터 필터 · 다국어 AI 어닝콜 심층 요약',
    searchPlaceholder: 'S&P 500 전 종목 즉시 검색 (예: INTC, LLY, XOM, PLTR, AAPL)',
    searchBtn: '실시간 조회',
    searching: '조회 중...',
    all: '전체 (60)',
    upcoming: '예정 (빠른 순 30개)',
    reported: '발표완료 (최근 순 30개)',
    watchlistTab: (count) => `관심목록 (${count}/${MAX_WATCHLIST})`,
    allSectors: '전체 섹터',
    refreshAll: '일정 초기화',
    epsEst: 'EPS 예상',
    epsAct: 'EPS 실제',
    revEst: '매출 예상',
    revAct: '매출 실제',
    surprise: '어닝 서프라이즈',
    aiSummaryBtn: 'AI 어닝콜 요약',
    aiSummaryTitle: '어닝콜(Earnings Call) AI 심층 요약',
    aiLoading: '실적 수치와 핵심 사업부 전략을 심층 분석 중입니다...',
    noApiKey:
      'VITE_GEMINI_API_KEY가 아직 빌드에 반영되지 않았습니다. Vercel Settings → Environment Variables에 무료 API 키를 저장한 뒤 Deployments에서 Redeploy를 실행해 주세요.',
    watchlistFull: `관심목록은 최대 ${MAX_WATCHLIST}개까지 등록할 수 있습니다. 기존 종목을 해제한 뒤 추가해 주세요.`,
    addWatchlist: '관심 추가',
    inWatchlist: '관심 등록됨',
    regenerate: '다시 심층 분석',
    close: '닫기',
    noResults: '조건에 맞는 실적 발표 일정이 없습니다.',
    extraResultsTitle: 'S&P 500 전 종목 즉시 검색 결과 (기본 60개 외 · 자동동기화·기록보존)',
    emptyWatchlist: `관심목록이 비어 있습니다. 카드의 별 아이콘을 눌러 최대 ${MAX_WATCHLIST}개까지 추가해 보세요.`,
    addTickerHint: '상단 검색창에 S&P 500 티커나 기업명을 입력하면 즉시 검색됩니다.',
    statusUpcoming: '발표예정',
    statusPending: '발표완료 (집계중)',
    statusReported: '발표완료',
    pendingMetric: '집계중...',
    timeBMO: '장 시작 전 (BMO)',
    timeAMC: '장 마감 후 (AMC)',
    countBadge: (upCount, repCount, watchCount, todayStr, totalSp500) =>
      `기준 ${todayStr} · 예정 ${upCount}개 · 발표완료 ${repCount}개 · 관심 ${watchCount}/${MAX_WATCHLIST} · S&P500 ${totalSp500}종목`,
    disclaimer:
      '※ 본 앱의 일정 및 AI 요약은 참고용이며, 최종 공시 및 투자 판단의 책임은 이용자 본인에게 있습니다.',
    privacyPolicyBtn: '개인정보처리방침 (Privacy Policy)',
  },
  en: {
    title: 'S&P 500 Earnings Hub',
    subtitle: 'Earnings Schedule · Sector Filter · Multilingual AI Call Summaries',
    searchPlaceholder: 'Instant search across S&P 500 (e.g. INTC, LLY, XOM, PLTR, AAPL)',
    searchBtn: 'Live Lookup',
    searching: 'Looking up...',
    all: 'All (60)',
    upcoming: 'Upcoming (Earliest 30)',
    reported: 'Reported (Latest 30)',
    watchlistTab: (count) => `Watchlist (${count}/${MAX_WATCHLIST})`,
    allSectors: 'All Sectors',
    refreshAll: 'Reset Schedule',
    epsEst: 'EPS Est.',
    epsAct: 'EPS Act.',
    revEst: 'Rev. Est.',
    revAct: 'Rev. Act.',
    surprise: 'Surprise',
    aiSummaryBtn: 'AI Call Summary',
    aiSummaryTitle: 'AI Earnings Call Deep Summary',
    aiLoading: 'Analyzing earnings metrics and key conference call takeaways...',
    noApiKey:
      'VITE_GEMINI_API_KEY is not active in this build. Save your free API key in Vercel Environment Variables and trigger Redeploy.',
    watchlistFull: `Watchlist supports up to ${MAX_WATCHLIST} stocks. Remove an item before adding another.`,
    addWatchlist: 'Watch',
    inWatchlist: 'Watching',
    regenerate: 'Re-analyze',
    close: 'Close',
    noResults: 'No earnings events match your current filters.',
    extraResultsTitle: 'Instant S&P 500 Matches (Outside Core 60 · Auto-Synced)',
    emptyWatchlist: `Your watchlist is empty. Click the star button on any card to save up to ${MAX_WATCHLIST} stocks.`,
    addTickerHint: 'Type any S&P 500 ticker or company name above for instant search.',
    statusUpcoming: 'Upcoming',
    statusPending: 'Reported (Syncing)',
    statusReported: 'Reported',
    pendingMetric: 'Syncing...',
    timeBMO: 'Before Market Open',
    timeAMC: 'After Market Close',
    countBadge: (upCount, repCount, watchCount, todayStr, totalSp500) =>
      `As of ${todayStr} · Upcoming ${upCount} · Reported ${repCount} · Watch ${watchCount}/${MAX_WATCHLIST} · S&P500 ${totalSp500}`,
    disclaimer:
      '※ Earnings dates and AI summaries are for informational purposes only. Always verify official filings.',
    privacyPolicyBtn: 'Privacy Policy',
  },
  ja: {
    title: 'S&P 500 決算スケジュールハブ',
    subtitle: '決算日程検索 · セクター絞り込み · 多言語AI決算コール詳細要約',
    searchPlaceholder: 'S&P 500 全銘柄を即時検索 (例: INTC, LLY, XOM, PLTR, AAPL)',
    searchBtn: 'リアルタイム検索',
    searching: '検索中...',
    all: 'すべて (60)',
    upcoming: '予定（早い順 30件）',
    reported: '発表済（最新順 30件）',
    watchlistTab: (count) => `ウォッチリスト (${count}/${MAX_WATCHLIST})`,
    allSectors: '全セクター',
    refreshAll: '日程リセット',
    epsEst: 'EPS 予想',
    epsAct: 'EPS 実績',
    revEst: '売上 予想',
    revAct: '売上 実績',
    surprise: 'サプライズ',
    aiSummaryBtn: 'AI 決算コール要約',
    aiSummaryTitle: 'AI 決算コール詳細要約',
    aiLoading: '決算数値と主要事業の戦略ポイントを分析中...',
    noApiKey:
      'VITE_GEMINI_API_KEY がビルドに反映されていません。Vercelの環境変数設定後に Redeploy を実行してください。',
    watchlistFull: `ウォッチリストは最大${MAX_WATCHLIST}件まで登録できます。解除してから追加してください。`,
    addWatchlist: 'お気に入り',
    inWatchlist: '登録済み',
    regenerate: '再分析',
    close: '閉じる',
    noResults: '条件に一致する決算発表がありません。',
    extraResultsTitle: 'S&P 500 即時検索結果（基本60銘柄以外・自動同期・履歴保持）',
    emptyWatchlist: `ウォッチリストが空です。カードの星マークから最大${MAX_WATCHLIST}件まで追加できます。`,
    addTickerHint: '上の検索バーにS&P 500ティッカーまたは企業名を入力すると即座に表示されます。',
    statusUpcoming: '発表予定',
    statusPending: '発表済 (集計中)',
    statusReported: '発表済',
    pendingMetric: '集計中...',
    timeBMO: '寄り付き前 (BMO)',
    timeAMC: '引け後 (AMC)',
    countBadge: (upCount, repCount, watchCount, todayStr, totalSp500) =>
      `${todayStr}基準 · 予定 ${upCount}件 · 発表済 ${repCount}件 · 注目 ${watchCount}/${MAX_WATCHLIST} · S&P500 ${totalSp500}社`,
    disclaimer:
      '※ 決算日程およびAI要約は参考情報です。最終的な投資判断はご自身の責任で行ってください。',
    privacyPolicyBtn: 'プライバシーポリシー (Privacy Policy)',
  },
  zh: {
    title: '标普500财报日历中心',
    subtitle: '财报日程查询 · 行业筛选 · 多语言AI电话会议深度摘要',
    searchPlaceholder: '即时搜索标普500全成分股（如 INTC, LLY, XOM, PLTR, AAPL）',
    searchBtn: '实时查询',
    searching: '查询中...',
    all: '全部 (60)',
    upcoming: '即将发布（最早30条）',
    reported: '已发布（最新30条）',
    watchlistTab: (count) => `自选股 (${count}/${MAX_WATCHLIST})`,
    allSectors: '全部行业',
    refreshAll: '重置日程',
    epsEst: 'EPS 预期',
    epsAct: 'EPS 实际',
    revEst: '营收 预期',
    revAct: '营收 实际',
    surprise: '业绩超预期',
    aiSummaryBtn: 'AI 电话会深度摘要',
    aiSummaryTitle: '财报电话会议 AI 深度摘要',
    aiLoading: '正在深度分析财报数据与核心业务要点...',
    noApiKey:
      'VITE_GEMINI_API_KEY 尚未生效。请在 Vercel 环境变量中保存密钥后执行 Redeploy。',
    watchlistFull: `自选股最多支持${MAX_WATCHLIST}只股票，请先取消一项后再添加。`,
    addWatchlist: '加自选',
    inWatchlist: '已自选',
    regenerate: '重新分析',
    close: '关闭',
    noResults: '没有符合当前筛选条件的财报日程。',
    extraResultsTitle: '标普500全成分股即时匹配（60只核心之外·自动同步·保留记录）',
    emptyWatchlist: `自选股为空。点击卡片上的星标最多可添加${MAX_WATCHLIST}只股票。`,
    addTickerHint: '在上方搜索框输入标普500代码或公司名称即可立即搜索。',
    statusUpcoming: '即将发布',
    statusPending: '已发布 (统计中)',
    statusReported: '已发布',
    pendingMetric: '统计中...',
    timeBMO: '盘前 (BMO)',
    timeAMC: '盘后 (AMC)',
    countBadge: (upCount, repCount, watchCount, todayStr, totalSp500) =>
      `截至${todayStr} · 即将 ${upCount} · 已发 ${repCount} · 自选 ${watchCount}/${MAX_WATCHLIST} · 标普500 ${totalSp500}`,
    disclaimer:
      '※ 财报日期与 AI 摘要仅供参考，请以官方披露为准并审慎决策。',
    privacyPolicyBtn: '隐私政策 (Privacy Policy)',
  },
  es: {
    title: 'Centro de Resultados S&P 500',
    subtitle: 'Calendario de Ganancias · Filtros por Sector · Análisis IA Multilingüe',
    searchPlaceholder: 'Búsqueda instantánea en S&P 500 (ej. INTC, LLY, XOM, PLTR, AAPL)',
    searchBtn: 'Consulta en vivo',
    searching: 'Consultando...',
    all: 'Todos (60)',
    upcoming: 'Próximos (Primeros 30)',
    reported: 'Reportados (Últimos 30)',
    watchlistTab: (count) => `Seguimiento (${count}/${MAX_WATCHLIST})`,
    allSectors: 'Todos los sectores',
    refreshAll: 'Restablecer agenda',
    epsEst: 'BPA Est.',
    epsAct: 'BPA Real',
    revEst: 'Ing. Est.',
    revAct: 'Ing. Real',
    surprise: 'Sorpresa',
    aiSummaryBtn: 'Resumen IA Detallado',
    aiSummaryTitle: 'Análisis Profundo IA de la Llamada',
    aiLoading: 'Analizando métricas de resultados y puntos clave de la llamada...',
    noApiKey:
      'VITE_GEMINI_API_KEY no está activa en esta compilación. Guárdala en Vercel y ejecuta Redeploy.',
    watchlistFull: `La lista de seguimiento admite hasta ${MAX_WATCHLIST} acciones. Quita una antes de añadir otra.`,
    addWatchlist: 'Seguir',
    inWatchlist: 'Siguiendo',
    regenerate: 'Reanalizar',
    close: 'Cerrar',
    noResults: 'No hay eventos que coincidan con los filtros actuales.',
    extraResultsTitle: 'Coincidencias instantáneas S&P 500 (fuera de las 60 · sincronizado)',
    emptyWatchlist: `Tu lista de seguimiento está vacía. Toca la estrella en cualquier tarjeta para guardar hasta ${MAX_WATCHLIST}.`,
    addTickerHint: 'Escribe cualquier ticker o empresa del S&P 500 arriba para buscar al instante.',
    statusUpcoming: 'Próximo',
    statusPending: 'Reportado (Sincronizando)',
    statusReported: 'Reportado',
    pendingMetric: 'Sincronizando...',
    timeBMO: 'Antes de apertura',
    timeAMC: 'Tras el cierre',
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
              <p className="text-xs text-slate-400">S&amp;P 500 Earnings (S&amp;P 500 실시간 실적발표 허브)</p>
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
            <strong>S&amp;P 500 Earnings</strong>(이하 &ldquo;본 앱&rdquo;)는 이용자의 개인정보 보호를 중요하게 생각하며,
            관련 법령 및 Google Play 개발자 정책을 준수합니다. 본 방침은 앱 이용 과정에서 처리되는 정보의 범위와
            보호 방법을 안내합니다.
          </p>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-white">1. 수집 및 저장하는 정보</h2>
            <ul className="list-disc space-y-1.5 pl-5">
              <li>
                <strong>회원가입 및 서버 수집 없음:</strong> 본 앱은 별도의 회원가입이나 로그인 기능을 제공하지 않으며,
                이용자의 성명, 전화번호, 이메일, 위치정보, 기기 고유식별자 등 개인정보를 외부 서버로 수집하거나 저장하지 않습니다.
              </li>
              <li>
                <strong>기기 내 로컬 저장소(Local Storage) 이용:</strong> 이용자가 등록한 관심종목(Watchlist) 목록은
                이용자 본인의 브라우저 및 기기 내부 저장소에만 보관되며, 외부 서버로 전송되지 않습니다. 이용자가 브라우저
                데이터를 삭제하거나 앱을 제거하면 즉시 파기됩니다.
              </li>
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-white">2. 외부 API 연동 안내</h2>
            <p>
              본 앱의 실시간 종목 조회 및 AI 어닝콜 요약 기능 실행 시, 선택된 종목 티커와 공개된 실적 수치 정보만이
              요약 생성을 위해 Google Gemini API로 전송됩니다. 이 과정에서 이용자 개인을 식별할 수 있는 정보는 전송되지 않습니다.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-white">3. 개인정보의 제3자 제공 및 광고</h2>
            <p>
              본 앱은 이용자의 개인정보를 제3자에게 판매하거나 제공하지 않으며, 별도의 맞춤형 광고 추적 SDK를 포함하지 않습니다.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-white">4. 문의처 (Contact)</h2>
            <p>
              개인정보 보호 및 서비스 이용과 관련한 문의 사항은 아래 연락처로 접수해 주시기 바랍니다.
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

function parseNumericMetric(val) {
  if (val === null || val === undefined || val === '' || val === '-') return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  const str = String(val).trim().replace(/[$,]/g, '');
  if (!str || str === '-') return null;
  const suffix = str.slice(-1).toUpperCase();
  const numPart = Number(str.replace(/[BMK]$/i, ''));
  if (!Number.isFinite(numPart)) return null;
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

function computeSurpriseDisplay(rawSurprise, epsEstNum, epsActNum, isUpcoming) {
  if (isUpcoming) return '-';

  const cleaned = rawSurprise ? String(rawSurprise).trim() : '';
  if (cleaned && cleaned !== '-' && cleaned.toUpperCase() !== 'N/A') {
    const numericVal = Number(cleaned.replace(/%$/, ''));
    if (Number.isFinite(numericVal)) {
      const sign = numericVal > 0 && !cleaned.startsWith('+') ? '+' : '';
      return `${sign}${numericVal.toFixed(2)}%`;
    }
    return cleaned.endsWith('%') ? cleaned : `${cleaned}%`;
  }

  if (
    epsEstNum !== null &&
    epsActNum !== null &&
    Number.isFinite(epsEstNum) &&
    Number.isFinite(epsActNum) &&
    Math.abs(epsEstNum) > 0
  ) {
    const pct = ((epsActNum - epsEstNum) / Math.abs(epsEstNum)) * 100;
    const sign = pct > 0 ? '+' : '';
    return `${sign}${pct.toFixed(2)}%`;
  }

  return 'N/A';
}

function normalizeFeedItem(item, todayStr) {
  const pipelineRecord = buildEarningsRecord({
    ...item,
    symbol: item.ticker,
    hour: item.timing,
    epsEstimate: parseNumericMetric(item.epsEst),
    epsActual: parseNumericMetric(item.epsAct),
    revenueEstimate: parseNumericMetric(item.revEst),
    revenueActual: parseNumericMetric(item.revAct),
  });

  const isAnnouncedOrPast =
    pipelineRecord.status === 'REPORTED' ||
    pipelineRecord.status === 'ANNOUNCED_PENDING' ||
    (item.date && item.date < todayStr);

  const detailedStatus =
    pipelineRecord.status === 'REPORTED'
      ? 'REPORTED'
      : isAnnouncedOrPast
      ? 'ANNOUNCED_PENDING'
      : 'UPCOMING';

  const surpriseDisplay = computeSurpriseDisplay(
    item.surprise,
    pipelineRecord.epsEstimate,
    pipelineRecord.epsActual,
    detailedStatus === 'UPCOMING'
  );

  return {
    ...item,
    ...pipelineRecord,
    ticker: pipelineRecord.ticker,
    surprise: surpriseDisplay,
    status: isAnnouncedOrPast ? 'reported' : 'upcoming',
    detailedStatus,
    needsFastSync:
      detailedStatus === 'ANNOUNCED_PENDING' ||
      (isAnnouncedOrPast && pipelineRecord.revenueActual === null) ||
      pipelineRecord.revenueEstimate === null,
  };
}

function curateEarningsList(items, todayStr) {
  const dedupedMap = new Map();
  items.forEach((item) => {
    const normalized = normalizeFeedItem(item, todayStr);
    const key = `${normalized.ticker}_${normalized.date}_${normalized.status}`;
    dedupedMap.set(key, normalized);
  });

  const allUnique = Array.from(dedupedMap.values());

  const upcomingSorted = allUnique
    .filter((item) => item.status === 'upcoming')
    .sort((a, b) => new Date(a.date) - new Date(b.date))
    .slice(0, LIMIT_PER_STATUS);

  const reportedSorted = allUnique
    .filter((item) => item.status === 'reported')
    .sort((a, b) => new Date(b.date) - new Date(a.date))
    .slice(0, LIMIT_PER_STATUS);

  return {
    upcoming: upcomingSorted,
    reported: reportedSorted,
    combined: [...upcomingSorted, ...reportedSorted],
  };
}

async function generateGeminiText(apiKey, prompt, { useSearch = false } = {}) {
  const cleanKey = (apiKey || '').trim();
  if (!cleanKey) {
    throw new Error('VITE_GEMINI_API_KEY가 비어 있습니다.');
  }

  const candidateModels = [
    'gemini-2.5-flash',
    'gemini-2.5-flash-lite',
  ];

  let lastError = null;

  for (let i = 0; i < candidateModels.length; i += 1) {
    const model = candidateModels[i];
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 16000);

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
      cleanKey
    )}`;

    const payload = {
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: useSearch ? 0.15 : 0.35,
        maxOutputTokens: 1600,
      },
    };

    if (useSearch) {
      payload.tools = [{ google_search: {} }];
    }

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify(payload),
      });

      clearTimeout(timeoutId);

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const apiMessage = data?.error?.message || `HTTP ${res.status}`;
        lastError = new Error(`Gemini API 오류 (${model} / ${res.status}): ${apiMessage}`);
        continue;
      }

      const parts = data?.candidates?.[0]?.content?.parts || [];
      const text = parts
        .map((p) => p.text || '')
        .join('\n')
        .trim();

      if
