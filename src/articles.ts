// Evan's newsletter posts in the detail panel: which ones a company shows. The
// posts and their companies / sectors come from Sanity (`article` documents,
// added daily by jobs/import-articles.ts).

/** An article as ARTICLES_Q returns it: companies and sectors by name. */
export type Article = {
  _id: string
  title: string
  url: string
  published_at: string
  access?: "free" | "paid" | null
  featured?: boolean | null
  image?: string | null
  companies?: (string | null)[] | null
  sectors?: (string | null)[] | null
}

/** Why a group of articles is shown, which is also what its heading says. */
export type ArticleMatch = "company" | "sector" | "latest"
export type ArticleGroup = {match: ArticleMatch; articles: Article[]}

const SHOWN = 3

/** Up to three articles for a company: its own, then its sector's under their
 *  own heading, or simply the latest when there are neither. */
export function articleGroupsFor(articles: Article[], company: string, sector: string): ArticleGroup[] {
  const sorted = [...articles].sort(
    (a, b) => Number(!!b.featured) - Number(!!a.featured) || b.published_at.localeCompare(a.published_at),
  )
  const own = sorted.filter((a) => a.companies?.includes(company)).slice(0, SHOWN)
  const bySector = sorted.filter((a) => a.sectors?.includes(sector) && !own.includes(a)).slice(0, SHOWN - own.length)
  const groups: ArticleGroup[] = []
  if (own.length) groups.push({match: "company", articles: own})
  if (bySector.length) groups.push({match: "sector", articles: bySector})
  if (!groups.length && sorted.length) groups.push({match: "latest", articles: sorted.slice(0, SHOWN)})
  return groups
}

/** The article's address, marked as a visit from the map for the newsletter's own stats. */
export function articleHref(article: Article, match: ArticleMatch): string {
  try {
    const url = new URL(article.url)
    url.searchParams.set("utm_source", "media-universe-map")
    url.searchParams.set("utm_medium", "side-panel")
    url.searchParams.set("utm_campaign", `more-from-eshap-${match}`)
    return url.toString()
  } catch {
    return article.url
  }
}

/** The cover image at the size it is drawn (Sanity resizes on request). */
export function articleThumb(image: string, w: number, h: number): string {
  if (!image.startsWith("https://cdn.sanity.io/")) return image
  return `${image}?w=${w * 2}&h=${h * 2}&fit=crop&auto=format`
}
