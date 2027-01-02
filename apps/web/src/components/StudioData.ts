import type { FontPairingId, StudioSectionConfig } from '@solucien/types';

export interface StylePreset {
  id: string;
  label: string;
  primaryColor: string;
  accentColor: string;
  fontPairing: FontPairingId;
  previewMode: 'light' | 'dark';
}

export const STYLE_PRESETS: StylePreset[] = [
  { id: 'solucien', label: 'Solucien Crimson', primaryColor: '#A70B18', accentColor: '#1E293B', fontPairing: 'inter', previewMode: 'light' },
  { id: 'ocean', label: 'Ocean Corporate', primaryColor: '#0F6292', accentColor: '#0EA5E9', fontPairing: 'modern', previewMode: 'light' },
  { id: 'editorial', label: 'Warm Editorial', primaryColor: '#8B4513', accentColor: '#D97706', fontPairing: 'editorial', previewMode: 'light' },
  { id: 'midnight', label: 'Midnight SaaS', primaryColor: '#6366F1', accentColor: '#22D3EE', fontPairing: 'modern', previewMode: 'dark' },
  { id: 'forest', label: 'Forest Modern', primaryColor: '#0F5132', accentColor: '#10B981', fontPairing: 'inter', previewMode: 'light' },
  { id: 'mono', label: 'Technical Mono', primaryColor: '#111827', accentColor: '#EF4444', fontPairing: 'mono', previewMode: 'dark' },
];

export const FONT_PAIRINGS: Array<{ id: FontPairingId; label: string; heading: string; body: string; sample: string }> = [
  { id: 'inter', label: 'Clean Sans', heading: "'Inter Variable', 'Inter', system-ui, sans-serif", body: "'Inter Variable', 'Inter', system-ui, sans-serif", sample: 'Inter · Crisp & neutral' },
  { id: 'editorial', label: 'Editorial Serif', heading: "Georgia, 'Times New Roman', serif", body: "'Inter Variable', 'Inter', system-ui, sans-serif", sample: 'Georgia · Trusted & warm' },
  { id: 'modern', label: 'Geometric Product', heading: "'Segoe UI', 'Inter Variable', system-ui, sans-serif", body: "'Inter Variable', 'Inter', system-ui, sans-serif", sample: 'Modern · Bold hierarchy' },
  { id: 'mono', label: 'Engineering Mono', heading: "ui-monospace, 'Cascadia Mono', 'SFMono-Regular', monospace", body: "'Inter Variable', 'Inter', system-ui, sans-serif", sample: 'Mono · Technical clarity' },
];

export function fontFamilyFor(id: FontPairingId | string | undefined) {
  return FONT_PAIRINGS.find((f) => f.id === id) ?? FONT_PAIRINGS[0]!;
}

export const DEFAULT_SECTIONS: StudioSectionConfig[] = [
  { id: 'hero', label: 'Hero banner', visible: true },
  { id: 'features', label: 'Key features', visible: true },
  { id: 'metrics', label: 'Highlights & stats', visible: true },
  { id: 'pricing', label: 'Pricing plans', visible: false },
  { id: 'testimonials', label: 'Client stories', visible: true },
  { id: 'faq', label: 'FAQ accordion', visible: false },
  { id: 'cta', label: 'Call to action', visible: true },
];

export interface StarterAsset {
  id: string;
  label: string;
  kind: 'cover' | 'pattern';
  css: string;
}

export const STARTER_ASSETS: StarterAsset[] = [
  { id: 'asset-mesh-crimson', label: 'Crimson Wave', kind: 'cover', css: 'radial-gradient(circle at 18% 25%, rgba(255,255,255,0.22), transparent 45%), linear-gradient(135deg, #450a0a 0%, #a70b18 52%, #18181b 100%)' },
  { id: 'asset-ocean-glass', label: 'Deep Ocean', kind: 'cover', css: 'radial-gradient(circle at 80% 15%, rgba(125,211,252,0.34), transparent 48%), linear-gradient(135deg, #0c2b43 0%, #0f6292 55%, #071928 100%)' },
  { id: 'asset-emerald-grid', label: 'Emerald Grid', kind: 'pattern', css: 'repeating-linear-gradient(90deg, rgba(255,255,255,0.06) 0 1px, transparent 1px 28px), repeating-linear-gradient(0deg, rgba(255,255,255,0.06) 0 1px, transparent 1px 28px), linear-gradient(135deg, #064e3b 0%, #0f766e 60%, #022c22 100%)' },
  { id: 'asset-midnight-aurora', label: 'Midnight Aurora', kind: 'cover', css: 'radial-gradient(circle at 20% 80%, rgba(99,102,241,0.45), transparent 50%), radial-gradient(circle at 82% 20%, rgba(34,211,238,0.38), transparent 48%), linear-gradient(135deg, #0f172a 0%, #1e1b4b 55%, #020617 100%)' },
  { id: 'asset-warm-sand', label: 'Warm Studio', kind: 'cover', css: 'radial-gradient(circle at 75% 30%, rgba(251,191,36,0.3), transparent 50%), linear-gradient(135deg, #431407 0%, #9a3412 52%, #1c1917 100%)' },
  { id: 'asset-slate-arch', label: 'Architectural Slate', kind: 'pattern', css: 'repeating-linear-gradient(-45deg, rgba(255,255,255,0.05) 0 8px, transparent 8px 16px), linear-gradient(135deg, #1f2937 0%, #374151 55%, #111827 100%)' },
];

export const FOLDER_COLORS = ['#1F4FD8', '#A70B18', '#0F766E', '#7C3AED', '#B45309', '#334155'];

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const s = String(reader.result ?? '');
      const comma = s.indexOf(',');
      resolve(comma >= 0 ? s.slice(comma + 1) : s);
    };
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.readAsDataURL(file);
  });
}
