'use strict';

// `GET /ping` is public, so it cannot prove a key works. `GET /entity_types`
// needs a valid key and tenant, and is cheap.
const test = (z) =>
  z.request({ url: '/entity_types', params: { page_limit: 1 } });

module.exports = {
  type: 'custom',
  fields: [
    {
      key: 'apiBaseUrl',
      label: 'API base URL',
      type: 'string',
      required: true,
      helpText:
        'Base URL of your Credo AI integration API, including the version prefix. For example `https://api.credo.ai/api/v1/integration`.',
    },
    {
      key: 'tenant',
      label: 'Tenant',
      type: 'string',
      required: true,
      helpText: 'Your Credo AI tenant name.',
    },
    {
      key: 'apiKey',
      label: 'API key',
      type: 'password',
      required: true,
    },
    {
      key: 'appBaseUrl',
      label: 'App base URL',
      type: 'string',
      required: false,
      default: 'https://app.credo.ai',
      helpText:
        'Where your Credo AI web app lives. Only used to build links back into Credo AI from actions. Leave it blank for no links.',
    },
  ],
  test,
  connectionLabel: '{{bundle.authData.tenant}}',
};
