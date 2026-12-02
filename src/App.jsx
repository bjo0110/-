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
const LIMIT_PER_STATUS = 30;
const MAX_WATCHLIST = 50;
const INITIAL_EARNINGS = AUTO_EARNINGS_FEED;
const CONTACT_EMAIL = 'bjo0110@gmail.com';

let cachedResolvedModelsList = null;
let quotaCooldownUntil = 0;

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
    aiSummaryBtn: 'AI 어닝콜 요약',
    aiSummaryTitle: '어닝콜(Earnings Call) AI 심층 요약',
    aiLoading: '실적 수치와 핵심 사업부 전략을 심층 분석 중입니다...',
    noApiKey:
      'VITE_GEMINI_API_KEY가 아직 빌드에 반영되지 않았습니다. Vercel Settings → Environment Variables에 무료 API 키를 저장한 뒤 Deployments에서 Redeploy를 실행해 주세요.',
    noFinnhubKey:
      'VITE_FINNHUB_API_KEY가 설정되지 않아 기본 피드 중심으로 표시됩니다. Vercel 환경 변수에 키를 추가하고 Redeploy하면 외부 금융 API에서 EPS·매출을 함께 불러옵니다.',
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
    noticeTitle: '공지 · 실적 수치(EPS·매출) 반영 안내',
    noticeBody:
      '새로고침하거나 앱을 재시작하면 Finnhub 실적 캘린더 및 저장된 캐시를 바탕으로 발표완료 종목의 EPS·매출 예상/실제 수치가 반영되며, 단건 실시간 조회 시에도 EPS·매출 예상/실제가 함께 갱신됩니다.',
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
    aiSummaryBtn: 'AI Call Summary',
    aiSummaryTitle: 'AI Earnings Call Deep Summary',
    aiLoading: 'Analyzing earnings metrics and key conference call takeaways...',
    noApiKey:
      'VITE_GEMINI_API_KEY is not active in this build. Save your free API key in Vercel Environment Variables and trigger Redeploy.',
    noFinnhubKey:
      'VITE_FINNHUB_API_KEY is not set; using fallback feed. Add it to Vercel Environment Variables and Redeploy to fetch EPS & revenue via Finnhub.',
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
    noticeTitle: 'Notice · Earnings Metrics (EPS & Revenue) Sync',
    noticeBody:
      'Refreshing or restarting the app syncs reported EPS and revenue estimates/actuals via Finnhub earnings calendar and local cache, and live lookups update both EPS and revenue fields.',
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
    aiSummaryBtn: 'AI 決算コール要約',
    aiSummaryTitle: 'AI 決算コール詳細要約',
    aiLoading: '決算数値と主要事業の戦略ポイントを分析中...',
    noApiKey:
      'VITE_GEMINI_API_KEY がビルドに反映されていません。Vercelの環境変数設定後に Redeploy を実行してください。',
    noFinnhubKey:
      'VITE_FINNHUB_API_KEY が未設定のため初期フィードを使用しています。環境変数に設定して Redeploy するとFinnhubからEPS・売上を取得します。',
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
    noticeTitle: 'お知らせ · 決算数値（EPS・売上）の反映について',
    noticeBody:
      '更新やアプリ再起動時にFinnhub決算カレンダーおよびローカルキャッシュから発表済銘柄のEPS・売上（予想/実績）が反映され、リアルタイム検索でも両方更新されます。',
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
    aiSummaryBtn: 'AI 电话会深度摘要',
    aiSummaryTitle: '财报电话会议 AI 深度摘要',
    aiLoading: '正在深度分析财报数据与核心业务要点...',
    noApiKey:
      'VITE_GEMINI_API_KEY 尚未生效。请在 Vercel 环境变量中保存密钥后执行 Redeploy。',
    noFinnhubKey:
      '未配置 VITE_FINNHUB_API_KEY，当前使用基础数据源。在 Vercel 配置并 Redeploy 后可通过 Finnhub 获取 EPS 与营收。',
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
    noticeTitle: '公告 · 财报数据（EPS 与营收）同步说明',
    noticeBody:
      '刷新页面或重启应用时，将结合 Finnhub 财报日历与本地缓存更新已发布股票的 EPS 与营收预期/实际值，实时查询也会一并更新。',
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
    aiSummaryBtn: 'Resumen IA Detallado',
    aiSummaryTitle: 'Análisis Profundo IA de la Llamada',
    aiLoading: 'Analizando métricas de resultados y puntos clave de la llamada...',
    noApiKey:
      'VITE_GEMINI_API_KEY no está activa en esta compilación. Guárdala en Vercel y ejecuta Redeploy.',
    noFinnhubKey:
      'VITE_FINNHUB_API_KEY no está configurada; se usa el feed base. Añádela en Vercel y haz Redeploy para obtener BPA e ingresos desde Finnhub.',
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
    noticeTitle: 'Aviso · Sincronización de BPA e ingresos',
    noticeBody:
      'Al actualizar o reiniciar la app, se actualizan los valores estimados y reales de BPA e ingresos de las empresas reportadas mediante Finnhub y caché local; las consultas en vivo también actualizan ambos.',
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
              본 앱은 실적 캘린더 및 수치 조회를 위해 Finnhub API를 사용할 수 있으며, AI 어닝콜 요약 실행 시에는
              선택된 종목 티커와 공개된 실적 수치 정보만이 요약 생성을 위해 Google Gemini API로 전송됩니다.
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

function shiftDateStr(dateStr, deltaDays) {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + deltaDays));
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
  const epsEstNum = parseNumericMetric(item.epsEstimate ?? item.epsEst);
  const epsActNum = parseNumericMetric(item.epsActual ?? item.epsAct);
  const revEstNum = parseNumericMetric(item.revenueEstimate ?? item.revEst);
  const revActNum = parseNumericMetric(item.revenueActual ?? item.revAct);

  const pipelineRecord = buildEarningsRecord({
    ...item,
    symbol: item.ticker,
    hour: item.timing,
    epsEstimate: epsEstNum,
    epsActual: epsActNum,
    revenueEstimate: revEstNum,
    revenueActual: revActNum,
  });

  const finalEpsEst = pipelineRecord.epsEstimate ?? epsEstNum;
  const finalEpsAct = pipelineRecord.epsActual ?? epsActNum;
  const finalRevEst = pipelineRecord.revenueEstimate ?? revEstNum;
  const finalRevAct = pipelineRecord.revenueActual ?? revActNum;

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

  return {
    ...item,
    ...pipelineRecord,
    epsEstimate: finalEpsEst,
    epsActual: finalEpsAct,
    revenueEstimate: finalRevEst,
    revenueActual: finalRevAct,
    ticker: pipelineRecord.ticker,
    status: isAnnouncedOrPast ? 'reported' : 'upcoming',
    detailedStatus,
    needsFastSync:
      detailedStatus === 'ANNOUNCED_PENDING' ||
      (isAnnouncedOrPast && finalRevAct === null) ||
      finalRevEst === null,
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

function isExcludedModelName(name = '') {
  const clean = String(name).replace(/^models\//, '');
  if (
    /(?:^|[-_])(tts|audio|image|imagen|veo|lyria|robotics|computer-use|antigravity|deep-research|embedding|aqa|bis|gemma)(?:$|[-_])/i.test(
      clean
    )
  ) {
    return true;
  }
  if (/^gemini-(2\.5-(flash|flash-lite|pro)|2\.0-flash)(?:-|$)/i.test(clean)) {
    return true;
  }
  return false;
}

async function resolveCandidateGeminiModels(apiKey) {
  if (Array.isArray(cachedResolvedModelsList) && cachedResolvedModelsList.length > 0) {
    return cachedResolvedModelsList;
  }

  const fallbackList = ['gemini-3.1-flash-lite-preview', 'gemini-3-flash-preview'];

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(
        apiKey
      )}`
    );
    if (!res.ok) return fallbackList;
    const data = await res.json().catch(() => ({}));
    const models = Array.isArray(data?.models) ? data.models : [];

    const discovered = models
      .filter((m) => {
        const cleanName = String(m?.name || '').replace(/^models\//, '');
        if (!cleanName || isExcludedModelName(cleanName)) return false;
        const methods = m?.supportedGenerationMethods;
        return Array.isArray(methods) && methods.includes('generateContent');
      })
      .map((m) => String(m.name).replace(/^models\//, ''));

    const preferredOrder = [
      'gemini-3.1-flash-lite-preview',
      'gemini-3-flash-preview',
    ];

    const ordered = [];
    preferredOrder.forEach((p) => {
      if (discovered.includes(p)) ordered.push(p);
    });
    discovered.forEach((d) => {
      if (!ordered.includes(d)) ordered.push(d);
    });
    fallbackList.forEach((f) => {
      if (!ordered.includes(f)) ordered.push(f);
    });

    const capped = ordered.slice(0, 6);
    cachedResolvedModelsList = capped;
    return capped;
  } catch {
    return fallbackList;
  }
}

async function generateGeminiText(apiKey, prompt, { useSearch = false } = {}) {
  const cleanKey = (apiKey || '').trim();
  if (!cleanKey) {
    throw new Error('VITE_GEMINI_API_KEY가 비어 있습니다.');
  }

  const now = Date.now();
  if (now < quotaCooldownUntil) {
    const remainSec = Math.ceil((quotaCooldownUntil - now) / 1000);
    throw new Error(`API 요청 한도(429) 대기 중입니다. 약 ${remainSec}초 후 다시 시도해 주세요.`);
  }

  const candidateModels = await resolveCandidateGeminiModels(cleanKey);
  let lastError = null;

  for (let i = 0; i < candidateModels.length; i += 1) {
    const model = candidateModels[i];
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 20000);

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
      cleanKey
    )}`;

    const payload = {
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: useSearch ? 0.1 : 0.35,
        maxOutputTokens: 2048,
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

        if (res.status === 429) {
          quotaCooldownUntil = Date.now() + 45000;
          break;
        }
        continue;
      }

      const parts = data?.candidates?.[0]?.content?.parts || [];
      const text = parts
        .map((p) => p.text || '')
        .join('\n')
        .trim();

      if (!text) {
        lastError = new Error(`${model} 응답 본문이 비어 있습니다.`);
        continue;
      }
      return text;
    } catch (err) {
      clearTimeout(timeoutId);
      if (err?.name === 'AbortError') {
        lastError = new Error(`${model} 응답 시간 초과`);
      } else {
        lastError = err;
      }
    }
  }

  throw lastError || new Error('AI 요약 요청에 실패했습니다. 잠시 후 다시 시도해 주세요.');
}

function readCachedPatchMap() {
  try {
    return JSON.parse(localStorage.getItem(PATCH_CACHE_STORAGE_KEY) || '{}');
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
      const nextEpsEst = epsEst ?? prev.epsEstimate ?? null;
      const nextEpsAct = epsAct ?? prev.epsActual ?? null;
      const nextRevEst = revEst ?? prev.revenueEstimate ?? null;
      const nextRevAct = revAct ?? prev.revenueActual ?? null;

      prevCache[upper] = {
        ...prev,
        epsEstimate: nextEpsEst,
        epsActual: nextEpsAct,
        revenueEstimate: nextRevEst,
        revenueActual: nextRevAct,
        epsEst: nextEpsEst !== null ? nextEpsEst : prev.epsEst ?? '-',
        epsAct: nextEpsAct !== null ? nextEpsAct : prev.epsAct ?? '-',
        revEst: nextRevEst !== null ? nextRevEst : prev.revEst ?? '-',
        revAct: nextRevAct !== null ? nextRevAct : prev.revAct ?? '-',
      };
    });
    localStorage.setItem(PATCH_CACHE_STORAGE_KEY, JSON.stringify(prevCache));
  } catch {
    // ignore storage quota errors
  }
}

async function fetchFinnhubEarningsRange(finnhubKey, fromDate, toDate, sp500MetaMap, baseFeedMap) {
  const url = `https://finnhub.io/api/v1/calendar/earnings?from=${encodeURIComponent(
    fromDate
  )}&to=${encodeURIComponent(toDate)}&token=${encodeURIComponent(finnhubKey)}`;

  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Finnhub API 오류 (HTTP ${res.status})`);
  }

  const data = await res.json().catch(() => ({}));
  const rows = Array.isArray(data?.earningsCalendar) ? data.earningsCalendar : [];

  return rows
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
        id: base.id || `fh-${sym}-${row.date || fromDate}-${idx}`,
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
      return cached[upper] ? { ...item, ...cached[upper] } : item;
    });
  });
  const [statusFilter, setStatusFilter] = useState('all');
  const [sectorFilter, setSectorFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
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

  const t = UI_TEXT[lang] || UI_TEXT.ko;
  const apiKey = import.meta.env.VITE_GEMINI_API_KEY;
  const finnhubKey = import.meta.env.VITE_FINNHUB_API_KEY;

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
        const nextEpsEst = p.epsEstimate ?? item.epsEstimate;
        const nextEpsAct = p.epsActual ?? item.epsActual;
        const nextRevEst = p.revenueEstimate ?? item.revenueEstimate;
        const nextRevAct = p.revenueActual ?? item.revenueActual;
        return {
          ...item,
          epsEstimate: nextEpsEst,
          epsActual: nextEpsAct,
          revenueEstimate: nextRevEst,
          revenueActual: nextRevAct,
          epsEst: nextEpsEst !== null && nextEpsEst !== undefined ? nextEpsEst : item.epsEst,
          epsAct: nextEpsAct !== null && nextEpsAct !== undefined ? nextEpsAct : item.epsAct,
          revEst: nextRevEst !== null && nextRevEst !== undefined ? nextRevEst : item.revEst,
          revAct: nextRevAct !== null && nextRevAct !== undefined ? nextRevAct : item.revAct,
        };
      })
    );

    setWatchlist((prev) =>
      prev.map((w) => {
        const upper = (w.ticker || '').toUpperCase();
        const p = patchedMap[upper];
        if (!p) return w;
        const nextEpsEst = p.epsEstimate ?? w.epsEstimate;
        const nextEpsAct = p.epsActual ?? w.epsActual;
        const nextRevEst = p.revenueEstimate ?? w.revenueEstimate;
        const nextRevAct = p.revenueActual ?? w.revenueActual;
        return {
          ...w,
          epsEstimate: nextEpsEst,
          epsActual: nextEpsAct,
          revenueEstimate: nextRevEst,
          revenueActual: nextRevAct,
          epsEst: nextEpsEst !== null && nextEpsEst !== undefined ? nextEpsEst : w.epsEst,
          epsAct: nextEpsAct !== null && nextEpsAct !== undefined ? nextEpsAct : w.epsAct,
          revEst: nextRevEst !== null && nextRevEst !== undefined ? nextRevEst : w.revEst,
          revAct: nextRevAct !== null && nextRevAct !== undefined ? nextRevAct : w.revAct,
        };
      })
    );
  }, []);

  const fetchCalendarFn = useCallback(async () => {
    const cachedPatch = readCachedPatchMap();
    const fallbackList = INITIAL_EARNINGS.map((item) => {
      const ticker = (item.ticker || '').toUpperCase();
      const patch = cachedPatch[ticker];
      return patch
        ? { ...item, ...patch, symbol: ticker, hour: item.timing }
        : { ...item, symbol: ticker, hour: item.timing };
    });

    if (!finnhubKey) {
      return fallbackList;
    }

    try {
      const fromDate = shiftDateStr(todayStr, -21);
      const toDate = shiftDateStr(todayStr, 30);
      const fhRows = await fetchFinnhubEarningsRange(
        finnhubKey,
        fromDate,
        toDate,
        sp500MetaMap,
        baseFeedMap
      );

      if (!Array.isArray(fhRows) || fhRows.length === 0) {
        return fallbackList;
      }

      const patchToSave = {};
      fhRows.forEach((row) => {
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
        const key = `${item.ticker}_${item.date}`;
        mergedByKey.set(key, item);
      });

      fhRows.forEach((row) => {
        const key = `${row.ticker}_${row.date}`;
        const prev = mergedByKey.get(key) || {};
        const cached = cachedPatch[row.ticker] || {};
        mergedByKey.set(key, {
          ...prev,
          ...cached,
          ...row,
          epsEstimate:
            parseNumericMetric(row.epsEstimate) ??
            parseNumericMetric(cached.epsEstimate) ??
            parseNumericMetric(prev.epsEstimate ?? prev.epsEst),
          epsActual:
            parseNumericMetric(row.epsActual) ??
            parseNumericMetric(cached.epsActual) ??
            parseNumericMetric(prev.epsActual ?? prev.epsAct),
          revenueEstimate:
            parseNumericMetric(row.revenueEstimate) ??
            parseNumericMetric(cached.revenueEstimate) ??
            parseNumericMetric(prev.revenueEstimate ?? prev.revEst),
          revenueActual:
            parseNumericMetric(row.revenueActual) ??
            parseNumericMetric(cached.revenueActual) ??
            parseNumericMetric(prev.revenueActual ?? prev.revAct),
        });
      });

      return Array.from(mergedByKey.values());
    } catch {
      return fallbackList;
    }
  }, [finnhubKey, todayStr, sp500MetaMap, baseFeedMap]);

  const fetchRevenuePatchFn = useCallback(async () => ({}), []);

  const { records: syncedRecords, refreshNow } = useRealtimeEarnings({
    fetchCalendarFn,
    fetchRevenuePatchFn,
  });

  useEffect(() => {
    if (syncedRecords && syncedRecords.length > 0) {
      setEarnings((prev) => {
        const syncedMap = new Map(syncedRecords.map((r) => [r.ticker.toUpperCase(), r]));
        return prev.map((item) => {
          const patch = syncedMap.get((item.ticker || '').toUpperCase());
          if (!patch) return item;
          return {
            ...item,
            ...patch,
            epsEstimate: patch.epsEstimate ?? item.epsEstimate,
            epsActual: patch.epsActual ?? item.epsActual,
            revenueEstimate: patch.revenueEstimate ?? item.revenueEstimate,
            revenueActual: patch.revenueActual ?? item.revenueActual,
            epsEst:
              patch.epsEst && patch.epsEst !== '-' ? patch.epsEst : item.epsEst,
            epsAct:
              patch.epsAct && patch.epsAct !== '-' ? patch.epsAct : item.epsAct,
            revEst:
              patch.revEst && patch.revEst !== '-' ? patch.revEst : item.revEst,
            revAct:
              patch.revAct && patch.revAct !== '-' ? patch.revAct : item.revAct,
          };
        });
      });
    }
  }, [syncedRecords]);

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
      map.set(upper, { ...patch, ticker: upper });
    });

    watchlist.forEach((wItem) => {
      const upper = (wItem.ticker || '').toUpperCase();
      if (!upper) return;
      const prev = map.get(upper) || {};
      map.set(upper, { ...prev, ...wItem, ticker: upper });
    });

    earnings.forEach((item) => {
      const upper = (item.ticker || '').toUpperCase();
      if (!upper) return;
      const key = `${upper}_${item.date}`;
      if (!initialSet.has(key)) {
        const prev = map.get(upper) || {};
        map.set(upper, { ...prev, ...item, ticker: upper });
      }
    });

    return map;
  }, [earnings, watchlist]);

  const extraMatchedItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];

    const combinedMasterMap = new Map();

    (SP500_ALL_CONSTITUENTS || []).forEach(([ticker, company, sector], idx) => {
      const upper = (ticker || '').toUpperCase();
      if (!upper) return;
      const monthOffset = (idx % 3) + 1;
      const dayNum = String((idx % 25) + 1).padStart(2, '0');
      const fallbackDate = monthOffset === 1 ? `2026-12-${dayNum}` : `2027-0${monthOffset}-${dayNum}`;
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
        ...prev,
        ...rec,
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
    const pool = [...curated.combined, ...extraMatchedItems, ...watchlist];
    const set = new Set(pool.map((item) => item.sector).filter(Boolean));
    return ['all', ...Array.from(set)];
  }, [curated.combined, extraMatchedItems, watchlist]);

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
    return extraMatchedItems.filter((item) => {
      const matchesSector = sectorFilter === 'all' || item.sector === sectorFilter;
      const matchesStatus = statusFilter === 'all' || item.status === statusFilter;
      return matchesSector && matchesStatus;
    });
  }, [extraMatchedItems, sectorFilter, statusFilter]);

  const handleLiveLookup = async (e) => {
    e.preventDefault();
    const rawQuery = searchQuery.trim();
    if (!rawQuery) return;

    setErrorMsg('');
    const upperQuery = rawQuery.toUpperCase();

    if (finnhubKey) {
      setIsSearching(true);
      try {
        const fromDate = shiftDateStr(todayStr, -21);
        const toDate = shiftDateStr(todayStr, 30);
        const url = `https://finnhub.io/api/v1/calendar/earnings?symbol=${encodeURIComponent(
          upperQuery
        )}&from=${encodeURIComponent(fromDate)}&to=${encodeURIComponent(
          toDate
        )}&token=${encodeURIComponent(finnhubKey)}`;

        const res = await fetch(url);
        if (!res.ok) {
          throw new Error(`Finnhub 조회 오류 (HTTP ${res.status})`);
        }

        const data = await res.json().catch(() => ({}));
        const rows = Array.isArray(data?.earningsCalendar) ? data.earningsCalendar : [];
        if (rows.length > 0) {
          const picked =
            rows.find((r) => String(r.symbol || '').toUpperCase() === upperQuery) || rows[0];
          const sym = String(picked.symbol || upperQuery).toUpperCase();
          const meta = sp500MetaMap.get(sym) || {};
          const base = baseFeedMap.get(sym) || {};
          const parsedDate = picked.date || base.date || todayStr;
          const timing = String(picked.hour || '').toLowerCase() === 'bmo' ? 'BMO' : 'AMC';

          const normalized = normalizeFeedItem(
            {
              id: `fh-${sym}-${parsedDate}-${Date.now()}`,
              ticker: sym,
              company: base.company || meta.company || sym,
              sector: base.sector || meta.sector || 'Information Technology',
              date: parsedDate,
              timing,
              epsEstimate: picked.epsEstimate ?? base.epsEstimate ?? base.epsEst ?? null,
              epsActual: picked.epsActual ?? base.epsActual ?? base.epsAct ?? null,
              revenueEstimate:
                picked.revenueEstimate ?? base.revenueEstimate ?? base.revEst ?? null,
              revenueActual:
                picked.revenueActual ?? base.revenueActual ?? base.revAct ?? null,
            },
            todayStr
          );

          applyPatchedMetrics({
            [sym]: {
              epsEstimate: normalized.epsEstimate,
              epsActual: normalized.epsActual,
              revenueEstimate: normalized.revenueEstimate,
              revenueActual: normalized.revenueActual,
              epsEst: normalized.epsEst,
              epsAct: normalized.epsAct,
              revEst: normalized.revEst,
              revAct: normalized.revAct,
            },
          });

          setEarnings((prev) => [normalized, ...prev]);
          if (statusFilter === 'watchlist') {
            setStatusFilter('all');
          }
          return;
        }
      } catch (err) {
        if (!apiKey) {
          setErrorMsg(err?.message || 'Finnhub 종목 조회 중 오류가 발생했습니다.');
          setIsSearching(false);
          return;
        }
      } finally {
        setIsSearching(false);
      }
    }

    if (!apiKey) {
      setErrorMsg(t.noApiKey);
      return;
    }

    setIsSearching(true);
    try {
      const prompt = `Search the latest quarterly earnings schedule, consensus estimates, and reported EPS & Revenue figures for S&P 500 stock "${rawQuery}" relative to current date ${todayStr}.
Return ONLY a valid JSON object (no markdown fences) with these exact keys:
{
  "ticker": "UPPERCASE TICKER",
  "company": "Company Name",
  "sector": "GICS Sector in English (e.g. Information Technology, Financials, Health Care, Consumer Discretionary, Consumer Staples, Industrials, Energy, Communication Services, Utilities, Real Estate, Materials)",
  "date": "YYYY-MM-DD",
  "timing": "BMO" or "AMC",
  "status": "upcoming" or "reported",
  "epsEst": "string e.g. $1.65 or -",
  "epsAct": "string e.g. $1.72 or -",
  "revEst": "string e.g. $95.0B or -",
  "revAct": "string e.g. $96.2B or -"
}`;

      const text = await generateGeminiText(apiKey, prompt, { useSearch: true });
      const jsonMatch = text.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        throw new Error('응답에서 종목 JSON 형식을 파싱하지 못했습니다.');
      }

      const parsed = JSON.parse(jsonMatch[0]);
      const parsedDate = parsed.date || todayStr;
      const upperTicker = (parsed.ticker || rawQuery).toUpperCase();

      const normalized = normalizeFeedItem(
        {
          id: `${upperTicker}-${parsedDate}-${Date.now()}`,
          ticker: upperTicker,
          company: parsed.company || upperTicker,
          sector: parsed.sector || 'Information Technology',
          date: parsedDate,
          timing: parsed.timing === 'BMO' ? 'BMO' : 'AMC',
          status: parsed.status,
          epsEst: parsed.epsEst || '-',
          epsAct: parsed.epsAct || '-',
          revEst: parsed.revEst || '-',
          revAct: parsed.revAct || '-',
        },
        todayStr
      );

      applyPatchedMetrics({
        [upperTicker]: {
          epsEstimate: normalized.epsEstimate,
          epsActual: normalized.epsActual,
          revenueEstimate: normalized.revenueEstimate,
          revenueActual: normalized.revenueActual,
          epsEst: normalized.epsEst,
          epsAct: normalized.epsAct,
          revEst: normalized.revEst,
          revAct: normalized.revAct,
        },
      });

      setEarnings((prev) => [normalized, ...prev]);
      if (statusFilter === 'watchlist') {
        setStatusFilter('all');
      }
    } catch (err) {
      setErrorMsg(err?.message || '종목 조회 중 오류가 발생했습니다.');
    } finally {
      setIsSearching(false);
    }
  };

  const handleOpenSummary = async (item) => {
    const liveItem = item?.detailedStatus ? item : normalizeFeedItem(item, todayStr);
    setSelectedItem(liveItem);
    setSummaryText('');
    setSummaryError('');

    if (!apiKey) {
      setSummaryError(t.noApiKey);
      return;
    }

    setIsSummarizing(true);
    try {
      const langNames = {
        ko: 'Korean (한국어)',
        en: 'English',
        ja: 'Japanese (日本語)',
        zh: 'Simplified Chinese (简体中文)',
        es: 'Spanish (Español)',
      };
      const targetLang = langNames[lang] || 'Korean (한국어)';

      const metricsContext = `Company: ${liveItem.company} (${liveItem.ticker}), GICS Sector: ${liveItem.sector}, Earnings Date: ${liveItem.date} (${liveItem.timing}), Reference Date: ${todayStr}, Status: ${liveItem.status}, EPS Est: ${liveItem.epsEst}, EPS Act: ${liveItem.epsAct}, Revenue Est: ${liveItem.revEst}, Revenue Act: ${liveItem.revAct}.`;

      const prompt =
        liveItem.status === 'reported'
          ? `You are a senior Wall Street equity research analyst. Analyze the earnings release and earnings call takeaways for the following company using both the exact figures provided below and your institutional knowledge of the company's business segments, margin structure, and management strategy:
${metricsContext}

Write a detailed, well-structured earnings call analysis strictly in ${targetLang} covering these 5 sections with specific bullet points:
1. [실적 핵심 수치 및 컨센서스 대비 해석] (Analyze the reported EPS ${liveItem.epsAct} vs Est ${liveItem.epsEst} and Revenue ${liveItem.revAct} vs Est ${liveItem.revEst})
2. [핵심 사업부별 매출 동인 및 수요 흐름] (Break down key operating segments, pricing vs volume dynamics, and end-market demand)
3. [경영진 어닝콜 핵심 전략 및 마진 포인트] (Operating margin drivers, cost discipline, CapEx / AI / R&D capital allocation priorities)
4. [차기 분기 가이던스 및 중장기 체크포인트] (Key forward-looking indicators, backlog/order trends, and guidance sensitivity)
5. [월가 애널리스트 Q&A 핵심 쟁점 및 리스크] (Main institutional investor questions, competitive threats, macro/FX/tariff headwinds)`
          : `You are a senior Wall Street equity research analyst. Prepare a comprehensive earnings call preview for the following company using the consensus figures provided below and your institutional knowledge of the company's business segments and strategic catalysts:
${metricsContext}

Write a detailed, well-structured earnings preview strictly in ${targetLang} covering these 5 sections with specific bullet points:
1. [컨센서스 기대치 및 실적 눈높이 분석] (Evaluate EPS Est ${liveItem.epsEst} and Revenue Est ${liveItem.revEst} relative to seasonal and industry expectations)
2. [핵심 사업부별 관전 포인트] (Which segments and KPIs institutional investors will scrutinize first)
3. [경영진 어닝콜 주요 주목 발언 예상] (Key strategic themes around margins, pricing power, CapEx, and demand visibility)
4. [가이던스 상향/하향 시나리오] (What guidance metrics will trigger positive or negative post-earnings stock reaction)
5. [주요 리스크 요인 및 애널리스트 Q&A 쟁점] (Macro headwinds, cost pressures, and key questions expected on the call)`;

      const result = await generateGeminiText(apiKey, prompt, { useSearch: false });
      setSummaryText(result);
    } catch (err) {
      setSummaryError(
        `${err?.message || 'AI 요약 호출 실패'}\n\n※ 구글 AI 서버가 일시적으로 혼잡하거나 무료 분당 호출 한도(429)에 도달했습니다. 잠시 후 [다시 심층 분석] 버튼을 눌러 주세요.`
      );
    } finally {
      setIsSummarizing(false);
    }
  };

  useEffect(() => {
    if (selectedItem) {
      handleOpenSummary(selectedItem);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang]);

  if (isPrivacyPage) {
    return <PrivacyPolicyView onBack={closePrivacyPage} />;
  }

  const renderCard = (liveItem, keyPrefix) => {
    const isUpcoming = liveItem.detailedStatus === 'UPCOMING';
    const isPending = liveItem.detailedStatus === 'ANNOUNCED_PENDING';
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
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-semibold text-amber-300">
                  <RefreshCw className="h-3 w-3 animate-spin" />
                  {t.statusPending}
                </span>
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
              <p className={`mt-0.5 font-semibold ${epsColorClass}`}>
                {epsActDisplay}
              </p>
            </div>
            <div>
              <span className="text-slate-400">{t.revEst}</span>
              <p className="mt-0.5 font-semibold text-slate-100">{revEstDisplay}</p>
            </div>
            <div>
              <span className="text-slate-400">{t.revAct}</span>
              <p className={`mt-0.5 font-semibold ${revColorClass}`}>
                {revActDisplay}
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end border-t border-slate-800 pt-3">
          <button
            type="button"
            onClick={() => handleOpenSummary(liveItem)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/25"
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

        {!apiKey && (
          <div className="mb-5 flex items-start gap-3 rounded-xl border border-amber-500/40 bg-amber-950/40 p-4 text-sm text-amber-200">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
            <p>{t.noApiKey}</p>
          </div>
        )}

        {!finnhubKey && (
          <div className="mb-5 flex items-start gap-3 rounded-xl border border-sky-500/35 bg-sky-950/30 p-4 text-sm text-sky-200">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-sky-400" />
            <p>{t.noFinnhubKey}</p>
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
                {t.all}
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
                onClick={() => {
                  try {
                    localStorage.removeItem(PATCH_CACHE_STORAGE_KEY);
                  } catch {
                    // ignore
                  }
                  cachedResolvedModelsList = null;
                  quotaCooldownUntil = 0;
                  setTodayStr(getTodayDateStr());
                  setEarnings(INITIAL_EARNINGS);
                  setStatusFilter('all');
                  setSectorFilter('all');
                  setSearchQuery('');
                  setErrorMsg('');
                  refreshNow();
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 sm:text-sm"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>{t.refreshAll}</span>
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
                {filteredItems.map((item, idx) =>
                  renderCard(item, `core-${item.id}-${idx}`)
                )}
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
                disabled={isSummarizing}
                onClick={() => handleOpenSummary(selectedItem)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>{t.regenerate}</span>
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
