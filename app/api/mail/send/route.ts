import { connection } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { requireAdminSession } from "@/lib/account/session";
import { sendMail } from "@/lib/mail";
import { listSubscribers, subscriberCounts, unsubscribeUrl, type MailAudience } from "@/lib/mail/subscribe";

export const maxDuration = 60;

const BATCH = 5;

export async function GET(request: Request) {
  await connection();
  const auth = await requireAdminSession(request);
  if (!auth.ok) return auth.response;
  try {
    return Response.json(await subscriberCounts());
  } catch (error) {
    unstable_rethrow(error);
    return Response.json({ error: "mail" }, { status: 502 });
  }
}

export async function POST(request: Request) {
  const auth = await requireAdminSession(request);
  if (!auth.ok) return auth.response;

  let payload: Record<string, unknown>;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ error: "json" }, { status: 400 });
  }
  const subject = typeof payload.subject === "string" ? payload.subject.trim() : "";
  const text = typeof payload.text === "string" ? payload.text.trim() : "";
  if (subject.length < 2 || subject.length > 120 || text.length < 2 || text.length > 4000) {
    return Response.json({ error: "message" }, { status: 400 });
  }
  const audience: MailAudience =
    payload.audience === "account" || payload.audience === "contact" ? payload.audience : "all";
  const only = typeof payload.only === "string" ? payload.only.trim() : "";
  const cursor = typeof payload.cursor === "string" ? payload.cursor : "";

  const subscribers = (await listSubscribers(audience, only)).sort((a, b) => (a.email < b.email ? -1 : a.email > b.email ? 1 : 0));
  const remaining = subscribers.filter((item) => item.email > cursor);
  const batch = remaining.slice(0, BATCH);
  const results = await Promise.all(
    batch.map((subscriber) =>
      sendMail({
        to: subscriber.email,
        subject,
        text: `${subscriber.name ? `${subscriber.name},\n\n` : ""}${text}\n\nUnsubscribe: ${unsubscribeUrl(subscriber)}`,
      }),
    ),
  );
  const sent = results.filter((result) => result.ok).length;
  const next = remaining.length > BATCH ? batch[batch.length - 1]!.email : "";
  return Response.json({ ok: true, sent, failed: batch.length - sent, total: subscribers.length, next });
}
