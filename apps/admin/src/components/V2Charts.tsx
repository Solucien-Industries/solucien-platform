import { useMemo, useState } from 'react';

export interface BarDatum {
  label: string;
  value: number;
}

export function V2BarChart({
  data,
  height = 220,
  format = (n: number) => String(n),
  axisFormat = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(Math.round(n))),
}: {
  data: BarDatum[];
  height?: number;
  format?: (n: number) => string;
  axisFormat?: (n: number) => string;
}) {
  const [hovered, setHovered] = useState<number | null>(null);
  const defaultIdx = useMemo(() => {
    for (let i = data.length - 1; i >= 0; i--) if (data[i]!.value > 0) return i;
    return Math.max(0, data.length - 1);
  }, [data]);
  const activeIdx = hovered ?? defaultIdx;

  const W = 640;
  const pad = { t: 28, r: 16, b: 30, l: 42 };
  const innerW = W - pad.l - pad.r;
  const innerH = height - pad.t - pad.b;
  const rawMax = Math.max(1, ...data.map((d) => d.value));
  // Round max cleanly so y-axis ticks read naturally
  const max = rawMax <= 4 ? 4 : rawMax <= 10 ? Math.ceil(rawMax / 2) * 2 : Math.ceil(rawMax / 4) * 4;
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  const slot = innerW / Math.max(1, data.length);
  const barW = Math.min(44, Math.max(10, slot * 0.62));

  return (
    <svg
      className="v2-bar-chart"
      viewBox={`0 0 ${W} ${height}`}
      role="img"
      aria-label="Bar chart"
      onMouseLeave={() => setHovered(null)}
    >
      {ticks.map((f) => {
        const y = pad.t + innerH * (1 - f);
        return (
          <g key={f}>
            <line
              x1={pad.l}
              x2={W - pad.r}
              y1={y}
              y2={y}
              stroke="var(--v2-grid)"
              strokeDasharray={f === 0 ? undefined : '0'}
              strokeWidth={f === 0 ? 1 : 0.75}
            />
            <text x={pad.l - 10} y={y + 3.5} textAnchor="end" className="v2-axis-label">
              {axisFormat(max * f)}
            </text>
          </g>
        );
      })}
      {data.map((d, i) => {
        const h = d.value > 0 ? Math.max(6, (innerH * d.value) / max) : 0;
        const x = pad.l + i * slot + (slot - barW) / 2;
        const y = pad.t + innerH - h;
        const isActive = i === activeIdx;
        const shortLabel = d.label.length >= 10 ? d.label.slice(5) : d.label;
        return (
          <g
            key={d.label}
            className="v2-bar-group"
            style={{ cursor: 'pointer' }}
            onMouseEnter={() => setHovered(i)}
          >
            <title>{`${d.label}: ${format(d.value)}`}</title>
            {/* Wide transparent hit target */}
            <rect x={pad.l + i * slot} y={pad.t} width={slot} height={innerH} fill="transparent" />
            <rect
              x={x}
              y={d.value > 0 ? y : pad.t + innerH - 2}
              width={barW}
              height={d.value > 0 ? h : 2}
              rx={Math.min(7, barW / 3)}
              className={isActive ? 'v2-bar-active' : 'v2-bar-rest'}
            />
            {isActive && (
              <text
                x={x + barW / 2}
                y={Math.max(14, (d.value > 0 ? y : pad.t + innerH) - 9)}
                textAnchor="middle"
                className="v2-bar-value"
              >
                {format(d.value)}
              </text>
            )}
            {(data.length <= 10 || i % 2 === 0 || i === data.length - 1) && (
              <text
                x={x + barW / 2}
                y={height - 10}
                textAnchor="middle"
                className={`v2-axis-label${isActive ? ' active' : ''}`}
              >
                {shortLabel}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

export interface DonutSegment {
  key: string;
  label: string;
  value: number;
  color: string;
  to?: string;
}

export function V2DonutChart({
  segments,
  centerLabel,
  onSelect,
}: {
  segments: DonutSegment[];
  centerLabel: string;
  onSelect?: (seg: DonutSegment) => void;
}) {
  const [hovered, setHovered] = useState<string | null>(null);
  const total = segments.reduce((acc, s) => acc + s.value, 0);
  const activeSeg = segments.find((s) => s.key === hovered) ?? null;

  const r = 56;
  const stroke = 20;
  const circ = 2 * Math.PI * r;
  let offset = 0;

  return (
    <div className="v2-donut-wrap">
      <div className="v2-donut-ring">
        <svg viewBox="0 0 156 156" role="img" aria-label={`${centerLabel} breakdown`}>
          <circle cx={78} cy={78} r={r} fill="none" stroke="var(--v2-track)" strokeWidth={stroke} />
          {total > 0 &&
            segments
              .filter((s) => s.value > 0)
              .map((s) => {
                const len = (s.value / total) * circ;
                const gap = segments.filter((x) => x.value > 0).length > 1 ? 2.5 : 0;
                const dash = `${Math.max(1, len - gap)} ${circ}`;
                const dashOffset = -offset;
                offset += len;
                const isDim = hovered !== null && hovered !== s.key;
                return (
                  <circle
                    key={s.key}
                    cx={78}
                    cy={78}
                    r={r}
                    fill="none"
                    stroke={s.color}
                    strokeWidth={hovered === s.key ? stroke + 3 : stroke}
                    strokeDasharray={dash}
                    strokeDashoffset={dashOffset}
                    transform="rotate(-90 78 78)"
                    style={{
                      cursor: onSelect ? 'pointer' : 'default',
                      opacity: isDim ? 0.35 : 1,
                      transition: 'opacity 0.16s ease, stroke-width 0.16s ease',
                    }}
                    onMouseEnter={() => setHovered(s.key)}
                    onMouseLeave={() => setHovered(null)}
                    onClick={() => onSelect?.(s)}
                  >
                    <title>{`${s.label}: ${s.value}`}</title>
                  </circle>
                );
              })}
        </svg>
        <div className="v2-donut-center">
          <strong className="tabular">{activeSeg ? activeSeg.value : total}</strong>
          <span>{activeSeg ? activeSeg.label : centerLabel}</span>
        </div>
      </div>

      <div className="v2-donut-legend">
        {segments.map((s) => (
          <button
            key={s.key}
            type="button"
            className={`v2-legend-item${hovered === s.key ? ' active' : ''}`}
            onMouseEnter={() => setHovered(s.key)}
            onMouseLeave={() => setHovered(null)}
            onClick={() => onSelect?.(s)}
          >
            <span className="v2-legend-dot" style={{ background: s.color }} />
            <span className="v2-legend-label truncate">{s.label}</span>
            <span className="v2-legend-val tabular">{s.value}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
