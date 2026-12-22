'use strict';

const {
  EVENT_TYPES,
  EVENT_CHOICES,
  WHAT_CHANGED,
  STEP_STATUSES,
  entityUrl,
} = require('../constants');

// Credo AI pushes the event to Zapier's `targetUrl`, so this is a REST hook,
// not a poller. The subscription lives as long as the Zap is on.
//
// Note for releases: `zapier migrate` does NOT re-run performSubscribe. A Zap
// that is already live keeps the subscription it was created with, so after a
// version that changes the event list the customer must toggle the Zap off and
// on to pick it up.
const subscribe = async (z, bundle) => {
  const entityTypes = bundle.inputData.entity_types;
  const events = bundle.inputData.events;
  const body = {
    description: 'Zapier: entity workflow changed',
    url: bundle.targetUrl,
    // Omitted means all three: a workflow change can arrive on any of them.
    event_types: Array.isArray(events) && events.length ? events : EVENT_TYPES,
  };
  // Omitted means every entity type.
  if (Array.isArray(entityTypes) && entityTypes.length) {
    body.entity_types = entityTypes;
  }
  const response = await z.request({ method: 'POST', url: '/webhooks', body });
  return { id: response.data.id };
};

const unsubscribe = async (z, bundle) => {
  await z.request({
    method: 'DELETE',
    url: `/webhooks/${bundle.subscribeData.id}`,
  });
  return {};
};

// Shape of a delivery (ids are made up). The platform encodes the payload from
// atom-keyed maps, so the keys arrive snake_cased exactly as written here —
// a camelCased sample maps cleanly in the Zap editor and then renders blank in
// production, so do not "tidy" these names.
//
// `entity_name`, `entity_url`, the two stage names and the four `current_*`
// fields are not sent by Credo AI: `perform` looks them up and adds them below.
// This is a stage delivery, so it has no `review_id`/`status` — those are
// declared in outputFields and appear on a review delivery.
const SAMPLE = {
  id: 'msg_sample000000000000000000',
  type: 'entity_workflow_stage_updated',
  subject: 'entity_workflow_stage_updated',
  source: 'CredoAI',
  time: '2026-10-16T00:27:36.574374Z',
  what_changed: 'stage',
  data: {
    entity_id: 'Entity2000000000000000',
    entity_type: 'use_case',
    event_type: 'entity_workflow_stage_updated',
    use_case_id: 'UseCase10000000000000',
    workflow_stage_id: 'WorkflowStage100000000',
    previous_workflow_stage_id: 'PreviousWorkflowStage1',
    automated: false,
    entity_name: 'Fraud scoring model review',
    entity_url: 'https://app.credo.ai/entities/Entity2000000000000000',
    workflow_stage_name: 'Governance',
    previous_workflow_stage_name: 'Intake',
    current_workflow_stage_id: 'WorkflowStage100000000',
    current_workflow_stage_name: 'Governance',
    current_workflow_step: 'assessment',
    current_workflow_step_status: 'assessing',
    user: {
      user_id: 'User100000000000000000',
      email: 'jane.doe@example.com',
      role: 'admin',
    },
  },
};

// Earlier builds of this connector described the payload in camelCase, so read
// either spelling rather than depend on one.
const pick = (source, ...keys) => {
  for (const key of keys) {
    const value = source ? source[key] : undefined;
    if (value !== undefined && value !== null) return value;
  }
  return undefined;
};

// A lookup must never cost the customer the run: every failure resolves to
// null, so the event still arrives with its ids and an empty name. `afters`
// throws on any 4xx/5xx, which is why this catches rather than reads status.
const nameAt = async (z, url) => {
  try {
    const response = await z.request({ method: 'GET', url });
    return (response.data && response.data.name) || null;
  } catch (err) {
    z.console.log(`Credo AI: name lookup failed for ${url}: ${err.message}`);
    return null;
  }
};

// The event is a ping; this record is the truth. Per the platform team, read
// the entity to learn where it now stands rather than trusting the payload —
// each of the three events carries a different body, and only one of them
// mentions the stage at all.
//
// `/entities/{id}` is generic, so this works for every type in the catalog,
// agent, mcp and deployment_platform included. Those have no per-type read
// route, which is why the earlier per-type lookup left their names empty.
const fetchEntity = async (z, entityId) => {
  if (!entityId) return null;
  try {
    const response = await z.request({
      method: 'GET',
      url: `/entities/${encodeURIComponent(entityId)}`,
    });
    return response.data || null;
  } catch (err) {
    z.console.log(`Credo AI: entity lookup failed for ${entityId}: ${err.message}`);
    return null;
  }
};

// One lookup per distinct id: on a stage event the new stage and the entity's
// current stage are usually the same row.
const stageNames = async (z, ids) => {
  const unique = [...new Set(ids.filter(Boolean))];
  const names = await Promise.all(
    unique.map((id) => nameAt(z, `/workflow_stages/${encodeURIComponent(id)}`)),
  );
  const byId = {};
  unique.forEach((id, i) => {
    byId[id] = names[i];
  });
  return (id) => (id && byId[id] !== undefined ? byId[id] : null);
};

// `matches` treats an empty list as "any", not "none" — hence the length check
// rather than a truthiness test. An unset filter must not drop every event.
const matches = (wanted, value) =>
  !Array.isArray(wanted) || !wanted.length || wanted.includes(value);

// Zapier needs an `id` per event to drop duplicate retries. Fall back to the
// delivery id header if the payload has none.
const parseEvent = async (z, bundle) => {
  const payload = bundle.cleanedRequest || {};
  const headers = (bundle.rawRequest && bundle.rawRequest.headers) || {};
  const data = payload.data || {};

  const eventType =
    pick(payload, 'type', 'event_type', 'eventType') ||
    pick(data, 'event_type', 'eventType');

  const entity = await fetchEntity(z, pick(data, 'entity_id', 'entityId'));

  // Filter here, before the name lookups: the webhook subscription API has no
  // stage, step or status filter (feature request filed with the platform team
  // on 2026-12-17), so this is where it happens. Returning [] costs the
  // customer no Zapier task, which is what makes client-side filtering free.
  const eventStageId = pick(data, 'workflow_stage_id', 'workflowStageId');
  const currentStageId = entity ? entity.workflow_stage_id : undefined;
  // A step or review delivery carries no stage id at all, so fall back to
  // where the entity now stands.
  if (!matches(bundle.inputData.stages, eventStageId || currentStageId)) return [];

  const currentStatus = entity ? entity.workflow_stage_step_status : undefined;
  if (!matches(bundle.inputData.statuses, currentStatus)) return [];

  const previousStageId = pick(
    data,
    'previous_workflow_stage_id',
    'previousWorkflowStageId',
  );
  const nameOf = await stageNames(z, [eventStageId, previousStageId, currentStageId]);

  return [
    {
      id: payload.id || headers['svix-id'],
      ...payload,
      // Which axis moved, so a Zap can branch without matching event names.
      what_changed: (eventType && WHAT_CHANGED[eventType]) || null,
      data: {
        ...data,
        entity_name: entity ? entity.name : null,
        entity_url: entityUrl(
          bundle.authData && bundle.authData.appBaseUrl,
          pick(data, 'entity_id', 'entityId'),
        ),
        // Resolved from the ids the event arrived with, so a later move cannot
        // rewrite what this event reports. Null on a step or review delivery,
        // which carries no stage id — read the `current_*` fields instead.
        workflow_stage_name: nameOf(eventStageId),
        previous_workflow_stage_name: nameOf(previousStageId),
        // Where the entity stands now. Present on all three event types.
        current_workflow_stage_id: currentStageId || null,
        current_workflow_stage_name: nameOf(currentStageId),
        current_workflow_step: entity ? entity.workflow_stage_step : null,
        current_workflow_step_status: currentStatus || null,
      },
    },
  ];
};

// The subscription accepts event type and entity type only. Stage and status
// filtering is done above in `perform`; see the comment there.
//
// `key` must stay `entity_stage_changed`. A trigger key is permanent — renaming
// it breaks every Zap already using this trigger. Only the label changed when
// the trigger grew past stage changes.
module.exports = {
  key: 'entity_stage_changed',
  noun: 'Entity workflow change',
  display: {
    label: 'Entity Workflow Changed',
    description:
      "Triggers when an entity's workflow stage, step or review status changes.",
  },
  operation: {
    type: 'hook',
    inputFields: [
      {
        key: 'entity_types',
        label: 'Entity types',
        list: true,
        dynamic: 'entity_type.id.name',
        // Stages are per entity type, so the Stages dropdown below has to
        // reload when this changes.
        altersDynamicFields: true,
        helpText: 'Leave empty to match every entity type.',
      },
      {
        key: 'events',
        label: 'Events',
        list: true,
        choices: EVENT_CHOICES,
        helpText:
          'Leave empty to receive all three. One change in Credo AI can deliver more than one event, so build your Zap to be safe to run twice.',
      },
      {
        key: 'stages',
        label: 'Stages',
        list: true,
        dynamic: 'workflow_stage.id.name',
        helpText: 'Leave empty to match any stage.',
      },
      {
        key: 'statuses',
        label: 'Statuses',
        list: true,
        choices: STEP_STATUSES,
        helpText:
          "Leave empty to match any status. Matched against the entity's current workflow step status.",
      },
    ],
    // Declared so the looked-up names and the current-state fields appear in
    // the Zap editor alongside the ids the event itself carries.
    //
    // There is no "Previous status" field: no event carries one and the entity
    // record knows only the present, so it is not deliverable. See the README.
    outputFields: [
      { key: 'what_changed', label: 'What changed' },
      { key: 'data__entity_id', label: 'Entity ID' },
      { key: 'data__entity_type', label: 'Entity type' },
      { key: 'data__entity_name', label: 'Entity name' },
      { key: 'data__entity_url', label: 'Entity URL' },
      { key: 'data__workflow_stage_id', label: 'New stage ID' },
      { key: 'data__workflow_stage_name', label: 'New stage' },
      { key: 'data__previous_workflow_stage_id', label: 'Previous stage ID' },
      { key: 'data__previous_workflow_stage_name', label: 'Previous stage' },
      { key: 'data__current_workflow_stage_id', label: 'Current stage ID' },
      { key: 'data__current_workflow_stage_name', label: 'Current stage' },
      { key: 'data__current_workflow_step', label: 'Current step' },
      { key: 'data__current_workflow_step_status', label: 'Current status' },
      { key: 'data__review_id', label: 'Review ID' },
      { key: 'data__status', label: 'Review status' },
      { key: 'data__automated', label: 'Automated', type: 'boolean' },
      { key: 'data__user__email', label: 'Changed by (email)' },
      { key: 'time', label: 'Delivered at', type: 'datetime' },
    ],
    performSubscribe: subscribe,
    performUnsubscribe: unsubscribe,
    perform: parseEvent,
    // There is no event-list endpoint on the integration API, so this returns
    // the sample above rather than real tenant events. Noted in the README.
    performList: () => [SAMPLE],
    sample: SAMPLE,
  },
};
