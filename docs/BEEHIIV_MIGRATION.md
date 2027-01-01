# Newsletter move: Substack to beehiiv

Evan's newsletter moved from `eshap.substack.com` to beehiiv at **www.eshap.tv** on 2027-01-01. This is the checklist for moving the map over with it.

## Done (2027-01-01)

- [x] **The map's own links.** The "Full Map Analysis" button in the side panel and the search-engine info in `index.html` point at www.eshap.tv.
- [x] **Links in Sanity.** The "Move newsletter links to beehiiv" workflow ([jobs/move-links.ts](../jobs/move-links.ts)) rewrote every Substack link to the same page on beehiiv: all 149 articles and the 4 links in About. "More from ESHAP" in the side panel now opens beehiiv.
- [x] **Renamed posts.** One post has a different address on beehiiv ("Judgement Day" is `/p/judgement-day-1420`). The import skips a post whose link already ends in its name, so it is not added twice.
- [x] **Click tracking.** Clicks on About links to www.eshap.tv still count in Plausible, under the existing goal names.

## To do

### In Studio

- [ ] **Take "Substack" out of the About wording.** The links are already right; the words are not:
  - the Downloads text ending "on Evan's Substack"
  - the button "Full Map + Analysis on Substack"
  - the link "Newsletter (Substack)"

### Needs Evan

- [ ] **A way for the import to read beehiiv.** Until then, new posts cannot be imported: beehiiv turns away plain automated requests, and the import ([jobs/substack.ts](../jobs/substack.ts)) still reads Substack. Either of these works:
  - turn on the publication's RSS feed in beehiiv and share its address (simplest), or
  - create a beehiiv API key and add it to the repo's GitHub secrets (never paste a key into chat or a file).

  Then: write the beehiiv reader, run a trial import, and decide whether the daily run comes back (it was switched off on 2026-12-25 because Substack refused GitHub's servers).
- [ ] **Confirm the old Substack stays online**, or for how long. Its links still worked on 2027-01-01.

### Download image

- [ ] **New QR code.** The QR code in the downloaded image is a fixed picture that still points at Substack. It needs a new image for the beehiiv address.

### Optional

- [ ] **Rename the Plausible goals.** They are called "Outbound Substack from side panel / download module / feedback button / About". Renaming means new goals in Plausible and a small code change; the old names keep working.

## If a link needs moving again

The workflow can be run again at any time (Actions → "Move newsletter links to beehiiv"). Without "apply" it is a trial that lists what it would change. It only rewrites a post link when beehiiv has that post, by the list in [jobs/beehiiv-posts.json](../jobs/beehiiv-posts.json) (beehiiv's sitemap on 2027-01-01), so refresh that list first for posts published since.
