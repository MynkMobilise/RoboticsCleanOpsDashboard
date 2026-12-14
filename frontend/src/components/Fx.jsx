// Decorative particle network behind the dashboard.

import { useEffect, useRef } from 'react';

export function Fx() {
  const ref = useRef(null);
  useEffect(() => {
    const c = ref.current, x = c.getContext('2d'), still = matchMedia('(prefers-reduced-motion:reduce)').matches;
    let W, H, P = [], raf;
    const size = () => {
      W = c.width = innerWidth; H = c.height = innerHeight;
      P = [...Array(Math.min(80, Math.round((W * H) / 24000)))].map(() => ({ x: Math.random() * W, y: Math.random() * H, vx: (Math.random() - 0.5) * 0.3, vy: (Math.random() - 0.5) * 0.3 }));
    };
    const frame = () => {
      x.clearRect(0, 0, W, H);
      for (let i = 0; i < P.length; i++) {
        const a = P[i];
        a.x += a.vx; a.y += a.vy;
        if (a.x < 0 || a.x > W) a.vx *= -1;
        if (a.y < 0 || a.y > H) a.vy *= -1;
        x.fillStyle = 'rgba(0,110,160,.4)'; x.fillRect(a.x - 1, a.y - 1, 2, 2);
        for (let j = i + 1; j < P.length; j++) {
          const b = P[j], d = Math.hypot(a.x - b.x, a.y - b.y);
          if (d < 150) { x.strokeStyle = 'rgba(0,110,160,' + (0.2 * (1 - d / 150)).toFixed(3) + ')'; x.beginPath(); x.moveTo(a.x, a.y); x.lineTo(b.x, b.y); x.stroke(); }
        }
      }
      if (!still) raf = requestAnimationFrame(frame);
    };
    addEventListener('resize', size); size(); frame();
    return () => { removeEventListener('resize', size); cancelAnimationFrame(raf); };
  }, []);
  return <canvas id="fx" ref={ref} aria-hidden="true" />;
}
