import { marketSnapshot } from "@/lib/finance/market";

export async function GET() {
  try {
    return Response.json({ markets: await marketSnapshot() });
  } catch {
    return Response.json({ error: "market" }, { status: 502 });
  }
}
