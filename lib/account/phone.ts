import "server-only";
import { dropChallenge, getChallenge, overLimit, putChallenge } from "@/lib/account/challenge";
import { codeMatches, decryptSecret, encryptSecret, hashCode, randomCode } from "@/lib/account/crypto";
import { confirmTelegramLoginCode, sendTelegramLoginCode, telegramAppConfigured } from "@/lib/account/telegram";
import { sendWhatsAppCode, whatsappAppConfigured } from "@/lib/account/whatsapp";

type PhoneChallenge = {
  phone: string;
  hash: string;
  channel: string;
  phoneCodeHash?: string;
  session?: string;
};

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

  if (channel === "telegram") {
    const sent = await sendTelegramLoginCode(phone).catch(() => null);
    if (!sent?.phoneCodeHash || !sent.session) return "send" as const;
    await putChallenge(
      challengeKey(uid),
      { phone, hash: "", channel, phoneCodeHash: sent.phoneCodeHash, session: encryptSecret(sent.session) } satisfies PhoneChallenge,
      600,
    );
    return "ok" as const;
  }

  const code = randomCode(6);
  if (!(await sendWhatsAppCode(phone, code))) return "send" as const;
  await putChallenge(challengeKey(uid), { phone, hash: hashCode(code), channel } satisfies PhoneChallenge, 600);
  return "ok" as const;
}

export async function confirmPhoneChallenge(uid: string, code: string) {
  const challenge = await getChallenge<PhoneChallenge>(challengeKey(uid));
  if (!challenge) return null;
  if (await overLimit(`phone-try:${uid}`, 5, 15 * 60)) {
    await dropChallenge(challengeKey(uid));
    return null;
  }
  const clean = code.replace(/\s+/g, "");
  let ok = false;
  if (challenge.channel === "telegram") {
    if (!challenge.phoneCodeHash || !challenge.session) return null;
    ok = await confirmTelegramLoginCode({
      phone: challenge.phone,
      code: clean,
      phoneCodeHash: challenge.phoneCodeHash,
      session: decryptSecret(challenge.session),
    }).catch(() => false);
  } else {
    ok = codeMatches(challenge.hash, clean);
  }
  if (!ok) return null;
  await dropChallenge(challengeKey(uid));
  return challenge.phone;
}
