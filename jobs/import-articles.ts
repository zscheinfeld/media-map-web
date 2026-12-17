// Imports Evan's Substack posts into Sanity as `article` documents, each tagged
// with the sectors and companies it is about (see sort-article.ts).
//
// Only ever ADDS posts: one that is already in Sanity is left alone, so edits
// made in Studio are never overwritten. A post that can't be read or sorted is
// skipped and tried again on the next run.
//
// DRY RUN BY DEFAULT: prints a report and writes nothing. Without Sanity
// credentials a dry run takes the roster from the live site's public snapshot.
//   npm run import-articles                       the feed's newest 20 posts, report only
//   npm run import-articles -- --since=2025-09-01 also older posts, from articles-backlog.json
//   npm run import-articles -- --since=2025-09-01 --save-backlog
//        rebuilds that list (no Claude, no Sanity). Run it on your own computer:
//        Substack refuses its sitemap to GitHub's servers.
//   npm run import-articles -- --apply            write the new ones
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

if (SINCE !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(SINCE)) throw new Error('--since must look like 2025-09-01')
if (process.argv.includes('--save-backlog')) {
  if (!SINCE) throw new Error('--save-backlog needs --since.')
  // Public facts only: the previews are Evan's text and stay out of the repo.
  const listed = (await postsSince(SINCE)).map((p) => ({...p, preview: ''}))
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
 *  Studio, so it counts too. */
async function knownIds(): Promise<Set<string>> {
  if (!client) return new Set()
  const ids = await client.fetch<string[]>(`*[_type == "article"]._id`)
  return new Set(ids.map((id) => id.replace(/^drafts\./, '')))
}

/** New posts to import, with previews. */
async function newPosts(): Promise<Post[]> {
  const known = await knownIds()
  const bySlug = new Map<string, Post>()
  const inFeed = new Set<string>() // comes with whatever preview there is
  if (SINCE) {
    for (const p of JSON.parse(readFileSync(BACKLOG, 'utf8')) as Post[]) if (p.publishedAt.slice(0, 10) >= SINCE) bySlug.set(p.slug, p)
  }
  try {
    // The feed has the preview, the saved list has the tags.
    for (const p of await latestPosts()) {
      bySlug.set(p.slug, {...p, tags: bySlug.get(p.slug)?.tags ?? []})
      inFeed.add(p.slug)
    }
    note('notice', 'Read the Substack feed.')
  } catch (e) {
    if (!SINCE) throw e
    note('error', `${message(e)} Going on with the saved list.`)
  }
  const listed = [...bySlug.values()]
    .filter((p) => !known.has(docId(p)))
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
  const posts: Post[] = []
  let refused = false // Substack is refusing post pages, so stop asking
  for (const p of listed) {
    if (!inFeed.has(p.slug) && !refused) {
      try {
        posts.push({...p, preview: (await fetchPost(p.slug)).preview})
        await sleep(700)
        continue
      } catch (e) {
        refused = true
        console.warn(`⚠ no preview for "${p.title}" (${message(e)}); sorting by title, subtitle and tags`)
      }
    }
    posts.push(p)
  }
  if (posts.length) note('notice', `Have the previews of ${posts.filter((p) => p.preview).length} of ${posts.length} articles.`)
  return posts
}

const ref = (id: string) => ({_type: 'reference' as const, _ref: id, _key: id})

async function save(post: Post, sorted: Sorted, ids: Ids) {
  const refs = (names: string[], from: Map<string, string>) => names.flatMap((n) => (from.has(n) ? [ref(from.get(n)!)] : []))
  await client!.createIfNotExists({
    _id: docId(post),
    _type: 'article',
    title: post.title,
    ...(post.subtitle ? {subtitle: post.subtitle} : {}),
    url: post.url,
    published_at: post.publishedAt,
    access: post.access,
    kind: post.kind,
    substack_tags: post.tags,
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
            `| ${r.post.publishedAt.slice(0, 10)} | [${cell(r.post.title).replace(/[[\]]/g, '')}](${r.post.url}) | ${cell(companies(r))} | ${r.sorted.sectors.join(', ')} | ${r.post.access} | ${cell(r.sorted.reason)} |`,
        )
        .join('\n'),
  ].join('\n\n')
  console.log(`\n${md}`)
  note('notice', `${rows.length} sorted, ${failed} failed, ${general} general. ${matched.size} companies matched. ${sectors.map((s) => `${s} ${count(s)}`).join(', ')}. Tokens: ${usage.input} in, ${usage.output} out.`)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + '\n')
  if (!APPLY) {
    const lines = rows.map((r) => [
      r.post.publishedAt.slice(0, 10), r.post.title, companies(r), r.sorted.sectors.join(', '), r.post.access, r.sorted.reason, r.post.url,
    ])
    writeFileSync(REPORT_CSV, toCsv([['Date', 'Article', 'Companies', 'Sectors', 'Access', 'What it is about', 'Link'], ...lines]))
  }
}

const posts = await newPosts()
if (!posts.length) {
  console.log('No new articles.')
  process.exit(0)
}
console.log(`${posts.length} new article(s).`)
const {roster, ids} = await loadRoster()
const sorter = articleSorter(roster)
const rows: Row[] = []
let failed = 0
for (const post of posts) {
  try {
    const sorted = await sorter.sort(post)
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
