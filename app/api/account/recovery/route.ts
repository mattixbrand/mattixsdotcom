import { securityNotice } from "@/lib/account/auth-mail";
import { requireAccountSession } from "@/lib/account/session";
import { replaceRecoveryCodes } from "@/lib/account/store";

export async function POST(request: Request) {
  const auth = await requireAccountSession(request);
  if (!auth.ok) return auth.response;
  const recovery = await replaceRecoveryCodes(auth.session.uid);
  securityNotice(auth.session.email, "New recovery codes were generated for your Mattix Account. Older codes no longer work.");
  return Response.json({ recovery });
}
