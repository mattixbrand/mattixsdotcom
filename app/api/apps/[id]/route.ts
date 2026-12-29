import { connection } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { requireAccountSession } from "@/lib/account/session";
import { appsAccess } from "@/lib/apps/access";
import { deleteApp, rotateAppSecret } from "@/lib/apps/store";

export const maxDuration = 60;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  await connection();
  const auth = await requireAccountSession(request);
  if (!auth.ok) return auth.response;
  try {
    const access = await appsAccess(auth.session.uid, auth.session.email);
    if (!access.allowed) return Response.json({ error: "premium" }, { status: 403 });
    const { id } = await params;
    const rotated = await rotateAppSecret(auth.session.uid, id);
    if (!rotated) return Response.json({ error: "app" }, { status: 404 });
    return Response.json(rotated);
  } catch (error) {
    unstable_rethrow(error);
    return Response.json({ error: "apps" }, { status: 502 });
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  await connection();
  const auth = await requireAccountSession(request);
  if (!auth.ok) return auth.response;
  try {
    const access = await appsAccess(auth.session.uid, auth.session.email);
    if (!access.allowed) return Response.json({ error: "premium" }, { status: 403 });
    const { id } = await params;
    const deleted = await deleteApp(auth.session.uid, id);
    if (!deleted) return Response.json({ error: "app" }, { status: 404 });
    return Response.json({ ok: true });
  } catch (error) {
    unstable_rethrow(error);
    return Response.json({ error: "apps" }, { status: 502 });
  }
}
