import {defineField, defineType} from 'sanity'
import {BlockElementIcon} from '@sanity/icons'

// An entity — a sub-brand / property that hangs off a parent company (e.g. ABC
// or Marvel under Disney). Rendered on the map as a plain text label in the same
// typography as a company name, but with NO circle, fill, or valuation. It
// belongs to a sector (gravity well) and can be connected to a company or
// another entity via a `connection`.
//
// Unlike a company it carries no valuation/data-source/styling. Visibility is
// driven by `appearance_windows` (which maps it shows on); placement is
// set in the Layout lab, over the hidden `positionOverride` values here.
export const entity = defineType({
  name: 'entity',
  title: 'Entity',
  type: 'document',
  icon: BlockElementIcon,

  fields: [
    defineField({
      name: 'name',
      title: 'Name',
      type: 'string',
      description: 'Shown on the map, e.g. ABC or Marvel.',
      validation: (Rule) => Rule.required(),
    }),
    defineField({
      name: 'slug',
      title: 'Slug',
      type: 'slug',
      description: "Don't change it once set.",
      options: {source: 'name', maxLength: 96},
      validation: (Rule) => Rule.required(),
    }),
    defineField({
      name: 'sector',
      title: 'Sector',
      type: 'reference',
      to: [{type: 'sector'}],
      validation: (Rule) => Rule.required(),
    }),
    defineField({
      name: 'appearance_windows',
      title: 'Appearance windows',
      type: 'array',
      of: [{type: 'appearanceWindow'}],
      description: 'Years this entity is on the map. Empty = every year.',
    }),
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
  ],

  preview: {
    select: {name: 'name', sectorName: 'sector.name'},
    prepare({name, sectorName}) {
      return {
        title: name,
        subtitle: sectorName ? `Entity · ${sectorName}` : 'Entity',
      }
    },
  },
})
