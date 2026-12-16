// Table with optional clickable rows and a "Copy as CSV" action.

import { useRef } from 'react';
import { useDash } from '../state/DashboardContext.jsx';

/**
 * cols: [{ h: header, key?: needed when h is not a string, n: numeric (right aligned), f: row => cell content }]
 * onRow: row => () => void (makes rows clickable and keyboard accessible)
 */
export function DataTable({ cols, rows, onRow, className, tableRef }) {
  return (
    <div className="tw">
      <table className={className} ref={tableRef}>
        <thead><tr>{cols.map((c) => <th key={c.key ?? c.h} className={c.n ? 'n' : undefined}>{c.h}</th>)}</tr></thead>
        <tbody>
          {rows.length ? rows.map((x, i) => {
            const act = onRow ? onRow(x) : null;
            return (
              <tr key={x.id ?? x.key ?? i} data-act={act ? '' : undefined} tabIndex={act ? 0 : undefined} onClick={act || undefined}
                onKeyDown={act ? (e) => { if (e.key === 'Enter') act(); } : undefined}>
                {cols.map((c) => <td key={c.key ?? c.h} className={c.n ? 'n' : undefined}>{c.f(x)}</td>)}
              </tr>
            );
          }) : <tr><td colSpan={cols.length} className="empty">No records for this selection</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

/** Copies the rendered table text as CSV. */
export function CsvButton({ tableRef }) {
  const { toast } = useDash();
  const copy = () => {
    const t = tableRef.current;
    if (!t) return;
    const q = (v) => '"' + String(v).replace(/"/g, '""').trim() + '"';
    const txt = [...t.rows].map((tr) => [...tr.cells].map((c) => q(c.textContent)).join(',')).join('\n');
    try { navigator.clipboard.writeText(txt).then(() => toast('Table copied as CSV'), () => toast('Copy was blocked by the browser')); }
    catch { toast('Copy was blocked by the browser'); }
  };
  return <button className="btn" onClick={copy}>Copy as CSV</button>;
}

/** Card-friendly pairing: returns [tableElement, csvButton]. */
export function useCsvTable() {
  const ref = useRef(null);
  return { ref, csv: <CsvButton tableRef={ref} /> };
}
