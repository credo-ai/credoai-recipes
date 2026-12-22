'use strict';

// Deprecated, and kept only because Zapier will not let a trigger key be
// removed from an app that has published versions — `zapier migrate` refuses
// with "is missing the following keys (in triggers)... Hide them instead of
// removing them". A key is permanent once shipped, hidden ones included.
//
// It used to narrow the catalog to the types the action could create, back
// when each type needed its own create route. The action now posts every type
// to POST /entities, so there is nothing to narrow: this returns the whole
// catalog, exactly like triggers/entity_types.js, and nothing references it.
//
// Do not delete this file. Delete the key only if the app is ever rebuilt from
// scratch with no versions to migrate from.
const perform = async (z) => {
  const response = await z.request({ url: '/entity_types' });
  return ((response.data && response.data.items) || []).map((t) => ({
    id: t.name,
    name: t.display_name || t.name,
  }));
};

module.exports = {
  key: 'creatable_entity_type',
  noun: 'Entity type',
  display: {
    label: 'New Creatable Entity Type',
    description: 'Deprecated. Use the Entity Type trigger instead.',
    hidden: true,
  },
  operation: {
    perform,
    sample: { id: 'use_case', name: 'Use Case' },
  },
};
