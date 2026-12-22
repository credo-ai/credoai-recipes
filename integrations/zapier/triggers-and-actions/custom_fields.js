'use strict';

// Custom fields are defined per tenant and attached to entity types, so the
// Create Entity form is built from the tenant's own definitions rather than
// from anything named here.
//
// GET /custom_fields?entity_type=<type> returns the definitions for one type.
// Verified live: no filter -> 7, ?entity_type=use_case -> 7, ?entity_type=model
// -> 1, unknown type -> 0. The filter is honoured, so it is safe to rely on.
//
// A definition looks like:
//   { id, name, type: string|number|datetime|user,
//     element_type: input|checkbox|select|datepicker,
//     options: [...], multiple: bool }

// Custom field keys are namespaced so a field named "Name" or "Description"
// cannot collide with the built-in ones.
const CF_PREFIX = 'cf_';

const definitionsFor = async (z, entityType) => {
  if (!entityType) return [];
  try {
    const response = await z.request({
      url: '/custom_fields',
      params: { entity_type: entityType },
    });
    return (response.data && response.data.items) || [];
  } catch (err) {
    // A form that cannot load its custom fields still has to open, showing
    // Name and Description, rather than failing the whole step.
    z.console.log(`Credo AI: custom field lookup failed for ${entityType}: ${err.message}`);
    return [];
  }
};

// Credo AI describes a field twice: `type` is what the value is, `element_type`
// is how it is entered. Zapier needs one answer, so `element_type` wins where
// the two disagree (a checkbox is a boolean whatever its declared type).
const toZapierField = (definition) => {
  const field = {
    key: CF_PREFIX + definition.id,
    label: definition.name,
    required: false,
  };

  if (definition.multiple) field.list = true;

  const options = definition.options || [];
  if (definition.element_type === 'select' && options.length) {
    // Credo AI stores the option as its own label, so value and label match.
    field.choices = options.reduce((acc, option) => {
      acc[option] = option;
      return acc;
    }, {});
  }

  if (definition.element_type === 'checkbox') {
    field.type = 'boolean';
  } else if (definition.type === 'number') {
    field.type = 'number';
  } else if (definition.type === 'datetime') {
    field.type = 'datetime';
  } else if (definition.type === 'user') {
    // Values are user ids, which nobody can type from memory.
    field.dynamic = 'user.id.name';
  } else {
    field.type = 'string';
  }

  return field;
};

// Zapier hands everything back as a string unless the field declared a type,
// and even then a mapped value from an earlier step arrives as text. Coerce to
// what the API expects rather than letting the platform 422.
const coerce = (definition, raw) => {
  if (definition.element_type === 'checkbox') {
    if (typeof raw === 'boolean') return raw;
    return ['true', 'yes', '1'].includes(String(raw).trim().toLowerCase());
  }
  if (definition.type === 'number') {
    const n = Number(raw);
    return Number.isNaN(n) ? raw : n;
  }
  return raw;
};

// Apps upstream of Zapier hand a multi-answer back as one comma-joined string
// -- a Google Forms Checkboxes question arrives as "Personal data, Health data"
// in a single field, not as several. Mapped into a list field that becomes one
// item holding the whole string, which is not an option the API will accept.
//
// Splitting on commas blindly would corrupt any option that contains one, so
// the split only stands if every piece it produces is a defined option. When
// it isn't, the value passes through untouched and the API decides.
const expand = (definition, raw) => {
  const options = definition.options || [];
  const items = Array.isArray(raw) ? raw : [raw];
  if (!options.length) return items;

  const expanded = [];
  for (const item of items) {
    if (typeof item !== 'string' || !item.includes(',')) {
      expanded.push(item);
      continue;
    }
    const pieces = item.split(',').map((piece) => piece.trim()).filter(Boolean);
    if (pieces.length > 1 && pieces.every((piece) => options.includes(piece))) {
      expanded.push(...pieces);
    } else {
      expanded.push(item);
    }
  }
  return expanded;
};

// Every create route accepts `{ custom_field_id, value }`: it satisfies
// EntityCustomFieldValueCreate, UseCaseCustomField and CustomFieldValueUpdate
// alike, so one builder covers all of them.
const valuesFrom = (definitions, inputData) => {
  const values = [];
  for (const definition of definitions) {
    const raw = inputData[CF_PREFIX + definition.id];
    if (raw === undefined || raw === null || raw === '') continue;
    if (Array.isArray(raw) && !raw.length) continue;

    // A field that allows several answers always sends a list, even when only
    // one box was ticked, so the API never has to guess at the shape.
    const value = definition.multiple
      ? expand(definition, raw).map((item) => coerce(definition, item))
      : coerce(definition, Array.isArray(raw) ? raw[0] : raw);

    values.push({ custom_field_id: definition.id, value });
  }
  return values;
};

module.exports = { CF_PREFIX, definitionsFor, toZapierField, coerce, expand, valuesFrom };
