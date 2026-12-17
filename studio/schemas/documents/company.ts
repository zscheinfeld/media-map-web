import {defineField, defineType} from 'sanity'
import {EarthGlobeIcon} from '@sanity/icons'
import {TickerInput} from '../../components/TickerInput'

// A company — rendered as a "planet" on the map.
//
// Fields marked `hidden` are out of the form on purpose but stay declared:
// documents still hold values for them, and Studio shows an "unknown field"
// warning on every document whose value has no field. The position ones are
// still read by the site (the layout lab layers over them); the rest
// (is_public, hq_country, founded_year, website, manual_source) aren't used.
export const company = defineType({
  name: 'company',
  title: 'Company',
  type: 'document',
  icon: EarthGlobeIcon,

  // Tabbed groups so the form isn't one long scroll.
  groups: [
    {name: 'basics', title: 'Basics', default: true},
    {name: 'valuation', title: 'Valuation & Data Source'},
    {name: 'styling', title: 'Styling'},
    {name: 'vitals', title: 'Company Vitals'},
  ],

  fields: [
    // --- Basics ---
    defineField({
      name: 'name',
      title: 'Name',
      type: 'string',
      group: 'basics',
      description: 'If you rename a company, place it again in the Layout lab.',
      validation: (Rule) => Rule.required(),
    }),
    defineField({
      name: 'slug',
      title: 'Slug',
      type: 'slug',
      group: 'basics',
      description: "Links this company to its row in the valuations sheet. Don't change it once set.",
      options: {source: 'name', maxLength: 96},
      validation: (Rule) => Rule.required(),
    }),
    defineField({
      name: 'sector',
      title: 'Sector',
      type: 'reference',
      group: 'basics',
      to: [{type: 'sector'}],
      validation: (Rule) => Rule.required(),
    }),
    defineField({
      name: 'description',
      title: "Cartographer's Notes",
      type: 'text',
      group: 'basics',
      rows: 4,
      description: 'Blank line = new paragraph. Links: [link text](https://example.com)',
    }),
    defineField({
      name: 'is_public',
      title: 'Public company',
      type: 'boolean',
      hidden: true,
      group: 'basics',
    }),
    defineField({
      name: 'hq_country',
      title: 'HQ country',
      type: 'string',
      hidden: true,
      group: 'basics',
    }),
    defineField({
      name: 'founded_year',
      title: 'Founded year',
      type: 'number',
      hidden: true,
      group: 'basics',
      validation: (Rule) =>
        Rule.integer()
          .min(1800)
          .max(new Date().getFullYear())
          .error('Enter a 4-digit year between 1800 and now.'),
    }),
    defineField({
      name: 'website',
      title: 'Website',
      type: 'url',
      hidden: true,
      group: 'basics',
    }),

    // --- Valuation & Data Source ---
    defineField({
      name: 'valuation_type',
      title: 'Primary metric',
      type: 'string',
      group: 'valuation',
      description: 'What the number is. Only market caps can update automatically.',
      options: {
        list: [
          {title: 'Latest Market Cap', value: 'market_cap'},
          {title: 'Fundraising Valuation', value: 'fundraising_valuation'},
          {title: 'Yearly Revenue', value: 'yearly_revenue'},
        ],
        layout: 'radio',
      },
      initialValue: 'market_cap',
      validation: (Rule) => Rule.required(),
    }),
    defineField({
      name: 'data_source',
      title: 'Data source',
      type: 'reference',
      description: 'Google Finance updates by itself. For the others, type the number in the valuations sheet.',
      group: 'valuation',
      to: [{type: 'dataSource'}],
      // Only "active" sources are selectable; deprecated/paused are hidden here
      // but stay valid on existing documents.
      options: {filter: 'status == "active"'},
      validation: (Rule) => Rule.required(),
    }),
    defineField({
      name: 'manual_source',
      title: 'Manual source detail',
      type: 'object',
      hidden: true,
      group: 'valuation',
      fields: [
        defineField({
          name: 'label',
          title: 'Source',
          type: 'string',
          description: 'e.g. "Bloomberg article", "Q3 press release", "analyst estimate".',
        }),
        defineField({name: 'url', title: 'Link (optional)', type: 'url'}),
      ],
    }),
    defineField({
      name: 'ticker',
      title: 'Ticker',
      type: 'string',
      group: 'valuation',
      description: 'Symbol only, e.g. AAPL.',
      // Custom input: a short note instead of the box for manual data sources.
      components: {input: TickerInput},
      // Required only when the referenced data source is an API feed. The check
      // is async because we must resolve the referenced DataSource's type.
      validation: (Rule) =>
        Rule.custom(async (ticker, context) => {
          const ref = (context.document?.data_source as {_ref?: string} | undefined)?._ref
          if (!ref) return true
          const client = context.getClient({apiVersion: '2024-01-01'})
          const type = await client.fetch<string | null>('*[_id == $id][0].type', {id: ref})
          if (type === 'api' && !ticker) return 'Ticker is required for API data sources.'
          return true
        }),
    }),
    defineField({
      name: 'exchange',
      title: 'Exchange',
      type: 'string',
      group: 'valuation',
      description: 'Google Finance code, e.g. NASDAQ, NYSE, LON, EPA. For Japanese companies, use OTCMKTS with their US ticker.',
    }),
    defineField({
      name: 'currency',
      title: 'Currency (override)',
      type: 'string',
      group: 'valuation',
      description: "Usually blank. Fill in only if the company's home currency differs from its exchange's, e.g. JPY for Sony on NYSE.",
    }),

    // --- Styling ---
    defineField({
      name: 'planet_style',
      title: 'Planet style',
      type: 'planetStyle',
      group: 'styling',
      description: 'Blank fields use the sector’s style.',
    }),

    // --- Position (set in the Layout lab; these are the base layer under it) ---
    defineField({
      name: 'position_overrides',
      title: 'Position overrides',
      type: 'array',
      hidden: true,
      of: [{type: 'positionOverride'}],
    }),
    defineField({
      name: 'mobile_position_overrides',
      title: 'Mobile position overrides (square)',
      type: 'array',
      hidden: true,
      of: [{type: 'positionOverride'}],
    }),

    // --- Appearance windows ---
    defineField({
      name: 'appearance_windows',
      title: 'Appearance windows',
      type: 'array',
      group: 'basics',
      of: [{type: 'appearanceWindow'}],
      description: 'Years this company is on the map. Empty = every year.',
    }),

    // --- Vitals ---
    defineField({
      name: 'vitals',
      title: 'Company Vitals',
      type: 'array',
      group: 'vitals',
      description: 'Short facts shown in the side panel.',
      of: [{type: 'vital'}],
    }),
  ],

  preview: {
    select: {name: 'name', sectorName: 'sector.name', dataSourceName: 'data_source.name'},
    prepare({name, sectorName, dataSourceName}) {
      return {title: name, subtitle: [sectorName, dataSourceName].filter(Boolean).join(' · ')}
    },
  },
})
