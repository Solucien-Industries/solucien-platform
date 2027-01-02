import { useCallback, useId, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import { Wifi } from 'lucide-react';

export type CardBrand = 'visa' | 'mastercard' | 'amex' | 'solucien';

export function detectCardBrand(num: string): CardBrand {
  const digits = num.replace(/\D/g, '');
  if (digits.startsWith('4')) return 'visa';
  if (/^5[1-5]/.test(digits) || /^2(2[2-9]|[3-6]\d|7[01]|720)/.test(digits)) return 'mastercard';
  if (/^3[47]/.test(digits)) return 'amex';
  return 'solucien';
}

export function formatCardDisplay(num: string, brand: CardBrand): string[] {
  const d = num.replace(/\D/g, '').slice(0, brand === 'amex' ? 15 : 16);
  if (brand === 'amex') {
    const groups = [d.slice(0, 4), d.slice(4, 10), d.slice(10, 15)];
    const lens = [4, 6, 5];
    return groups.map((g, i) => g.padEnd(lens[i]!, '•'));
  }
  return [0, 4, 8, 12].map((start) => d.slice(start, start + 4).padEnd(4, '•'));
}

export function formatCardInput(raw: string): string {
  const d = raw.replace(/\D/g, '').slice(0, 16);
  const brand = detectCardBrand(d);
  if (brand === 'amex') {
    const p1 = d.slice(0, 4);
    const p2 = d.slice(4, 10);
    const p3 = d.slice(10, 15);
    return [p1, p2, p3].filter(Boolean).join(' ');
  }
  return d.replace(/(.{4})/g, '$1 ').trim();
}

export function PaymentCardVisual({
  holder = 'Your Name',
  number = '',
  expiry = '00/00',
  cvc = '',
  subtitle,
  variant = 'obsidian',
  flipped = false,
}: {
  holder?: string;
  number?: string;
  expiry?: string;
  cvc?: string;
  subtitle?: string;
  variant?: 'obsidian' | 'crimson' | 'emerald';
  flipped?: boolean;
}) {
  const id = useId().replace(/:/g, '');
  const sceneRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);
  const [hovering, setHovering] = useState(false);

  const brand = detectCardBrand(number);
  const groups = formatCardDisplay(number, brand);
  const brandKey = brand === 'solucien' ? `solucien-${subtitle ?? 'SOLUCIEN'}` : brand;
  const displayCvc = cvc.replace(/\D/g, '').padEnd(brand === 'amex' ? 4 : 3, '•');

  // Smooth topographic wave curves inspired by Payment Checkout v6
  const lines = Array.from({ length: 18 }, (_, i) => {
    const y0 = 20 + i * 10;
    const amp = 26 + i * 1.4;
    const phase = i * 4.5;
    return `M -20 ${y0} C 90 ${y0 - amp}, 190 ${y0 + amp + phase}, 300 ${y0 - amp * 0.4} S 410 ${y0 - amp * 0.8}, 460 ${y0 + 18}`;
  });

  const handlePointerMove = useCallback((e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') return;
    const el = sceneRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const py = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      const rx = (0.5 - py) * 11;
      const ry = (px - 0.5) * 13;
      el.style.setProperty('--card-rx', `${rx.toFixed(2)}deg`);
      el.style.setProperty('--card-ry', `${ry.toFixed(2)}deg`);
      el.style.setProperty('--card-gx', `${(px * 100).toFixed(1)}%`);
      el.style.setProperty('--card-gy', `${(py * 100).toFixed(1)}%`);
    });
  }, []);

  const handlePointerEnter = useCallback((e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') return;
    setHovering(true);
  }, []);

  const handlePointerLeave = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setHovering(false);
    const el = sceneRef.current;
    if (!el) return;
    el.style.setProperty('--card-rx', '0deg');
    el.style.setProperty('--card-ry', '0deg');
    el.style.setProperty('--card-gx', '50%');
    el.style.setProperty('--card-gy', '35%');
  }, []);

  const mesh = (
    <svg className="pay-card-mesh" viewBox="0 0 420 264" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id={`wave-${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.06" />
          <stop offset="55%" stopColor="#ffffff" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0.05" />
        </linearGradient>
      </defs>
      {lines.map((d, i) => (
        <path key={i} d={d} fill="none" stroke={`url(#wave-${id})`} strokeWidth={i % 3 === 0 ? 0.9 : 0.6} />
      ))}
    </svg>
  );

  return (
    <div
      ref={sceneRef}
      className={`pay-card-scene${hovering ? ' is-hovering' : ''}`}
      data-variant={variant}
      onPointerEnter={handlePointerEnter}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      aria-hidden
    >
      <div className="pay-card-tilt">
        <div className={`pay-card-flipper${flipped ? ' is-flipped' : ''}`}>
          {/* Front Face */}
          <div className="pay-card pay-card-front">
            <span className="pay-card-tint" />
            {mesh}
            <span className="pay-card-sheen" />
            <span className="pay-card-glare" />

            <div className="pay-card-top">
              <div className="pay-card-chip-row">
                <div className="pay-card-chip">
                  <span />
                  <span />
                  <span />
                  <span />
                </div>
                <Wifi size={18} className="pay-card-nfc" />
              </div>
              <div key={brandKey} className="pay-card-brand pay-card-swap">
                {brand === 'visa' ? 'VISA' : brand === 'mastercard' ? (
                  <span className="pay-mc-dots"><i /><i /></span>
                ) : brand === 'amex' ? 'AMEX' : (subtitle ?? 'SOLUCIEN')}
              </div>
            </div>

            <div className="pay-card-number mono">
              {groups.map((g, gi) => (
                <span key={gi} className="pay-card-group">
                  {Array.from(g).map((ch, ci) => (
                    <span key={`${ci}-${ch}`} className={ch === '•' ? 'pay-digit is-dot' : 'pay-digit is-filled'}>
                      {ch}
                    </span>
                  ))}
                </span>
              ))}
            </div>

            <div className="pay-card-bottom">
              <span className="pay-card-holder truncate">{holder.trim() || 'Cardholder Name'}</span>
              <span key={expiry} className="pay-card-exp mono pay-card-swap">{expiry.trim() || '00/00'}</span>
            </div>
          </div>

          {/* Back Face */}
          <div className="pay-card pay-card-back">
            <span className="pay-card-tint" />
            <span className="pay-card-sheen" />
            <span className="pay-card-glare" />
            <div className="pay-card-magstripe" />
            <div className="pay-card-back-body">
              <div className="pay-card-sig-row">
                <div className="pay-card-sig">
                  <span className="truncate">{holder.trim() || 'Cardholder Name'}</span>
                </div>
                <div className="pay-card-cvc-box mono">
                  <span className="pay-card-cvc-label">CVC</span>
                  <span key={displayCvc} className="pay-card-cvc-val pay-card-swap">{displayCvc}</span>
                </div>
              </div>
              <div className="pay-card-back-foot">
                <span className="pay-card-holo" />
                <span className="pay-card-back-note">Authorized sandbox signature · Encrypted preview</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
