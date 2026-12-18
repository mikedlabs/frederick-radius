import type { ReactElement } from "react";
import { BRAND } from "@/lib/brand";
import type { VisitorCard } from "@/lib/seo/visitor-card";

const { brick, ink, cream } = BRAND.colors;
const display = BRAND.type.display;
function clip(text: string, max: number) {
  const chars = Array.from(text.replace(/\s+/g, " ").trim());
  return chars.length > max ? chars.slice(0, max - 1).join("").trimEnd() + "…" : chars.join("");
}

/** Rendered by next/og. No remote media or private profile fields. Only public catalog text. */
export function visitorArtwork(
  card: VisitorCard,
  photo: { image: string; caption: string } | null,
  story: boolean,
  lockup: ReactElement,
) {
  const title = clip(card.title, story || !photo ? 115 : 80);
  const size = title.length > 56 ? 48 : title.length > 31 ? 58 : 76;
  const heading = story ? (title.length > 60 ? 78 : 98) : photo ? size : Math.min(94, size + 16);
  const stops = card.stops?.slice(0, 3);
  const more = (card.stops?.length ?? 0) - (stops?.length ?? 0);
  return (
    <div style={{
      display: "flex", flexDirection: story ? "column" : "row",
      width: "100%", height: "100%", backgroundColor: cream, color: ink, fontFamily: "Public Sans",
    }}>
      {photo && <div style={{
        display: "flex", width: story ? 1080 : 540, height: story ? 900 : 630,
        backgroundImage: `url(${photo.image})`, backgroundSize: "cover",
        alignItems: "flex-end", padding: story ? 42 : 28,
      }}>
        <div style={{ display: "flex", backgroundColor: "rgba(17,17,16,0.78)", color: cream, padding: "10px 16px", fontSize: story ? 26 : 19 }}>
          {clip(photo.caption, 42)} · Archive
        </div>
      </div>}
      <div style={{
        display: "flex", flexDirection: "column", flex: 1, justifyContent: "space-between",
        padding: story ? "76px 76px 130px" : photo ? "52px 54px" : "58px 78px",
        ...(story || !photo ? { borderTop: `14px solid ${brick}` } : {}),
      }}>
        {lockup}
        <div style={{ display: "flex", flexDirection: "column", gap: story ? 30 : 17 }}>
          {card.label && <div style={{ display: "flex", color: brick, fontSize: story ? 38 : 25, fontWeight: 700 }}>
            {card.label}
          </div>}
          <div style={{ display: "flex", fontFamily: display, fontSize: heading,
            lineHeight: 1.02, letterSpacing: -1.4, lineClamp: story ? 5 : 4, wordBreak: "break-word" }}>
            {title}
          </div>
          {stops ? <div style={{ display: "flex", flexDirection: "column", gap: story ? 15 : 7 }}>
            {stops.map((stop, i) => (
              <div key={i} style={{ display: "flex", alignItems: "center", gap: 16, fontSize: story ? 36 : 24 }}>
                <span style={{ color: brick, fontWeight: 700 }}>{i + 1}</span>
                <span style={{ lineClamp: 1 }}>{clip(stop, story || !photo ? 45 : 34)}</span>
              </div>
            ))}
            {more > 0 && <div style={{ display: "flex", fontSize: story ? 30 : 21 }}>+ {more} more</div>}
          </div> : card.detail && <div style={{ display: "flex", fontSize: story ? 40 : 28, lineClamp: 2 }}>
            {clip(card.detail, story || !photo ? 86 : 62)}
          </div>}
        </div>
        <div style={{ display: "flex", borderTop: `2px solid ${BRAND.colors.border}`, paddingTop: 18, color: brick, fontWeight: 600, fontSize: story ? 34 : 23 }}>
          frederickradius.app
        </div>
      </div>
    </div>
  );
}
