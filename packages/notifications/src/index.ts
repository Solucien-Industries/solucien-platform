/** Channel-agnostic notification adapters. Providers are swapped by configuration only. */
export interface EmailMessage { to: string; subject: string; text: string }
export interface SmsMessage { to: string; text: string }
export interface PushMessage { token: string; title: string; body: string }

export interface EmailProvider { id: string; send(m: EmailMessage): Promise<void> }
export interface SmsProvider { id: string; send(m: SmsMessage): Promise<void> }
export interface PushProvider { id: string; send(m: PushMessage): Promise<void> }

/** Development provider: emails are recorded by the API in the outbox and logged, never sent. */
export class ConsoleEmailProvider implements EmailProvider {
  id = 'console';
  constructor(private log: (msg: string) => void = (m) => console.info(m)) {}
  async send(m: EmailMessage) { this.log(`[email:console] to=${m.to} subject="${m.subject}"`); }
}
export class ResendEmailProvider implements EmailProvider {
  id = 'resend';
  constructor(private apiKey: string, private from: string, private fetchImpl: typeof fetch = fetch) {}
  async send(m: EmailMessage) {
    const res = await this.fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: this.from, to: [m.to], subject: m.subject, text: m.text }),
    });
    if (!res.ok) throw new Error(`Email provider responded ${res.status}`);
  }
}
export class ConsoleSmsProvider implements SmsProvider {
  id = 'console';
  async send(m: SmsMessage) { console.info(`[sms:console] to=${m.to}`); }
}
export class ConsolePushProvider implements PushProvider {
  id = 'console';
  async send(m: PushMessage) { console.info(`[push:console] title="${m.title}"`); }
}

export type EmailTemplateId = 'verify_email' | 'reset_password' | 'welcome' | 'project_ready' | 'provisioning_failed' | 'project_shared' | 'template_deprecated';
export interface EmailVars { brand: string; name?: string; link?: string; project?: string; template?: string; [k: string]: string | undefined }

export function renderEmail(id: EmailTemplateId, v: EmailVars): { subject: string; text: string } {
  const hi = `Hello${v.name ? ` ${v.name}` : ''},`;
  const sign = `\n\n— The ${v.brand} team`;
  switch (id) {
    case 'verify_email': return { subject: `Verify your ${v.brand} email`, text: `${hi}\n\nConfirm your email address to finish setting up your account:\n${v.link}\n\nThe link expires in 24 hours. If you did not create an account you can ignore this message.${sign}` };
    case 'reset_password': return { subject: `Reset your ${v.brand} password`, text: `${hi}\n\nWe received a request to reset your password. Use this link within 1 hour:\n${v.link}\n\nIf you did not request this, no action is needed.${sign}` };
    case 'welcome': return { subject: `Welcome to ${v.brand}`, text: `${hi}\n\nYour account is ready. Browse the template marketplace to start your first project: ${v.link}${sign}` };
    case 'project_ready': return { subject: `Your project “${v.project}” is ready`, text: `${hi}\n\nProvisioning finished for “${v.project}” (template: ${v.template}). Open your workspace: ${v.link}${sign}` };
    case 'provisioning_failed': return { subject: `Provisioning failed for “${v.project}”`, text: `${hi}\n\nWe could not finish setting up “${v.project}”. No duplicate resources were created and you can retry from your workspace: ${v.link}${sign}` };
    case 'project_shared': return { subject: `${v.project} was shared with you`, text: `${hi}\n\nYou now have access to the project “${v.project}”: ${v.link}${sign}` };
    case 'template_deprecated': return { subject: `Template ${v.template} was deprecated`, text: `${hi}\n\nThe template “${v.template}” used by “${v.project}” has been deprecated. Your project is unchanged; see the workspace for guidance: ${v.link}${sign}` };
  }
}
