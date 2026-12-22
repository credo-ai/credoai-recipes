# Testing: Power Automate

Manual test script. Needs a Power Automate license with custom connectors, a Credo AI tenant, an API key, and
`curl` for the webhook checks. Follow the README first (Steps 1 to 3, including Step 1b).

Set these in your shell so the checks below are easy to copy. Keep the key out of files.

```bash
export BASE='https://<your-host>/api/v1/integration'
export TENANT='<tenant>'
export KEY='<api key>'
```

## 0. Connector and connection

1. Create the connector with `paconn create` (README, Step 1) and turn the code on (Step 1b). **Pass:**
   **Credo AI Governance** opens in **Custom connectors**, and its **Code** tab shows the code with
   `OnEntityWorkflowChanged`, `CreateEntity` and `GetCustomFieldValueSchema` ticked.
2. Create a connection with the host **including** `/api/v1/integration`. **Pass:** the connection saves.
3. **Test** tab → **ListEntityTypes**. **Pass:** `200` and a list of entity types. A `404` usually means the
   path is missing from the host.
4. Create a connection with a wrong key and run **ListEntityTypes**. **Pass:** `Invalid API key provided`
   (or similar), not a bare status code.

## 1. Action: Create entity

1. New instant flow → add **Credo AI Governance → Create entity**. Open **Entity type**. **Pass:** the list
   matches **every** type in your tenant, custom types included.
2. Pick **Use Case**, set Name `PA test` and Description `Created from Power Automate`, and run it. **Pass:**
   the run succeeds, the outputs include the entity ID, stage ID, step and step status, and the entity
   appears in Credo AI. Repeat for a model and an agent.
3. Pick **Use Case**, then open **Custom field**. **Pass:** it lists your tenant's custom fields for use
   cases, by name. Switch the type to **Model**. **Pass:** the list changes to the model fields.
4. Pick a custom field that is a **select**. **Pass:** **Value** appears as a dropdown of that field's real
   options. Pick a **text** field. **Pass:** **Value** is a text box that accepts a value from an earlier
   step. Pick a field that allows **multiple** values. **Pass:** **Value** lets you pick several options.
5. Set one text custom field to a known value and run. **Pass:** the entity appears in Credo AI with that
   value in its custom fields.
6. Run again with a select field and a value that is **not** one of its options (use a typed value). **Pass:**
   the run fails with `Value not in options`, not a bare status.
7. Leave **Custom field** empty and run. **Pass:** it still creates, with no custom field set.
8. Run with an empty Name. **Pass:** the run fails and the message names the field, for example
   `Invalid request data provided (name: String should have at least 1 character)`.
9. Run with an entity type typed by hand that doesn't exist. **Pass:** it fails and the message lists the
   valid types.

Delete the entities you created when you are done.

## 2. Trigger: workflow changed

1. New automated flow → trigger **When an entity's workflow changes**. Leave **Entity types** empty. Add a
   **Compose** step with the trigger outputs.
2. Count your webhooks first:
   ```bash
   curl -s "$BASE/webhooks" -H "X-API-Key: $KEY" -H "X-Tenant: $TENANT" | jq 'length'
   ```
   Save and turn the flow on. Count again. **Pass:** one more webhook, described "Power Automate: entity
   workflow changed". Read its `event_types`:
   ```bash
   curl -s "$BASE/webhooks" -H "X-API-Key: $KEY" -H "X-Tenant: $TENANT" | jq '.[] | select(.description | test("Power Automate")) | .event_types'
   ```
   **Pass:** `entity_workflow_stage_updated`, `entity_workflow_step_updated` and `entity_review_status_updated`
   are all there.
3. **Move a use case to another workflow stage.** **Pass:** the flow runs, with `type` =
   `entity_workflow_stage_updated`, the entity ID and type, new and previous stage IDs, and the actor.
4. **Change only the step** of a use case, for example by saving its assessment. **Pass:** the flow runs
   with `type` = `entity_workflow_step_updated` and the new and previous step. The stage fields are empty.
5. **Approve a review.** **Pass:** the flow runs with `type` = `entity_review_status_updated` and the review
   ID and status filled. If the approval also advanced the stage, a second run with the stage event is
   correct, not a bug: see the overlap warning in the README.
6. Add **Get entity** with the trigger's Entity ID and run the flow again. **Pass:** the output has the
   entity's **Name** and its **Current stage ID**, step and status, matching what you see in Credo AI.
7. Add **Get workflow stage** with a stage ID. **Pass:** the output holds the stage name you see in Credo AI.
8. Set **Entity types** to a type you did **not** change. Move a use case. **Pass:** the flow does not run.
9. Move the same use case again quickly. **Pass:** each move gives the run or runs its events call for. Treat
   a stage event plus a step event from one action as expected, and check that your flow is safe to run
   twice.

## 3. Unsubscribe

Expected to fail until Credo AI provides an unsubscribe address that works without a key (README,
**Limits**). Run it to record the current behaviour.

1. With the flow on, note the webhook ID that was added in 2.2.
2. Turn the flow **off**, wait two minutes, list the webhooks. **Pass:** that ID is gone. **Fail:** the ID is
   still listed. Remove it by hand:
   ```bash
   curl -s -X DELETE "$BASE/webhooks/<id>" -H "X-API-Key: $KEY" -H "X-Tenant: $TENANT" -i
   ```
3. Turn the flow on again (a new ID appears), then **delete** the flow, wait two minutes and list. **Pass:**
   the ID is gone.
4. Optional, to see why it passes or fails: create a webhook with `curl -i -X POST "$BASE/webhooks"` (use a
   throwaway callback address) and read the reply headers. **Pass:** the body has the new webhook's `id`.
   **Expected:** no `Location` header, because Credo AI does not send one; the connector's code adds it.
   Delete the probe afterwards.
5. Call the unsubscribe address without a key:
   ```bash
   curl -s -X DELETE "$BASE/webhooks/<id>" -H "X-Tenant: $TENANT" -i
   ```
   **Fail until Credo AI changes it:** `401`. This is why 3.2 and 3.3 fail.
6. The connector's own delete: **Test** tab → **DeleteWebhook** with a webhook ID. **Pass:** `204`, and the
   ID is gone from the list.

If 3.2 and 3.3 fail but 3.6 passes, the connector is fine and the cause is the missing key (3.5).

## 4. End-to-end example

Build the flow from README Step 3: trigger → Get entity → Condition on **Current stage ID** → **Create
entity**. **Pass:** the follow-up entity appears only when a use case reaches the chosen stage, its name
contains the triggering entity's name (not its ID), and the run history shows the Condition taking the **No**
branch for other stages.

## Record results

Note which sections passed or failed, the Power Automate license you used, and the date.
