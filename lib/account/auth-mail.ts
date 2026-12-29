import "server-only";
import { after } from "next/server";
import { dropChallenge, getChallenge, overLimit, putChallenge, takeChallenge } from "@/lib/account/challenge";
import { codeMatches, hashCode, randomCode } from "@/lib/account/crypto";
import { saveEmailVerified } from "@/lib/account/store";
import { findAccountUid, markFirebaseEmailVerified, passwordAdminReady, setAccountPassword } from "@/lib/firebase/admin";
import { sendMail } from "@/lib/mail";

type MailChallenge = {
  hash: string;
  email: string;
};

const CODE_TTL = 600;
const WINDOW = 15 * 60;

function verifyKey(uid: string) {
  return `mail-verify:${uid}`;
}

function resetKey(email: string) {
  return `mail-reset:${email}`;
}

export function securityNotice(email: string, change: string) {
  if (!email) return;
  after(async () => {
    await sendMail({
      to: email,
      subject: "Security alert for your Mattix Account",
      text: `${change}\n\nTime: ${new Date().toUTCString()}\n\nIf this was you, no action is needed. If you do not recognize this change, reset your password and review your account security at https://www.mattixs.com/en/account`,
    }).catch(() => null);
  });
}

async function checkCode(key: string, limitKey: string, code: string) {
  const challenge = await getChallenge<MailChallenge>(key);
  if (!challenge) return null;
  if (await overLimit(limitKey, 5, WINDOW)) {
    await dropChallenge(key);
    return null;
  }
  if (!codeMatches(challenge.hash, code)) return null;
  return takeChallenge<MailChallenge>(key);
}

export async function emailVerificationPending(uid: string) {
  return Boolean(await getChallenge<MailChallenge>(verifyKey(uid)));
}

export async function startEmailVerification(uid: string, email: string) {
  if (!email) return "send" as const;
  if (await overLimit(`verify-send:${uid}`, 5, WINDOW)) return "limit" as const;
  const code = randomCode(6);
  await putChallenge(verifyKey(uid), { hash: hashCode(code), email } satisfies MailChallenge, CODE_TTL);
  const sent = await sendMail({
    to: email,
    subject: "Verify your Mattix Account email",
    text: `Your Mattix Account verification code is ${code}. It expires in 10 minutes.\n\nEnter it at https://www.mattixs.com/en/account\n\nIf you did not create a Mattix Account, ignore this message.`,
  });
  if (!sent.ok) {
    await dropChallenge(verifyKey(uid));
    return "send" as const;
  }
  return "ok" as const;
}

export async function startMfaEmail(uid: string, email: string) {
  if (!email) return "send" as const;
  if (await overLimit(`mfa-mail-send:${uid}`, 5, WINDOW)) return "limit" as const;
  const code = randomCode(6);
  await putChallenge(`mail-mfa:${uid}`, { hash: hashCode(code), email } satisfies MailChallenge, CODE_TTL);
  const sent = await sendMail({
    to: email,
    subject: "Your Mattix Account sign-in code",
    text: `Your Mattix Account sign-in code is ${code}. It expires in 10 minutes.\n\nIf you did not try to sign in, reset your password and review your account security.`,
  });
  if (!sent.ok) {
    await dropChallenge(`mail-mfa:${uid}`);
    return "send" as const;
  }
  return "ok" as const;
}

export async function confirmMfaEmail(uid: string, email: string, code: string) {
  const challenge = await checkCode(`mail-mfa:${uid}`, `mfa-mail-try:${uid}`, code);
  return Boolean(challenge && challenge.email.toLowerCase() === email.toLowerCase());
}

export async function confirmEmailVerification(uid: string, email: string, code: string) {
  const challenge = await checkCode(verifyKey(uid), `verify-try:${uid}`, code);
  if (!challenge || challenge.email.toLowerCase() !== email.toLowerCase()) return false;
  await saveEmailVerified(uid);
  await markFirebaseEmailVerified(uid).catch(() => false);
  return true;
}

export async function startPasswordReset(email: string, ip: string) {
  const clean = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean) || clean.length > 120) return "ok" as const;
  if (await overLimit(`reset-ip:${ip}`, 20, WINDOW)) return "limit" as const;
  if (await overLimit(`reset-send:${clean}`, 5, WINDOW)) return "limit" as const;
  if (!(await passwordAdminReady())) return "link" as const;
  const account = await findAccountUid(clean);
  if (!account.available) return "admin" as const;
  if (!account.uid) return "ok" as const;
  const code = randomCode(6);
  await putChallenge(resetKey(clean), { hash: hashCode(code), email: clean } satisfies MailChallenge, CODE_TTL);
  const sent = await sendMail({
    to: clean,
    subject: "Reset your Mattix Account password",
    text: `Your Mattix Account password reset code is ${code}. It expires in 10 minutes.\n\nIf you did not ask to reset a password, ignore this message. Your password stays the same.`,
  });
  if (!sent.ok) {
    await dropChallenge(resetKey(clean));
    return "link" as const;
  }
  return "code" as const;
}

export async function confirmPasswordReset(email: string, code: string, password: string) {
  const clean = email.trim().toLowerCase();
  if (password.length < 8 || password.length > 128) return { ok: false as const, reason: "password" as const };
  const challenge = await checkCode(resetKey(clean), `reset-try:${clean}`, code);
  if (!challenge) return { ok: false as const, reason: "code" as const };
  const uid = await setAccountPassword(clean, password).catch(() => "");
  if (!uid) return { ok: false as const, reason: "admin" as const };
  await saveEmailVerified(uid).catch(() => undefined);
  securityNotice(clean, "The password for your Mattix Account was reset.");
  return { ok: true as const, reason: "ok" as const };
}
