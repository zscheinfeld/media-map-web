// Can this machine read Evan's Substack? Run from GitHub Actions before the
// article import is built on it: Substack has no official API for this and may
// refuse requests from GitHub's servers. Reads only public addresses, writes
// nothing. Run: npm run test-substack
import {sleep} from './lib.ts'

const SITE = 'https://eshap.substack.com'

type Check = {name: string; path: string; required: boolean; inspect: (body: string) => string}

const checks: Check[] = [
  {
    name: 'Latest posts (title, date, tags, free / paid)',
    path: '/api/v1/archive?sort=new&search=&limit=12',
    required: true,
    inspect: (body) => {
      const json = JSON.parse(body) as {posts?: unknown[]} | unknown[]
      const posts = (Array.isArray(json) ? json : (json.posts ?? [])) as {
        title?: string
        post_date?: string
        audience?: string
        postTags?: unknown[]
      }[]
      if (!posts.length) throw new Error('no posts in the answer')
      if (!posts.every((p) => p.title && p.post_date && p.audience)) throw new Error('posts are missing a title, date or audience')
      const tagged = posts.filter((p) => p.postTags?.length).length
      return `${posts.length} posts, ${tagged} tagged, newest ${posts[0].post_date!.slice(0, 10)} "${posts[0].title}"`
    },
  },
  {
    name: 'RSS feed (backup: no tags or free / paid flag)',
    path: '/feed',
    required: false,
    inspect: (body) => {
      const n = body.match(/<item>/g)?.length ?? 0
      if (!n) throw new Error('no items in the feed')
      return `${n} items`
    },
  },
  {
    name: 'Sitemap (one-time import of older posts)',
    path: '/sitemap.xml',
    required: false,
    inspect: (body) => {
      const n = body.match(/<loc>[^<]*\/p\//g)?.length ?? 0
      if (!n) throw new Error('no posts in the sitemap')
      return `${n} posts`
    },
  },
]

let blocked = false
for (const c of checks) {
  try {
    const res = await fetch(SITE + c.path)
    const body = await res.text()
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${body.slice(0, 120).replace(/\s+/g, ' ')}`)
    console.log(`✓ ${c.name}: ${c.inspect(body)}`)
  } catch (e) {
    if (c.required) blocked = true
    console.log(`✗ ${c.name}: ${e instanceof Error ? e.message : e}`)
  }
  await sleep(1000)
}
console.log(blocked ? '\nThe article import cannot run from here.' : '\nThe article import can run from here.')
if (blocked) process.exit(1)
