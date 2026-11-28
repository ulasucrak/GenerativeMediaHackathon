import sharp from "sharp";

/** Render an SVG body (black strokes) on a white 1024² canvas as PNG. */
export function drawing(body: string, size = 1024): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 1024 1024">
    <rect width="1024" height="1024" fill="#fff"/>
    <g fill="none" stroke="#111" stroke-width="14" stroke-linecap="round">${body}</g></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

export const dataUrl = (png: Buffer) => `data:image/png;base64,${png.toString("base64")}`;

export const CIRCLE = `<circle cx="512" cy="420" r="200"/>`;
export const EARS = `<path d="M360 290 L330 140 L450 240 M664 290 L694 140 L574 240"/>`;
