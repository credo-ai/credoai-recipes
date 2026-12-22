'use strict';

// Hidden trigger: feeds the "Stages" dropdown on the workflow trigger. Stages
// are configured per tenant and per entity type, so this fetches them live
// rather than naming any — a tenant that renames "Intake" sees its own name.
//
// Verified against a live tenant: /workflow_stages returns every stage (12),
// ?entity_type=model returns 2, ?entity_type=use_case returns 2, and an
// unknown type returns 0.
//
// `bundle.inputData` here is the parent trigger's input, so the list narrows to
// the entity types the customer picked. That is why `entity_types` on the
// parent sets `altersDynamicFields`.
const perform = async (z, bundle) => {
  const types = bundle.inputData.entity_types;
  const requests =
    Array.isArray(types) && types.length
      ? types.map((entityType) =>
          z.request({ url: '/workflow_stages', params: { entity_type: entityType } }),
        )
      : [z.request({ url: '/workflow_stages' })];

  const responses = await Promise.all(requests);

  // Stage names repeat across entity types — each type has its own "Intake"
  // row with its own id — so several selected types can show the same label
  // more than once. De-dupe by id, which is what the filter compares on.
  // Labelling them by type is not possible here: /workflow_stages does not
  // return `entity_type` on the row.
  const seen = new Set();
  const stages = [];
  for (const response of responses) {
    for (const stage of (response.data && response.data.items) || []) {
      if (seen.has(stage.id)) continue;
      seen.add(stage.id);
      stages.push({ id: stage.id, name: stage.name });
    }
  }
  return stages;
};

module.exports = {
  key: 'workflow_stage',
  noun: 'Workflow stage',
  display: {
    label: 'New Workflow Stage',
    description: 'Lists the workflow stages in your tenant.',
    hidden: true,
  },
  operation: {
    perform,
    sample: { id: 'WorkflowStage100000000', name: 'Governance' },
  },
};
