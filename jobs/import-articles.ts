// Imports Evan's newsletter posts into Sanity as `article` documents, each tagged
// with the sectors and companies it is about (see sort-article.ts).
//
// Only ever ADDS posts: one that is already in Sanity is left alone, so edits
// made in Studio are never overwritten. A post that can't be read or sorted is
// skipped and tried again on the next run.
//
// DRY RUN BY DEFAULT: prints a report and writes nothing. Without Sanity
// credentials a dry run takes the roster from the live site's public snapshot.
//   npm run import-articles                       the feed's newest 20 posts, report only
//   npm run import-articles -- --since=2025-09-01 also older posts, from articles-backlog.json,
//        with the companies and sectors reviewed there (no Claude for those)
//   npm run import-articles -- --since=2025-09-01 --save-backlog
//        rebuilds that list (no Claude, no Sanity). Run it on your own computer:
//        Substack refuses its sitemap to GitHub's servers.
//   npm run import-articles -- --apply            write the new ones
//   … --newest=5                                  look at the newest five only
//
// Env: ANTHROPIC_API_KEY; for --apply also SANITY_PROJECT_ID, SANITY_DATASET,
//      SANITY_AUTH_TOKEN (write).
import {appendFileSync, readFileSync, writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {fetchRoster, sanityClient, sleep, toCsv} from './lib.ts'
import {articleSorter, type RosterEntry, type Sorted} from './sort-article.ts'
import {fetchPost, latestPosts, postsSince, type Post} from './substack.ts'

const APPLY = process.argv.includes('--apply')
const SINCE = process.argv.find((a) => a.startsWith('--since='))?.slice('--since='.length)
const NEWEST = Number(process.argv.find((a) => a.startsWith('--newest='))?.slice('--newest='.length) ?? Infinity)
const BACKLOG = fileURLToPath(new URL('./articles-backlog.json', import.meta.url))
const REPORT_CSV = 'articles-report.csv'
const PUBLIC_SNAPSHOT = 'https://map.eshap.tv/sanity-snapshot.json'

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
/** On GitHub, also shows the line on the run's page, without opening the log. */
const note = (level: 'error' | 'notice', text: string) => {
  if (process.env.GITHUB_ACTIONS) console.log(`::${level}::${text.replace(/%/g, '%25').replace(/\r?\n/g, '%0A')}`)
}
process.on('uncaughtException', (e) => {
  note('error', message(e))
  console.error(e)
  process.exit(1)
})

/** A saved post; `reviewed` is set once a person has checked its matches. Its
 *  title is the post's own without the capitals. */
type SavedPost = Post & {reviewed?: {title: string; companies: string[]; sectors: string[]}}
const readBacklog = () => JSON.parse(readFileSync(BACKLOG, 'utf8')) as SavedPost[]

if (SINCE !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(SINCE)) throw new Error('--since must look like 2025-09-01')
if (!(NEWEST >= 1)) throw new Error('--newest must be a number, like 5')
if (process.argv.includes('--save-backlog')) {
  if (!SINCE) throw new Error('--save-backlog needs --since.')
  // Public facts only: the previews are Evan's text and stay out of the repo.
  // Reviewed companies and sectors are kept.
  const before = new Map(readBacklog().map((p) => [p.slug, p]))
  const listed = (await postsSince(SINCE)).map((p) => ({...p, preview: '', reviewed: before.get(p.slug)?.reviewed}))
  writeFileSync(BACKLOG, JSON.stringify(listed, null, 1) + '\n')
  console.log(`Saved ${listed.length} posts to ${BACKLOG}`)
  process.exit(0)
}
if (!process.env.ANTHROPIC_API_KEY) {
  throw new Error('ANTHROPIC_API_KEY is not set. On GitHub: Settings → Secrets and variables → Actions.')
}
const client = process.env.SANITY_PROJECT_ID ? sanityClient() : null
if (APPLY && !client) throw new Error('--apply needs the Sanity credentials.')

/** No dot in the id: Sanity keeps dotted ids private. */
const docId = (post: Post) => `article-${post.slug}`

type Ids = {companies: Map<string, string>; sectors: Map<string, string>}

async function loadRoster(): Promise<{roster: RosterEntry[]; ids: Ids}> {
  const ids: Ids = {companies: new Map(), sectors: new Map()}
  const roster: RosterEntry[] = []
  if (client) {
    for (const c of await fetchRoster(client)) {
      if (!c.slug || !c.sector) continue
      roster.push({slug: c.slug, name: c.name, sector: c.sector})
      ids.companies.set(c.slug, c._id)
    }
    const sectors = await client.fetch<{_id: string; name: string}[]>(
      `*[_type == "sector" && !(_id in path("drafts.**"))]{_id, name}`,
    )
    for (const s of sectors) ids.sectors.set(s.name, s._id)
  } else {
    const snap = (await (await fetch(PUBLIC_SNAPSHOT)).json()) as {
      companies: {name: string; slug?: string; sector?: {name?: string}}[]
    }
    for (const c of snap.companies) {
      if (c.slug && c.sector?.name) roster.push({slug: c.slug, name: c.name, sector: c.sector.name})
    }
  }
  if (roster.length < 50) throw new Error(`Only ${roster.length} companies in the roster; not sorting against that.`)
  return {roster, ids}
}

/** Posts already in Sanity. One that only exists as a draft was unpublished in
 *  Studio, so it counts too. So does one whose link ends in the post's name: a
 *  post that came in from Substack can have another name on beehiiv. */
async function knownIds(): Promise<Set<string>> {
  if (!client) return new Set()
  const docs = await client.fetch<{_id: string; url?: string}[]>(`*[_type == "article"]{_id, url}`)
  const known = new Set(docs.map((d) => d._id.replace(/^drafts\./, '')))
  for (const d of docs) {
    const slug = /\/p\/([\w-]+)\/?$/.exec(d.url ?? '')?.[1]
    if (slug) known.add(`article-${slug}`)
  }
  return known
}

/** New posts to import, with previews. */
async function newPosts(): Promise<SavedPost[]> {
  const known = await knownIds()
  const bySlug = new Map<string, SavedPost>()
  const inFeed = new Set<string>() // comes with whatever preview there is
  if (SINCE) {
    for (const p of readBacklog()) if (p.publishedAt.slice(0, 10) >= SINCE) bySlug.set(p.slug, p)
  }
  try {
    // The feed has the preview, the saved list has the tags.
    for (const p of await latestPosts()) {
      const saved = bySlug.get(p.slug)
      bySlug.set(p.slug, {...p, tags: saved?.tags ?? [], image: p.image ?? saved?.image, reviewed: saved?.reviewed})
      inFeed.add(p.slug)
    }
    note('notice', 'Read the Substack feed.')
  } catch (e) {
    if (!SINCE) throw e
    note('error', `${message(e)} Going on with the saved list.`)
  }
  const listed = [...bySlug.values()]
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
    .slice(0, NEWEST) // before leaving out the known ones, so a second run adds nothing more
    .filter((p) => !known.has(docId(p)))
  const posts: SavedPost[] = []
  let refused = false // Substack is refusing post pages, so stop asking
  for (const p of listed) {
    // A reviewed post needs no preview; a podcast in the feed lacks its image.
    if (!p.reviewed && (!inFeed.has(p.slug) || !p.image) && !refused) {
      try {
        const page = await fetchPost(p.slug)
        posts.push({...p, preview: p.preview || page.preview, image: p.image ?? page.image})
        await sleep(700)
        continue
      } catch (e) {
        refused = true
        console.warn(`⚠ no page for "${p.title}" (${message(e)}); going on without it`)
      }
    }
    posts.push(p)
  }
  const unsorted = posts.filter((p) => !p.reviewed)
  if (posts.length) note('notice', `${posts.length - unsorted.length} articles with reviewed matches, ${unsorted.length} to sort (${unsorted.filter((p) => p.preview).length} with a preview).`)
  return posts
}

const ref = (id: string) => ({_type: 'reference' as const, _ref: id, _key: id, _weak: true})

/** Copies the cover image into Sanity, so it outlives the newsletter's host. An
 *  article without one is still worth having. */
async function saveImage(post: Post): Promise<Record<string, unknown>> {
  if (!post.image) return {}
  try {
    const res = await fetch(post.image, {signal: AbortSignal.timeout(60_000)})
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const asset = await client!.assets.upload('image', Buffer.from(await res.arrayBuffer()), {filename: post.slug})
    return {image: {_type: 'image' as const, asset: {_type: 'reference' as const, _ref: asset._id}}}
  } catch (e) {
    console.warn(`⚠ no image for "${post.title}": ${message(e)}`)
    note('error', `No image for "${post.title}": ${message(e)}`)
    return {}
  }
}

async function save(post: Post, sorted: Sorted, ids: Ids) {
  const refs = (names: string[], from: Map<string, string>) => names.flatMap((n) => (from.has(n) ? [ref(from.get(n)!)] : []))
  await client!.createIfNotExists({
    _id: docId(post),
    _type: 'article',
    title: sorted.title,
    ...(post.subtitle ? {subtitle: post.subtitle} : {}),
    url: post.url,
    published_at: post.publishedAt,
    access: post.access,
    kind: post.kind,
    source_tags: post.tags,
    ...(await saveImage(post)),
    companies: refs(sorted.companies, ids.companies),
    sectors: refs(sorted.sectors, ids.sectors),
    featured: false,
    hidden: false,
  })
}

type Row = {post: Post; sorted: Sorted}

function report(rows: Row[], roster: RosterEntry[], failed: number, usage: {input: number; output: number}) {
  const nameOf = new Map(roster.map((c) => [c.slug, c.name.trim()]))
  const companies = (r: Row) => r.sorted.companies.map((c) => nameOf.get(c) ?? c).join(', ')
  const sectors = [...new Set(roster.map((c) => c.sector))].sort()
  const count = (s: string) => rows.filter((r) => r.sorted.sectors.includes(s)).length
  const matched = new Set(rows.flatMap((r) => r.sorted.companies))
  const general = rows.filter((r) => !r.sorted.companies.length && !r.sorted.sectors.length).length
  const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\s+/g, ' ')
  const md = [
    `## ${APPLY ? 'Imported' : 'Trial (nothing written)'}: ${rows.length} articles${failed ? `, ${failed} failed` : ''}`,
    `${matched.size} of ${roster.length} companies have an article of their own. ${general} articles are general. Tokens: ${usage.input} in, ${usage.output} out.`,
    '| Sector | Articles |\n|---|---|\n' + sectors.map((s) => `| ${s} | ${count(s)} |`).join('\n'),
    '| Date | Article | Companies | Sectors | Access | What it is about |\n|---|---|---|---|---|---|\n' +
      rows
        .map(
          (r) =>
            `| ${r.post.publishedAt.slice(0, 10)} | [${cell(r.sorted.title).replace(/[[\]]/g, '')}](${r.post.url}) | ${cell(companies(r))} | ${r.sorted.sectors.join(', ')} | ${r.post.access} | ${cell(r.sorted.reason)} |`,
        )
        .join('\n'),
  ].join('\n\n')
  console.log(`\n${md}`)
  note('notice', `${rows.length} ${APPLY ? 'saved to Sanity' : 'sorted'}, ${failed} failed, ${general} general. ${matched.size} companies matched. ${sectors.map((s) => `${s} ${count(s)}`).join(', ')}. Tokens: ${usage.input} in, ${usage.output} out.`)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + '\n')
  if (!APPLY) {
    const lines = rows.map((r) => [
      r.post.publishedAt.slice(0, 10), r.sorted.title, companies(r), r.sorted.sectors.join(', '), r.post.access, r.sorted.reason, r.post.url,
    ])
    writeFileSync(REPORT_CSV, toCsv([['Date', 'Article', 'Companies', 'Sectors', 'Access', 'What it is about', 'Link'], ...lines]))
  }
}

const posts = await newPosts()
if (!posts.length) {
  console.log('No new articles.')
  note('notice', 'No new articles.')
  process.exit(0)
}
console.log(`${posts.length} new article(s).`)
const {roster, ids} = await loadRoster()
const sorter = articleSorter(roster)
const rows: Row[] = []
let failed = 0
for (const post of posts) {
  try {
    const sorted = post.reviewed ? {...post.reviewed, reason: '(reviewed)'} : await sorter.sort(post)
    if (APPLY) await save(post, sorted, ids)
    rows.push({post, sorted})
  } catch (e) {
    failed++
    console.error(`✗ "${post.title}": ${message(e)}`)
    if (failed <= 3) note('error', `"${post.title}": ${message(e)}`)
    if (rows.length === 0 && failed === 3) break // a bad key or an outage, not the articles
  }
}
report(rows, roster, failed, sorter.usage)
if (failed) process.exitCode = 1
