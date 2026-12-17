import { useEffect, useRef, useState } from "react";
import { track } from "./analytics";
import { articleHref, articleThumb, type Article, type ArticleMatch } from "./articles";

const THUMB_W = 76;
const THUMB_H = 60;

function Thumb({ image }: { image: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    <img
      src={articleThumb(image, THUMB_W, THUMB_H)}
      alt=""
      loading="lazy"
      onError={() => setFailed(true)}
      style={{
        width: THUMB_W,
        height: THUMB_H,
        flexShrink: 0,
        objectFit: "cover",
        borderRadius: 6,
        background: "rgba(255,255,255,0.07)",
      }}
    />
  );
}

/** Evan's articles under one heading of the detail panel: image, title, date,
 *  and a "Subscribers" label on the ones behind the paywall. */
export function ArticleList({
  articles,
  match,
  company,
  sector,
  countSeen,
}: {
  articles: Article[];
  match: ArticleMatch;
  company: string;
  sector: string;
  /** Send "seen" once these scroll into view (the first group of a panel). */
  countSeen: boolean;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const first = ref.current?.firstElementChild;
    if (!countSeen || !first) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        track("More from ESHAP seen", { company, sector });
      },
      { threshold: 0.6 },
    );
    io.observe(first);
    return () => io.disconnect();
  }, [countSeen, company, sector]);

  return (
    <div ref={ref} style={{ display: "flex", flexDirection: "column", gap: 14, marginTop: 4 }}>
      {articles.map((a) => (
        <a
          key={a._id}
          className="mm-article"
          href={articleHref(a, match)}
          target="_blank"
          rel="noopener"
          onClick={() =>
            track(`More from ESHAP clicked: ${match}`, { article: a.title, company, sector, access: a.access === "paid" ? "subscribers" : "free" })
          }
        >
          {a.image && <Thumb image={a.image} />}
          <span style={{ minWidth: 0 }}>
            <span className="mm-article-title">{a.title}</span>
            <span className="mm-article-meta">
              {new Date(a.published_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
              {a.access === "paid" && <span className="mm-article-paid">Subscribers</span>}
            </span>
          </span>
        </a>
      ))}
    </div>
  );
}
