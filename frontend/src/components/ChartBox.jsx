// Chart.js wrapper that reproduces the prototype's chart styling:
// gradient bars, soft area fills, a glow on series, and a centre total on doughnuts.

import { useMemo } from 'react';
import { Chart as ChartJS, ArcElement, BarElement, CategoryScale, Filler, Legend, LinearScale, LineElement, PointElement, Tooltip, BarController, LineController, DoughnutController } from 'chart.js';
import { Chart } from 'react-chartjs-2';

ChartJS.register(ArcElement, BarElement, CategoryScale, Filler, Legend, LinearScale, LineElement, PointElement, Tooltip, BarController, LineController, DoughnutController);
ChartJS.defaults.font.family = "'Public Sans',system-ui,sans-serif";
ChartJS.defaults.font.size = 11.5;
ChartJS.defaults.color = '#5B6B84';
ChartJS.register(
  {
    id: 'glow',
    beforeDatasetDraw(ch, a) { const d = ch.data.datasets[a.index], x = ch.ctx; x.save(); x.shadowColor = d._c || '#19D3F3'; x.shadowBlur = ch.config.type === 'bar' ? 4 : 9; },
    afterDatasetDraw(ch) { ch.ctx.restore(); },
  },
  {
    id: 'center',
    afterDraw(ch) {
      if (ch.config.type !== 'doughnut') return;
      const a = ch.chartArea, x = ch.ctx, cx = (a.left + a.right) / 2, cy = (a.top + a.bottom) / 2, t = ch.data.datasets[0].data.reduce((p, q) => p + q, 0);
      x.save(); x.textAlign = 'center';
      x.fillStyle = '#002A64'; x.font = "700 38px 'Chakra Petch',sans-serif"; x.fillText(t, cx, cy + 8);
      x.fillStyle = '#5B6B84'; x.font = "600 10.5px 'Chakra Petch',sans-serif"; x.fillText(ch.options.plugins.center?.label || 'ROBOTS', cx, cy + 27);
      x.restore();
    },
  },
);

const grad = (col, h) => (c) => {
  const a = c.chart.chartArea;
  if (!a) return col;
  const g = h ? c.chart.ctx.createLinearGradient(a.left, 0, a.right, 0) : c.chart.ctx.createLinearGradient(0, a.bottom, 0, a.top);
  g.addColorStop(0, col + '38'); g.addColorStop(1, col);
  return g;
};
const fillG = (col) => (c) => {
  const a = c.chart.chartArea;
  if (!a) return col + '22';
  const g = c.chart.ctx.createLinearGradient(0, a.top, 0, a.bottom);
  g.addColorStop(0, col + '70'); g.addColorStop(1, col + '00');
  return g;
};

/**
 * type: 'bar' | 'line' | 'doughnut'
 * datasets: Chart.js datasets (backgroundColor / borderColor as hex)
 * opts: { horiz, stacked, max, ytitle, click(index, datasetIndex), tall, centerLabel }
 */
export function ChartBox({ type, labels, datasets, opts = {} }) {
  const { horiz, stacked, max, ytitle, click, tall, centerLabel } = opts;
  const data = useMemo(() => ({
    labels,
    datasets: datasets.map((d) => {
      if (type === 'line') return { tension: 0.4, pointRadius: 3.5, pointHoverRadius: 7, borderWidth: 2.5, fill: true, pointBackgroundColor: '#fff', pointBorderColor: d.borderColor, pointBorderWidth: 2, _c: d.borderColor, ...d, backgroundColor: fillG(d.borderColor) };
      if (type === 'bar') {
        const col = d.backgroundColor, one = typeof col === 'string';
        return { borderRadius: 6, maxBarThickness: 30, borderSkipped: false, ...d, ...(one ? { _c: col, backgroundColor: grad(col, horiz), hoverBackgroundColor: col } : {}) };
      }
      return d;
    }),
  }), [JSON.stringify(labels), JSON.stringify(datasets.map((d) => [d.label, d.data, d.backgroundColor, d.borderColor])), type, horiz]); // eslint-disable-line react-hooks/exhaustive-deps

  const options = useMemo(() => {
    const ax = (st, grid, title) => ({ stacked: !!st, beginAtZero: true, grid: { display: grid, color: '#EDF1F6' }, border: { display: false }, title: { display: !!title, text: title || '' }, max: max && grid ? max : undefined });
    return {
      responsive: true, maintainAspectRatio: false, indexAxis: horiz ? 'y' : 'x', cutout: type === 'doughnut' ? '72%' : undefined,
      animation: { duration: 900, easing: 'easeOutQuart' },
      interaction: type === 'line' ? { mode: 'index', intersect: false } : { mode: 'nearest', intersect: true },
      plugins: {
        center: { label: centerLabel },
        legend: {
          display: datasets.length > 1 || type === 'doughnut', position: 'bottom',
          labels: {
            usePointStyle: true, boxWidth: 8, boxHeight: 8, padding: 14, color: '#5B6B84',
            ...(type === 'doughnut' ? {} : { generateLabels: (ch) => ch.data.datasets.map((d, i) => ({ text: d.label, fillStyle: d._c || d.borderColor, strokeStyle: d._c || d.borderColor, fontColor: '#5B6B84', pointStyle: 'circle', hidden: !ch.isDatasetVisible(i), datasetIndex: i })) }),
          },
        },
        tooltip: { backgroundColor: '#002A64', borderColor: '#00A8CC', borderWidth: 1, titleColor: '#fff', bodyColor: '#D5E4FA', footerColor: '#8FD8E8', padding: 10, cornerRadius: 8, footerFont: { weight: '500' }, callbacks: { footer: () => (click ? 'Click for details' : '') } },
      },
      onHover: (e, els) => { e.native.target.style.cursor = els.length && click ? 'pointer' : 'default'; },
      onClick: (e, els) => { if (els.length && click) click(els[0].index, els[0].datasetIndex); },
      scales: type === 'doughnut' ? {} : { x: horiz ? ax(stacked, true, ytitle) : ax(stacked, false), y: horiz ? ax(stacked, false) : ax(stacked, true, ytitle) },
    };
  }, [type, horiz, stacked, max, ytitle, click, centerLabel, datasets.length]);

  return <div className={'ch' + (tall ? ' tall' : '')}><Chart type={type} data={data} options={options} updateMode="none" /></div>;
}

export const soft = (c) => c + '22';
