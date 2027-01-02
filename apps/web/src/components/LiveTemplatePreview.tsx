import type { MouseEvent } from 'react';
import { Monitor, Moon, Smartphone, Sun, Tablet, Check } from 'lucide-react';
import type { FontPairingId, PreviewCommentDto, StudioSectionConfig } from '@solucien/types';
import { DEFAULT_SECTIONS, STARTER_ASSETS, fontFamilyFor } from './StudioData';

export type PreviewDevice = 'desktop' | 'tablet' | 'mobile';

export function LiveTemplatePreview({
  title,
  tagline,
  category,
  primaryColor,
  accentColor,
  fontPairing = 'inter',
  logoUrl,
  coverCss,
  coverImageUrl,
  contactEmail,
  phone,
  sections = DEFAULT_SECTIONS,
  device = 'desktop',
  mode = 'light',
  onDeviceChange,
  onModeChange,
  comments = [],
  pendingPin,
  onPinClick,
}: {
  title: string;
  tagline?: string;
  category?: string;
  primaryColor: string;
  accentColor: string;
  fontPairing?: FontPairingId;
  logoUrl?: string | null;
  coverCss?: string | null;
  coverImageUrl?: string | null;
  contactEmail?: string;
  phone?: string;
  sections?: StudioSectionConfig[];
  device?: PreviewDevice;
  mode?: 'light' | 'dark';
  onDeviceChange?: (d: PreviewDevice) => void;
  onModeChange?: (m: 'light' | 'dark') => void;
  comments?: PreviewCommentDto[];
  pendingPin?: { x: number; y: number } | null;
  onPinClick?: (pin: { x: number; y: number }) => void;
}) {
  const font = fontFamilyFor(fontPairing);
  const dark = mode === 'dark';
  const bg = dark ? '#0b1120' : '#ffffff';
  const surface = dark ? '#111827' : '#f8fafc';
  const text = dark ? '#f1f5f9' : '#0f172a';
  const muted = dark ? '#94a3b8' : '#475569';
  const border = dark ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.09)';
  const heroBg = coverImageUrl
    ? `linear-gradient(135deg, rgba(15,23,42,0.72), rgba(15,23,42,0.45)), url("${coverImageUrl}") center/cover`
    : coverCss || STARTER_ASSETS[1]!.css;

  const visibleSections = sections.filter((s) => s.visible);

  const handleSurfaceClick = (e: MouseEvent<HTMLDivElement>) => {
    if (!onPinClick) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.round(((e.clientX - rect.left) / rect.width) * 1000) / 10;
    const y = Math.round(((e.clientY - rect.top) / rect.height) * 1000) / 10;
    onPinClick({ x: Math.min(98, Math.max(2, x)), y: Math.min(98, Math.max(2, y)) });
  };

  return (
    <div className="studio-preview-shell">
      {(onDeviceChange || onModeChange) && (
        <div className="studio-preview-bar">
          {onDeviceChange && (
            <div className="studio-seg" role="group" aria-label="Preview viewport">
              <button type="button" className={device === 'desktop' ? 'active' : ''} aria-label="Desktop preview" aria-pressed={device === 'desktop'} onClick={() => onDeviceChange('desktop')}><Monitor size={14} /></button>
              <button type="button" className={device === 'tablet' ? 'active' : ''} aria-label="Tablet preview" aria-pressed={device === 'tablet'} onClick={() => onDeviceChange('tablet')}><Tablet size={14} /></button>
              <button type="button" className={device === 'mobile' ? 'active' : ''} aria-label="Mobile preview" aria-pressed={device === 'mobile'} onClick={() => onDeviceChange('mobile')}><Smartphone size={14} /></button>
            </div>
          )}
          <span className="small muted mono">{device === 'desktop' ? '100%' : device === 'tablet' ? '768px' : '390px'} · {font.label}</span>
          {onModeChange && (
            <button type="button" className="studio-mode-btn" aria-label="Toggle preview theme" onClick={() => onModeChange(dark ? 'light' : 'dark')}>
              {dark ? <Sun size={14} /> : <Moon size={14} />}
            </button>
          )}
        </div>
      )}

      <div className="studio-preview-stage">
        <div
          className={`studio-canvas device-${device}${onPinClick ? ' pin-ready' : ''}`}
          style={{ background: bg, color: text, fontFamily: font.body, borderColor: border }}
          onClick={handleSurfaceClick}
        >
          <div className="studio-mock-nav" style={{ borderBottomColor: border }}>
            <div className="row-sm" style={{ gap: 8, minWidth: 0 }}>
              {logoUrl ? (
                <img src={logoUrl} alt="" style={{ width: 20, height: 20, borderRadius: 5, objectFit: 'cover' }} />
              ) : (
                <span style={{ width: 20, height: 20, borderRadius: 5, background: primaryColor, display: 'inline-block', flexShrink: 0 }} />
              )}
              <span className="truncate" style={{ fontFamily: font.heading, fontWeight: 700, fontSize: 12.5 }}>{title || 'Your Project'}</span>
            </div>
            <div className="row-sm" style={{ gap: 6 }}>
              <span style={{ width: 26, height: 4, borderRadius: 99, background: muted, opacity: 0.45 }} />
              <span style={{ width: 26, height: 4, borderRadius: 99, background: muted, opacity: 0.45 }} />
              <span style={{ padding: '3px 8px', borderRadius: 99, background: primaryColor, color: '#fff', fontSize: 10, fontWeight: 600 }}>Start</span>
            </div>
          </div>

          <div className="studio-mock-sections">
            {visibleSections.map((sec) => {
              if (sec.id === 'hero') {
                return (
                  <div key={sec.id} className="studio-mock-hero" style={{ background: heroBg }}>
                    <span className="studio-mock-kicker" style={{ background: 'rgba(255,255,255,0.16)' }}>{category || 'Platform'}</span>
                    <h4 style={{ fontFamily: font.heading }}>{title || 'Build something lasting'}</h4>
                    <p>{tagline || 'Tailored repository configured with your branding, layout, and domain details.'}</p>
                    <div className="row-sm" style={{ gap: 6, marginTop: 8 }}>
                      <span className="studio-mock-btn" style={{ background: primaryColor, color: '#fff' }}>Get started</span>
                      <span className="studio-mock-btn" style={{ background: 'rgba(255,255,255,0.16)', color: '#fff' }}>Learn more</span>
                    </div>
                  </div>
                );
              }
              if (sec.id === 'features') {
                return (
                  <div key={sec.id} className="studio-mock-block" style={{ background: surface, borderColor: border }}>
                    <div className="studio-mock-sec-title" style={{ fontFamily: font.heading }}>Key features</div>
                    <div className="studio-mock-cols-3">
                      {['Fast setup', 'Secure auth', 'Cloud ready'].map((lbl) => (
                        <div key={lbl} className="studio-mock-mini" style={{ background: bg, borderColor: border }}>
                          <span className="studio-mock-dot" style={{ background: accentColor }}><Check size={9} color="#fff" /></span>
                          <strong>{lbl}</strong>
                          <span style={{ color: muted }}>Ready out of the box</span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              }
              if (sec.id === 'metrics') {
                return (
                  <div key={sec.id} className="studio-mock-block" style={{ borderColor: border }}>
                    <div className="studio-mock-cols-3">
                      {[['99.9%', 'Uptime target'], ['<120ms', 'API median'], ['POPIA', 'Ready defaults']].map(([v, l]) => (
                        <div key={l} className="studio-mock-stat">
                          <strong style={{ color: primaryColor, fontFamily: font.heading }}>{v}</strong>
                          <span style={{ color: muted }}>{l}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              }
              if (sec.id === 'pricing') {
                return (
                  <div key={sec.id} className="studio-mock-block" style={{ background: surface, borderColor: border }}>
                    <div className="studio-mock-sec-title" style={{ fontFamily: font.heading }}>Plans & pricing</div>
                    <div className="studio-mock-cols-2">
                      {['Starter', 'Growth'].map((plan, idx) => (
                        <div key={plan} className="studio-mock-mini" style={{ background: bg, borderColor: idx === 1 ? primaryColor : border }}>
                          <strong>{plan}</strong>
                          <span style={{ color: primaryColor, fontWeight: 700 }}>{idx === 0 ? 'R0' : 'R490/mo'}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              }
              if (sec.id === 'testimonials') {
                return (
                  <div key={sec.id} className="studio-mock-block" style={{ borderColor: border }}>
                    <div className="studio-mock-quote" style={{ background: surface, borderLeftColor: accentColor }}>
                      <em style={{ color: text }}>“Launched in days instead of quarters.”</em>
                      <span style={{ color: muted }}>Operations Lead</span>
                    </div>
                  </div>
                );
              }
              if (sec.id === 'faq') {
                return (
                  <div key={sec.id} className="studio-mock-block" style={{ background: surface, borderColor: border }}>
                    <div className="studio-mock-sec-title" style={{ fontFamily: font.heading }}>FAQ</div>
                    <div className="studio-mock-faq-line" style={{ borderColor: border, color: muted }}>How do we connect our custom domain?</div>
                    <div className="studio-mock-faq-line" style={{ borderColor: border, color: muted }}>Can we export and self-host everything?</div>
                  </div>
                );
              }
              return (
                <div key={sec.id} className="studio-mock-cta" style={{ background: primaryColor }}>
                  <strong style={{ fontFamily: font.heading }}>Ready to launch {title || 'your app'}?</strong>
                  <span style={{ opacity: 0.9 }}>{contactEmail || phone || 'Speak with our team today.'}</span>
                </div>
              );
            })}
          </div>

          <div className="studio-mock-foot" style={{ borderTopColor: border, color: muted }}>
            <span>© {new Date().getFullYear()} {title || 'Your Brand'}</span>
            <span>{contactEmail || phone || ''}</span>
          </div>

          {comments.filter((c) => c.pinX != null && c.pinY != null && !c.resolved).map((c, idx) => (
            <span
              key={c.id}
              className="studio-pin"
              style={{ left: `${c.pinX}%`, top: `${c.pinY}%`, background: primaryColor }}
              title={`${c.authorName}: ${c.body}`}
            >
              {idx + 1}
            </span>
          ))}
          {pendingPin && (
            <span className="studio-pin pending" style={{ left: `${pendingPin.x}%`, top: `${pendingPin.y}%` }}>+</span>
          )}
        </div>
      </div>
    </div>
  );
}
