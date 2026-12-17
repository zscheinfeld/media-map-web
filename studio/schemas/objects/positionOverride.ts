import {defineField, defineType} from 'sanity'

// One time-scoped position for a planet, in slide-unit coordinates (the same
// coordinate space the map's SVG viewBox uses). Companies hold an ARRAY of
// these so a planet can sit in different places across the timeline; each entry
// holds from its start date until a later one takes over.
export const positionOverride = defineType({
  name: 'positionOverride',
  title: 'Position override',
  type: 'object',
  fields: [
    defineField({
      name: 'x',
      title: 'X',
      type: 'number',
      validation: (Rule) => Rule.required(),
    }),
    defineField({
      name: 'y',
      title: 'Y',
      type: 'number',
      validation: (Rule) => Rule.required(),
    }),
    defineField({
      name: 'pin',
      title: 'Pin in place',
      type: 'boolean',
      initialValue: false,
    }),
    // Absent start = from the beginning of the timeline.
    defineField({
      name: 'start_date',
      title: 'Effective from',
      type: 'date',
    }),
  ],
  preview: {
    select: {x: 'x', y: 'y', pin: 'pin', start: 'start_date'},
    prepare({x, y, pin, start}) {
      return {
        title: `(${x ?? '?'}, ${y ?? '?'})${pin ? ' · pinned' : ''}`,
        subtitle: start ? `from ${start}` : 'always',
      }
    },
  },
})
