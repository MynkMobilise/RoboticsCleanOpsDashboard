// KPI and report calculations, ported from the prototype.
// makeSelectors(model, filters) returns functions bound to the current
// site / robot / period selection. All formulas are kept as in the prototype;
// constants flagged in the BRD (12 h planned day, 250 m²/h manual rate,
// 6 h battery runtime, score weights) are marked so they can be made configurable.

import { CB, COMPS, STC } from './constants.js';
import { DAY, dayLabel, fmt, fmtD, hm } from './format.js';

export const KPI_ASSUMPTIONS = {
  plannedHoursPerDay: 12, // utilization = cleaning h / (hours / 2)
  manualRateM2PerHour: 250, // labour hours saved
  batteryRuntimeHours: 6, // runtime left = battery% * 6 h
  waterLitresPerM2: 0.035,
};

const KEYS = ['sched', 'comp', 'stop', 'miss', 'area', 'run', 'charge', 'idle', 'fault', 'off', 'hrs', 'batt', 'cycles', 'lowStops', 'water', 'disc'];

/** Performance score: completion 30%, utilization 25%, uptime 25%, reliability 20%. */
export const score = (a) => Math.round(0.25 * Math.min(100, (a.util / 60) * 100) + 0.3 * a.compRate + 0.25 * a.uptime + 0.2 * Math.max(0, 100 - a.nf * 8));

export const covColor = (c) => (c >= 95 ? 'rgba(25,211,243,.62)' : c >= 85 ? 'rgba(25,211,243,.28)' : c >= 75 ? 'rgba(255,181,71,.42)' : 'rgba(255,92,108,.48)');

// pseudo-random, stable per zone + period (coverage is not in the Keenon feed yet)
const rng = (seed) => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const hash = (s) => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };

/** Component state: remaining %, status (good/soon/now), labels and weekly-cleaning status. */
export function compInfo(r, c) {
  const o = r.comp[c.k], od = o.cleaned > 7;
  const cl = { od, t: od ? `Cleaning overdue by ${o.cleaned - 7} day${o.cleaned - 7 > 1 ? 's' : ''}` : o.cleaned ? `Cleaned ${o.cleaned} day${o.cleaned > 1 ? 's' : ''} ago` : 'Cleaned today' };
  let pct, st, txt, lab;
  if (c.life) {
    pct = Math.max(0, Math.round(100 - (o.used / c.life) * 100)); st = pct < 10 ? 'now' : pct < 30 ? 'soon' : 'good';
    txt = `${pct}% life · ${Math.max(0, c.life - o.used)} h left`; lab = { good: 'Good', soon: 'Replace soon', now: 'Replace now' }[st];
  } else if (c.k === 'fresh') {
    pct = Math.round(r.cleanW); st = pct < 15 ? 'now' : pct < 35 ? 'soon' : 'good';
    txt = `${fmt((16 * r.cleanW) / 100, 1)} L of 16 L`; lab = { good: 'Good', soon: 'Refill soon', now: 'Refill now' }[st];
  } else if (c.k === 'battery') {
    pct = Math.round(100 - r.cycles / 20); st = pct < 78 ? 'now' : pct < 85 ? 'soon' : 'good';
    txt = `${pct}% health · ${r.cycles} cycles`; lab = { good: 'Good', soon: 'Monitor', now: 'Service due' }[st];
  } else {
    const cap = c.k === 'sewage' ? 14 : 8, v = c.k === 'sewage' ? r.dirtyW : r.dust;
    pct = Math.round(v); st = pct > 85 ? 'now' : pct > 65 ? 'soon' : 'good';
    txt = `${fmt((cap * v) / 100, 1)} L of ${cap} L filled`; lab = { good: 'Good', soon: 'Empty soon', now: 'Empty now' }[st];
  }
  return { o, pct, st, txt, lab, cl };
}
export const SCL = { good: 'completed', soon: 'stopped', now: 'missed' };
export const SLV = { good: 'hi', soon: 'mid', now: 'lo' };
export const worst = (a, b) => ({ now: 0, soon: 1, good: 2 })[a.i.st] - ({ now: 0, soon: 1, good: 2 })[b.i.st];

export function makeSelectors(m, S) {
  const { ROBOTS, FLOORS, TASKS, FAULTS, H, RB, SB, NOW } = m;
  const scope = () => ROBOTS.filter((r) => (S.site === 'ALL' || r.site === S.site) && (S.robot === 'ALL' || r.id === S.robot));
  function sumDays(rs, from, to) {
    const o = {};
    KEYS.forEach((k) => (o[k] = 0));
    rs.forEach((r) => { for (let d = from; d < to; d++) { const h = H[r.id][d]; KEYS.forEach((k) => (o[k] += h[k])); } });
    o.util = o.hrs ? (o.run / (o.hrs / 2)) * 100 : 0;
    o.compRate = o.sched ? (o.comp / o.sched) * 100 : 0;
    o.uptime = o.hrs ? (1 - o.off / o.hrs) * 100 : 0;
    o.prod = o.run ? o.area / o.run : 0;
    o.nr = rs.length;
    return o;
  }
  const A = (rs = scope()) => sumDays(rs, 0, S.range);
  const D = (d, rs = scope()) => sumDays(rs, d, d + 1);
  const faultsIn = (rs = scope(), n = S.range) => { const ids = new Set(rs.map((r) => r.id)); return FAULTS.filter((f) => f.day < n && ids.has(f.rid)); };
  const upcoming = (rs = scope()) => { const ids = new Set(rs.map((r) => r.id)); return TASKS.filter((t) => t.status === 'upcoming' && ids.has(t.rid)).sort((a, b) => a.sched - b.sched); };
  const scopeFloors = () => FLOORS.filter((f) => (S.site === 'ALL' || f.site === S.site) && (S.robot === 'ALL' || RB[S.robot].floor === f));
  function zoneStat(z) {
    const r = rng(hash(z.id + S.range)), ppd = /Corridor|Lobby|Reception|Atrium/.test(z.name) ? 3 : 2, planned = ppd * S.range, v = r(), cov = Math.round(100 - v * v * 30);
    return { planned, done: Math.round((planned * cov) / 100), cov, last: Math.round(15 + r() * 380) };
  }
  const robotScore = (r) => { const a = sumDays([r], 0, S.range); a.nf = faultsIn([r]).length; return score(a); };
  const rangeL = () => ({ 1: 'Today', 7: 'Last 7 days', 30: 'Last 30 days' })[S.range];
  const trendL = () => (S.range === 30 ? 'Last 30 days' : 'Last 7 days');
  const loc = (r) => `${SB[r.site].name} · ${r.floor.building} · ${r.floor.label} · ${r.zone.name}`;
  const locS = (r) => `${r.floor.building} · ${r.floor.label} · ${r.zone.name}`;
  const day = (i) => dayLabel(NOW, i);

  /** Common report context: robots, period totals, per-day series and per-robot totals. */
  const ctx = () => {
    const rs = scope(), n = Math.max(7, S.range), days = [...Array(n)].map((_, i) => n - 1 - i);
    return {
      rs, a: A(rs), days, labels: days.map(day), per: days.map((d) => D(d, rs)),
      by: rs.map((r) => { const a = sumDays([r], 0, S.range); a.nf = faultsIn([r]).length; return { r, a }; }),
    };
  };

  /** The ten KPI tiles: [value, subtitle, bar %]. */
  function kvals() {
    const rs = scope(), n = rs.length, c = (s) => rs.filter((r) => r.status === s).length, on = rs.filter((r) => r.status !== 'offline'), up = upcoming(rs);
    const sh = (a, b) => (b ? Math.round((a / b) * 100) : 0), ids = new Set(rs.map((r) => r.id));
    const ab = on.length ? Math.round(on.reduce((a, r) => a + r.battery, 0) / on.length) : 0, fo = new Set(rs.map((r) => r.floor.key)).size;
    return {
      total: [n, `across ${new Set(rs.map((r) => r.site)).size} site${S.site === 'ALL' ? 's' : ''}`, 100],
      active: [n - c('offline') - c('fault'), 'online and operational', sh(n - c('offline') - c('fault'), n)],
      inactive: [c('offline') + c('fault'), `${c('offline')} offline · ${c('fault')} fault`, sh(c('offline') + c('fault'), n)],
      ontask: [c('cleaning') + c('transit'), `${c('transit')} heading to zone`, sh(c('cleaning') + c('transit'), n)],
      idle: [c('idle'), 'available for tasks', sh(c('idle'), n)],
      battery: [on.length ? ab + '%' : '–', `${on.filter((r) => r.battery < 25).length} below 25%`, ab],
      charging: [c('charging'), 'on charging dock', sh(c('charging'), n)],
      cleaning: [c('cleaning'), 'cleaning right now', sh(c('cleaning'), n)],
      upcoming: [up.length, up[0] ? `next ${hm(up[0].sched)} · ${RB[up[0].rid].name}` : 'none scheduled', sh(up.length, TASKS.filter((t) => ids.has(t.rid)).length)],
      location: [fo, `floors in ${new Set(rs.map((r) => r.site + r.floor.building)).size} buildings`, sh(fo, scopeFloors().length)],
    };
  }

  const allComps = (rs = scope()) => rs.flatMap((r) => COMPS.map((c) => ({ r, c, i: compInfo(r, c) })));
  const dueDate = (r, c, i) => {
    if (!c.life) return '–';
    if (i.pct < 10) return 'Due now';
    const run = Math.max(1, sumDays([r], 1, 8).run / 7), d = Math.max(0, Math.min((c.life - i.o.used) / run, c.mo * 30 - i.o.installed));
    return fmtD(new Date(NOW.getTime() + d * DAY));
  };
  /** Contract status for a robot. */
  const cst = (r) => {
    if (!r.amc) return { k: 'none', l: 'Not covered', c: 'offline', d: null };
    if (r.amc.start > NOW) return { k: 'none', l: 'Not started yet', c: 'offline', d: null };
    const d = Math.ceil((r.amc.end - NOW) / DAY);
    return d < 0 ? { k: 'expired', l: 'Expired', c: 'missed', d } : d <= 60 ? { k: 'soon', l: 'Expiring soon', c: 'stopped', d } : { k: 'active', l: 'Active', c: 'completed', d };
  };
  const statusCounts = (rs = scope()) => Object.keys(STC).map((s) => rs.filter((r) => r.status === s).length);

  return { m, S, scope, sumDays, A, D, faultsIn, upcoming, scopeFloors, zoneStat, robotScore, rangeL, trendL, loc, locS, day, ctx, kvals, allComps, dueDate, cst, statusCounts, CB };
}
