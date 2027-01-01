// One-off: the newsletter moved from Substack to beehiiv (www.eshap.tv) on
// 2027-01-01. Rewrites every link to eshap.substack.com in Sanity — the
// articles' own links, the About copy and buttons, anything typed into a
// description — to the same page on beehiiv. Article ids (article-<slug>) stay.
//
// A post link is only rewritten when beehiiv has that post (beehiiv-posts.json,
// its sitemap on 2027-01-01); anything else is listed and left alone.
// DRY RUN BY DEFAULT; --apply writes.  npm run move-links [-- --apply]
//
// Env: SANITY_PROJECT_ID, SANITY_DATASET, SANITY_AUTH_TOKEN (write).
import {appendFileSync, readFileSync} from 'node:fs'
import {fileURLToPath, pathToFileURL} from 'node:url'

const NEW_SITE = 'https://www.eshap.tv'
const ON_BEEHIIV = new Set(
  JSON.parse(readFileSync(fileURLToPath(new URL('./beehiiv-posts.json', import.meta.url)), 'utf8')) as string[],
)
/** Posts whose address ends differently on beehiiv. */
const RENAMED: Record<string, string> = {'judgement-day': 'judgement-day-1420'}
/** Pages both hosts have under the same name. */
const SAME_PAGE = new Set(['archive', 'subscribe'])

const LINK = /https?:\/\/eshap\.substack\.com(\/[^\s"'<>)\]]*)?/g

/** The text with its Substack links moved; `left` lists the ones with no match. */
export function moveLinks(text: string, left: string[] = []): string {
  return text.replace(LINK, (matched: string) => {
    // A full stop or comma after a link typed into a sentence isn't part of it.
    const tail = /[.,;:!?]+$/.exec(matched)?.[0] ?? ''
    const whole = matched.slice(0, matched.length - tail.length)
    const clean = whole.replace(/^https?:\/\/eshap\.substack\.com/, '').split(/[?#]/)[0].replace(/\/+$/, '')
    if (!clean) return NEW_SITE + '/' + tail
    const post = /^\/p\/([\w-]+)$/.exec(clean)?.[1]
    const slug = post && (RENAMED[post] ?? post)
    if (slug && ON_BEEHIIV.has(slug)) return `${NEW_SITE}/p/${slug}${tail}`
    if (SAME_PAGE.has(clean.slice(1))) return NEW_SITE + clean + tail
    left.push(whole)
    return matched
  })
}

type Change = {path: string; before: string; after: string}

/** Every string in a document that changes, with its Sanity path. */
export function changesIn(value: unknown, path = '', left: string[] = []): Change[] {
  if (typeof value === 'string') {
    const after = moveLinks(value, left)
    return after === value ? [] : [{path, before: value, after}]
  }
  if (Array.isArray(value)) {
    return value.flatMap((item, i) => {
      const key = item && typeof item === 'object' ? (item as {_key?: string})._key : undefined
      return changesIn(item, `${path}[${key ? `_key=="${key}"` : i}]`, left)
    })
  }
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([k, v]) =>
      k.startsWith('_') ? [] : changesIn(v, path ? `${path}.${k}` : k, left),
    )
  }
  return []
}

async function main() {
  const {sanityClient} = await import('./lib.ts')
  const APPLY = process.argv.includes('--apply')
  const client = sanityClient()
  const docs = await client.fetch<({_id: string; _type: string} & Record<string, unknown>)[]>(
    `*[!(_type match "system.*") && !(_type match "sanity.*")]`,
  )
  const left: string[] = []
  const todo = docs.map((d) => ({doc: d, changes: changesIn(d, '', left)})).filter((t) => t.changes.length)
  const byType = new Map<string, number>()
  for (const t of todo) byType.set(t.doc._type, (byType.get(t.doc._type) ?? 0) + 1)
  const lines = todo.flatMap((t) => t.changes.map((c) => {
    const was = c.before.match(LINK) ?? []
    const now = c.after.match(/https:\/\/www\.eshap\.tv[^\s"'<>)\]]*/g) ?? []
    return `| ${t.doc._id} | ${c.path} | ${was.join(' ')} | ${now.join(' ')} |`
  }))
  const md = [
    `## ${APPLY ? 'Moved' : 'Trial (nothing written)'}: links in ${todo.length} of ${docs.length} documents`,
    [...byType].map(([t, n]) => `${t}: ${n}`).join(', ') || 'Nothing to move.',
    left.length ? `**Left alone, no match on beehiiv:** ${[...new Set(left)].join(', ')}` : 'Every Substack link had a match.',
    '| Document | Field | Was | Now |\n|---|---|---|---|\n' + lines.join('\n'),
  ].join('\n\n')
  console.log(md)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + '\n')
  if (!APPLY || !todo.length) return
  for (let i = 0; i < todo.length; i += 50) {
    let tx = client.transaction()
    for (const t of todo.slice(i, i + 50)) {
      tx = tx.patch(t.doc._id, (p) => p.set(Object.fromEntries(t.changes.map((c) => [c.path, c.after]))))
    }
    await tx.commit()
  }
  console.log(`✓ wrote ${todo.length} documents.`)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main()
