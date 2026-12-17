// Reads Evan's public Substack. There is no official API for this, so every
// answer is checked and a changed format throws instead of importing nonsense.
// Only public addresses: for a subscribers-only post that means its title,
// subtitle, tags and the free preview.
import {sleep} from './lib.ts'

const SITE = 'https://eshap.substack.com'
/** Longest preview passed on for sorting, so one long free post stays cheap. */
const PREVIEW_WORDS = 800

export type Post = {
  id: number
  slug: string
  title: string
  subtitle: string
  url: string
  publishedAt: string
  access: 'free' | 'paid'
  kind: 'article' | 'podcast'
  tags: string[]
  preview: string
}

type RawPost = {
  id?: number
  slug?: string
  title?: string
  subtitle?: string | null
  canonical_url?: string
  post_date?: string
  audience?: string
  type?: string
  body_html?: string | null
  postTags?: {name?: string; hidden?: boolean}[] | null
}

async function get(path: string): Promise<string> {
  let last: unknown
  for (let i = 0; i < 3; i++) {
    if (i) await sleep(2000 * 2 ** i)
    try {
      const res = await fetch(SITE + path, {signal: AbortSignal.timeout(30_000)})
      if (res.ok) return await res.text()
      last = new Error(`HTTP ${res.status} for ${path}`)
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

function toPost(raw: RawPost): Post {
  const {id, slug, title, canonical_url: url, post_date: date, audience} = raw
  if (!id || !slug || !title || !url?.startsWith('https://') || !date || !audience) {
    throw new Error(`Substack post ${slug ?? id ?? '?'} is missing a field; has the format changed?`)
  }
  return {
    id,
    slug,
    title: title.trim(),
    subtitle: (raw.subtitle ?? '').trim(),
    url,
    publishedAt: new Date(date).toISOString(),
    access: audience === 'everyone' ? 'free' : 'paid',
    kind: raw.type === 'podcast' ? 'podcast' : 'article',
    tags: (raw.postTags ?? []).filter((t) => !t.hidden && t.name).map((t) => t.name!),
    preview: raw.body_html ? htmlToText(raw.body_html) : '',
  }
}

/** The newest 12 posts (the most the listing gives), without previews. */
export async function latestPosts(): Promise<Post[]> {
  const json = JSON.parse(await get('/api/v1/archive?sort=new&search=&limit=12')) as {posts?: RawPost[]} | RawPost[]
  const posts = Array.isArray(json) ? json : (json.posts ?? [])
  if (!posts.length) throw new Error('Substack listed no posts; has the format changed?')
  return posts.map(toPost)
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
