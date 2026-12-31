import { useId } from 'react';

/** Architectural product miniature rendered when a template has no uploaded screenshot. No external assets. */
export function TemplateThumb({ style = 'web_app', accent = '#a70b18', src, alt = '' }: { style?: string; accent?: string; src?: string | null; alt?: string }) {
  const id = useId().replace(/:/g, '');
  if (src) return <img className="thumb" src={src} alt={alt} loading="lazy" />;
  const L = 'var(--border-strong)', H = 'var(--border)', S = 'var(--surface)', B = 'var(--surface-2)', T = 'var(--text)';
  const rule = (x: number, y: number, w: number, o = 0.24, h = 3.5) => <rect x={x} y={y} width={w} height={h} rx={h / 2} fill={T} opacity={o} />;
  const body = (() => {
    switch (style) {
      case 'website': return <>
        <rect x={22} y={38} width={276} height={74} rx={4} fill={S} stroke={H} strokeWidth={0.8} />
        <rect x={22} y={38} width={2.5} height={74} fill={accent} />
        {rule(38, 53, 38, 0.14, 3)}
        <rect x={38} y={63} width={118} height={7} rx={2} fill={T} opacity={0.82} />
        {rule(38, 76, 98, 0.22, 3)}{rule(38, 84, 80, 0.16, 3)}
        <rect x={38} y={95} width={44} height={9} rx={2} fill={accent} />
        <rect x={196} y={48} width={88} height={54} rx={3} fill={B} stroke={H} strokeWidth={0.75} />
        <line x1={196} x2={284} y1={102} y2={48} stroke={H} strokeWidth={0.75} />
        <line x1={196} x2={284} y1={48} y2={102} stroke={H} strokeWidth={0.75} />
        {[0, 1, 2].map((i) => <g key={i}>
          <rect x={22 + i * 94} y={124} width={88} height={54} rx={4} fill={S} stroke={H} strokeWidth={0.8} />
          <rect x={32 + i * 94} y={136} width={14} height={2} rx={1} fill={i === 0 ? accent : L} />
          {rule(32 + i * 94, 146, 56, 0.48, 3.5)}{rule(32 + i * 94, 155, 64, 0.18, 2.5)}{rule(32 + i * 94, 162, 42, 0.14, 2.5)}
        </g>)}</>;
      case 'dashboard': return <>
        {[0, 1, 2, 3].map((i) => <g key={i}>
          <rect x={18 + i * 72} y={36} width={66} height={38} rx={4} fill={S} stroke={H} strokeWidth={0.8} />
          {rule(26 + i * 72, 45, 24, 0.22, 2.5)}
          <rect x={26 + i * 72} y={54} width={34} height={8} rx={1.5} fill={i === 0 ? accent : T} opacity={i === 0 ? 0.92 : 0.72} />
        </g>)}
        <rect x={18} y={84} width={190} height={96} rx={4} fill={S} stroke={H} strokeWidth={0.8} />
        {[106, 126, 146, 166].map((y) => <line key={y} x1={28} x2={198} y1={y} y2={y} stroke={H} strokeWidth={0.6} />)}
        {[24, 38, 30, 50, 44, 62, 52, 70, 58].map((h, i) => <rect key={i} x={30 + i * 18.5} y={166 - h} width={10} height={h} rx={1.5} fill={i === 8 ? accent : T} opacity={i === 8 ? 0.92 : 0.16 + i * 0.06} />)}
        <rect x={216} y={84} width={86} height={96} rx={4} fill={S} stroke={H} strokeWidth={0.8} />
        <circle cx={259} cy={128} r={24} fill="none" stroke={B} strokeWidth={7} />
        <circle cx={259} cy={128} r={24} fill="none" stroke={accent} strokeWidth={7} strokeDasharray="86 200" strokeLinecap="butt" transform="rotate(-90 259 128)" />
        {rule(241, 163, 36, 0.22, 2.5)}</>;
      case 'ecommerce': return <>
        {[0, 1, 2, 3].map((i) => <g key={i}>
          <rect x={18 + i * 72} y={38} width={66} height={74} rx={4} fill={S} stroke={H} strokeWidth={0.8} />
          <rect x={23 + i * 72} y={43} width={56} height={42} rx={2} fill={B} />
          <rect x={37 + i * 72} y={56} width={28} height={16} rx={2} fill={i === 1 ? accent : T} opacity={i === 1 ? 0.22 : 0.08} />
          {rule(23 + i * 72, 92, 42, 0.42, 3)}
          <rect x={23 + i * 72} y={100} width={22} height={4.5} rx={1.5} fill={i === 1 ? accent : T} opacity={i === 1 ? 0.9 : 0.65} />
        </g>)}
        {[0, 1, 2, 3].map((i) => <g key={i}>
          <rect x={18 + i * 72} y={120} width={66} height={60} rx={4} fill={S} stroke={H} strokeWidth={0.8} />
          <rect x={23 + i * 72} y={125} width={56} height={32} rx={2} fill={B} />
          {rule(23 + i * 72, 164, 38, 0.36, 3)}
          <rect x={23 + i * 72} y={171} width={18} height={3.5} rx={1} fill={T} opacity={0.55} />
        </g>)}</>;
      case 'mobile_app': return <>
        <rect x={114} y={28} width={92} height={158} rx={14} fill={S} stroke={L} strokeWidth={1.1} />
        <rect x={148} y={34} width={24} height={3} rx={1.5} fill={L} />
        <rect x={122} y={46} width={76} height={44} rx={5} fill={accent} />
        <rect x={130} y={56} width={26} height={3} rx={1.5} fill="#fff" opacity={0.62} />
        <rect x={130} y={66} width={44} height={8} rx={1.5} fill="#fff" />
        {[0, 1, 2].map((i) => <g key={i}>
          <rect x={122} y={99 + i * 24} width={76} height={18} rx={3} fill={B} />
          <rect x={128} y={105 + i * 24} width={6} height={6} rx={1.5} fill={i === 0 ? accent : L} />
          {rule(140, 105 + i * 24, 34, 0.42, 2.5)}{rule(140, 111 + i * 24, 22, 0.16, 2)}
        </g>)}
        <rect x={146} y={178} width={28} height={3} rx={1.5} fill={L} /></>;
      case 'system': return <>
        <rect x={18} y={36} width={284} height={144} rx={4} fill={S} stroke={H} strokeWidth={0.8} />
        <rect x={18} y={36} width={284} height={20} rx={4} fill={B} />
        <line x1={18} x2={302} y1={56} y2={56} stroke={H} strokeWidth={0.8} />
        {[0, 1, 2, 3].map((i) => rule(28 + i * 68, 44.5, [34, 26, 30, 22][i]!, 0.28, 2.5))}
        {[0, 1, 2, 3, 4].map((r) => <g key={r}>
          {r > 0 && <line x1={18} x2={302} y1={56 + r * 24} y2={56 + r * 24} stroke={H} strokeWidth={0.6} />}
          {rule(28, 66.5 + r * 24, [52, 42, 48, 38, 46][r]!, 0.48, 3)}
          {rule(96, 66.5 + r * 24, [34, 44, 28, 38, 30][r]!, 0.22, 2.5)}
          {rule(164, 66.5 + r * 24, [28, 22, 36, 26, 32][r]!, 0.22, 2.5)}
          <rect x={232} y={64 + r * 24} width={28} height={7} rx={3.5} fill={r === 1 || r === 3 ? accent : L} opacity={r === 1 || r === 3 ? 0.16 : 0.4} />
          <rect x={236} y={66.5 + r * 24} width={20} height={2} rx={1} fill={r === 1 || r === 3 ? accent : T} opacity={r === 1 || r === 3 ? 0.85 : 0.3} />
        </g>)}</>;
      case 'api': return <>
        <rect x={18} y={36} width={284} height={144} rx={4} fill="#0e0e11" stroke="#24242b" strokeWidth={0.8} />
        <line x1={18} x2={302} y1={54} y2={54} stroke="#1f1f26" strokeWidth={0.8} />
        {[0, 1, 2].map((i) => <rect key={i} x={28 + i * 28} y={43} width={18} height={3} rx={1.5} fill={i === 0 ? accent : '#52525e'} />)}
        <rect x={242} y={66} width={48} height={14} rx={2.5} fill={accent} />
        <rect x={252} y={71.5} width={28} height={3} rx={1.5} fill="#fff" opacity={0.92} />
        {[[30, 72, 32, accent], [68, 72, 74, '#a1a1ad'], [38, 86, 56, '#71717c'], [100, 86, 42, '#e4e4e7'],
          [38, 100, 88, '#52525e'], [30, 114, 46, accent], [82, 114, 68, '#a1a1ad'], [38, 128, 72, '#71717c'],
          [38, 142, 44, '#52525e'], [30, 156, 62, '#a1a1ad'], [98, 156, 36, '#71717c']].map(([x, y, w, c], i) => (
          <rect key={i} x={x as number} y={y as number} width={w as number} height={3.5} rx={1.5} fill={c as string} />
        ))}</>;
      default: return <> {/* web_app */}
        <rect x={18} y={36} width={54} height={144} rx={4} fill={S} stroke={H} strokeWidth={0.8} />
        {[0, 1, 2, 3, 4].map((i) => <g key={i}>
          {i === 0 && <rect x={18} y={45} width={2} height={11} rx={1} fill={accent} />}
          <rect x={26} y={48 + i * 16} width={i === 0 ? 36 : [30, 24, 34, 28][i - 1]} height={4.5} rx={1.5} fill={i === 0 ? T : L} opacity={i === 0 ? 0.78 : 0.65} />
        </g>)}
        {[0, 1, 2].map((i) => <g key={i}>
          <rect x={80 + i * 76} y={36} width={70} height={38} rx={4} fill={S} stroke={H} strokeWidth={0.8} />
          {rule(88 + i * 76, 46, 26, 0.22, 2.5)}
          <rect x={88 + i * 76} y={55} width={34} height={8} rx={1.5} fill={i === 0 ? accent : T} opacity={i === 0 ? 0.9 : 0.7} />
        </g>)}
        <rect x={80} y={82} width={222} height={98} rx={4} fill={S} stroke={H} strokeWidth={0.8} />
        {[0, 1, 2, 3].map((r) => <g key={r}>
          {r > 0 && <line x1={80} x2={302} y1={106 + (r - 1) * 24} y2={106 + (r - 1) * 24} stroke={H} strokeWidth={0.6} />}
          {rule(92, 93 + r * 24, [66, 52, 74, 48][r]!, 0.48, 3)}
          {rule(188, 93 + r * 24, [42, 36, 48, 32][r]!, 0.2, 2.5)}
          <rect x={264} y={91 + r * 24} width={26} height={7} rx={3.5} fill={r === 0 ? accent : L} opacity={r === 0 ? 0.2 : 0.45} />
        </g>)}</>;
    }
  })();
  return <svg className="thumb" viewBox="0 0 320 200" role="img" aria-label={alt || `${style} preview`} preserveAspectRatio="xMidYMid slice" style={{ display: 'block' }}>
    <defs>
      <pattern id={`p${id}`} width="16" height="16" patternUnits="userSpaceOnUse">
        <circle cx="1" cy="1" r="0.65" fill="var(--text)" opacity="0.065" />
      </pattern>
      <linearGradient id={`g${id}`} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor={accent} stopOpacity="0.06" />
        <stop offset="1" stopColor={accent} stopOpacity="0" />
      </linearGradient>
    </defs>
    <rect width="320" height="200" fill="var(--surface-2)" />
    <rect width="320" height="200" fill={`url(#p${id})`} />
    <rect width="320" height="200" fill={`url(#g${id})`} />
    <rect x={0} y={0} width={320} height={24} fill="var(--surface)" />
    <line x1={0} x2={320} y1={24} y2={24} stroke="var(--border)" strokeWidth={0.8} />
    {[0, 1, 2].map((i) => <circle key={i} cx={12 + i * 8} cy={12} r={2.2} fill={L} opacity={0.85} />)}
    <rect x={106} y={7.5} width={108} height={9} rx={4.5} fill={B} stroke="var(--border)" strokeWidth={0.6} />
    {body}
  </svg>;
}
