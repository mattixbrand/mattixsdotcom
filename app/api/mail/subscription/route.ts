import { requireAccountSession } from "@/lib/account/session";
import { registerAccountSubscriber, setSubscriberStatus } from "@/lib/mail/subscribe";

export async function POST(request: Request) {
  const auth = await requireAccountSession(request);
  if (!auth.ok) return auth.response;
  let payload: Record<string, unknown>;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ error: "json" }, { status: 400 });
  }
  if (typeof payload.subscribed !== "boolean" || !auth.session.email) {
    return Response.json({ error: "subscription" }, { status: 400 });
  }
  await registerAccountSubscriber({ uid: auth.session.uid, email: auth.session.email });
  const status = await setSubscriberStatus(auth.session.email, payload.subscribed);
  if (!status) return Response.json({ error: "subscription" }, { status: 404 });
  return Response.json({ subscribed: status === "subscribed" });
}
