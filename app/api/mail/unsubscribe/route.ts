import { unsubscribeByToken } from "@/lib/mail/subscribe";

export async function POST(request: Request) {
  let payload: Record<string, unknown>;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ error: "json" }, { status: 400 });
  }
  const token = typeof payload.token === "string" ? payload.token : "";
  const ok = await unsubscribeByToken(token);
  return Response.json({ ok }, { status: ok ? 200 : 404 });
}
