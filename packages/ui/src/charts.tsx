import { useId } from 'react';

export function BarChart({ data, height = 180, format = (n: number) => String(n) }: { data: Array<{ label: string; value: number }>; height?: number; format?: (n: number) => string }) {
  const W = 560, pad = { t: 12, r: 8, b: 24, l: 8 }; const max = Math.max(1, ...data.map((d) => d.value)); const bw = (W - pad.l - pad.r) / Math.max(1, data.length);
  return <svg className="bar-chart" viewBox={`0 0 ${W} ${height}`} role="img" aria-label="Bar chart" style={{ width: '100%', height: 'auto', display: 'block' }}>
    {[0.25, 0.5, 0.75, 1].map((f) => <line key={f} x1={pad.l} x2={W - pad.r} y1={pad.t + (height - pad.t - pad.b) * (1 - f)} y2={pad.t + (height - pad.t - pad.b) * (1 - f)} stroke="var(--border)" strokeWidth={0.75} />)}
    <line x1={pad.l} x2={W - pad.r} y1={height - pad.b} y2={height - pad.b} stroke="var(--border-strong)" strokeWidth={0.8} />
    {data.map((d, i) => {
      const h = ((height - pad.t - pad.b) * d.value) / max;
      const x = pad.l + i * bw + bw * 0.22;
      const active = i === data.length - 1;
      return <g key={d.label}><title>{`${d.label}: ${format(d.value)}`}</title>
        <rect x={x} y={height - pad.b - h} width={bw * 0.56} height={Math.max(h, d.value ? 2 : 0)} rx={2} fill={active ? 'var(--primary-btn)' : 'var(--text)'} opacity={active ? 0.92 : 0.22} />
        {(data.length <= 8 || i % 2 === 0) && <text x={x + bw * 0.28} y={height - 6} textAnchor="middle">{d.label.slice(5)}</text>}
      </g>;
    })}
  </svg>;
}

export function LineChart({ data, height = 180, format = (n: number) => String(n) }: { data: Array<{ label: string; value: number }>; height?: number; format?: (n: number) => string }) {
  const id = useId(); const W = 560, pad = { t: 14, r: 10, b: 24, l: 10 }; const max = Math.max(1, ...data.map((d) => d.value));
  const pts = data.map((d, i) => [pad.l + (i * (W - pad.l - pad.r)) / Math.max(1, data.length - 1), pad.t + (height - pad.t - pad.b) * (1 - d.value / max)] as const);
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const area = `${line} L${pts[pts.length - 1]?.[0] ?? 0},${height - pad.b} L${pts[0]?.[0] ?? 0},${height - pad.b} Z`;
  return <svg className="line-chart" viewBox={`0 0 ${W} ${height}`} role="img" aria-label="Line chart" style={{ width: '100%', height: 'auto', display: 'block' }}>
    <defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--primary-btn)" stopOpacity="0.14" /><stop offset="1" stopColor="var(--primary-btn)" stopOpacity="0" /></linearGradient></defs>
    {[0.5, 1].map((f) => <line key={f} x1={pad.l} x2={W - pad.r} y1={pad.t + (height - pad.t - pad.b) * (1 - f)} y2={pad.t + (height - pad.t - pad.b) * (1 - f)} stroke="var(--border)" strokeWidth={0.75} />)}
    <line x1={pad.l} x2={W - pad.r} y1={height - pad.b} y2={height - pad.b} stroke="var(--border-strong)" strokeWidth={0.8} />
    {pts.length > 0 && <path d={area} fill={`url(#${id})`} />}
    {pts.length > 0 && <path d={line} fill="none" stroke="var(--primary-btn)" strokeWidth={1.75} strokeLinejoin="round" strokeLinecap="round" />}
    {pts.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={i === pts.length - 1 ? 3.5 : 2.25} fill="var(--surface)" stroke="var(--primary-btn)" strokeWidth={1.5}><title>{`${data[i]!.label}: ${format(data[i]!.value)}`}</title></circle>)}
    {data.map((d, i) => (i % 2 === 0 ? <text key={d.label} x={pts[i]![0]} y={height - 6} textAnchor="middle">{d.label.slice(5)}</text> : null))}
  </svg>;
}
