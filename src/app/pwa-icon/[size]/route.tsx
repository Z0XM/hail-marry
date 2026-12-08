import { ImageResponse } from "next/og";

/** App icon for the home screen: orange "HM" on black, at 192 or 512 px. */
export async function GET(_req: Request, ctx: RouteContext<"/pwa-icon/[size]">) {
  const size = (await ctx.params).size === "512" ? 512 : 192;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#0b0a09" }}>
        <div
          style={{
            width: size * 0.7,
            height: size * 0.7,
            borderRadius: size * 0.16,
            border: `${Math.round(size * 0.035)}px solid #FF6A00`,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "#FF6A00",
            fontSize: size * 0.3,
            fontWeight: 800,
            letterSpacing: -size * 0.01,
          }}
        >
          HM
        </div>
      </div>
    ),
    { width: size, height: size, headers: { "cache-control": "public, max-age=604800" } },
  );
}
