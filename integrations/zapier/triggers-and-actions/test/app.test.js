'use strict';

const zapier = require('zapier-platform-core');
const nock = require('nock');
const App = require('../index');

const appTester = zapier.createAppTester(App);
zapier.tools.env.inject();

const BASE = 'https://credo.example.test/v1';
const APP = 'https://acme.credo.example.test';
const authData = {
  apiBaseUrl: BASE,
  tenant: 'acme',
  // Fake value for the mocked API; nothing here reaches a real tenant.
  apiKey: 'test-key', // pragma: allowlist secret
  appBaseUrl: APP,
};
const headers = { 'x-api-key': 'test-key', 'x-tenant': 'acme' };

afterEach(() => nock.cleanAll());

describe('authentication', () => {
  it('tests the key against an authenticated route', async () => {
    nock(BASE, { reqheaders: headers })
      .get('/entity_types')
      .query({ page_limit: 1 })
      .reply(200, { items: [], pagination: {} });

    const res = await appTester(App.authentication.test, { authData });
    expect(res.status).toBe(200);
  });

  it('shows the API error message when the key is rejected', async () => {
    nock(BASE)
      .get('/entity_types')
      .query(true)
      .reply(401, {
        error: { code: 'invalid_api_key', message: 'Invalid API key provided' },
      });

    await expect(
      appTester(App.authentication.test, { authData }),
    ).rejects.toThrow('Invalid API key provided');
  });
});

describe('entity_type dropdown', () => {
  it('lists catalog names, custom types included', async () => {
    nock(BASE)
      .get('/entity_types')
      .reply(200, {
        items: [
          { id: '1', name: 'use_case', display_name: 'Use Case' },
          { id: '2', name: 'agent' },
        ],
      });

    const res = await appTester(
      App.triggers.entity_type.operation.perform,
      { authData },
    );
    expect(res).toEqual([
      { id: 'use_case', name: 'Use Case' },
      { id: 'agent', name: 'agent' },
    ]);
  });
});

describe('user dropdown', () => {
  it('shows a readable name with the email, falling back to email alone', async () => {
    nock(BASE)
      .get('/users')
      .reply(200, {
        items: [
          { id: 'u1', email: 'jane@example.com', given_name: 'Jane', family_name: 'Doe' },
          { id: 'u2', email: 'nobody@example.com' },
        ],
      });

    const res = await appTester(App.triggers.user.operation.perform, { authData });
    expect(res).toEqual([
      { id: 'u1', name: 'Jane Doe (jane@example.com)' },
      { id: 'u2', name: 'nobody@example.com' },
    ]);
  });
});

// Shapes taken from the live tenant: a plain input, a select with options, and
// one of each remaining type.
const DEFS = [
  { id: 'cf1', name: 'Sample', type: 'string', element_type: 'input', multiple: false, options: [] },
  {
    id: 'cf2', name: 'Transparency Card Status', type: 'string', element_type: 'select',
    multiple: false, options: ['Draft', 'Published', 'Archived'],
  },
  { id: 'cf3', name: 'Score', type: 'number', element_type: 'input', multiple: false },
  { id: 'cf4', name: 'Approved', type: 'string', element_type: 'checkbox', multiple: false },
  { id: 'cf5', name: 'Review date', type: 'datetime', element_type: 'datepicker', multiple: false },
  { id: 'cf6', name: 'Owner', type: 'user', element_type: 'input', multiple: false },
  { id: 'cf7', name: 'Tags', type: 'string', element_type: 'select', multiple: true, options: ['a', 'b'] },
];

const mockDefs = (entityType, defs = DEFS) =>
  nock(BASE)
    .get('/custom_fields')
    .query({ entity_type: entityType })
    .reply(200, { items: defs });

describe('create_entity form', () => {
  const op = App.creates.create_entity.operation;
  const fields = async (entityType) =>
    appTester(op.inputFields[1], { authData, inputData: { entity_type: entityType } });

  it('always offers Name and Description, whatever the type', async () => {
    mockDefs('agent', []);
    const keys = (await fields('agent')).map((f) => f.key);
    expect(keys).toEqual(['name', 'description']);
  });

  it('adds one field per custom field definition, namespaced', async () => {
    mockDefs('use_case');
    const keys = (await fields('use_case')).map((f) => f.key);
    expect(keys.slice(0, 2)).toEqual(['name', 'description']);
    // Namespaced so a custom field called "Name" cannot collide.
    expect(keys.slice(2)).toEqual(['cf_cf1', 'cf_cf2', 'cf_cf3', 'cf_cf4', 'cf_cf5', 'cf_cf6', 'cf_cf7']);
  });

  it('maps each Credo AI field type to the right Zapier field', async () => {
    mockDefs('use_case');
    const byKey = Object.fromEntries((await fields('use_case')).map((f) => [f.key, f]));

    expect(byKey.cf_cf1).toMatchObject({ label: 'Sample', type: 'string', required: false });
    expect(byKey.cf_cf2.choices).toEqual({
      Draft: 'Draft', Published: 'Published', Archived: 'Archived',
    });
    expect(byKey.cf_cf3.type).toBe('number');
    // element_type wins over type: a checkbox is a boolean whatever it declares.
    expect(byKey.cf_cf4.type).toBe('boolean');
    expect(byKey.cf_cf5.type).toBe('datetime');
    // A user id is unguessable, so it gets the directory instead of a text box.
    expect(byKey.cf_cf6.dynamic).toBe('user.id.name');
    expect(byKey.cf_cf7.list).toBe(true);
  });

  it('still opens the form when the custom field lookup fails', async () => {
    nock(BASE).get('/custom_fields').query(true).reply(500, {});
    const keys = (await fields('use_case')).map((f) => f.key);
    expect(keys).toEqual(['name', 'description']);
  });
});

describe('create_entity', () => {
  const op = App.creates.create_entity.operation;
  const created = {
    id: 'ent1',
    entity_type: 'use_case',
    name: 'Thing',
    workflow_stage_id: 'stage_1',
  };

  it('posts every type to the one generic route', async () => {
    mockDefs('agent', []);
    const scope = nock(BASE, { reqheaders: headers })
      .post('/entities', { entity_type: 'agent', name: 'Support agent' })
      .reply(201, { ...created, id: 'ent9', entity_type: 'agent', name: 'Support agent' });

    const res = await appTester(op.perform, {
      authData,
      inputData: { entity_type: 'agent', name: 'Support agent' },
    });

    expect(scope.isDone()).toBe(true);
    expect(res.entity_type).toBe('agent');
    expect(res.url).toBe(`${APP}/entities/ent9`);
  });

  it('sends description only when one was given', async () => {
    mockDefs('use_case', []);
    const scope = nock(BASE)
      .post('/entities', (body) => !('description' in body))
      .reply(201, created);

    await appTester(op.perform, {
      authData,
      inputData: { entity_type: 'use_case', name: 'Thing', description: '' },
    });
    expect(scope.isDone()).toBe(true);
  });

  it('sends custom fields as custom_field_id/value pairs, coerced by type', async () => {
    mockDefs('use_case');
    let sent;
    nock(BASE)
      .post('/entities', (body) => {
        sent = body;
        return true;
      })
      .reply(201, created);

    await appTester(op.perform, {
      authData,
      inputData: {
        entity_type: 'use_case',
        name: 'Thing',
        cf_cf1: 'free text',
        cf_cf2: 'Published',
        cf_cf3: '42',        // arrives as a string from a mapped field
        cf_cf4: 'true',
        cf_cf6: 'u1',
        cf_cf7: ['a', 'b'],
      },
    });

    expect(sent.custom_fields).toEqual([
      { custom_field_id: 'cf1', value: 'free text' },
      { custom_field_id: 'cf2', value: 'Published' },
      { custom_field_id: 'cf3', value: 42 },      // number, not "42"
      { custom_field_id: 'cf4', value: true },    // boolean, not "true"
      { custom_field_id: 'cf6', value: 'u1' },
      { custom_field_id: 'cf7', value: ['a', 'b'] },
    ]);
  });

  it('splits a comma-joined multi-answer into separate options', async () => {
    // Google Forms sends a Checkboxes answer as one field: "A, B". Mapped into
    // a list field that arrives as a single item holding the whole string.
    mockDefs('use_case');
    let sent;
    nock(BASE).post('/entities', (body) => { sent = body; return true; }).reply(201, created);

    await appTester(op.perform, {
      authData,
      inputData: { entity_type: 'use_case', name: 'Thing', cf_cf7: 'a, b' },
    });

    expect(sent.custom_fields).toEqual([{ custom_field_id: 'cf7', value: ['a', 'b'] }]);
  });

  it('leaves a comma alone when the pieces are not real options', async () => {
    // An option could legitimately contain a comma, so the split only stands
    // if every piece it produces is a defined option.
    mockDefs('use_case');
    let sent;
    nock(BASE).post('/entities', (body) => { sent = body; return true; }).reply(201, created);

    await appTester(op.perform, {
      authData,
      inputData: { entity_type: 'use_case', name: 'Thing', cf_cf7: 'Something, else' },
    });

    expect(sent.custom_fields).toEqual([
      { custom_field_id: 'cf7', value: ['Something, else'] },
    ]);
  });

  it('sends a list even when a multi-answer field holds one value', async () => {
    mockDefs('use_case');
    let sent;
    nock(BASE).post('/entities', (body) => { sent = body; return true; }).reply(201, created);

    await appTester(op.perform, {
      authData,
      inputData: { entity_type: 'use_case', name: 'Thing', cf_cf7: 'a' },
    });

    expect(sent.custom_fields).toEqual([{ custom_field_id: 'cf7', value: ['a'] }]);
  });

  it('omits custom_fields entirely when none were filled in', async () => {
    mockDefs('use_case');
    const scope = nock(BASE)
      .post('/entities', (body) => !('custom_fields' in body))
      .reply(201, created);

    await appTester(op.perform, {
      authData,
      // Empty string and empty list both mean "not filled in", not "set to empty".
      inputData: { entity_type: 'use_case', name: 'Thing', cf_cf1: '', cf_cf7: [] },
    });
    expect(scope.isDone()).toBe(true);
  });

  it('leaves the link empty when no app base URL is connected', async () => {
    mockDefs('use_case', []);
    nock(BASE).post('/entities').reply(201, created);

    const res = await appTester(op.perform, {
      authData: { ...authData, appBaseUrl: '' },
      inputData: { entity_type: 'use_case', name: 'Thing' },
    });
    expect(res.url).toBeNull();
  });
});

describe('create_entity errors', () => {
  const op = App.creates.create_entity.operation;

  it('lists each field problem for invalid input', async () => {
    mockDefs('use_case', []);
    nock(BASE)
      .post('/entities')
      .reply(422, {
        error: {
          code: 'invalid_request',
          message: 'Invalid request data provided',
          validation_errors: [
            { type: 'missing', loc: ['body', 'name'], msg: 'Field required' },
          ],
        },
      });

    await expect(
      appTester(op.perform, { authData, inputData: { entity_type: 'use_case' } }),
    ).rejects.toThrow('Invalid request data provided: name: Field required');
  });

  it('still reads the older detail shape', async () => {
    mockDefs('use_case', []);
    nock(BASE).post('/entities').reply(400, { detail: 'Old style' });

    await expect(
      appTester(op.perform, {
        authData,
        inputData: { entity_type: 'use_case', name: 'x' },
      }),
    ).rejects.toThrow('Old style');
  });
});

describe('workflow_stage dropdown', () => {
  const op = App.triggers.workflow_stage.operation;

  it('lists every stage in the tenant when no entity type is chosen', async () => {
    nock(BASE, { reqheaders: headers })
      .get('/workflow_stages')
      .reply(200, {
        items: [
          { id: 'stage_1', name: 'Intake' },
          { id: 'stage_2', name: 'Governance' },
        ],
      });

    const res = await appTester(op.perform, { authData, inputData: {} });
    expect(res).toEqual([
      { id: 'stage_1', name: 'Intake' },
      { id: 'stage_2', name: 'Governance' },
    ]);
  });

  it('fetches per entity type and de-dupes repeated ids', async () => {
    nock(BASE)
      .get('/workflow_stages')
      .query({ entity_type: 'use_case' })
      .reply(200, { items: [{ id: 'stage_uc', name: 'Intake' }] });
    nock(BASE)
      .get('/workflow_stages')
      .query({ entity_type: 'model' })
      // A stage name repeats across types with a different id, and the same id
      // can come back twice; only the id de-dupes.
      .reply(200, {
        items: [
          { id: 'stage_m', name: 'Intake' },
          { id: 'stage_uc', name: 'Intake' },
        ],
      });

    const res = await appTester(op.perform, {
      authData,
      inputData: { entity_types: ['use_case', 'model'] },
    });
    expect(res.map((s) => s.id)).toEqual(['stage_uc', 'stage_m']);
  });
});

describe('entity_stage_changed subscription', () => {
  const op = App.triggers.entity_stage_changed.operation;

  it('subscribes to all three workflow events by default', async () => {
    nock(BASE)
      .post('/webhooks', {
        description: 'Zapier: entity workflow changed',
        url: 'https://hooks.zapier.com/hooks/standard/1/abc/',
        event_types: [
          'entity_workflow_stage_updated',
          'entity_workflow_step_updated',
          'entity_review_status_updated',
        ],
        entity_types: ['use_case'],
      })
      .reply(201, { id: 'wh1' });

    const res = await appTester(op.performSubscribe, {
      authData,
      targetUrl: 'https://hooks.zapier.com/hooks/standard/1/abc/',
      inputData: { entity_types: ['use_case'] },
    });
    expect(res).toEqual({ id: 'wh1' });
  });

  it('subscribes to only the events the customer chose', async () => {
    const scope = nock(BASE)
      .post('/webhooks', (body) =>
        body.event_types.length === 1 &&
        body.event_types[0] === 'entity_review_status_updated')
      .reply(201, { id: 'wh3' });

    await appTester(op.performSubscribe, {
      authData,
      targetUrl: 'https://hooks.zapier.com/x/',
      inputData: { events: ['entity_review_status_updated'] },
    });
    expect(scope.isDone()).toBe(true);
  });

  it('omits entity_types when none are chosen', async () => {
    nock(BASE)
      .post('/webhooks', (body) => !('entity_types' in body))
      .reply(201, { id: 'wh2' });

    await appTester(op.performSubscribe, {
      authData,
      targetUrl: 'https://hooks.zapier.com/x/',
      inputData: { entity_types: [] },
    });
  });

  it('deletes the subscription on unsubscribe', async () => {
    const scope = nock(BASE).delete('/webhooks/wh1').reply(204);
    await appTester(op.performUnsubscribe, {
      authData,
      subscribeData: { id: 'wh1' },
    });
    expect(scope.isDone()).toBe(true);
  });
});

describe('entity_stage_changed hook', () => {
  const op = App.triggers.entity_stage_changed.operation;

  // The entity record is the truth: every delivery is hydrated from it.
  const entityRecord = {
    id: 'ent1',
    name: 'Fraud scoring',
    entity_type: 'use_case',
    workflow_stage_id: 'stage_new',
    workflow_stage_step: 'assessment',
    workflow_stage_step_status: 'assessing',
  };
  const mockEntity = (record = entityRecord) =>
    nock(BASE, { reqheaders: headers }).get('/entities/ent1').reply(200, record);

  const delivery = {
    id: 'msg_1',
    type: 'entity_workflow_stage_updated',
    data: {
      entity_id: 'ent1',
      entity_type: 'use_case',
      use_case_id: 'uc1',
      workflow_stage_id: 'stage_new',
      previous_workflow_stage_id: 'stage_old',
    },
  };

  it('gives each event an id, falling back to the delivery id header', async () => {
    const res = await appTester(op.perform, {
      authData,
      cleanedRequest: { type: 'entity_workflow_stage_updated' },
      rawRequest: { headers: { 'svix-id': 'msg_123' } },
    });
    expect(res[0].id).toBe('msg_123');
  });

  it('adds the name, URL, stage names and current workflow state', async () => {
    mockEntity();
    // One mock per stage id: the new stage and the entity's current stage are
    // the same row here, so a second call would fail this test.
    nock(BASE).get('/workflow_stages/stage_new').reply(200, { name: 'Governance' });
    nock(BASE).get('/workflow_stages/stage_old').reply(200, { name: 'Intake' });

    const [event] = await appTester(op.perform, {
      authData,
      cleanedRequest: delivery,
      rawRequest: { headers: {} },
    });

    expect(event.what_changed).toBe('stage');
    expect(event.data.entity_name).toBe('Fraud scoring');
    expect(event.data.entity_url).toBe(`${APP}/entities/ent1`);
    expect(event.data.workflow_stage_name).toBe('Governance');
    expect(event.data.previous_workflow_stage_name).toBe('Intake');
    expect(event.data.current_workflow_stage_id).toBe('stage_new');
    expect(event.data.current_workflow_stage_name).toBe('Governance');
    expect(event.data.current_workflow_step).toBe('assessment');
    expect(event.data.current_workflow_step_status).toBe('assessing');
    // The ids the event arrived with are still there.
    expect(event.data.entity_id).toBe('ent1');
    expect(event.data.workflow_stage_id).toBe('stage_new');
  });

  it('reads camelCased payload keys too', async () => {
    mockEntity();
    nock(BASE).get('/workflow_stages/stage_new').reply(200, { name: 'Governance' });

    const [event] = await appTester(op.perform, {
      authData,
      cleanedRequest: {
        id: 'msg_2',
        data: {
          entityId: 'ent1',
          entityType: 'use_case',
          workflowStageId: 'stage_new',
        },
      },
      rawRequest: { headers: {} },
    });

    expect(event.data.entity_name).toBe('Fraud scoring');
    expect(event.data.workflow_stage_name).toBe('Governance');
    expect(event.data.previous_workflow_stage_name).toBeNull();
  });

  it('still delivers the event when a lookup fails', async () => {
    nock(BASE).get('/entities/ent1').reply(404, { error: { message: 'Not found' } });
    nock(BASE).get('/workflow_stages/stage_new').reply(500, {});
    nock(BASE).get('/workflow_stages/stage_old').reply(200, { name: 'Intake' });

    const [event] = await appTester(op.perform, {
      authData,
      cleanedRequest: delivery,
      rawRequest: { headers: {} },
    });

    expect(event.id).toBe('msg_1');
    expect(event.data.entity_name).toBeNull();
    expect(event.data.workflow_stage_name).toBeNull();
    expect(event.data.previous_workflow_stage_name).toBe('Intake');
    expect(event.data.current_workflow_step_status).toBeNull();
    // The URL needs only the id the event carried, so it survives the failure.
    expect(event.data.entity_url).toBe(`${APP}/entities/ent1`);
  });

  it('names an entity whose type has no per-type read route', async () => {
    // `agent` has no /agents route. The generic /entities/{id} does, which is
    // why these events used to arrive with an empty name and no longer do.
    nock(BASE)
      .get('/entities/ent9')
      .reply(200, {
        id: 'ent9',
        name: 'Support agent',
        entity_type: 'agent',
        workflow_stage_id: 'stage_a',
        workflow_stage_step_status: 'cleared',
      });
    nock(BASE).get('/workflow_stages/stage_a').reply(200, { name: 'Deployed' });

    const [event] = await appTester(op.perform, {
      authData,
      cleanedRequest: {
        id: 'msg_3',
        type: 'entity_workflow_step_updated',
        data: { entity_id: 'ent9', entity_type: 'agent' },
      },
      rawRequest: { headers: {} },
    });

    expect(event.data.entity_name).toBe('Support agent');
    expect(event.data.current_workflow_stage_name).toBe('Deployed');
  });

  it('maps what_changed for a review delivery and keeps its fields', async () => {
    mockEntity();
    nock(BASE).get('/workflow_stages/stage_new').reply(200, { name: 'Governance' });

    const [event] = await appTester(op.perform, {
      authData,
      cleanedRequest: {
        id: 'msg_4',
        type: 'entity_review_status_updated',
        data: {
          entity_id: 'ent1',
          review_id: 'rev1',
          status: 'approved',
          automated: false,
        },
      },
      rawRequest: { headers: {} },
    });

    expect(event.what_changed).toBe('review');
    expect(event.data.review_id).toBe('rev1');
    expect(event.data.status).toBe('approved');
    // A review delivery carries no stage, so the stage comes off the entity.
    expect(event.data.workflow_stage_name).toBeNull();
    expect(event.data.current_workflow_stage_name).toBe('Governance');
  });

  it('leaves the entity URL empty when no app base URL is connected', async () => {
    mockEntity();
    nock(BASE).get('/workflow_stages/stage_new').reply(200, { name: 'Governance' });

    const [event] = await appTester(op.perform, {
      authData: { ...authData, appBaseUrl: '' },
      cleanedRequest: { id: 'msg_5', data: { entity_id: 'ent1' } },
      rawRequest: { headers: {} },
    });
    expect(event.data.entity_url).toBeNull();
  });
});

describe('entity_stage_changed filtering', () => {
  const op = App.triggers.entity_stage_changed.operation;

  const entityRecord = {
    id: 'ent1',
    name: 'Fraud scoring',
    workflow_stage_id: 'stage_new',
    workflow_stage_step: 'assessment',
    workflow_stage_step_status: 'assessing',
  };
  // A step delivery carries no stage id at all: the filter has to fall back to
  // where the entity now stands.
  const stepDelivery = {
    id: 'msg_step',
    type: 'entity_workflow_step_updated',
    data: { entity_id: 'ent1', entity_type: 'use_case' },
  };
  const run = (inputData) =>
    appTester(op.perform, {
      authData,
      inputData,
      cleanedRequest: stepDelivery,
      rawRequest: { headers: {} },
    });

  it('emits when a step delivery matches on the entity current stage', async () => {
    nock(BASE).get('/entities/ent1').reply(200, entityRecord);
    nock(BASE).get('/workflow_stages/stage_new').reply(200, { name: 'Governance' });

    const res = await run({ stages: ['stage_new'] });
    expect(res).toHaveLength(1);
    expect(res[0].what_changed).toBe('step');
  });

  it('returns nothing, and looks up no names, when the stage does not match', async () => {
    // Only the entity read is mocked. Any stage lookup would fail the request,
    // which is the point: filtering happens before the enrichment work.
    nock(BASE).get('/entities/ent1').reply(200, entityRecord);
    expect(await run({ stages: ['stage_other'] })).toEqual([]);
  });

  it('returns nothing when the status does not match', async () => {
    nock(BASE).get('/entities/ent1').reply(200, entityRecord);
    expect(await run({ statuses: ['cleared'] })).toEqual([]);
  });

  it('emits when the status matches', async () => {
    nock(BASE).get('/entities/ent1').reply(200, entityRecord);
    nock(BASE).get('/workflow_stages/stage_new').reply(200, { name: 'Governance' });

    expect(await run({ statuses: ['assessing'] })).toHaveLength(1);
  });

  it('treats empty filter lists as "any", not "none"', async () => {
    nock(BASE).get('/entities/ent1').reply(200, entityRecord);
    nock(BASE).get('/workflow_stages/stage_new').reply(200, { name: 'Governance' });

    expect(await run({ stages: [], statuses: [], events: [] })).toHaveLength(1);
  });

  it('drops the event when the entity cannot be read and a filter is set', async () => {
    // Nothing to match against, so the safe answer is no match rather than
    // firing a Zap the customer filtered out.
    nock(BASE).get('/entities/ent1').reply(500, {});
    expect(await run({ statuses: ['assessing'] })).toEqual([]);
  });
});

describe('entity_stage_changed sample', () => {
  const op = App.triggers.entity_stage_changed.operation;

  it('shows the shape of a real delivery, not a placeholder', async () => {
    const [sample] = await appTester(op.performList, { authData });
    expect(sample.data.entity_id).toBeDefined();
    expect(sample.data.workflow_stage_id).toBeDefined();
    expect(sample.data.previous_workflow_stage_id).toBeDefined();
    // The looked-up fields are part of the advertised shape.
    expect(sample.data.entity_name).toBeDefined();
    expect(sample.data.entity_url).toBeDefined();
    expect(sample.data.workflow_stage_name).toBeDefined();
    expect(sample.data.previous_workflow_stage_name).toBeDefined();
    expect(sample.data.current_workflow_stage_id).toBeDefined();
    expect(sample.data.current_workflow_step).toBeDefined();
    expect(sample.data.current_workflow_step_status).toBeDefined();
    expect(sample.what_changed).toBe('stage');
    expect(op.sample).toEqual(sample);
  });

  it('spells the sample in snake_case, matching the real payload', async () => {
    // A camelCased sample maps cleanly in the Zap editor and then renders
    // blank in production, because the delivery never uses those names.
    const camel = Object.keys(App.triggers.entity_stage_changed.operation.sample.data)
      .filter((k) => /[A-Z]/.test(k));
    expect(camel).toEqual([]);
  });

  it('declares every output field the sample advertises', async () => {
    const declared = op.outputFields.map((f) => f.key);
    expect(declared).toContain('data__entity_url');
    expect(declared).toContain('data__current_workflow_step_status');
    expect(declared).toContain('what_changed');
    // Not deliverable: no event carries it and the entity knows only the present.
    expect(declared).not.toContain('data__previous_workflow_step_status');
  });
});
