import { mockAi } from "./mock.ts";
import type { AiService } from "./types.ts";

/**
 * AI_MODE=mock|fal. Varsayılan: FAL_KEY varsa fal, yoksa mock.
 * (Bulutta proxy anahtarı kendisi eklediği için FAL_KEY=proxy-injected verilir.)
 */
export async function createAi(): Promise<AiService> {
  const mode = process.env.AI_MODE ?? (process.env.FAL_KEY ? "fal" : "mock");
  if (mode === "fal") {
    const { createFalAi } = await import("./fal.ts");
    return createFalAi();
  }
  return mockAi;
}
