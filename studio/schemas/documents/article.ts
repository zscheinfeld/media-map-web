import {defineArrayMember, defineField, defineType} from 'sanity'
import {DocumentTextIcon} from '@sanity/icons'

// One of Evan's newsletter posts, tagged with the sectors and companies it is
// about. Nothing here depends on where the newsletter is published (Substack in
// 2026, beehiiv from 2027): only the import's reader does. Created by the daily
// import (jobs/import-articles.ts), which only ever adds new posts: anything
// changed here stays as it is.
export const article = defineType({
  name: 'article',
  title: 'Article',
  type: 'document',
  icon: DocumentTextIcon,
  fieldsets: [
    {name: 'source', title: 'From the newsletter', options: {collapsible: true, collapsed: false}},
  ],
  fields: [
    defineField({
      name: 'companies',
      title: 'Companies',
      type: 'array',
      // Weak: an article never stands in the way of deleting a company.
      of: [defineArrayMember({type: 'reference', weak: true, to: [{type: 'company'}]})],
      description: 'Only companies the article is really about.',
      validation: (Rule) => Rule.unique(),
    }),
    defineField({
      name: 'sectors',
      title: 'Sectors',
      type: 'array',
      of: [defineArrayMember({type: 'reference', weak: true, to: [{type: 'sector'}]})],
      description: 'Fills in for companies with fewer than three articles. Leave both lists empty for general posts.',
      validation: (Rule) => Rule.unique(),
    }),
    defineField({
      name: 'featured',
      title: 'Feature',
      type: 'boolean',
      description: 'Show this one first.',
      initialValue: false,
    }),
    defineField({
      name: 'hidden',
      title: 'Hide from the map',
      type: 'boolean',
      description: 'Use this instead of deleting. Deleted articles can come back with the daily import.',
      initialValue: false,
    }),
    defineField({
      name: 'title',
      title: 'Title',
      type: 'string',
      fieldset: 'source',
      validation: (Rule) => Rule.required(),
    }),
    defineField({name: 'subtitle', title: 'Subtitle', type: 'string', fieldset: 'source'}),
    defineField({
      name: 'image',
      title: 'Image',
      type: 'image',
      options: {hotspot: true},
      fieldset: 'source',
    }),
    defineField({
      name: 'url',
      title: 'URL',
      type: 'url',
      fieldset: 'source',
      validation: (Rule) => Rule.required().uri({scheme: ['https']}),
    }),
    defineField({
      name: 'published_at',
      title: 'Published',
      type: 'datetime',
      fieldset: 'source',
      validation: (Rule) => Rule.required(),
    }),
    defineField({
      name: 'access',
      title: 'Who can read it',
      type: 'string',
      fieldset: 'source',
      options: {
        list: [
          {title: 'Everyone', value: 'free'},
          {title: 'Subscribers', value: 'paid'},
        ],
        layout: 'radio',
      },
      validation: (Rule) => Rule.required(),
    }),
    defineField({
      name: 'kind',
      title: 'Kind',
      type: 'string',
      fieldset: 'source',
      options: {
        list: [
          {title: 'Article', value: 'article'},
          {title: 'Podcast / video', value: 'podcast'},
        ],
        layout: 'radio',
      },
    }),
    defineField({
      name: 'source_tags',
      title: 'Tags on the post',
      type: 'array',
      of: [defineArrayMember({type: 'string'})],
      readOnly: true,
      fieldset: 'source',
    }),
  ],
  orderings: [
    {title: 'Newest first', name: 'publishedDesc', by: [{field: 'published_at', direction: 'desc'}]},
  ],
  preview: {
    select: {
      title: 'title',
      date: 'published_at',
      access: 'access',
      hidden: 'hidden',
      featured: 'featured',
      media: 'image',
      c0: 'companies.0.name',
      c1: 'companies.1.name',
      s0: 'sectors.0.name',
      s1: 'sectors.1.name',
    },
    prepare({title, date, access, hidden, featured, media, c0, c1, s0, s1}) {
      const about = [c0, c1, s0, s1].filter(Boolean).join(', ') || 'General'
      return {
        title: `${hidden ? '(Hidden) ' : ''}${featured ? '★ ' : ''}${title ?? 'Untitled'}`,
        subtitle: [date?.slice(0, 10), access === 'paid' ? 'Subscribers' : 'Free', about].filter(Boolean).join(' · '),
        media,
      }
    },
  },
})
