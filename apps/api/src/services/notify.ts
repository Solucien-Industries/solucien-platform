import { ConsoleEmailProvider, ResendEmailProvider, renderEmail, type EmailProvider, type EmailTemplateId, type EmailVars } from '@solucien/notifications';
import { newId } from '@solucien/utils';
import type { Env } from '@solucien/config';
import type { Tables, AppContext } from '../context';
import type { SettingsService } from './settings';

export class MailService {
  private provider: EmailProvider;
  constructor(private env: Env, private t: Tables, private settings: SettingsService, private log: AppContext['log']) {
    this.provider = env.RESEND_API_KEY ? new ResendEmailProvider(env.RESEND_API_KEY, env.MAIL_FROM) : new ConsoleEmailProvider((m) => log.info(m));
  }
  /** `critical` mails (verification, password reset) are sent even if the optional Notifications module is off. */
  async send(to: string, template: EmailTemplateId, vars: Omit<EmailVars, 'brand'>, opts: { critical?: boolean } = {}) {
    if (!opts.critical && !this.settings.moduleEnabled('notifications')) return;
    const { subject, text } = renderEmail(template, { ...vars, brand: this.settings.brand().name });
    const id = newId('eml');
    let status = 'sent'; let error: string | null = null;
    try { await this.provider.send({ to, subject, text }); } catch (e) { status = 'failed'; error = (e as Error).message; this.log.error({ err: error, to }, 'email delivery failed'); }
    this.t.emails.insert({ id, toAddress: to, subject, body: text, status, provider: this.provider.id, error, createdAt: new Date().toISOString() });
  }
}

export interface NotificationInput { type: string; title: string; body?: string; link?: string | null }
export class NotifyService {
  constructor(private t: Tables, private settings: SettingsService, private mail: MailService) {}
  /** In-app + optional email, only when the Notifications module is enabled. */
  async notify(userId: string, n: NotificationInput, email?: { template: EmailTemplateId; vars: Omit<EmailVars, 'brand'> }) {
    if (!this.settings.moduleEnabled('notifications')) return;
    this.t.notifications.insert({ id: newId('ntf'), userId, type: n.type, title: n.title, body: n.body ?? '', link: n.link ?? null, readAt: null, createdAt: new Date().toISOString() });
    if (email) {
      const u = this.t.users.get(userId);
      if (u) await this.mail.send(u.email, email.template, { name: u.name, ...email.vars });
    }
  }
}
