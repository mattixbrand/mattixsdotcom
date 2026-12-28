import { after } from "next/server";
import { clientIp, overLimit } from "@/lib/account/challenge";
import { contactBody, contactSubject, mailtoHref, validateContact } from "@/lib/contact";
import { mailConfigured, sendMail, staffInboxes } from "@/lib/mail";
import { unsubscribeUrl, upsertSubscriber } from "@/lib/mail/subscribe";
import { verifyTurnstile } from "@/lib/turnstile";

export const maxDuration = 60;

export async function POST(request: Request) {
  let payload: Record<string, unknown>;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ error: "Send the form as JSON." }, { status: 400 });
  }

  const parsed = validateContact(payload);
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  if (!parsed.value) return Response.json({ ok: true, delivery: "sent" });
  const challenge = await verifyTurnstile(payload.turnstileToken, request, "contact");
  if (!challenge.ok) return Response.json({ error: "captcha" }, { status: 403 });

  const message = parsed.value;
  if (await overLimit(`contact:${clientIp(request)}`, 8, 60 * 60).catch(() => false)) {
    return Response.json({ error: "send" }, { status: 429 });
  }
  const subscriber = await upsertSubscriber({
    email: message.email,
    name: message.name,
    source: "contact",
    locale: typeof payload.locale === "string" ? payload.locale : "",
  }).catch(() => null);

  if (mailConfigured()) {
    const sent = await sendMail({
      to: staffInboxes(),
      replyTo: message.email,
      subject: contactSubject(message),
      text: contactBody(message),
    });
    if (!sent.ok) return Response.json({ error: "send" }, { status: 502 });
    after(async () => {
      if (await overLimit(`contact-confirm:${message.email.toLowerCase()}`, 3, 60 * 60).catch(() => false)) return;
      await sendMail({
        to: message.email,
        replyTo: staffInboxes()[0],
        subject: "Mattix received your message",
        text: `Hello ${message.name},\n\nMattix received your message. We will reply from the Mattix inbox.${
          subscriber?.status === "subscribed"
            ? `\n\nWe may send follow-ups and reminders to this address.\nUnsubscribe: ${unsubscribeUrl(subscriber)}`
            : ""
        }`,
      }).catch(() => null);
    });
    return Response.json({ ok: true, delivery: "sent" });
  }

  return Response.json({
    ok: true,
    delivery: "mailto",
    href: mailtoHref(message, staffInboxes()),
  });
}
