#!/usr/bin/env node
/**
 * Generates StreamLine's built-in image presets (profile pictures, channel banners and stream
 * thumbnails) as original vector art and renders them to WebP with headless Chrome.
 *
 *   pnpm --filter @streamline/web presets            # uses CHROME_PATH or the default macOS path
 *
 * Output:
 *   apps/web/public/presets/{avatars,banners,thumbnails}/<id>.webp
 *   apps/web/src/lib/presets.ts                       (the list the pickers show)
 *
 * Everything is drawn here (shapes + lucide icons, ISC) with the Outfit font (SIL OFL 1.1,
 * see OFL.txt), so the images carry no third-party photo licences.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as Icons from 'lucide-react';
import puppeteer from 'puppeteer-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const web = path.resolve(here, '../..');
const outDir = path.join(web, 'public/presets');
const CHROME =
  process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

/* ------------------------------------------------------------------ helpers */

/** Small deterministic RNG so every run draws the same pictures. */
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const svg = (w, h, body, defs = '') =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs>${defs}</defs>${body}</svg>`;

const lin = (id, stops, x2 = 0, y2 = 1) =>
  `<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}">${stops
    .map(([o, c, a = 1]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`)
    .join('')}</linearGradient>`;

const blur = (id, sd) =>
  `<filter id="${id}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${sd}"/></filter>`;

/** A lucide icon as an SVG fragment placed at (x, y). */
function icon(name, x, y, size, color = '#fff', stroke = 1.6) {
  const C = Icons[name];
  if (!C) throw new Error(`Unknown icon ${name}`);
  return renderToStaticMarkup(createElement(C, { size, color, strokeWidth: stroke })).replace(
    '<svg ',
    `<svg x="${x}" y="${y}" `
  );
}

/** A smooth closed wave across the full width, filled down to the bottom. */
function wave(w, h, baseY, amp, waves, phase, color, opacity = 1) {
  const pts = [];
  const steps = 64;
  for (let i = 0; i <= steps; i++) {
    const x = (i / steps) * w;
    const y = baseY + Math.sin((i / steps) * Math.PI * 2 * waves + phase) * amp;
    pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return `<path d="M0,${h} L${pts.join(' L')} L${w},${h} Z" fill="${color}" opacity="${opacity}"/>`;
}

const stars = (r, w, h, n, maxY = h, color = '#fff') =>
  Array.from({ length: n }, () => {
    const x = r() * w;
    const y = r() * maxY;
    const s = 0.8 + r() * 2.2;
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${s.toFixed(2)}" fill="${color}" opacity="${(0.35 + r() * 0.6).toFixed(2)}"/>`;
  }).join('');

/* ------------------------------------------------------------------ avatars */

// Cute "mochi" buddies: a soft body, a face, and one or two accessories.
const AVATARS = [
  {
    id: 'mochi',
    label: 'Mochi',
    bg: '#ffe4ec',
    body: '#ff9eb8',
    ears: 'cat',
    eyes: 'dot',
    mouth: 'smile',
    extra: 'blush'
  },
  {
    id: 'kuma',
    label: 'Kuma',
    bg: '#fdebd3',
    body: '#c98a5b',
    ears: 'bear',
    eyes: 'dot',
    mouth: 'w',
    extra: 'none'
  },
  {
    id: 'boba',
    label: 'Boba',
    bg: '#e8e2ff',
    body: '#a98bff',
    ears: 'none',
    eyes: 'happy',
    mouth: 'open',
    extra: 'headphones'
  },
  {
    id: 'sprout',
    label: 'Sprout',
    bg: '#dff7e8',
    body: '#6fd59a',
    ears: 'leaf',
    eyes: 'dot',
    mouth: 'smile',
    extra: 'none'
  },
  {
    id: 'byte',
    label: 'Byte',
    bg: '#dcefff',
    body: '#6cb6ff',
    ears: 'antenna',
    eyes: 'dot',
    mouth: 'o',
    extra: 'glasses'
  },
  {
    id: 'bun',
    label: 'Bun',
    bg: '#fff1d6',
    body: '#ffd27a',
    ears: 'bunny',
    eyes: 'dot',
    mouth: 'w',
    extra: 'blush'
  },
  {
    id: 'neko',
    label: 'Neko',
    bg: '#2a2a33',
    body: '#f4f4f5',
    ears: 'cat',
    eyes: 'wink',
    mouth: 'w',
    extra: 'blush'
  },
  {
    id: 'nova',
    label: 'Nova',
    bg: '#1d1b33',
    body: '#5fe0bf',
    ears: 'antenna',
    eyes: 'happy',
    mouth: 'smile',
    extra: 'star'
  },
  {
    id: 'peach',
    label: 'Peach',
    bg: '#ffe9de',
    body: '#ffab8a',
    ears: 'leaf',
    eyes: 'dot',
    mouth: 'open',
    extra: 'blush'
  },
  {
    id: 'luna',
    label: 'Luna',
    bg: '#e5e1f7',
    body: '#8b84d7',
    ears: 'bunny',
    eyes: 'happy',
    mouth: 'smile',
    extra: 'bow'
  },
  {
    id: 'ziggy',
    label: 'Ziggy',
    bg: '#fff6c9',
    body: '#ffcf3f',
    ears: 'none',
    eyes: 'dot',
    mouth: 'open',
    extra: 'cap'
  },
  {
    id: 'mint',
    label: 'Mint',
    bg: '#d9f6ef',
    body: '#3ecfab',
    ears: 'bear',
    eyes: 'dot',
    mouth: 'smile',
    extra: 'headphones'
  },
  {
    id: 'echo',
    label: 'Echo',
    bg: '#232a36',
    body: '#ff8fab',
    ears: 'none',
    eyes: 'dot',
    mouth: 'o',
    extra: 'beanie'
  },
  {
    id: 'taco',
    label: 'Taco',
    bg: '#ffeccc',
    body: '#f2a541',
    ears: 'cat',
    eyes: 'happy',
    mouth: 'open',
    extra: 'none'
  },
  {
    id: 'pixel',
    label: 'Pixel',
    bg: '#e2f3ff',
    body: '#4f8cff',
    ears: 'none',
    eyes: 'dot',
    mouth: 'smile',
    extra: 'glasses'
  },
  {
    id: 'fizz',
    label: 'Fizz',
    bg: '#fde2ff',
    body: '#e07bf0',
    ears: 'antenna',
    eyes: 'wink',
    mouth: 'open',
    extra: 'bow'
  }
];

const darken = (hex, f = 0.78) => {
  const n = Number.parseInt(hex.slice(1), 16);
  const c = (v) => Math.max(0, Math.min(255, Math.round(v * f)));
  return `#${[n >> 16, (n >> 8) & 255, n & 255].map((v) => c(v).toString(16).padStart(2, '0')).join('')}`;
};

function avatar(a) {
  const ink = '#2b2530';
  const shade = darken(a.body);
  const body =
    'M100 330 C100 205 172 128 256 128 C340 128 412 205 412 330 C412 430 344 482 256 482 C168 482 100 430 100 330 Z';
  const ears = {
    none: '',
    cat: `<path d="M128 214 L146 104 L226 168 Z" fill="${a.body}"/><path d="M384 214 L366 104 L286 168 Z" fill="${a.body}"/><path d="M150 180 L158 132 L196 164 Z" fill="${shade}" opacity=".45"/><path d="M362 180 L354 132 L316 164 Z" fill="${shade}" opacity=".45"/>`,
    bear: `<circle cx="150" cy="170" r="52" fill="${a.body}"/><circle cx="362" cy="170" r="52" fill="${a.body}"/><circle cx="150" cy="170" r="26" fill="${shade}" opacity=".45"/><circle cx="362" cy="170" r="26" fill="${shade}" opacity=".45"/>`,
    bunny: `<ellipse cx="196" cy="98" rx="34" ry="92" fill="${a.body}" transform="rotate(-12 196 98)"/><ellipse cx="316" cy="98" rx="34" ry="92" fill="${a.body}" transform="rotate(12 316 98)"/><ellipse cx="196" cy="104" rx="15" ry="62" fill="#ffffff" opacity=".45" transform="rotate(-12 196 104)"/><ellipse cx="316" cy="104" rx="15" ry="62" fill="#ffffff" opacity=".45" transform="rotate(12 316 104)"/>`,
    leaf: `<path d="M256 140 C256 110 262 92 274 78" stroke="${darken('#4caf50', 0.9)}" stroke-width="8" fill="none" stroke-linecap="round"/><path d="M272 82 C300 46 352 50 368 60 C352 98 304 108 272 82 Z" fill="#5cc46b"/><path d="M272 82 C244 54 204 60 192 70 C208 100 248 104 272 82 Z" fill="#7bd889"/>`,
    antenna: `<path d="M256 132 L256 70" stroke="${ink}" stroke-width="8" stroke-linecap="round"/><circle cx="256" cy="62" r="18" fill="#ffd166"/><circle cx="250" cy="56" r="5" fill="#fff" opacity=".8"/>`
  }[a.ears];
  const eye = (x, kind) =>
    kind === 'happy'
      ? `<path d="M${x - 20} 304 Q${x} 280 ${x + 20} 304" stroke="${ink}" stroke-width="9" fill="none" stroke-linecap="round"/>`
      : `<ellipse cx="${x}" cy="300" rx="15" ry="19" fill="${ink}"/><circle cx="${x + 5}" cy="292" r="5.5" fill="#fff"/>`;
  const eyes =
    a.eyes === 'wink'
      ? eye(204, 'dot') + eye(308, 'happy')
      : eye(204, a.eyes === 'happy' ? 'happy' : 'dot') +
        eye(308, a.eyes === 'happy' ? 'happy' : 'dot');
  const mouth = {
    smile: `<path d="M234 344 Q256 366 278 344" stroke="${ink}" stroke-width="8" fill="none" stroke-linecap="round"/>`,
    w: `<path d="M228 342 Q242 360 256 344 Q270 360 284 342" stroke="${ink}" stroke-width="8" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`,
    o: `<ellipse cx="256" cy="352" rx="13" ry="15" fill="${ink}"/>`,
    open: `<path d="M228 340 Q256 340 284 340 Q282 386 256 386 Q230 386 228 340 Z" fill="${ink}"/><path d="M240 372 Q256 360 272 372 Q266 384 256 384 Q246 384 240 372 Z" fill="#ff6f91"/>`
  }[a.mouth];
  const cheeks = `<ellipse cx="166" cy="344" rx="24" ry="14" fill="#ff6f91" opacity=".32"/><ellipse cx="346" cy="344" rx="24" ry="14" fill="#ff6f91" opacity=".32"/>`;
  const extras = {
    none: '',
    blush: '',
    headphones: `<path d="M118 300 C118 150 394 150 394 300" stroke="${ink}" stroke-width="20" fill="none" stroke-linecap="round"/><rect x="88" y="270" width="54" height="92" rx="24" fill="${ink}"/><rect x="370" y="270" width="54" height="92" rx="24" fill="${ink}"/><rect x="98" y="284" width="20" height="64" rx="10" fill="#5fe0bf"/><rect x="394" y="284" width="20" height="64" rx="10" fill="#5fe0bf"/>`,
    glasses: `<circle cx="204" cy="300" r="40" fill="#ffffff" fill-opacity=".18" stroke="${ink}" stroke-width="9"/><circle cx="308" cy="300" r="40" fill="#ffffff" fill-opacity=".18" stroke="${ink}" stroke-width="9"/><path d="M244 300 Q256 290 268 300" stroke="${ink}" stroke-width="9" fill="none"/>`,
    star: `<path d="M370 150 l14 30 33 4 -24 23 6 33 -29 -16 -29 16 6 -33 -24 -23 33 -4 Z" fill="#ffd166"/>`,
    bow: `<path d="M330 172 L376 146 L380 206 Z" fill="#ff5d8f"/><path d="M330 172 L284 146 L280 206 Z" fill="#ff5d8f"/><circle cx="330" cy="176" r="14" fill="#ff8fab"/>`,
    cap: `<path d="M140 214 C150 132 362 132 372 214 Z" fill="#ef476f"/><path d="M360 206 C400 204 440 214 452 226 C420 234 380 232 352 224 Z" fill="#c9184a"/><circle cx="256" cy="140" r="12" fill="#c9184a"/>`,
    beanie: `<path d="M118 232 C118 110 394 110 394 232 Z" fill="#5fe0bf"/><rect x="104" y="214" width="304" height="44" rx="22" fill="#3cbf9e"/><circle cx="256" cy="98" r="26" fill="#ffffff"/>`
  }[a.extra];
  const bubbles =
    `<circle cx="70" cy="90" r="16" fill="#ffffff" opacity=".45"/><circle cx="452" cy="420" r="22" fill="#ffffff" opacity=".35"/>` +
    `<circle cx="430" cy="86" r="8" fill="#ffffff" opacity=".5"/>`;
  return svg(
    512,
    512,
    `<rect width="512" height="512" fill="${a.bg}"/>${bubbles}${ears}<path d="${body}" fill="${a.body}"/>` +
      `<path d="M140 400 C170 460 342 460 372 400 C350 446 162 446 140 400 Z" fill="${shade}" opacity=".25"/>` +
      `<ellipse cx="200" cy="200" rx="46" ry="22" fill="#ffffff" opacity=".28" transform="rotate(-24 200 200)"/>` +
      `${a.extra !== 'beanie' && a.extra !== 'cap' ? '' : ''}${eyes}${cheeks}${mouth}${extras}`
  );
}

/* ------------------------------------------------------------------ banners */

const BW = 2560;
const BH = 420;

const BANNERS = [
  {
    id: 'aurora',
    label: 'Aurora',
    draw: () => {
      const r = rng(11);
      return svg(
        BW,
        BH,
        `<rect width="${BW}" height="${BH}" fill="url(#g)"/>${stars(r, BW, BH, 140, 260)}` +
          `<g filter="url(#b)">${wave(BW, BH, 190, 60, 1.6, 0.4, '#5fe0bf', 0.55)}${wave(BW, BH, 250, 70, 1.2, 2.1, '#7c6cff', 0.45)}${wave(BW, BH, 300, 50, 2.1, 1.2, '#2ec4b6', 0.5)}</g>` +
          wave(BW, BH, 360, 18, 3, 0.5, '#0b1110', 0.9),
        lin('g', [
          [0, '#090d14'],
          [1, '#10201c']
        ]) + blur('b', 38)
      );
    }
  },
  {
    id: 'sunset-dunes',
    label: 'Sunset dunes',
    draw: () =>
      svg(
        BW,
        BH,
        `<rect width="${BW}" height="${BH}" fill="url(#g)"/><circle cx="1720" cy="250" r="120" fill="#ffe29a"/><circle cx="1720" cy="250" r="170" fill="#ffe29a" opacity=".2"/>` +
          wave(BW, BH, 250, 34, 1.3, 0.7, '#f28482', 0.9) +
          wave(BW, BH, 300, 30, 1.7, 2.4, '#c06c84', 0.95) +
          wave(BW, BH, 350, 22, 2.2, 1.1, '#6c5b7b', 1),
        lin('g', [
          [0, '#ffd3a5'],
          [0.55, '#fd9f8b'],
          [1, '#c56d93']
        ])
      )
  },
  {
    id: 'night-city',
    label: 'Night city',
    draw: () => {
      const r = rng(7);
      let x = 0;
      let city = '';
      while (x < BW) {
        const w = 70 + r() * 120;
        const h = 90 + r() * 230;
        const top = BH - h;
        city += `<rect x="${x.toFixed(0)}" y="${top.toFixed(0)}" width="${w.toFixed(0)}" height="${h.toFixed(0)}" fill="#151a2e"/>`;
        for (let wy = top + 18; wy < BH - 14; wy += 26)
          for (let wx = x + 14; wx < x + w - 14; wx += 24)
            if (r() > 0.62)
              city += `<rect x="${wx.toFixed(0)}" y="${wy.toFixed(0)}" width="10" height="13" rx="2" fill="${r() > 0.5 ? '#ffd166' : '#5fe0bf'}" opacity="${(0.55 + r() * 0.45).toFixed(2)}"/>`;
        x += w + 8;
      }
      return svg(
        BW,
        BH,
        `<rect width="${BW}" height="${BH}" fill="url(#g)"/>${stars(r, BW, BH, 120, 200)}<circle cx="420" cy="110" r="86" fill="#fff3c4" opacity=".12"/><circle cx="420" cy="110" r="50" fill="#fff3c4"/><circle cx="404" cy="98" r="9" fill="#efe2a8"/><circle cx="436" cy="124" r="6" fill="#efe2a8"/>${city}`,
        lin('g', [
          [0, '#0b1026'],
          [1, '#2a2f5b']
        ])
      );
    }
  },
  {
    id: 'ocean',
    label: 'Ocean breeze',
    draw: () =>
      svg(
        BW,
        BH,
        `<rect width="${BW}" height="${BH}" fill="url(#g)"/><circle cx="2100" cy="120" r="70" fill="#fff8e1"/>` +
          wave(BW, BH, 230, 16, 4, 0.2, '#8ecae6', 1) +
          wave(BW, BH, 270, 18, 3.2, 1.4, '#48a9d6', 1) +
          wave(BW, BH, 320, 20, 2.6, 2.6, '#1f7ab8', 1) +
          wave(BW, BH, 370, 16, 3.6, 0.9, '#125a91', 1),
        lin('g', [
          [0, '#bfe7ff'],
          [1, '#f1fbff']
        ])
      )
  },
  {
    id: 'mountains',
    label: 'Mountains',
    draw: () => {
      const peaks = (base, h, n, color, seed) => {
        const r = rng(seed);
        let d = `M0 ${BH} L0 ${base}`;
        const step = BW / n;
        for (let i = 0; i <= n; i++) {
          d += ` L${(i * step + step / 2).toFixed(0)} ${(base - h * (0.5 + r() * 0.5)).toFixed(0)} L${((i + 1) * step).toFixed(0)} ${base}`;
        }
        return `<path d="${d} L${BW} ${BH} Z" fill="${color}"/>`;
      };
      return svg(
        BW,
        BH,
        `<rect width="${BW}" height="${BH}" fill="url(#g)"/><circle cx="1280" cy="210" r="90" fill="#ffe8b6"/>` +
          peaks(300, 200, 7, '#7fb7a9', 3) +
          peaks(350, 170, 10, '#4c8b80', 5) +
          peaks(400, 130, 14, '#2c5d57', 9),
        lin('g', [
          [0, '#fbd7c0'],
          [1, '#d9eee8']
        ])
      );
    }
  },
  {
    id: 'synthwave',
    label: 'Synthwave',
    draw: () => {
      let grid = '';
      for (let i = -24; i <= 24; i++)
        grid += `<line x1="${1280 + i * 60}" y1="260" x2="${1280 + i * 240}" y2="${BH}" stroke="#ff4fd8" stroke-width="2" opacity=".55"/>`;
      for (let k = 0; k < 7; k++) {
        const y = 260 + Math.pow(k / 6, 1.8) * 160;
        grid += `<line x1="0" y1="${y.toFixed(0)}" x2="${BW}" y2="${y.toFixed(0)}" stroke="#ff4fd8" stroke-width="2" opacity=".55"/>`;
      }
      // Horizontal cuts through the lower half of the sun (a mask, so they stay inside it).
      const bands = [196, 214, 230, 244]
        .map((y, i) => `<rect x="1100" y="${y}" width="360" height="${4 + i * 2}" fill="#000"/>`)
        .join('');
      return svg(
        BW,
        BH,
        `<rect width="${BW}" height="${BH}" fill="url(#g)"/>${stars(rng(4), BW, BH, 90, 200)}<circle cx="1280" cy="190" r="150" fill="url(#s)" mask="url(#sun)"/><rect y="260" width="${BW}" height="160" fill="#1a0b2e"/>${grid}`,
        lin('g', [
          [0, '#120626'],
          [1, '#3a0d5c']
        ]) +
          lin('s', [
            [0, '#ffe066'],
            [0.6, '#ff7aa8'],
            [1, '#c13cff']
          ]) +
          `<mask id="sun"><rect width="${BW}" height="${BH}" fill="#fff"/>${bands}</mask>`
      );
    }
  },
  {
    id: 'confetti',
    label: 'Confetti',
    draw: () => {
      const r = rng(21);
      const colors = ['#5fe0bf', '#ff8fab', '#ffd166', '#7c6cff', '#6cb6ff', '#ff9f68'];
      const bits = Array.from({ length: 170 }, () => {
        const x = r() * BW;
        const y = r() * BH;
        const c = colors[Math.floor(r() * colors.length)];
        const rot = Math.floor(r() * 180);
        const t = r();
        return t < 0.4
          ? `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${(5 + r() * 9).toFixed(1)}" fill="${c}"/>`
          : t < 0.8
            ? `<rect x="${x.toFixed(0)}" y="${y.toFixed(0)}" width="${(10 + r() * 18).toFixed(0)}" height="8" rx="4" fill="${c}" transform="rotate(${rot} ${x.toFixed(0)} ${y.toFixed(0)})"/>`
            : `<path d="M${x.toFixed(0)} ${y.toFixed(0)} l12 20 -24 0 Z" fill="${c}" transform="rotate(${rot} ${x.toFixed(0)} ${y.toFixed(0)})"/>`;
      }).join('');
      return svg(BW, BH, `<rect width="${BW}" height="${BH}" fill="#fff7ec"/>${bits}`);
    }
  },
  {
    id: 'pastel-blobs',
    label: 'Pastel blobs',
    draw: () =>
      svg(
        BW,
        BH,
        `<rect width="${BW}" height="${BH}" fill="#f3efff"/><g filter="url(#b)">` +
          `<circle cx="300" cy="120" r="220" fill="#ffc8dd"/><circle cx="950" cy="380" r="260" fill="#bde0fe"/>` +
          `<circle cx="1550" cy="60" r="240" fill="#cdb4db"/><circle cx="2150" cy="330" r="260" fill="#b9fbc0"/>` +
          `<circle cx="2520" cy="40" r="180" fill="#ffd6a5"/></g>`,
        blur('b', 70)
      )
  },
  {
    id: 'low-poly',
    label: 'Low poly',
    draw: () => {
      const r = rng(17);
      const cols = 26;
      const rows = 5;
      const cw = BW / cols;
      const rh = BH / rows;
      const pt = (i, j) => [
        i * cw + (i > 0 && i < cols ? (r() - 0.5) * cw * 0.6 : 0),
        j * rh + (j > 0 && j < rows ? (r() - 0.5) * rh * 0.6 : 0)
      ];
      const P = [];
      for (let j = 0; j <= rows; j++) {
        P[j] = [];
        for (let i = 0; i <= cols; i++) P[j][i] = pt(i, j);
      }
      const shade = (x, y) => {
        const t = Math.min(
          1,
          Math.max(0, (x / BW) * 0.8 + (1 - y / BH) * 0.3 + (r() - 0.5) * 0.12)
        );
        const a = [20, 24, 28];
        const b = [53, 180, 150];
        return `rgb(${a.map((v, k) => Math.round(v + (b[k] - v) * t * t)).join(',')})`;
      };
      let tris = '';
      for (let j = 0; j < rows; j++)
        for (let i = 0; i < cols; i++) {
          const [a, b, c, d] = [P[j][i], P[j][i + 1], P[j + 1][i], P[j + 1][i + 1]];
          for (const [p, q, s] of [
            [a, b, c],
            [b, d, c]
          ]) {
            const cx = (p[0] + q[0] + s[0]) / 3;
            const cy = (p[1] + q[1] + s[1]) / 3;
            tris += `<path d="M${p[0].toFixed(1)} ${p[1].toFixed(1)} L${q[0].toFixed(1)} ${q[1].toFixed(1)} L${s[0].toFixed(1)} ${s[1].toFixed(1)} Z" fill="${shade(cx, cy)}" stroke="${shade(cx, cy)}" stroke-width="1"/>`;
          }
        }
      return svg(BW, BH, tris);
    }
  },
  {
    id: 'space',
    label: 'Deep space',
    draw: () =>
      svg(
        BW,
        BH,
        `<rect width="${BW}" height="${BH}" fill="url(#g)"/>${stars(rng(29), BW, BH, 260)}` +
          `<g filter="url(#b)"><ellipse cx="900" cy="210" rx="520" ry="110" fill="#7c6cff" opacity=".28"/><ellipse cx="1700" cy="170" rx="420" ry="90" fill="#ff8fab" opacity=".18"/></g>` +
          `<circle cx="2050" cy="230" r="120" fill="url(#p)"/><ellipse cx="2050" cy="236" rx="210" ry="38" fill="none" stroke="#ffd6a5" stroke-width="10" opacity=".85" transform="rotate(-14 2050 236)"/>` +
          `<circle cx="1830" cy="110" r="26" fill="#cdd6f4"/>`,
        lin('g', [
          [0, '#05060f'],
          [1, '#15153a']
        ]) +
          lin(
            'p',
            [
              [0, '#ffb385'],
              [1, '#c85a7c']
            ],
            1,
            1
          ) +
          blur('b', 50)
      )
  }
];

/* --------------------------------------------------------------- thumbnails */

const TW = 1280;
const TH = 720;

const THUMBNAILS = [
  {
    id: 'gaming',
    label: 'Gaming',
    icon: 'Gamepad2',
    from: '#3a0ca3',
    to: '#7209b7',
    accent: '#4cc9f0',
    pattern: 'dots'
  },
  {
    id: 'music',
    label: 'Music',
    icon: 'Music',
    from: '#f72585',
    to: '#7209b7',
    accent: '#ffd166',
    pattern: 'waves'
  },
  {
    id: 'coding',
    label: 'Coding',
    icon: 'Code',
    from: '#0b1f1a',
    to: '#145c4b',
    accent: '#5fe0bf',
    pattern: 'grid'
  },
  {
    id: 'just-chatting',
    label: 'Just chatting',
    icon: 'MessagesSquare',
    from: '#ff9a8b',
    to: '#ff6a88',
    accent: '#fff3b0',
    pattern: 'bubbles'
  },
  {
    id: 'art',
    label: 'Art & design',
    icon: 'Palette',
    from: '#ffd166',
    to: '#ef476f',
    accent: '#ffffff',
    pattern: 'blobs'
  },
  {
    id: 'study',
    label: 'Study with me',
    icon: 'BookOpen',
    from: '#355070',
    to: '#6d597a',
    accent: '#eaac8b',
    pattern: 'dots'
  },
  {
    id: 'sports',
    label: 'Sports',
    icon: 'Trophy',
    from: '#06d6a0',
    to: '#118ab2',
    accent: '#ffd166',
    pattern: 'stripes'
  },
  {
    id: 'science',
    label: 'Science',
    icon: 'FlaskConical',
    from: '#4361ee',
    to: '#3a0ca3',
    accent: '#80ffdb',
    pattern: 'grid'
  },
  {
    id: 'talk-show',
    label: 'Talk show',
    icon: 'Mic',
    from: '#2b2d42',
    to: '#8d0801',
    accent: '#ffb703',
    pattern: 'stripes'
  },
  {
    id: 'qa',
    label: 'Q&A',
    icon: 'CircleHelp',
    from: '#5fe0bf',
    to: '#2a9d8f',
    accent: '#ffffff',
    pattern: 'bubbles'
  },
  {
    id: 'starting-soon',
    label: 'Starting soon',
    icon: 'Clock',
    from: '#141416',
    to: '#2a2a31',
    accent: '#5fe0bf',
    pattern: 'waves'
  },
  {
    id: 'chill',
    label: 'Chill stream',
    icon: 'Coffee',
    from: '#a26769',
    to: '#582c4d',
    accent: '#ffd6a5',
    pattern: 'blobs'
  }
];

function pattern(kind, accent, seed) {
  const r = rng(seed);
  switch (kind) {
    case 'dots': {
      let d = '';
      for (let y = 40; y < TH; y += 56)
        for (let x = 40 + ((y / 56) % 2) * 28; x < TW; x += 56)
          d += `<circle cx="${x}" cy="${y}" r="4" fill="${accent}" opacity=".16"/>`;
      return d;
    }
    case 'grid': {
      let d = '';
      for (let x = 0; x <= TW; x += 64)
        d += `<line x1="${x}" y1="0" x2="${x}" y2="${TH}" stroke="${accent}" stroke-opacity=".08" stroke-width="2"/>`;
      for (let y = 0; y <= TH; y += 64)
        d += `<line x1="0" y1="${y}" x2="${TW}" y2="${y}" stroke="${accent}" stroke-opacity=".08" stroke-width="2"/>`;
      return d;
    }
    case 'stripes': {
      let d = '';
      for (let x = -TH; x < TW; x += 90)
        d += `<line x1="${x}" y1="${TH}" x2="${x + TH}" y2="0" stroke="${accent}" stroke-opacity=".08" stroke-width="28"/>`;
      return d;
    }
    case 'waves':
      return (
        wave(TW, TH, 560, 26, 2, 0.3, accent, 0.12) +
        wave(TW, TH, 610, 22, 2.6, 1.8, accent, 0.12) +
        wave(TW, TH, 660, 18, 3, 0.9, accent, 0.14)
      );
    case 'bubbles':
      return Array.from({ length: 16 }, () => {
        const x = r() * TW;
        const y = r() * TH;
        return `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${(20 + r() * 60).toFixed(0)}" fill="${accent}" opacity="${(0.06 + r() * 0.1).toFixed(2)}"/>`;
      }).join('');
    case 'blobs':
      return `<g filter="url(#tb)"><circle cx="160" cy="140" r="200" fill="${accent}" opacity=".25"/><circle cx="1140" cy="600" r="240" fill="${accent}" opacity=".22"/><circle cx="1100" cy="80" r="120" fill="#ffffff" opacity=".12"/></g>`;
    default:
      return '';
  }
}

function thumbnail(t, i) {
  const sparkle = (x, y, s, o) =>
    `<path d="M${x} ${y - s} Q${x} ${y} ${x + s} ${y} Q${x} ${y} ${x} ${y + s} Q${x} ${y} ${x - s} ${y} Q${x} ${y} ${x} ${y - s} Z" fill="#ffffff" opacity="${o}"/>`;
  return svg(
    TW,
    TH,
    `<rect width="${TW}" height="${TH}" fill="url(#tg)"/>${pattern(t.pattern, t.accent, 100 + i)}` +
      `<circle cx="640" cy="290" r="176" fill="#ffffff" opacity=".1"/>` +
      `<circle cx="640" cy="290" r="140" fill="#ffffff" opacity=".14"/>` +
      `<circle cx="640" cy="290" r="140" fill="none" stroke="${t.accent}" stroke-width="5" opacity=".8"/>` +
      icon(t.icon, 640 - 84, 290 - 84, 168, '#ffffff', 1.7) +
      sparkle(860, 150, 26, 0.85) +
      sparkle(420, 420, 16, 0.6) +
      sparkle(900, 420, 12, 0.5) +
      `<text x="640" y="590" text-anchor="middle" font-family="Outfit" font-weight="700" font-size="86" letter-spacing="-1.5" fill="#ffffff">${t.label.replace('&', '&amp;')}</text>`,
    lin(
      'tg',
      [
        [0, t.from],
        [1, t.to]
      ],
      1,
      1
    ) + blur('tb', 60)
  );
}

/* ------------------------------------------------------------------ render */

async function main() {
  const font = (await readFile(path.join(here, 'Outfit-latin.woff2'))).toString('base64');
  const fontCss = `@font-face{font-family:Outfit;font-weight:100 900;src:url(data:font/woff2;base64,${font}) format('woff2');}`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true });
  const page = await browser.newPage();

  const render = async (markup, w, h, file, quality) => {
    await page.setViewport({ width: w, height: h, deviceScaleFactor: 1 });
    await page.setContent(
      `<!doctype html><html><head><style>${fontCss}html,body{margin:0;background:transparent}svg{display:block}</style></head><body>${markup}</body></html>`,
      { waitUntil: 'load' }
    );
    await page.evaluate(() => document.fonts.ready);
    await mkdir(path.dirname(file), { recursive: true });
    await page.screenshot({
      path: file,
      type: 'webp',
      quality,
      clip: { x: 0, y: 0, width: w, height: h }
    });
  };

  for (const a of AVATARS)
    await render(avatar(a), 512, 512, path.join(outDir, 'avatars', `${a.id}.webp`), 90);
  for (const b of BANNERS)
    await render(b.draw(), BW, BH, path.join(outDir, 'banners', `${b.id}.webp`), 86);
  for (const [i, t] of THUMBNAILS.entries())
    await render(thumbnail(t, i), TW, TH, path.join(outDir, 'thumbnails', `${t.id}.webp`), 86);
  await browser.close();

  const list = (items, dir) =>
    items
      .map((x) => `  { id: '${x.id}', label: '${x.label}', src: '/presets/${dir}/${x.id}.webp' }`)
      .join(',\n');
  await writeFile(
    path.join(web, 'src/lib/presets.ts'),
    `// Generated by apps/web/scripts/presets/generate.mjs. Do not edit by hand.

export interface ImagePreset {
  id: string;
  label: string;
  /** Public path of the WebP image. */
  src: string;
}

export const AVATAR_PRESETS: ImagePreset[] = [
${list(AVATARS, 'avatars')}
];

export const BANNER_PRESETS: ImagePreset[] = [
${list(BANNERS, 'banners')}
];

export const THUMBNAIL_PRESETS: ImagePreset[] = [
${list(THUMBNAILS, 'thumbnails')}
];
`
  );
  console.log(
    `Rendered ${AVATARS.length} avatars, ${BANNERS.length} banners and ${THUMBNAILS.length} thumbnails into ${path.relative(process.cwd(), outDir)}`
  );
}

await main();
