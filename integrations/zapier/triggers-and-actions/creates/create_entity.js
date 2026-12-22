'use strict';

const { entityUrl } = require('../constants');
const { definitionsFor, toZapierField, valuesFrom } = require('../custom_fields');

// One route creates every entity type: POST /entities takes the type as a
// value. The per-type routes (/use_cases, /models, /vendors) reach a few extra
// fields — a model's `summary`, a use case's `owner` — but they exist only for
// three of the catalog's types, so using them means the action can never create
// an agent, an mcp, a deployment platform, or any type the platform adds later
// without shipping a new version of this app. The generic route was chosen
// deliberately: a connector that needs a release to keep up with its own
// platform is a maintenance tax forever.
const ENTITIES_PATH = '/entities';

// The entity type decides which custom fields exist, so changing it has to
// redraw the form: that is what `altersDynamicFields` does. The dropdown is the
// tenant's full catalog — every type in it is creatable through this route.
const typeField = {
  key: 'entity_type',
  label: 'Entity type',
  required: true,
  dynamic: 'entity_type.id.name',
  altersDynamicFields: true,
  helpText: 'The kind of entity to create.',
};

const BASE_FIELDS = [
  { key: 'name', label: 'Name', required: true },
  { key: 'description', label: 'Description', type: 'text' },
];

// Name and Description are the only fields POST /entities takes beyond the
// type; everything else a tenant wants on an entity is a custom field, so the
// rest of this form is built from their own definitions.
const fieldsForType = async (z, bundle) => {
  const definitions = await definitionsFor(z, bundle.inputData.entity_type);
  return [...BASE_FIELDS, ...definitions.map(toZapierField)];
};

const perform = async (z, bundle) => {
  const entityType = bundle.inputData.entity_type;

  const body = { entity_type: entityType, name: bundle.inputData.name };
  if (bundle.inputData.description) {
    body.description = bundle.inputData.description;
  }

  // Fetched again rather than passed through, because `perform` gets the
  // submitted values, not the field definitions that shaped them — and the
  // definition is what says whether a value is a number, a flag or a list.
  const definitions = await definitionsFor(z, entityType);
  const customFields = valuesFrom(definitions, bundle.inputData);
  if (customFields.length) {
    body.custom_fields = customFields;
  }

  const response = await z.request({ method: 'POST', url: ENTITIES_PATH, body });
  const created = response.data || {};

  // Keep every field the API returned, and add the deep link, which it does
  // not return, for later steps in the Zap.
  return {
    ...created,
    entity_type: created.entity_type || entityType,
    url: entityUrl((bundle.authData || {}).appBaseUrl, created.id),
  };
};

module.exports = {
  key: 'create_entity',
  noun: 'Entity',
  display: {
    label: 'Create Entity',
    description:
      'Creates an entity of any type in your Credo AI catalog, with its custom fields.',
  },
  operation: {
    inputFields: [typeField, fieldsForType],
    perform,
    sample: {
      id: 'Entity2000000000000000',
      entity_type: 'use_case',
      name: 'Example use case',
      description: 'Created from Zapier',
      workflow_stage_id: 'WorkflowStage100000000',
      workflow_stage_step: 'assessment',
      workflow_stage_step_status: 'assessing',
      url: 'https://app.credo.ai/entities/Entity2000000000000000',
    },
  },
};
