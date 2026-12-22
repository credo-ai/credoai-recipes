'use strict';

// The three events a workflow change can arrive on. Confirmed with the Credo AI
// platform team on 2026-12-17.
//
// `entity_workflow_step_status_updated` is deliberately absent. It fires on only
// three review actions — review created, review closed with the close decision,
// and review deleted — and never on approve or reject, so it cannot carry a
// workflow outcome. `entity_review_status_updated` does, and is used instead.
//
// How they fire:
//   entity_workflow_stage_updated  the stage id actually changed. A move to the
//                                  same stage is skipped.
//   entity_workflow_step_updated   every call to the step endpoint, whether or
//                                  not the step changed. This is on purpose, to
//                                  preserve the older use-case behaviour.
//   entity_review_status_updated   a review's status changed, approve and
//                                  reject included.
//
// They overlap: one action in the product can deliver two or three events. The
// subscription API has no stage, step or status filter (feature request filed
// 2026-12-17), so `perform` filters and returns [] on no match, which costs the
// customer no Zapier task.
const EVENT_TYPES = [
  'entity_workflow_stage_updated',
  'entity_workflow_step_updated',
  'entity_review_status_updated',
];

const EVENT_CHOICES = {
  entity_workflow_stage_updated: 'Stage changed',
  entity_workflow_step_updated: 'Step changed',
  entity_review_status_updated: 'Review status changed',
};

// Which axis the delivery is reporting on, exposed so a Zap can branch without
// matching event names.
const WHAT_CHANGED = {
  entity_workflow_stage_updated: 'stage',
  entity_workflow_step_updated: 'step',
  entity_review_status_updated: 'review',
};

// A platform-wide enum, identical in every tenant. The integration API has no
// endpoint that lists these, so they are hardcoded on purpose, taken from the
// platform's own workflow step definition. Do not "fix" this by fetching them.
//
// Workflow stages, by contrast, are genuinely per tenant and are fetched live:
// see triggers/workflow_stage.js.
const STEP_STATUSES = {
  assessing: 'Assessing',
  reviewing_assessment: 'Reviewing assessment',
  collecting_evidence: 'Collecting evidence',
  reviewing_evidence: 'Reviewing evidence',
  cleared: 'Cleared',
  rejected: 'Rejected',
};

// A link into the Credo AI web app. The API returns none, so it is built from
// the app base URL the user gave when connecting. Every entity type has a
// generic page, and both the trigger and the action have only an entity id, so
// this one builder serves both. Null when either part is missing, so the Zap
// sees an empty field rather than a broken link.
const entityUrl = (appBaseUrl, entityId) => {
  if (!appBaseUrl || !entityId) return null;
  return `${appBaseUrl.replace(/\/+$/, '')}/entities/${encodeURIComponent(entityId)}`;
};

module.exports = {
  EVENT_TYPES,
  EVENT_CHOICES,
  WHAT_CHANGED,
  STEP_STATUSES,
  entityUrl,
};
