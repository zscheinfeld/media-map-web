import {defineField, defineType} from 'sanity'
import {TagIcon} from '@sanity/icons'

// A grouping of companies and a "gravity well" on the map. Companies reference
// a sector and inherit its default_style unless they override individual fields.
//
// Centers are hidden: sectors are placed in the Layout lab, which layers over
// these values (a new sector starts mid-canvas). `swatch_background` isn't used;
// it stays declared because Large Cap still holds a value (see company.ts).
export const sector = defineType({
  name: 'sector',
  title: 'Sector',
  type: 'document',
  icon: TagIcon,
  fields: [
    defineField({
      name: 'name',
      title: 'Name',
      type: 'string',
      validation: (Rule) => Rule.required(),
    }),
    defineField({
      name: 'slug',
      title: 'Slug',
      type: 'slug',
      options: {source: 'name', maxLength: 96},
      validation: (Rule) => Rule.required(),
    }),
    defineField({
      name: 'desktop_center',
      title: 'Desktop center',
      type: 'object',
      hidden: true,
      initialValue: {x: 651, y: 387},
      fields: [
        defineField({name: 'x', title: 'X', type: 'number', validation: (R) => R.required()}),
        defineField({name: 'y', title: 'Y', type: 'number', validation: (R) => R.required()}),
      ],
      options: {columns: 2},
      validation: (Rule) => Rule.required(),
    }),
    defineField({
      name: 'desktop_center_overrides',
      title: 'Desktop center overrides (time-scoped)',
      type: 'array',
      hidden: true,
      of: [{type: 'sectorCenterOverride'}],
    }),
    defineField({
      name: 'mobile_center',
      title: 'Mobile center',
      type: 'object',
      hidden: true,
      initialValue: {x: 0, y: 0},
      fields: [
        defineField({name: 'x', title: 'X', type: 'number', validation: (R) => R.required()}),
        defineField({name: 'y', title: 'Y', type: 'number', validation: (R) => R.required()}),
      ],
      options: {columns: 2},
      validation: (Rule) => Rule.required(),
    }),
    defineField({
      name: 'mobile_center_overrides',
      title: 'Mobile center overrides (time-scoped)',
      type: 'array',
      hidden: true,
      of: [{type: 'sectorCenterOverride'}],
    }),
    defineField({
      name: 'default_style',
      title: 'Default style',
      type: 'planetStyle',
      description: 'Used by every company in this sector unless it has its own style.',
    }),
    defineField({
      name: 'swatch_background',
      title: 'Sidebar swatch background',
      type: 'string',
      hidden: true,
    }),
  ],
  preview: {
    select: {title: 'name', subtitle: 'slug.current'},
  },
})
