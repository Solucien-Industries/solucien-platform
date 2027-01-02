import { useEffect, useState, type DragEvent } from 'react';
import { Palette, Upload, Trash2 } from 'lucide-react';
import type { BrandKitDto, FontPairingId, TeamDto } from '@solucien/types';
import { Button, Card, CardHeader, Field, SelectField, TextField, useAsync, useToast } from '@solucien/ui';
import { api, errMsg } from '../api';
import { FONT_PAIRINGS, fileToBase64, fontFamilyFor } from './StudioData';

export function BrandKitCard({ teams = [] }: { teams?: TeamDto[] }) {
  const toast = useToast();
  const kits = useAsync(() => api.brandKits().catch(() => []), []);
  const [teamId, setTeamId] = useState<string>('');
  const [name, setName] = useState('My Brand');
  const [primaryColor, setPrimaryColor] = useState('#A70B18');
  const [accentColor, setAccentColor] = useState('#1F4FD8');
  const [fontPairing, setFontPairing] = useState<FontPairingId>('inter');
  const [tagline, setTagline] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [logoAssetId, setLogoAssetId] = useState<string | null>(null);
  const [kitId, setKitId] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  useEffect(() => {
    const list = kits.data ?? [];
    const found = list.find((k) => (teamId ? k.teamId === teamId : !k.teamId));
    if (found) {
      setKitId(found.id);
      setName(found.name);
      setPrimaryColor(found.primaryColor);
      setAccentColor(found.accentColor);
      setFontPairing(found.fontPairing);
      setTagline(found.tagline);
      setContactEmail(found.contactEmail);
      setPhone(found.phone);
      setAddress(found.address);
      setLogoAssetId(found.logoAssetId);
    } else {
      setKitId(undefined);
      setName(teamId ? `${teams.find((t) => t.id === teamId)?.name ?? 'Team'} Brand` : 'My Brand');
      setPrimaryColor('#A70B18');
      setAccentColor('#1F4FD8');
      setFontPairing('inter');
      setTagline('');
      setContactEmail('');
      setPhone('');
      setAddress('');
      setLogoAssetId(null);
    }
  }, [kits.data, teamId, teams]);

  const handleUpload = async (file: File) => {
    if (file.size > 1024 * 1024) {
      toast.error('Image too large', 'Please use a PNG, JPEG, or WebP under 1 MB.');
      return;
    }
    setUploading(true);
    try {
      const b64 = await fileToBase64(file);
      const res = await api.uploadStudioAsset({ filename: file.name, dataBase64: b64 });
      setLogoAssetId(res.id);
      toast.success('Logo uploaded');
    } catch (e) {
      toast.error('Upload failed', errMsg(e));
    } finally {
      setUploading(false);
    }
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void handleUpload(file);
  };

  const save = async () => {
    setBusy(true);
    try {
      const saved: BrandKitDto = await api.saveBrandKit({
        id: kitId,
        teamId: teamId || null,
        name: name.trim() || 'My Brand',
        primaryColor,
        accentColor,
        fontPairing,
        tagline,
        contactEmail,
        phone,
        address,
        logoAssetId,
      });
      setKitId(saved.id);
      kits.reload();
      toast.success('Brand Kit saved', 'Apply it in one click when starting any template.');
    } catch (e) {
      toast.error('Could not save Brand Kit', errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const font = fontFamilyFor(fontPairing);
  const logoUrl = api.assetUrl(logoAssetId);

  return (
    <Card>
      <CardHeader
        title="Brand Kit"
        description="Save your logo, colors, typography, and contact details once — apply them to any template in one click."
        actions={teams.length > 0 && (
          <div style={{ width: 190 }}>
            <SelectField aria-label="Brand kit scope" value={teamId} onChange={(e) => setTeamId(e.target.value)}>
              <option value="">Personal Brand Kit</option>
              {teams.map((tm) => <option key={tm.id} value={tm.id}>{tm.name}</option>)}
            </SelectField>
          </div>
        )}
      />
      <div className="card-body stack">
        <div
          className="brandkit-preview"
          style={{
            background: `linear-gradient(135deg, ${primaryColor} 0%, ${accentColor} 100%)`,
            fontFamily: font.body,
          }}
        >
          <div className="row-between wrap" style={{ gap: 12 }}>
            <div className="row" style={{ gap: 12 }}>
              {logoUrl ? (
                <img src={logoUrl} alt="" className="brandkit-logo-img" />
              ) : (
                <span className="brandkit-logo-fallback"><Palette size={18} /></span>
              )}
              <div>
                <div style={{ fontFamily: font.heading, fontSize: 18, fontWeight: 700, color: '#fff' }}>{name || 'Your Brand'}</div>
                <div style={{ fontSize: 12.5, color: 'rgba(255,255,255,0.86)' }}>{tagline || 'Your brand tagline appears here.'}</div>
              </div>
            </div>
            <div className="row-sm mono small" style={{ color: 'rgba(255,255,255,0.9)' }}>
              <span>{primaryColor.toUpperCase()}</span>
              <span>·</span>
              <span>{font.label}</span>
            </div>
          </div>
        </div>

        <div
          className={`studio-dropzone${dragOver ? ' over' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
        >
          <div className="row-between wrap" style={{ gap: 10 }}>
            <div className="row-sm small">
              <Upload size={15} />
              <span>{uploading ? 'Uploading logo…' : 'Drag & drop logo here (PNG, JPEG, WebP · max 1 MB)'}</span>
            </div>
            <div className="row-sm">
              <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>
                Choose file
                <input hidden type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleUpload(f); e.target.value = ''; }} />
              </label>
              {logoAssetId && (
                <Button size="sm" variant="ghost" icon aria-label="Remove logo" onClick={() => setLogoAssetId(null)}><Trash2 size={14} /></Button>
              )}
            </div>
          </div>
        </div>

        <div className="grid grid-2">
          <TextField label="Brand / Business name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
          <SelectField label="Typography pairing" value={fontPairing} onChange={(e) => setFontPairing(e.target.value as FontPairingId)}>
            {FONT_PAIRINGS.map((f) => <option key={f.id} value={f.id}>{f.label} — {f.sample}</option>)}
          </SelectField>
        </div>

        <div className="grid grid-2">
          <Field label="Primary color">
            <div className="row-sm">
              <input type="color" className="input" style={{ width: 52, padding: 3 }} value={primaryColor} onChange={(e) => setPrimaryColor(e.target.value)} />
              <TextField value={primaryColor} onChange={(e) => setPrimaryColor(e.target.value)} />
            </div>
          </Field>
          <Field label="Accent color">
            <div className="row-sm">
              <input type="color" className="input" style={{ width: 52, padding: 3 }} value={accentColor} onChange={(e) => setAccentColor(e.target.value)} />
              <TextField value={accentColor} onChange={(e) => setAccentColor(e.target.value)} />
            </div>
          </Field>
        </div>

        <TextField label="Tagline" value={tagline} onChange={(e) => setTagline(e.target.value)} placeholder="Built for teams that ship." />
        <div className="grid grid-3">
          <TextField label="Contact email" type="email" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} placeholder="hello@brand.co" />
          <TextField label="Phone" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+27 12 000 0000" />
          <TextField label="Address / City" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Pretoria, South Africa" />
        </div>

        <div className="row" style={{ justifyContent: 'flex-end' }}>
          {kitId && (
            <Button variant="ghost" onClick={async () => {
              try { await api.deleteBrandKit(kitId); setKitId(undefined); kits.reload(); toast.success('Brand Kit removed'); }
              catch (e) { toast.error('Could not delete', errMsg(e)); }
            }}>Delete</Button>
          )}
          <Button variant="primary" loading={busy} onClick={save}>Save Brand Kit</Button>
        </div>
      </div>
    </Card>
  );
}
