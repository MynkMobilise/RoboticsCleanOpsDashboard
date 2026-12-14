// Formatting helpers (en-IN number grouping, en-GB dates, as in the prototype).

export const DAY = 864e5;
export const pad = (n) => String(n).padStart(2, '0');
export const hm = (d) => pad(d.getHours()) + ':' + pad(d.getMinutes());
export const hms = (d) => hm(d) + ':' + pad(d.getSeconds());
export const fmt = (n, d = 0) => Number(n).toLocaleString('en-IN', { maximumFractionDigits: d, minimumFractionDigits: d });
export const fmtD = (d) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** Label for "i days ago" relative to the model's reference time. */
export const dayLabel = (now, i) => {
  const d = new Date(now);
  d.setDate(d.getDate() - i);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};

export const lvl = (b) => (b < 25 ? 'lo' : b < 50 ? 'mid' : 'hi');
export const lastCleaned = (m) => (m < 60 ? m + ' min ago' : fmt(m / 60, 1) + ' h ago');
