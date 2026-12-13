import nodemailer, { type Transporter } from 'nodemailer';
import { config } from '../config/env.js';
import { logger } from './monitoring.js';

let transport: Transporter | null = null;

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/**
 * Sends email over SMTP (Mailpit in development, any SMTP provider in production).
 * Without SMTP_URL the message is logged instead, so flows still work locally.
 */
/** In tests (NODE_ENV=test), sent mail is collected here instead of being delivered. */
export const testOutbox: Mail[] = [];

export async function sendMail(mail: Mail): Promise<void> {
  if (process.env.NODE_ENV === 'test') {
    testOutbox.push(mail);
    return;
  }
  if (!config.mail.smtpUrl) {
    logger.info(`[mail] (SMTP_URL not set) to=${mail.to} subject="${mail.subject}"\n${mail.text}`);
    return;
  }
  transport ??= nodemailer.createTransport(config.mail.smtpUrl);
  await transport.sendMail({ from: config.mail.from, ...mail });
}

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** Simple branded HTML email with one call-to-action button. */
export function actionEmail(o: {
  heading: string;
  body: string;
  action: string;
  url: string;
  footer: string;
}) {
  const text = `${o.heading}\n\n${o.body}\n\n${o.action}: ${o.url}\n\n${o.footer}`;
  const html = `<!doctype html><html><body style="margin:0;background:#f4f4f9;font-family:Inter,Arial,sans-serif;color:#14141f">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 12px">
<table width="520" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:14px;border:1px solid #e9e9f1">
<tr><td style="padding:28px 32px 8px;font-size:18px;font-weight:700">streamline</td></tr>
<tr><td style="padding:8px 32px;font-size:20px;font-weight:600">${escape(o.heading)}</td></tr>
<tr><td style="padding:8px 32px 20px;font-size:15px;line-height:1.6;color:#4b4b5c">${escape(o.body)}</td></tr>
<tr><td style="padding:0 32px 24px"><a href="${escape(o.url)}" style="display:inline-block;background:#5b46f5;color:#fff;text-decoration:none;padding:12px 20px;border-radius:10px;font-weight:600">${escape(o.action)}</a></td></tr>
<tr><td style="padding:0 32px 28px;font-size:12.5px;color:#9a9aae">${escape(o.footer)}<br/>${escape(o.url)}</td></tr>
</table></td></tr></table></body></html>`;
  return { text, html };
}
