import { connection } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { marketSnapshot } from "@/lib/finance/market";

export async function GET() {
  await connection();
  try {
    return Response.json({ markets: await marketSnapshot() });
  } catch (error) {
    unstable_rethrow(error);
    return Response.json({ error: "market" }, { status: 502 });
  }
}
