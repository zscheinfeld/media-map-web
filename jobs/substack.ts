// Reads Evan's public Substack: the only file that knows where the newsletter
// lives. To move to another host, write the same two functions (latestPosts,
// fetchPost) for it and change the import in import-articles.ts. Keep a post's
// `slug` the same across hosts, or an old post comes in a second time.
// There is no official API for this, so every
// answer is checked and a changed format throws instead of importing nonsense.
// Only public addresses: for a subscribers-only post that means its title,
// subtitle, tags and the free preview.
import {sleep} from './lib.ts'

const SITE = 'https://eshap.substack.com'
/** Longest preview passed on for sorting, so one long free post stays cheap. */
const PREVIEW_WORDS = 800

export type Post = {
  slug: string
  title: string
  subtitle: string
  url: string
  publishedAt: string
  access: 'free' | 'paid'
  kind: 'article' | 'podcast'
  tags: string[]
  preview: string
  /** Address of the cover image. */
  image?: string
}

type RawPost = {
  slug?: string
  title?: string
  subtitle?: string | null
  canonical_url?: string
  post_date?: string
  audience?: string
  type?: string
  body_html?: string | null
  cover_image?: string | null
  postTags?: {name?: string; hidden?: boolean}[] | null
}

async function get(path: string): Promise<string> {
  let last: unknown
  for (let i = 0; i < 3; i++) {
    if (i) await sleep(2000 * 2 ** i)
    try {
      const res = await fetch(SITE + path, {signal: AbortSignal.timeout(30_000)})
      if (res.ok) return await res.text()
      last = new Error(`Substack answered HTTP ${res.status} for ${path}`)
      if (res.status === 403) break // refused: asking again won't help
    } catch (e) {
      last = e
    }
  }
  throw last
}

const NAMED: Record<string, string> = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' '}
const decode = (s: string) =>
  s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (m, dec, hex, name) => {
    if (name) return NAMED[name.toLowerCase()] ?? m
    const code = dec ? Number(dec) : parseInt(hex, 16)
    return code <= 0x10ffff ? String.fromCodePoint(code) : m
  })

function htmlToText(html: string): string {
  const text = decode(html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' '))
  return text.split(/\s+/).filter(Boolean).slice(0, PREVIEW_WORDS).join(' ')
}

/** A cover image at a sensible size: the originals run to several megabytes. */
const sized = (url: string) =>
  `https://substackcdn.com/image/fetch/w_800,c_limit,f_jpg,q_auto:good/${encodeURIComponent(url)}`

function toPost(raw: RawPost): Post {
  const {slug, title, canonical_url: url, post_date: date, audience} = raw
  if (!slug || !title || !url?.startsWith('https://') || !date || !audience) {
    throw new Error(`Substack post ${slug ?? '?'} is missing a field; has the format changed?`)
  }
  return {
    slug,
    title: title.trim(),
    subtitle: (raw.subtitle ?? '').trim(),
    url,
    publishedAt: new Date(date).toISOString(),
    access: audience === 'everyone' ? 'free' : 'paid',
    kind: raw.type === 'podcast' ? 'podcast' : 'article',
    tags: (raw.postTags ?? []).filter((t) => !t.hidden && t.name).map((t) => t.name!),
    preview: raw.body_html ? htmlToText(raw.body_html) : '',
    ...(raw.cover_image?.startsWith('https://') ? {image: sized(raw.cover_image)} : {}),
  }
}

/** The text of one element of a feed item. */
function field(item: string, tag: string): string {
  const inner = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`).exec(item)?.[1]?.trim() ?? ''
  const cdata = /^<!\[CDATA\[([\s\S]*)\]\]>$/.exec(inner)
  return cdata ? cdata[1] : decode(inner)
}

/** The newest 20 posts, from the RSS feed: the address Substack publishes for
 *  automated readers. It has no tags, and doesn't say outright who can read a
 *  post, but a subscribers-only one always ends in a "Read more" link. */
export async function latestPosts(): Promise<Post[]> {
  const items = (await get('/feed')).match(/<item>[\s\S]*?<\/item>/g) ?? []
  if (!items.length) throw new Error('The Substack feed has no posts; has the format changed?')
  return items.map((item) => {
    const url = field(item, 'link').split('?')[0]
    const slug = /^https:\/\/[^/]+\/p\/([\w-]+)$/.exec(url)?.[1]
    const title = decode(field(item, 'title')).trim()
    const body = field(item, 'content:encoded')
    const date = new Date(field(item, 'pubDate'))
    // A podcast's enclosure is its audio; its image is only on the page.
    const image = /<enclosure[^>]*url="(https:[^"]+)"[^>]*type="image\//.exec(item)?.[1]
    if (!slug || !title || !body || Number.isNaN(date.getTime())) {
      throw new Error(`Feed item "${title || url}" is missing a field; has the format changed?`)
    }
    return {
      slug,
      title,
      // Podcasts come as "Watch now (65 mins) | Subtitle".
      subtitle: decode(field(item, 'description')).replace(/^Watch now(?: \(.*?\))? \| /, '').trim(),
      url,
      publishedAt: date.toISOString(),
      access: />\s*Read more\s*<\/a>\s*(?:<\/p>)?\s*$/.test(body) ? 'paid' : 'free',
      kind: /<enclosure[^>]*type="(?:audio|video)\//.test(item) ? 'podcast' : 'article',
      tags: [],
      preview: htmlToText(body).replace(/\s*Read more$/, ''),
      ...(image ? {image: sized(decode(image))} : {}),
    }
  })
}

/** One post from its own page, which includes the public preview. */
export async function fetchPost(slug: string): Promise<Post> {
  const html = await get(`/p/${encodeURIComponent(slug)}`)
  const data = /<script[^>]*id="preloads-json"[^>]*>([\s\S]*?)<\/script>/.exec(html)?.[1]
  if (!data) throw new Error(`No post data in the page of ${slug}; has the format changed?`)
  return toPost((JSON.parse(data) as {post?: RawPost}).post ?? {})
}

/** Every post published since `since` (YYYY-MM-DD), newest first. The sitemap
 *  lists posts by publish date but only says when each was last edited, so pages
 *  are read until several in a row are older. */
export async function postsSince(since: string): Promise<Post[]> {
  const slugs = [...(await get('/sitemap.xml')).matchAll(/<loc>[^<]*\/p\/([^<]+)<\/loc>/g)].map((m) => decode(m[1]))
  if (!slugs.length) throw new Error('No posts in the Substack sitemap; has the format changed?')
  const posts: Post[] = []
  let older = 0
  for (const slug of slugs) {
    try {
      const post = await fetchPost(slug)
      if (post.publishedAt.slice(0, 10) >= since) {
        posts.push(post)
        older = 0
      } else if (++older === 5) break
    } catch (e) {
      console.warn(`⚠ skipped ${slug}: ${e instanceof Error ? e.message : e}`)
    }
    await sleep(700)
  }
  return posts.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
}
