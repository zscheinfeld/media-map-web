import {defineField, defineType} from 'sanity'
import {ControlsIcon} from '@sanity/icons'

// Site-wide settings (a singleton, fixed _id 'mapSettings'). The form shows only
// the colours. Hidden: the published layout (`layout_lab`, edited in the Layout
// lab tab) and the older time-scoped slider values in `overrides` /
// `square_overrides`, still read by the site as the base the lab layers over.
export const mapSettings = defineType({
  name: 'mapSettings',
  title: 'Map Settings',
  type: 'document',
  icon: ControlsIcon,
  fields: [
    defineField({
      name: 'layout_lab',
      title: 'Layout',
      type: 'text',
      rows: 6,
      // Edited in the Layout lab tab (paste + Publish), never by hand here.
      hidden: true,
      validation: (Rule) =>
        Rule.custom((value) => {
          if (!value || !String(value).trim()) return true
          try {
            const parsed = JSON.parse(String(value))
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || !('knobs' in parsed)) {
              return 'These are not layout settings from the layout lab. Use its “Copy layout settings” button.'
            }
            return true
          } catch {
            return 'These layout settings are incomplete or were changed. Copy them again from the lab.'
          }
        }),
    }),
    defineField({
      name: 'background',
      title: 'Map background',
      type: 'object',
      description: 'Gradient behind the map. Empty = the built-in one.',
      fields: [
        defineField({name: 'top', title: 'Top', type: 'color'}),
        defineField({name: 'middle', title: 'Middle', type: 'color'}),
        defineField({name: 'bottom', title: 'Bottom', type: 'color'}),
      ],
    }),
    defineField({
      name: 'panel_background',
      title: 'Side panel background',
      type: 'color',
      description: 'Empty = the built-in navy.',
    }),
    defineField({
      name: 'overrides',
      title: 'Time-scoped knob values (desktop)',
      type: 'array',
      hidden: true,
      of: [{type: 'mapSettingsOverride'}],
    }),
    defineField({
      name: 'square_overrides',
      title: 'Time-scoped knob values (square / mobile)',
      type: 'array',
      hidden: true,
      of: [{type: 'mapSettingsOverride'}],
    }),
  ],
  preview: {
    prepare: () => ({title: 'Map Settings'}),
  },
})
