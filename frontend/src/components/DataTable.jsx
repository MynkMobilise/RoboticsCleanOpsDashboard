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

/** The rendered table as CSV text (what the user sees, in the current filters). */
function tableCsv(t) {
  const q = (v) => { const s = String(v).trim(); return '"' + (/^[=+\-@]/.test(s) ? "'" : '') + s.replace(/"/g, '""') + '"'; };
  return [...t.rows].map((tr) => [...tr.cells].map((c) => q(c.textContent)).join(',')).join('\r\n');
}

/** Copy the table as CSV, or download it as a .csv file named after the page and today's date. */
export function CsvButton({ tableRef }) {
  const { toast } = useDash();
  const copy = () => {
    const t = tableRef.current;
    if (!t) return;
    try { navigator.clipboard.writeText(tableCsv(t)).then(() => toast('Table copied as CSV'), () => toast('Copy was blocked by the browser')); }
    catch { toast('Copy was blocked by the browser'); }
  };
  const download = () => {
    const t = tableRef.current;
    if (!t) return;
    const name = (document.title.split('·')[0].trim() || 'table').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const url = URL.createObjectURL(new Blob(['\ufeff' + tableCsv(t) + '\r\n'], { type: 'text/csv;charset=utf-8' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `${name}_${new Date().toISOString().slice(0, 10)}.csv` });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return <span className="csvacts"><button className="btn" onClick={download}>Download CSV</button><button className="btn" onClick={copy}>Copy</button></span>;
}

/** Card-friendly pairing: returns [tableElement, csvButton]. */
export function useCsvTable() {
  const ref = useRef(null);
  return { ref, csv: <CsvButton tableRef={ref} /> };
}
