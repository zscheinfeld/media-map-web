import {defineField, defineType} from 'sanity'
import {DatabaseIcon} from '@sanity/icons'

// Where a company's valuation comes from. Referenced by Company.data_source.
// `type` decides whether the sheet sync writes a live formula (api) or leaves the
// number to be typed in (manual). Hidden fields aren't used (see company.ts).
export const dataSource = defineType({
  name: 'dataSource',
  title: 'Data Source',
  type: 'document',
  icon: DatabaseIcon,
  fields: [
    defineField({
      name: 'name',
      title: 'Name',
      type: 'string',
      description: 'Shown in the company’s Data source list.',
      validation: (Rule) => Rule.required(),
    }),
    defineField({
      name: 'code',
      title: 'Code',
      type: 'string',
      description: 'Short unique id, e.g. "gf" or "manual".',
      validation: (Rule) =>
        Rule.required().custom(async (code, context) => {
          if (!code) return true
          // Enforce uniqueness across all DataSource docs (ignoring this doc and
          // its draft counterpart).
          const id = context.document?._id?.replace(/^drafts\./, '') ?? ''
          const client = context.getClient({apiVersion: '2024-01-01'})
          const count = await client.fetch<number>(
            'count(*[_type == "dataSource" && code == $code && !(_id in [$id, $draftId])])',
            {code, id, draftId: `drafts.${id}`},
          )
          return count > 0 ? 'Another data source already uses this code.' : true
        }),
    }),
    defineField({
      name: 'type',
      title: 'Type',
      type: 'string',
      options: {
        list: [
          {title: 'API (automated feed)', value: 'api'},
          {title: 'Manual (human-entered)', value: 'manual'},
        ],
        layout: 'radio',
      },
      validation: (Rule) => Rule.required(),
    }),
    defineField({
      name: 'status',
      title: 'Status',
      type: 'string',
      initialValue: 'active',
      description: 'Only active sources can be picked.',
      options: {
        list: [
          {title: 'Active', value: 'active'},
          {title: 'Deprecated', value: 'deprecated'},
          {title: 'Paused', value: 'paused'},
        ],
        layout: 'radio',
      },
      validation: (Rule) => Rule.required(),
    }),
    defineField({
      name: 'coverage_notes',
      title: 'Coverage notes',
      type: 'text',
      hidden: true,
      rows: 2,
    }),
    defineField({
      name: 'ticker_format_hint',
      title: 'Ticker format hint',
      type: 'string',
      hidden: true,
    }),
  ],
  preview: {
    select: {name: 'name', code: 'code', type: 'type', status: 'status'},
    prepare({name, code, type, status}) {
      return {
        title: name,
        subtitle: [code, type, status].filter(Boolean).join(' · '),
      }
    },
  },
})
