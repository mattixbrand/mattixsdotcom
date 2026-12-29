import { connection } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { requireAccountSession } from "@/lib/account/session";
import { appsAccess } from "@/lib/apps/access";
import { countApps, createApp, listApps, validRedirectUri } from "@/lib/apps/store";

export const maxDuration = 60;

export async function GET(request: Request) {
  await connection();
  const auth = await requireAccountSession(request);
  if (!auth.ok) return auth.response;
  try {
    const access = await appsAccess(auth.session.uid, auth.session.email);
    const apps = access.allowed ? await listApps(auth.session.uid) : [];
    return Response.json({ access, apps });
  } catch (error) {
    unstable_rethrow(error);
    return Response.json({ error: "apps" }, { status: 502 });
  }
}

export async function POST(request: Request) {
  await connection();
  const auth = await requireAccountSession(request);
  if (!auth.ok) return auth.response;
  try {
    const access = await appsAccess(auth.session.uid, auth.session.email);
    if (!access.allowed) return Response.json({ error: "premium" }, { status: 403 });
    const body = (await request.json()) as { name?: string; redirectUris?: string[] };
    const name = body.name?.trim() ?? "";
    const redirectUris = [...new Set((body.redirectUris ?? []).map((item) => item.trim()).filter(Boolean))];
    if (name.length < 2 || name.length > 80) return Response.json({ error: "name" }, { status: 400 });
    if (redirectUris.length < 1 || redirectUris.length > 8 || redirectUris.some((item) => !validRedirectUri(item))) {
      return Response.json({ error: "redirect" }, { status: 400 });
    }
    if ((await countApps(auth.session.uid)) >= 10) return Response.json({ error: "limit" }, { status: 400 });
    const created = await createApp(auth.session.uid, auth.session.email, name, redirectUris);
    return Response.json(created);
  } catch (error) {
    unstable_rethrow(error);
    return Response.json({ error: "apps" }, { status: 502 });
  }
}
