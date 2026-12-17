import type {StructureBuilder} from 'sanity/structure'
import {
  BlockElementIcon,
  ControlsIcon,
  DatabaseIcon,
  DocumentTextIcon,
  EarthGlobeIcon,
  InfoOutlineIcon,
  LinkIcon,
  TagIcon,
} from '@sanity/icons'

// Editorial content first (Companies → Entities → Sectors → Connections), then a
// divider and the more admin-y Map Settings / Data Sources group. (Related
// content attached by hand to one company lives inline on that company; Evan's
// newsletter posts are Articles, imported daily and tagged by sector and company.)
export const deskStructure = (S: StructureBuilder) =>
  S.list()
    .title('Media Map')
    .items([
      S.listItem()
        .title('Companies')
        .icon(EarthGlobeIcon)
        .schemaType('company')
        .child(S.documentTypeList('company').title('Companies')),
      S.listItem()
        .title('Entities')
        .icon(BlockElementIcon)
        .schemaType('entity')
        .child(S.documentTypeList('entity').title('Entities')),
      S.listItem()
        .title('Sectors')
        .icon(TagIcon)
        .schemaType('sector')
        .child(S.documentTypeList('sector').title('Sectors')),
      S.listItem()
        .title('Connections')
        .icon(LinkIcon)
        .schemaType('connection')
        .child(S.documentTypeList('connection').title('Connections')),
      S.listItem()
        .title('Articles')
        .icon(DocumentTextIcon)
        .schemaType('article')
        .child(
          S.documentTypeList('article')
            .title('Articles')
            .defaultOrdering([{field: 'published_at', direction: 'desc'}]),
        ),
      S.divider(),
      // Singleton: one global Map Settings doc (also editable live via the Map
      // Editor's layout knobs). Opens the fixed-id document directly.
      S.listItem()
        .title('Map Settings')
        .icon(ControlsIcon)
        .child(S.document().schemaType('mapSettings').documentId('mapSettings')),
      // Singleton: content for the public app's "About" modal.
      S.listItem()
        .title('About Modal')
        .icon(InfoOutlineIcon)
        .child(S.document().schemaType('about').documentId('about')),
      S.listItem()
        .title('Data Sources')
        .icon(DatabaseIcon)
        .schemaType('dataSource')
        .child(S.documentTypeList('dataSource').title('Data Sources')),
    ])
