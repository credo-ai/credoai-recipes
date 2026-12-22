# Testing: Zapier

Manual test script. Needs a Zapier account, a Credo AI tenant, an API key and `curl`. Follow the README first.

```bash
export BASE='https://<your-host>/api/v1/integration'
export TENANT='<tenant>'
export KEY='<api key>'
```

## 0. Automated tests

```bash
npm install
npm test
```

**Pass:** all tests green. They mock the API, so no credentials are needed.

## 1. Connect

1. Add a Credo AI step in a Zap and connect with the API base URL (including `/api/v1/integration`), tenant
   and key. **Pass:** the connection saves.
2. Connect with a wrong key. **Pass:** Zapier shows `Invalid API key provided` (or similar), not a bare status.

## 2. Action: Create Entity

1. Open the **Entity type** dropdown. **Pass:** it lists **every** type in your catalog — use case, model,
   vendor, agent, mcp, deployment platform. (Before 1.0.4 it offered only the first three.)
2. Pick **Use Case**. **Pass:** the form shows **Name**, **Description**, and one field per custom field your
   tenant defines for use cases. Switch to **Model**. **Pass:** the form redraws and the custom fields change
   to the model ones.
3. Check the control each custom field gets. **Pass:** a select shows its real options as a dropdown, a
   number field refuses letters, a date field shows a picker, a checkbox is true/false, a `user` field shows
   your tenant's users by name and email, and an "allow multiple" field lets you add rows.
4. Set Name `Zapier test`, fill one text custom field and pick a value in one dropdown custom field, then test
   the step. **Pass:** the output has `id`, `entity_type` and `url`, and the entity appears in Credo AI.
5. Open the entity in Credo AI and check the custom fields tab. **Pass:** both values are there, exactly as
   entered. A dropdown value must match one of the defined options, not a free-text copy of it.
6. Create an **Agent**. **Pass:** it succeeds. This is the case that failed outright before 1.0.4.
7. Open the `url` from the output. **Pass:** it opens that entity in the Credo AI web app.
8. Leave every custom field blank and create again. **Pass:** it still creates, and the entity's custom fields
   are empty rather than set to blank strings.
9. Disconnect and reconnect with **App base URL** left blank, then test the step again. **Pass:** it still
   creates the entity, and `url` comes back empty.
10. Test with an empty Name. **Pass:** a readable message that names the field, for example
    `name: Field required`.

Delete the entities you created when you are done.

## 3. Trigger: Entity Workflow Changed

1. Count webhooks:
   ```bash
   curl -s "$BASE/webhooks" -H "X-API-Key: $KEY" -H "X-Tenant: $TENANT" | jq 'length'
   ```
   Create a Zap with this trigger (all four filters empty) and turn it on. Count again. **Pass:** one more
   webhook, described "Zapier: entity workflow changed". Read its `event_types`. **Pass:** all three are
   there — `entity_workflow_stage_updated`, `entity_workflow_step_updated`, `entity_review_status_updated`.
2. Set **Events** to `Review status changed` only, turn the Zap off and on, and read the webhook again.
   **Pass:** `event_types` holds that one event and nothing else.
3. Clear **Events** again, then **move a use case to another workflow stage**. **Pass:** the Zap runs with
   `what changed` = `stage`, and with entity ID, entity type, new and previous stage IDs and the actor.
4. Read the same run's `data entity name`, `data workflow stage name` and `data previous workflow stage name`.
   **Pass:** all three hold the names you see in Credo AI, matching the ids in the same run. These come from
   lookups the trigger makes, not from the event.
5. Read the same run's `data current workflow stage name`, `data current workflow step` and
   `data current workflow step status`. **Pass:** they describe where the use case stands right now in
   Credo AI.
6. Open `data entity url` from the run. **Pass:** it opens that entity in the Credo AI web app.
7. **Save a step form without changing anything.** **Pass:** the Zap runs with `what changed` = `step`. This
   is expected — Credo AI fires a step event on every call to that endpoint. The stage name fields are empty
   on this run and the `current` fields are filled.
8. **Approve a review.** **Pass:** the Zap runs with `what changed` = `review`, and `data review id` and
   `data status` are filled. If the approval also advanced the stage, a second run with
   `what changed` = `stage` is correct, not a bug — see the overlap warning in the README.
9. **Use an entity type with no per-type route**, for example an `agent`, and change its stage. **Pass:**
   `data entity name` is filled. (Before 1.0.3 this came back empty.)
10. Point the connection's **API base URL** at a host that refuses the lookups (stop the service, or use a
    wrong tenant) and move a use case again. **Pass:** the Zap still runs, the ids are present, and the name
    fields are empty. A failed lookup must never swallow the event.
11. Set **Entity types** to a type you did **not** change and move a use case. **Pass:** the Zap does not run.
12. Move the same use case twice. **Pass:** two moves give two runs, with no duplicate run per move.

## 3a. Trigger filters

1. Open the **Stages** dropdown with **Entity types** empty. **Pass:** it lists your tenant's stages, by the
   names you use in Credo AI. Set **Entity types** to `model`. **Pass:** the dropdown reloads and lists only
   the model stages.
2. Set **Stages** to one stage. Move a use case **into** it. **Pass:** the Zap runs. Move it to a different
   stage. **Pass:** the Zap does **not** run, and Zapier's task history shows no task used.
3. Set **Statuses** to `Cleared` with **Stages** empty. Make a change that leaves the entity cleared.
   **Pass:** the Zap runs. Make one that does not. **Pass:** the Zap does not run.
4. Clear both filters. **Pass:** every change runs the Zap. An empty filter means "any", never "none" —
   if clearing a filter stops the Zap firing, that is a bug.

## 4. Unsubscribe

1. With the Zap on, note the webhook added in 3.1.
2. Turn the Zap **off** and list the webhooks. **Pass:** that webhook is gone.
3. Turn it on again, then **delete** the Zap and list. **Pass:** the webhook is gone.

If a webhook stays behind, remove it by hand:

```bash
curl -s -X DELETE "$BASE/webhooks/<id>" -H "X-API-Key: $KEY" -H "X-Tenant: $TENANT" -i
```

## 5. End-to-end example

Build the Zap from the README example: trigger with **Stages** set to one stage → Create Entity. No Filter
step. **Pass:** the follow-up entity appears only when a use case reaches the chosen stage, and other stages
use no task at all. The new entity's name contains the triggering entity's name, not its id. The Create
Entity step's `url` output opens the new entity.

## 6. Upgrading an existing Zap

1. With a Zap running on an older version, run `zapier migrate <old> <new>` — for example
   `zapier migrate 1.0.5 1.0.6`. `zapier versions` lists what you have.
2. Read the Zap's webhook in Credo AI. **Expected:** its `event_types` are exactly what they were before the
   migrate — whatever the Zap subscribed to on the day it was turned on. `zapier migrate` does not re-run the
   subscription step. This is Zapier behaviour, not a bug here.
3. Toggle the Zap off and on. Read the webhook again. **Pass:** it now lists what the current version
   subscribes to — all three event types, unless you narrowed the **Events** filter.

## Record results

Note which sections passed or failed, and the date.
