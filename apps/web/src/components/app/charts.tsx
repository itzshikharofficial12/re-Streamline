'use client';

/** Small dependency-free SVG charts for analytics, rendered at the container's pixel width. */
import { useEffect, useRef, useState } from 'react';

export interface Point {
  label: string;
  value: number;
}

const H = 220;
const PAD = { top: 18, right: 16, bottom: 28, left: 40 };

/** Tracks the rendered width so text keeps a constant size at any card width. */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setWidth(Math.max(240, Math.round(el.getBoundingClientRect().width)));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, width };
}

function scale(points: Point[], W: number) {
  const max = Math.max(1, ...points.map((p) => p.value));
  const nice = max <= 5 ? 5 : Math.ceil(max / 5) * 5;
  const x = (i: number) =>
    PAD.left + (points.length <= 1 ? 0 : (i * (W - PAD.left - PAD.right)) / (points.length - 1));
  const y = (v: number) => H - PAD.bottom - (v / nice) * (H - PAD.top - PAD.bottom);
  return { nice, x, y };
}

function ticks(points: Point[], x: (i: number) => number, W: number) {
  if (points.length === 0) return [];
  const count = Math.max(2, Math.floor(W / 110));
  const step = Math.max(1, Math.ceil(points.length / count));
  return points
    .map((p, i) => ({ i, p }))
    .filter(({ i }) => i % step === 0 || i === points.length - 1)
    .map(({ i, p }) => ({ x: x(i), text: p.label }));
}

function Frame({
  W,
  nice,
  labels,
  label,
  children
}: {
  W: number;
  nice: number;
  labels: { x: number; text: string }[];
  label: string;
  children: React.ReactNode;
}) {
  return (
    <svg
      width={W}
      height={H}
      viewBox={`0 0 ${W} ${H}`}
      style={{ display: 'block' }}
      role="img"
      aria-label={label}
    >
      {[0, 0.5, 1].map((f) => {
        const yy = H - PAD.bottom - f * (H - PAD.top - PAD.bottom);
        return (
          <g key={f}>
            <line
              x1={PAD.left}
              x2={W - PAD.right}
              y1={yy}
              y2={yy}
              stroke="var(--border)"
              strokeDasharray="3 5"
            />
            <text
              x={PAD.left - 8}
              y={yy + 4}
              textAnchor="end"
              fontSize="11"
              fill="var(--text-subtle)"
            >
              {Math.round(nice * f)}
            </text>
          </g>
        );
      })}
      {labels.map((l, i) => (
        <text
          key={`${i}-${l.text}`}
          x={l.x}
          y={H - 8}
          textAnchor="middle"
          fontSize="11"
          fill="var(--text-subtle)"
        >
          {l.text}
        </text>
      ))}
      {children}
    </svg>
  );
}

export function LineChart({
  points,
  color = 'var(--primary)',
  id
}: {
  points: Point[];
  color?: string;
  id: string;
}) {
  const { ref, width: W } = useWidth();
  if (points.length === 0) return <p className="sl-muted">No data yet.</p>;
  const { nice, x, y } = scale(points, W);
  const d = points
    .map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.value).toFixed(1)}`)
    .join(' ');
  const peak = points.reduce((m, p, i) => (p.value > points[m].value ? i : m), 0);
  return (
    <div ref={ref}>
      <Frame W={W} nice={nice} labels={ticks(points, x, W)} label="Line chart">
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={color} stopOpacity="0.25" />
            <stop offset="1" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        <path
          d={`${d} L${x(points.length - 1)} ${H - PAD.bottom} L${x(0)} ${H - PAD.bottom}Z`}
          fill={`url(#${id})`}
        />
        <path d={d} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" />
        {points[peak].value > 0 && (
          <circle
            cx={x(peak)}
            cy={y(points[peak].value)}
            r="4.5"
            fill="var(--card)"
            stroke={color}
            strokeWidth="2.5"
          />
        )}
      </Frame>
    </div>
  );
}

export function BarChart({ points, color = 'var(--lav)' }: { points: Point[]; color?: string }) {
  const { ref, width: W } = useWidth();
  if (points.length === 0) return <p className="sl-muted">No data yet.</p>;
  const { nice, y } = scale(points, W);
  const slot = (W - PAD.left - PAD.right) / points.length;
  const bw = Math.max(2, Math.min(28, slot * 0.6));
  const cx = (i: number) => PAD.left + slot * i + slot / 2;
  return (
    <div ref={ref}>
      <Frame W={W} nice={nice} labels={ticks(points, cx, W)} label="Bar chart">
        {points.map((p, i) => (
          <rect
            key={`${p.label}-${i}`}
            x={cx(i) - bw / 2}
            y={y(p.value)}
            width={bw}
            height={Math.max(0, H - PAD.bottom - y(p.value))}
            rx="4"
            fill={color}
          >
            <title>{`${p.label}: ${p.value}`}</title>
          </rect>
        ))}
      </Frame>
    </div>
  );
}
