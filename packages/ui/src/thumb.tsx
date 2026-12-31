import { useId } from 'react';

/** Deterministic wireframe preview used when a template has no uploaded image. No external assets. */
export function TemplateThumb({ style = 'web_app', accent = '#1f4fd8', src, alt = '' }: { style?: string; accent?: string; src?: string | null; alt?: string }) {
  const id = useId().replace(/:/g, '');
  if (src) return <img className="thumb" src={src} alt={alt} loading="lazy" />;
  const L = 'var(--border-strong)', S = 'var(--surface)', B = 'var(--surface-3)';
  const line = (x: number, y: number, w: number, o = 1) => <rect x={x} y={y} width={w} height={5} rx={2.5} fill={L} opacity={o} />;
  const body = (() => {
    switch (style) {
      case 'website': return <>
        <rect x={20} y={36} width={280} height={74} rx={6} fill={accent} opacity={0.14} /><rect x={36} y={50} width={130} height={9} rx={4.5} fill={accent} /><rect x={36} y={66} width={96} height={5} rx={2.5} fill={L} /><rect x={36} y={76} width={110} height={5} rx={2.5} fill={L} /><rect x={36} y={90} width={48} height={13} rx={4} fill={accent} />
        <rect x={190} y={48} width={96} height={52} rx={6} fill={accent} opacity={0.28} />
        {[0, 1, 2].map((i) => <g key={i}><rect x={20 + i * 96} y={122} width={88} height={56} rx={6} fill={S} stroke={L} /><rect x={30 + i * 96} y={132} width={20} height={20} rx={5} fill={accent} opacity={0.25} />{line(30 + i * 96, 160, 56)}{line(30 + i * 96, 169, 36, 0.6)}</g>)}</>;
      case 'dashboard': return <>
        {[0, 1, 2, 3].map((i) => <g key={i}><rect x={16 + i * 74} y={36} width={68} height={40} rx={6} fill={S} stroke={L} />{line(24 + i * 74, 46, 28)}<rect x={24 + i * 74} y={58} width={36} height={9} rx={3} fill={accent} opacity={i === 0 ? 1 : 0.5} /></g>)}
        <rect x={16} y={86} width={190} height={92} rx={6} fill={S} stroke={L} />{[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <rect key={i} x={28 + i * 22} y={160 - [22, 38, 30, 52, 44, 62, 50, 70][i]!} width={12} height={[22, 38, 30, 52, 44, 62, 50, 70][i]} rx={2} fill={accent} opacity={0.35 + i * 0.08} />)}
        <rect x={214} y={86} width={90} height={92} rx={6} fill={S} stroke={L} /><circle cx={259} cy={128} r={26} fill="none" stroke={B} strokeWidth={12} /><circle cx={259} cy={128} r={26} fill="none" stroke={accent} strokeWidth={12} strokeDasharray="96 200" transform="rotate(-90 259 128)" /></>;
      case 'ecommerce': return <>
        {[0, 1, 2, 3].map((i) => <g key={i}><rect x={16 + i * 74} y={38} width={68} height={74} rx={6} fill={S} stroke={L} /><rect x={22 + i * 74} y={44} width={56} height={40} rx={4} fill={accent} opacity={0.12 + (i % 3) * 0.1} />{line(22 + i * 74, 92, 44)}<rect x={22 + i * 74} y={101} width={24} height={6} rx={3} fill={accent} /></g>)}
        {[0, 1, 2, 3].map((i) => <g key={i}><rect x={16 + i * 74} y={120} width={68} height={58} rx={6} fill={S} stroke={L} /><rect x={22 + i * 74} y={126} width={56} height={28} rx={4} fill={accent} opacity={0.1 + ((i + 1) % 3) * 0.1} />{line(22 + i * 74, 160, 40)}<rect x={22 + i * 74} y={169} width={20} height={5} rx={2.5} fill={accent} /></g>)}</>;
      case 'mobile_app': return <>
        <rect x={112} y={26} width={96} height={162} rx={16} fill={S} stroke={L} strokeWidth={2} /><rect x={146} y={32} width={28} height={5} rx={2.5} fill={L} />
        <rect x={120} y={46} width={80} height={44} rx={8} fill={accent} /><rect x={128} y={56} width={32} height={5} rx={2.5} fill="#fff" opacity={0.7} /><rect x={128} y={68} width={50} height={9} rx={3} fill="#fff" />
        {[0, 1, 2].map((i) => <g key={i}><circle cx={132} cy={108 + i * 22} r={7} fill={accent} opacity={0.2 + i * 0.1} />{line(145, 103 + i * 22, 44)}{line(145, 112 + i * 22, 26, 0.5)}</g>)}<rect x={146} y={178} width={28} height={4} rx={2} fill={L} /></>;
      case 'system': return <>
        <rect x={16} y={36} width={288} height={142} rx={6} fill={S} stroke={L} /><rect x={16} y={36} width={288} height={20} rx={6} fill={B} />{[0, 1, 2, 3].map((i) => <rect key={i} x={26 + i * 66} y={43} width={40} height={5} rx={2.5} fill={L} />)}
        {[0, 1, 2, 3, 4].map((r) => <g key={r}><line x1={16} x2={304} y1={68 + r * 22} y2={68 + r * 22} stroke="var(--border)" />{[0, 1, 2, 3].map((i) => <rect key={i} x={26 + i * 66} y={74 + r * 22} width={[44, 34, 40, 24][i]} height={5} rx={2.5} fill={i === 3 ? accent : L} opacity={i === 3 ? 0.7 : 1} />)}</g>)}</>;
      case 'api': return <>
        <rect x={16} y={36} width={288} height={142} rx={6} fill="#0f1729" />{[0, 1, 2].map((i) => <circle key={i} cx={30 + i * 12} cy={48} r={3} fill={['#f97066', '#fdb022', '#47cd89'][i]} />)}
        {[[24, 70, 40, accent], [70, 70, 90, '#94a3b8'], [34, 86, 70, '#94a3b8'], [110, 86, 50, accent], [34, 102, 110, '#64748b'], [24, 118, 60, accent], [90, 118, 80, '#94a3b8'], [34, 134, 96, '#64748b'], [34, 150, 54, '#94a3b8']].map(([x, y, w, c], i) => <rect key={i} x={x as number} y={y as number} width={w as number} height={5} rx={2.5} fill={c as string} opacity={0.85} />)}
        <rect x={232} y={62} width={60} height={20} rx={6} fill={accent} /></>;
      default: return <> {/* web_app */}
        <rect x={16} y={36} width={58} height={142} rx={6} fill={S} stroke={L} />{[0, 1, 2, 3, 4].map((i) => <rect key={i} x={24} y={46 + i * 16} width={42} height={8} rx={4} fill={i === 0 ? accent : L} opacity={i === 0 ? 0.9 : 0.6} />)}
        {[0, 1, 2].map((i) => <g key={i}><rect x={84 + i * 74} y={36} width={68} height={38} rx={6} fill={S} stroke={L} />{line(92 + i * 74, 46, 26)}<rect x={92 + i * 74} y={57} width={34} height={8} rx={3} fill={accent} opacity={0.4 + i * 0.2} /></g>)}
        <rect x={84} y={84} width={220} height={94} rx={6} fill={S} stroke={L} />{[0, 1, 2, 3].map((r) => <g key={r}>{line(94, 96 + r * 20, 70)}{line(180, 96 + r * 20, 50, 0.7)}<rect x={262} y={95 + r * 20} width={30} height={8} rx={4} fill={accent} opacity={0.25} /></g>)}</>;
    }
  })();
  return <svg className="thumb" viewBox="0 0 320 200" role="img" aria-label={alt || `${style} preview`} preserveAspectRatio="xMidYMid slice" style={{ display: 'block' }}>
    <defs><linearGradient id={`g${id}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={accent} stopOpacity="0.1" /><stop offset="1" stopColor={accent} stopOpacity="0.02" /></linearGradient></defs>
    <rect width="320" height="200" fill="var(--surface-2)" /><rect width="320" height="200" fill={`url(#g${id})`} />
    <rect x={0} y={0} width={320} height={26} fill="var(--surface)" /><line x1={0} x2={320} y1={26} y2={26} stroke="var(--border)" />{[0, 1, 2].map((i) => <circle key={i} cx={14 + i * 10} cy={13} r={3} fill={L} />)}<rect x={96} y={7} width={128} height={12} rx={6} fill={B} />
    {body}</svg>;
}
