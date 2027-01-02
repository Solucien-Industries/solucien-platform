import { describe, it, expect, vi } from 'vitest';
import { ConsoleEmailProvider, ResendEmailProvider, renderEmail, type EmailTemplateId } from './index';

describe('notifications', () => {
  it('renders every email template with brand and variables', () => {
    const templates: EmailTemplateId[] = ['verify_email', 'reset_password', 'welcome', 'project_ready', 'provisioning_failed', 'project_shared', 'template_deprecated'];
    for (const id of templates) {
      const msg = renderEmail(id, { brand: 'Solucien', name: 'Alex', link: 'https://example.com', project: 'Demo', template: 'Booking' });
      expect(msg.subject.length).toBeGreaterThan(3);
      expect(msg.text).toContain('Solucien');
      expect(msg.text).toContain('https://example.com');
    }
  });

  it('logs console emails without throwing', async () => {
    const log = vi.fn();
    const p = new ConsoleEmailProvider(log);
    await p.send({ to: 'a@b.co', subject: 'Hello', text: 'Body' });
    expect(log).toHaveBeenCalledWith(expect.stringContaining('a@b.co'));
  });

  it('sends Resend emails and surfaces non-2xx responses', async () => {
    const okFetch = vi.fn(async () => new Response('{}', { status: 200 }));
    const resend = new ResendEmailProvider('re_test_1', 'Solucien <no-reply@example.com>', okFetch as typeof fetch);
    await resend.send({ to: 'u@example.com', subject: 'Hi', text: 'Test' });
    expect(okFetch).toHaveBeenCalledWith('https://api.resend.com/emails', expect.objectContaining({ method: 'POST' }));

    const failFetch = vi.fn(async () => new Response('err', { status: 500 }));
    const failing = new ResendEmailProvider('re_test_1', 'from@example.com', failFetch as typeof fetch);
    await expect(failing.send({ to: 'u@example.com', subject: 'Hi', text: 'Test' })).rejects.toThrow('500');
  });
});
