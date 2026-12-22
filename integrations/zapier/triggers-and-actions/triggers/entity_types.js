'use strict';

// Hidden trigger: feeds the "Entity type" dropdowns. The list comes from the
// tenant's catalog, so custom types appear and nothing here names a type.
const perform = async (z) => {
  const response = await z.request({ url: '/entity_types' });
  return (response.data.items || []).map((t) => ({
    id: t.name,
    name: t.display_name || t.name,
  }));
};

module.exports = {
  key: 'entity_type',
  noun: 'Entity type',
  display: {
    label: 'New Entity Type',
    description: 'Lists the entity types in your tenant.',
    hidden: true,
  },
  operation: {
    perform,
    sample: { id: 'use_case', name: 'Use Case' },
  },
};
