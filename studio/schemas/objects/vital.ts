import {defineField, defineType} from 'sanity'

// A "vital" (Company Vitals on the site) — a time-bound fact about a company, shown as a small tag block in
// the side panel for the maps it's assigned to (e.g. Microsoft → "Minecraft ·
// 230M MAU"). Companies hold an ARRAY of these. Same windowing as connections /
// entity appearance: it renders only when the viewed moment is inside
// [start_date, end_date]; absent start = from the beginning, absent end = ongoing.
export const vital = defineType({
  name: 'vital',
  title: 'Vital',
  type: 'object',
  fields: [
    defineField({
      name: 'name',
      title: 'Name',
      type: 'string',
      description: 'E.g. Minecraft.',
      validation: (Rule) => Rule.required(),
    }),
    defineField({
      name: 'statistic',
      title: 'Statistic',
      type: 'string',
      description: 'E.g. 230M MAU. Optional.',
    }),
    defineField({
      name: 'start_date',
      title: 'Effective from',
      type: 'date',
      description: 'Blank = from the start.',
    }),
    defineField({
      name: 'end_date',
      title: 'Effective until',
      type: 'date',
      description: 'Blank = ongoing.',
    }),
  ],
  preview: {
    select: {name: 'name', statistic: 'statistic', start: 'start_date', end: 'end_date'},
    prepare({name, statistic, start, end}) {
      const range = start || end ? ` · ${start || 'start'} → ${end || 'end'}` : ''
      return {
        title: name,
        subtitle: `${statistic || 'No statistic'}${range}`,
      }
    },
  },
})
