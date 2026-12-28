import "server-only";
import type { TelegramClient } from "teleproto";

function telegramApp() {
  const apiId = Number(process.env.TELEGRAM_API_ID?.trim() || "");
  const apiHash = process.env.TELEGRAM_API_HASH?.trim() || "";
  if (!Number.isFinite(apiId) || apiId <= 0 || !apiHash) return null;
  return { apiId, apiHash };
}

export function telegramAppConfigured() {
  return Boolean(telegramApp());
}

async function withClient<T>(session: string, run: (client: TelegramClient, app: { apiId: number; apiHash: string }) => Promise<T>) {
  const app = telegramApp();
  if (!app) throw new Error("telegram");
  const [{ TelegramClient, WebSocketTransport }, { StringSession }] = await Promise.all([
    import("teleproto"),
    import("teleproto/sessions"),
  ]);
  const client = new TelegramClient(new StringSession(session), app.apiId, app.apiHash, {
    connectionRetries: 2,
    transport: new WebSocketTransport(),
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("telegram-timeout")), 25000);
  });
  try {
    return await Promise.race([
      (async () => {
        await client.connect();
        return run(client, app);
      })(),
      timeout,
    ]);
  } finally {
    clearTimeout(timer);
    await client.destroy().catch(() => undefined);
  }
}

export async function sendTelegramLoginCode(phone: string) {
  return withClient("", async (client, app) => {
    const sent = await client.sendCode(app, phone);
    return {
      phoneCodeHash: sent.phoneCodeHash,
      session: String(client.session.save() ?? ""),
      viaApp: sent.isCodeViaApp,
    };
  });
}

export async function confirmTelegramLoginCode(input: { phone: string; code: string; phoneCodeHash: string; session: string }) {
  const { Api, errors } = await import("teleproto");
  return withClient(input.session, async (client) => {
    try {
      const result = await client.invoke(
        new Api.auth.SignIn({
          phoneNumber: input.phone,
          phoneCodeHash: input.phoneCodeHash,
          phoneCode: input.code,
        }),
      );
      if (result instanceof Api.auth.Authorization) {
        await client.invoke(new Api.auth.LogOut()).catch(() => undefined);
      }
      return true;
    } catch (error) {
      // Telegram only asks for the two-step password after it accepts the code.
      return error instanceof errors.SessionPasswordNeededError;
    }
  });
}
