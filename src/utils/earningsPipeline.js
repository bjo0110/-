export function hasAnnouncementTimePassed(dateStr, timeCode) {
  if (!dateStr) return false;
  const etIso = timeCode === 'BMO' ? `${dateStr}T09:30:00-05:00` : `${dateStr}T16:05:00-05:00`;
  const targetMs = Date.parse(etIso);
  return Number.isFinite(targetMs) && Date.now() >= targetMs;
}

function toFiniteNumber(val) {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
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
