import type { DeployLinkDto } from '@solucien/types';

/** Generates one-click deployment deep links for a ready project repository. */
export function buildDeployLinks(repoUrl: string, projectName: string): DeployLinkDto[] {
  let parsed: URL;
  try { parsed = new URL(repoUrl); } catch { return []; }
  if (!['https:', 'http:'].includes(parsed.protocol)) return [];
  const encoded = encodeURIComponent(repoUrl);
  const name = encodeURIComponent(projectName.toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 40) || 'solucien-project');
  return [
    { provider: 'vercel', label: 'Deploy to Vercel', description: 'Zero-config edge hosting for React, Vite, and Next.js front-ends.', url: `https://vercel.com/new/clone?repository-url=${encoded}&project-name=${name}` },
    { provider: 'netlify', label: 'Deploy to Netlify', description: 'Automated builds, previews, and global CDN for static and full-stack sites.', url: `https://app.netlify.com/start/deploy?repository=${encoded}` },
    { provider: 'render', label: 'Deploy to Render', description: 'Managed web services, Node.js APIs, background workers, and PostgreSQL.', url: `https://render.com/deploy?repo=${encoded}` },
    { provider: 'cloudflare', label: 'Deploy to Cloudflare', description: 'Pages and Workers connected directly to your repository branch.', url: `https://dash.cloudflare.com/?to=/:account/pages/new/provider/github&repository=${encoded}` },
  ];
}
