import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/** Base URL that phones should use (LAN IP in dev). Set by server.ts. */
export function GET() {
  return NextResponse.json({
    publicBaseUrl: process.env.PUBLIC_BASE_URL ?? null,
    mock: !process.env.FAL_KEY || process.env.FAL_MOCK === "1",
  });
}
