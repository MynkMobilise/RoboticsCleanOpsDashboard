// Photo slot for robot parts. Photos a user adds are kept in this browser
// (localStorage) until the backend has an upload endpoint.

import { useState } from 'react';
import { CB } from '../domain/constants.js';
import { useDash } from '../state/DashboardContext.jsx';
import { Icon } from './ui.jsx';

const KEY = 'c40photo:';
const read = (k) => { try { return localStorage.getItem(KEY + k); } catch { return null; } };

export function Photo({ k, cls, upload = true }) {
  const { toast } = useDash();
  const [src, setSrc] = useState(() => read(k));
  const alt = k === 'robot' ? 'Keenon C40 robot' : CB[k]?.n;
  const inner = src ? <img src={src} alt={alt} /> : <><Icon n="camera" /><span>{upload ? 'Add real photo' : 'Photo'}</span></>;
  if (!upload) return <span className={`ph ${cls}${src ? ' has' : ''}`}>{inner}</span>;

  const onChange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const fr = new FileReader();
    fr.onload = () => {
      const im = new Image();
      im.onload = () => {
        const s = Math.min(1, 760 / Math.max(im.width, im.height)), c = document.createElement('canvas');
        c.width = im.width * s; c.height = im.height * s;
        const x = c.getContext('2d');
        x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height);
        const url = c.toDataURL('image/jpeg', 0.86);
        let kept = true;
        try { localStorage.setItem(KEY + k, url); } catch { kept = false; }
        setSrc(url);
        toast(kept ? 'Photo added in this browser' : 'Photo added for this session only');
      };
      im.onerror = () => toast('That file could not be read as an image');
      im.src = fr.result;
    };
    fr.readAsDataURL(file);
  };
  return (
    <label className={`ph ${cls}${src ? ' has' : ''}`} title={src ? 'Click to replace this photo' : 'Click to add a real photo'}>
      {inner}<input type="file" accept="image/*" onChange={onChange} aria-label="Upload a photo" />
    </label>
  );
}
