const authentication = require('./authentication');
const { befores = [], afters = [] } = require('./middleware');
const entityTypes = require('./triggers/entity_types');
const users = require('./triggers/user');
// Deprecated; registered only because Zapier forbids removing a trigger key.
const creatableEntityTypes = require('./triggers/creatable_entity_type');
const workflowStage = require('./triggers/workflow_stage');
const entityStageChanged = require('./triggers/entity_stage_changed');
const createEntity = require('./creates/create_entity');

module.exports = {
  version: require('./package.json').version,
  platformVersion: require('zapier-platform-core').version,

  authentication,

  beforeRequest: [...befores],
  afterResponse: [...afters],

  triggers: {
    [entityTypes.key]: entityTypes,
    [users.key]: users,
    [creatableEntityTypes.key]: creatableEntityTypes,
    [workflowStage.key]: workflowStage,
    [entityStageChanged.key]: entityStageChanged,
  },
  searches: {},
  creates: {
    [createEntity.key]: createEntity,
  },
  resources: {},
};
