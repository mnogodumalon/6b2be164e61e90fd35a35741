// Auto-generated. Per-entity form-enhancements config for "Unterrichtsstunden".
// Written by the backend form polish (app/services/form_polish.py) from the
// generator's manifest; scripts/parse-formulas.mjs expands the formula strings.
// Schema: see ./types.ts.

import type { FormEnhancements } from './types';

export const formEnhancements: FormEnhancements = {
  fieldOrder: [{"row": ["schueler", "lehrkraft"], "cols": "1fr 1fr"}, {"row": ["datum_uhrzeit", "dauer_minuten"], "cols": "2fr 1fr"}, "status", "notiz"],
  defaults: {
    'datum_uhrzeit': { kind: 'today', withTime: true },
    'dauer_minuten': { kind: 'literal', value: 45 },
    'status': { kind: 'lookup', key: 'geplant', label: 'geplant' },
  },
  computed: {},
};

export const computedDeps: Record<string, string[]> = {};
export const computedApplookupRefs: Record<string, {lookupKey: string}[]> = {};
