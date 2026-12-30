import "server-only";
import { after } from "next/server";
import { dropChallenge, getChallenge, overLimit, putChallenge, takeChallenge } from "@/lib/account/challenge";
import { codeMatches, hashCode, randomCode } from "@/lib/account/crypto";
import { reportTelegramVerified, sendTelegramCode, telegramAppConfigured } from "@/lib/account/telegram";
import { sendWhatsAppCode, whatsappAppConfigured } from "@/lib/account/whatsapp";

type PhoneChallenge = {
  phone: string;
  hash: string;
  channel: string;
  requestId?: string;
  tokenKey?: string;
};

const CODE_TTL = 600;

function challengeKey(uid: string) {
  return `phone:${uid}`;
}

export function normalizePhone(value: string) {
  const trimmed = value.trim().replace(/[^\d+]/g, "");
  if (!/^\+?[1-9]\d{7,14}$/.test(trimmed)) return "";
  return trimmed.startsWith("+") ? trimmed : `+${trimmed}`;
}

export async function startPhoneChallenge(uid: string, phone: string, channel: string) {
  if (channel === "telegram" && !telegramAppConfigured()) return "unavailable" as const;
  if (channel === "whatsapp" && !whatsappAppConfigured()) return "unavailable" as const;
  if ((await overLimit(`phone-send:${uid}`, 5, 15 * 60)) || (await overLimit(`phone-to:${phone}`, 5, 60 * 60))) {
    return "limit" as const;
  }

  const code = randomCode(6);
  let requestId = "";
  let tokenKey = "";
  let used = channel;
  if (channel === "telegram") {
    const sent = await sendTelegramCode(phone, code, CODE_TTL);
    requestId = sent.requestId;
    tokenKey = sent.tokenKey;
    if (!requestId) {
      if (!whatsappAppConfigured() || !(await sendWhatsAppCode(phone, code))) return "send" as const;
      used = "whatsapp";
    }
  } else if (!(await sendWhatsAppCode(phone, code))) {
    return "send" as const;
  }
  await putChallenge(
    challengeKey(uid),
    { phone, hash: hashCode(code), channel: used, requestId, tokenKey } satisfies PhoneChallenge,
    CODE_TTL,
  );
  return used === "whatsapp" ? ("whatsapp" as const) : ("telegram" as const);
}

export async function confirmPhoneChallenge(uid: string, code: string) {
  const challenge = await getChallenge<PhoneChallenge>(challengeKey(uid));
  if (!challenge?.hash) return null;
  if (await overLimit(`phone-try:${uid}`, 5, 15 * 60)) {
    await dropChallenge(challengeKey(uid));
    return null;
  }
  const clean = code.replace(/\s+/g, "");
  if (!codeMatches(challenge.hash, clean)) return null;
  if (!(await takeChallenge<PhoneChallenge>(challengeKey(uid)))) return null;
  if (challenge.channel === "telegram" && challenge.requestId) {
    const requestId = challenge.requestId;
    const tokenKey = challenge.tokenKey ?? "";
    after(() => reportTelegramVerified(requestId, clean, tokenKey));
  }
  return challenge.phone;
}

export async function confirmPhoneMfa(uid: string, phone: string, code: string) {
  const verified = await confirmPhoneChallenge(uid, code);
  return Boolean(verified && verified === phone);
}
