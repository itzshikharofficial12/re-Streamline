'use client';

/** Analytics charts (Recharts): responsive, with tooltips, themed by the app's CSS tokens. */
import {
  Area,
  AreaChart,
  Bar,
  BarChart as RBarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';

export interface Point {
  label: string;
  value: number;
}

const HEIGHT = 230;
const AXIS = { fontSize: 11.5, fill: 'var(--text-subtle)' };

const fmt = (n: number) =>
  n >= 1_000_000
    ? `${(n / 1_000_000).toFixed(1)}M`
    : n >= 1000
      ? `${(n / 1000).toFixed(1)}k`
      : `${n}`;

function ChartTooltip({
  active,
  payload,
  label,
  unit
}: {
  active?: boolean;
  payload?: { value: number }[];
  label?: string;
  unit?: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="sl-chart-tip">
      <span>{label}</span>
      <b>
        {payload[0].value.toLocaleString()}
        {unit ? ` ${unit}` : ''}
      </b>
    </div>
  );
}

function Empty({ height = HEIGHT }: { height?: number }) {
  return (
    <div className="sl-chart-empty" style={{ height }}>
      No data yet.
    </div>
  );
}

export function LineChart({
  points,
  color = 'var(--primary)',
  id,
  unit,
  height = HEIGHT
}: {
  points: Point[];
  color?: string;
  id: string;
  /** Shown after the value in the tooltip, e.g. "viewers". */
  unit?: string;
  height?: number;
}) {
  if (points.length === 0) return <Empty height={height} />;
  return (
    <div role="img" aria-label={`Line chart${unit ? ` of ${unit}` : ''}`}>
      <ResponsiveContainer width="100%" height={height}>
        <AreaChart data={points} margin={{ top: 10, right: 8, bottom: 0, left: -12 }}>
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={color} stopOpacity={0.28} />
              <stop offset="1" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="var(--border)" strokeDasharray="3 4" vertical={false} />
          <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} minTickGap={24} />
          <YAxis
            tick={AXIS}
            tickLine={false}
            axisLine={false}
            tickFormatter={fmt}
            allowDecimals={false}
            width={44}
          />
          <Tooltip
            content={<ChartTooltip unit={unit} />}
            cursor={{ stroke: 'var(--border-strong)' }}
          />
          <Area
            type="monotone"
            dataKey="value"
            stroke={color}
            strokeWidth={2.4}
            fill={`url(#${id})`}
            activeDot={{ r: 4.5, strokeWidth: 2, stroke: color, fill: 'var(--card)' }}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function BarChart({
  points,
  color = 'var(--lav)',
  unit,
  height = HEIGHT
}: {
  points: Point[];
  color?: string;
  unit?: string;
  height?: number;
}) {
  if (points.length === 0) return <Empty height={height} />;
  return (
    <div role="img" aria-label={`Bar chart${unit ? ` of ${unit}` : ''}`}>
      <ResponsiveContainer width="100%" height={height}>
        <RBarChart data={points} margin={{ top: 10, right: 8, bottom: 0, left: -12 }}>
          <CartesianGrid stroke="var(--border)" strokeDasharray="3 4" vertical={false} />
          <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} minTickGap={16} />
          <YAxis
            tick={AXIS}
            tickLine={false}
            axisLine={false}
            tickFormatter={fmt}
            allowDecimals={false}
            width={44}
          />
          <Tooltip content={<ChartTooltip unit={unit} />} cursor={{ fill: 'var(--hover)' }} />
          <Bar
            dataKey="value"
            fill={color}
            radius={[5, 5, 0, 0]}
            maxBarSize={28}
            isAnimationActive={false}
          />
        </RBarChart>
      </ResponsiveContainer>
    </div>
  );
}
