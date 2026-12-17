import {defineArrayMember, defineField, defineType} from 'sanity'
import {DocumentTextIcon} from '@sanity/icons'

// One of Evan's Substack posts, tagged with the sectors and companies it is
// about. Created by the daily import (jobs/import-articles.ts), which only ever
// adds new posts: anything changed here stays as it is.
export const article = defineType({
  name: 'article',
  title: 'Article',
  type: 'document',
  icon: DocumentTextIcon,
  fieldsets: [
    {name: 'substack', title: 'From Substack', options: {collapsible: true, collapsed: false}},
  ],
  fields: [
    defineField({
      name: 'companies',
      title: 'Companies',
      type: 'array',
      of: [defineArrayMember({type: 'reference', to: [{type: 'company'}]})],
      description: 'Companies this article is really about, not every one it mentions. It shows under "More from ESHAP on [company]".',
      validation: (Rule) => Rule.unique(),
    }),
    defineField({
      name: 'sectors',
      title: 'Sectors',
      type: 'array',
      of: [defineArrayMember({type: 'reference', to: [{type: 'sector'}]})],
      description:
        'Sectors this article is about. It fills in for companies in those sectors that have no article of their own. ' +
        'Leave both lists empty for general posts (career advice, event recaps).',
      validation: (Rule) => Rule.unique(),
    }),
    defineField({
      name: 'featured',
      title: 'Feature',
      type: 'boolean',
      description: 'Show this article first wherever it appears.',
      initialValue: false,
    }),
    defineField({
      name: 'hidden',
      title: 'Hide from the map',
      type: 'boolean',
      description: 'Use this instead of deleting: a recently deleted article comes back with the next daily import.',
      initialValue: false,
    }),
    defineField({
      name: 'title',
      title: 'Title',
      type: 'string',
      fieldset: 'substack',
      validation: (Rule) => Rule.required(),
    }),
    defineField({name: 'subtitle', title: 'Subtitle', type: 'string', fieldset: 'substack'}),
    defineField({
      name: 'url',
      title: 'URL',
      type: 'url',
      fieldset: 'substack',
      validation: (Rule) => Rule.required().uri({scheme: ['https']}),
    }),
    defineField({
      name: 'published_at',
      title: 'Published',
      type: 'datetime',
      fieldset: 'substack',
      validation: (Rule) => Rule.required(),
    }),
    defineField({
      name: 'access',
      title: 'Who can read it',
      type: 'string',
      fieldset: 'substack',
      options: {
        list: [
          {title: 'Everyone', value: 'free'},
          {title: 'Subscribers', value: 'paid'},
        ],
        layout: 'radio',
      },
      description: '"Subscribers" articles carry a Subscribers label on the map.',
      validation: (Rule) => Rule.required(),
    }),
    defineField({
      name: 'kind',
      title: 'Kind',
      type: 'string',
      fieldset: 'substack',
      options: {
        list: [
          {title: 'Article', value: 'article'},
          {title: 'Podcast / video', value: 'podcast'},
        ],
        layout: 'radio',
      },
    }),
    defineField({
      name: 'substack_tags',
      title: 'Substack tags',
      type: 'array',
      of: [defineArrayMember({type: 'string'})],
      readOnly: true,
      fieldset: 'substack',
      description: 'The tags on the Substack post when it was imported, for reference.',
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
      c0: 'companies.0.name',
      c1: 'companies.1.name',
      s0: 'sectors.0.name',
      s1: 'sectors.1.name',
    },
    prepare({title, date, access, hidden, featured, c0, c1, s0, s1}) {
      const about = [c0, c1, s0, s1].filter(Boolean).join(', ') || 'General'
      return {
        title: `${hidden ? '(Hidden) ' : ''}${featured ? '★ ' : ''}${title ?? 'Untitled'}`,
        subtitle: [date?.slice(0, 10), access === 'paid' ? 'Subscribers' : 'Free', about].filter(Boolean).join(' · '),
      }
    },
  },
})
