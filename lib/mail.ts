import "server-only";
import nodemailer, { type Transporter } from "nodemailer";
import { site } from "@/lib/site";

export type MailMessage = {
  to: string | string[];
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
};

const globalForMail = globalThis as { mattixGmail?: Transporter };

function gmailUser() {
  return process.env.GMAIL_USER?.trim() || "mattixes.team@gmail.com";
}

function gmailPass() {
  return (process.env.GMAIL_APP_PASSWORD || "").replace(/\s+/g, "");
}

export function noReplyEmail() {
  return process.env.NO_REPLY_EMAIL?.trim() || "no-reply@mattixs.com";
}

export function mailFrom() {
  return process.env.MAIL_FROM?.trim() || process.env.CONTACT_FROM?.trim() || `Mattix <${noReplyEmail()}>`;
}

export function mailConfigured() {
  return Boolean(
    (process.env.CF_EMAIL_API_TOKEN?.trim() && process.env.CF_ACCOUNT_ID?.trim()) ||
      gmailPass() ||
      process.env.RESEND_API_KEY?.trim(),
  );
}

function recipients(to: string | string[]) {
  return Array.isArray(to) ? to : [to];
}

function companyMailbox(address: string) {
  return address.trim().toLowerCase().split("@").at(-1) === "mattixs.com";
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function otpMail(kind: "sign-in" | "verify" | "reset", code: string) {
  const purpose =
    kind === "verify" ? "email verification code" : kind === "reset" ? "password reset code" : "sign-in code";
  const subject =
    kind === "verify"
      ? "Your Mattix Account verification code"
      : kind === "reset"
        ? "Your Mattix Account password reset code"
        : "Your Mattix Account sign-in code";
  const ignore =
    kind === "verify"
      ? "If you did not create a Mattix Account, ignore this message."
      : kind === "reset"
        ? "If you did not ask to reset a password, ignore this message. Your password stays the same."
        : "If you did not try to sign in, ignore this message and review your account security.";
  const text = `${code}\n\nYour Mattix Account ${purpose} is ${code}. It expires in 10 minutes.\n\nEnter this code at https://www.mattixs.com/en/account\n\n${ignore}\nDo not share this code.`;
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f4efe6;font-family:Arial,Helvetica,sans-serif;color:#1f1a14">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#fffdf8;border:1px solid #e2d8c8">
<tr><td style="padding:20px 28px;border-bottom:1px solid #e2d8c8;font-size:20px;font-weight:bold;letter-spacing:1px">Mattix</td></tr>
<tr><td style="padding:24px 28px">
<p style="margin:0 0 12px;font-size:15px;line-height:1.6">Your Mattix Account ${escapeHtml(purpose)} is:</p>
<p style="margin:0 0 16px;font-size:32px;letter-spacing:6px;font-weight:bold">${escapeHtml(code)}</p>
<p style="margin:0 0 12px;font-size:15px;line-height:1.6">It expires in 10 minutes. Enter it at <a href="https://www.mattixs.com/en/account" style="color:#8a5a2b">https://www.mattixs.com/en/account</a>.</p>
<p style="margin:0;font-size:15px;line-height:1.6">${escapeHtml(ignore)} Do not share this code.</p>
</td></tr>
<tr><td style="padding:16px 28px;border-top:1px solid #e2d8c8;font-size:12px;color:#6f665a">Mattix · https://www.mattixs.com · ${escapeHtml(noReplyEmail())}</td></tr>
</table></td></tr></table></body></html>`;
  return { subject, text, html };
}

export function brandedHtml(subject: string, text: string) {
  const body = escapeHtml(text).replace(/(https:\/\/[^\s<]+)/g, '<a href="$1" style="color:#8a5a2b">$1</a>');
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#f4efe6;font-family:Arial,Helvetica,sans-serif;color:#1f1a14">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#fffdf8;border:1px solid #e2d8c8">
<tr><td style="padding:20px 28px;border-bottom:1px solid #e2d8c8;font-size:20px;font-weight:bold;letter-spacing:1px">Mattix</td></tr>
<tr><td style="padding:24px 28px"><h1 style="margin:0 0 16px;font-size:18px">${escapeHtml(subject)}</h1>
<div style="font-size:15px;line-height:1.6;white-space:pre-wrap">${body}</div></td></tr>
<tr><td style="padding:16px 28px;border-top:1px solid #e2d8c8;font-size:12px;color:#6f665a">Mattix · https://www.mattixs.com · ${escapeHtml(noReplyEmail())}</td></tr>
</table></td></tr></table></body></html>`;
}

async function sendCloudflare(message: MailMessage) {
  const token = process.env.CF_EMAIL_API_TOKEN?.trim();
  const account = process.env.CF_ACCOUNT_ID?.trim();
  if (!token || !account) return false;
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/email/sending/send`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: { address: noReplyEmail(), name: "Mattix" },
      to: recipients(message.to),
      subject: message.subject,
      text: message.text,
      html: message.html,
      reply_to: message.replyTo || noReplyEmail(),
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    const failure = (await response.json().catch(() => null)) as { errors?: Array<{ code?: number }> } | null;
    console.error(`Cloudflare mail failed: ${failure?.errors?.[0]?.code ?? response.status}`);
    return false;
  }
  const body = (await response.json().catch(() => null)) as {
    success?: boolean;
    result?: { permanent_bounces?: string[]; delivered?: string[]; queued?: string[] };
  } | null;
  if (!body || body.success === false) return false;
  const result = body.result;
  if (result?.permanent_bounces?.length) return false;
  if (Array.isArray(result?.delivered) && Array.isArray(result?.queued)) {
    return result.delivered.length + result.queued.length > 0;
  }
  return true;
}

function gmailTransport(pass: string) {
  return nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
    auth: { user: gmailUser(), pass },
  });
}

async function sendGmail(message: MailMessage) {
  const pass = gmailPass();
  if (!pass) return false;
  const mail = {
    from: `Mattix <${gmailUser()}>`,
    to: message.to,
    subject: message.subject,
    text: message.text,
    html: message.html,
    replyTo: message.replyTo || noReplyEmail(),
  };
  globalForMail.mattixGmail ??= gmailTransport(pass);
  try {
    const info = await globalForMail.mattixGmail.sendMail(mail);
    return (info.accepted?.length ?? 1) > 0;
  } catch {
    globalForMail.mattixGmail.close();
    globalForMail.mattixGmail = gmailTransport(pass);
    try {
      const info = await globalForMail.mattixGmail.sendMail(mail);
      return (info.accepted?.length ?? 1) > 0;
    } catch {
      console.error("Gmail mail failed");
      return false;
    }
  }
}

async function sendResend(message: MailMessage) {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) return false;
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: mailFrom(),
      to: recipients(message.to),
      reply_to: message.replyTo || noReplyEmail(),
      subject: message.subject,
      text: message.text,
      html: message.html,
    }),
    signal: AbortSignal.timeout(10000),
  });
  return response.ok;
}

export async function sendMail(input: MailMessage) {
  const message = { ...input, html: input.html ?? brandedHtml(input.subject, input.text) };
  const all = recipients(message.to).map((address) => address.trim()).filter(Boolean);
  const internal = all.filter(companyMailbox);
  const external = all.filter((address) => !companyMailbox(address));
  let via: "cloudflare" | "gmail" | "resend" | "none" = "none";

  if (external.length) {
    const cloudflare = await sendCloudflare({ ...message, to: external }).catch(() => false);
    const resent = cloudflare ? false : await sendResend({ ...message, to: external }).catch(() => false);
    const gmail = cloudflare || resent ? false : await sendGmail({ ...message, to: external }).catch(() => false);
    if (!cloudflare && !resent && !gmail) return { ok: false as const, via: "none" as const };
    via = cloudflare ? "cloudflare" : resent ? "resend" : "gmail";
  }
  if (internal.length) {
    const gmail = await sendGmail({ ...message, to: internal }).catch(() => false);
    if (!gmail) return { ok: false as const, via: "none" as const };
    if (via === "none") via = "gmail";
  }
  if (!all.length) return { ok: false as const, via: "none" as const };
  return { ok: true as const, via };
}

export function staffInboxes() {
  return [site.email, site.personalEmail];
}
