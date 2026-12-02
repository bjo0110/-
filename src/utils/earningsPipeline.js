export function hasAnnouncementTimePassed(dateStr, timeCode) {
  if (!dateStr) return false;
  const etIso = timeCode === 'BMO' ? `${dateStr}T09:30:00-05:00` : `${dateStr}T16:05:00-05:00`;
  const targetMs = Date.parse(etIso);
  return Number.isFinite(targetMs) && Date.now() >= targetMs;
}

function toFiniteNumber(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;

  const cleaned = String(val).replace(/[\s$,]/g, '').trim();
  if (!cleaned || cleaned === '-' || cleaned.toUpperCase() === 'N/A') return null;

  const suffix = cleaned.slice(-1).toUpperCase();
  const hasSuffix = ['T', 'B', 'M', 'K'].includes(suffix);
  const num = Number(hasSuffix ? cleaned.slice(0, -1) : cleaned);
  if (!Number.isFinite(num)) return null;

  if (suffix === 'T') return num * 1e12;
  if (suffix === 'B') return num * 1e9;
  if (suffix === 'M') return num * 1e6;
  if (suffix === 'K') return num * 1e3;
  return num;
}

export function buildEarningsRecord(primary, secondary = {}) {
  const ticker = (primary.symbol || primary.ticker || secondary.ticker || '').toUpperCase();

  const epsEstimate = toFiniteNumber(
    primary.epsEstimated ?? primary.epsEstimate ?? secondary.epsEstimate
  );
  const epsActual = toFiniteNumber(
    primary.epsActual ?? secondary.epsActual
  );

  const revenueEstimate = toFiniteNumber(
    primary.revenueEstimated ??
      primary.revenueEstimate ??
      primary.revenue_estimate ??
      secondary.revenueEstimate
  );
  const revenueActual = toFiniteNumber(
    primary.revenueActual ??
      primary.revenue_actual ??
      primary.revenue ??
      primary.totalRevenue ??
      secondary.revenueActual
  );

  const hasAnyActual = epsActual !== null || revenueActual !== null;
  const timePassed =
    hasAnnouncementTimePassed(primary.date, primary.hour || primary.timeCode) ||
    primary.status === 'announced';

  let status = 'UPCOMING';
  if (hasAnyActual) {
    status = 'REPORTED';
  } else if (timePassed) {
    status = 'ANNOUNCED_PENDING';
  }

  return {
    ...primary,
    ticker,
    epsEstimate,
    epsActual,
    revenueEstimate,
    revenueActual,
    status,
    needsFastSync: status === 'ANNOUNCED_PENDING' || (timePassed && revenueActual === null),
  };
}

export function formatMoneyCompact(val, placeholder = '-') {
  if (val === null || val === undefined) return placeholder;
  if (Math.abs(val) >= 1e9) return `$${(val / 1e9).toFixed(2)}B`;
  if (Math.abs(val) >= 1e6) return `$${(val / 1e6).toFixed(1)}M`;
  return `$${val.toLocaleString()}`;
}
