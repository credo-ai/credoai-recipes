# Power Automate: Triggers and Actions

A Power Automate **custom connector** for Credo AI. There is no server to run: you create the connector from
the files in this folder.

## What it does

| Type        | Name                              | Plain English                                                                   |
| ----------- | --------------------------------- | ------------------------------------------------------------------------------- |
| **Trigger** | When an entity's workflow changes | Starts a flow when an entity's stage, step or review status changes in Credo AI |
| **Action**  | Create entity                     | Creates an entity of any type in your catalog, with one custom field            |
| **Action**  | Get entity, Get workflow stage    | Turn the IDs the trigger sends into names and the entity's current state        |

An **entity** is anything you govern in Credo AI: a use case, a model, a vendor, an agent. Entity types and
custom fields are read live from your tenant, so custom types show up in the dropdowns.

Examples:

- Use case reaches "Governance" → post a message in Teams or open a ticket.
- A review is approved → update a row in your own system of record.
- New row in Excel or a new SharePoint item → create a use case in Credo AI.

## How it works

```
 Credo AI ──(webhook)──▶ Power Automate ──▶ any app        Trigger
 any app ──▶ Power Automate ──(POST /entities)──▶ Credo AI  Action
```

- **Trigger (push, not polling).** Turning a flow on registers a webhook in Credo AI (`POST /webhooks`)
  pointing at the flow. When something moves, Credo AI pushes the event to the flow right away.
- **The event is a ping; the entity is the truth.** Credo AI sends identifiers only, and each of the three
  events carries a different, partial body. Add **Get entity** as the first step after the trigger and read
  where the entity stands now. Use that, not the event, to decide what to do.
- **Action.** **Create entity** calls `POST /entities`. The **Custom field** dropdown is read from
  `GET /custom_fields?entity_type=...`, and the **Value** input changes to match the field you pick.
- **Auth.** Every request carries your API key and tenant as headers (`X-API-Key`, `X-Tenant`). Credo AI
  errors are shown with their field details, for example
  `Invalid request data provided (name: String should have at least 1 character)`.

A connector cannot run code on an incoming event, so unlike a Zapier app it cannot add names to the trigger
output. That is why **Get entity** and **Get workflow stage** exist as separate steps.

## What you need

- A Power Automate license that includes **custom connectors** (Premium, or a trial). The Free license does
  not.
- A Credo AI tenant name and an **API key** with access to the integration API.
- The integration API address of your tenant, for example `your-host/api/v1/integration`.
- For the trigger: Power Automate must be able to reach your Credo AI API, and Credo AI must be able to reach
  Power Automate's callback address.
- [`paconn`](https://learn.microsoft.com/en-us/connectors/custom-connectors/paconn-cli) (`pip install paconn`),
  or the portal.

## Step 1: Create the connector

```bash
paconn login
cd integrations/power-automate/triggers-and-actions
paconn create --api-def apiDefinition.swagger.json --api-prop apiProperties.json --script script.csx
```

Pick your environment when asked. The connector appears under **Custom connectors** as **Credo AI
Governance**. `paconn` also writes a `settings.json` here with your environment and connector IDs. It is
git-ignored, so don't commit it.

Run `paconn create` once. If it times out, look in the portal before you try again: a second run can leave a
broken duplicate, and a deleted connector's name can stay taken for a while. To change an existing
connector, use `paconn update` with the same three files; that is safe to repeat.

Prefer the portal? **Custom connectors** → **New custom connector** → **Import an OpenAPI file**, choose
`apiDefinition.swagger.json`, then paste `apiProperties.json` into the connection and policy settings.

### Step 1b: Turn on the code

The connector needs `script.csx` for three things. **Create entity and the custom field input do not work
without it.**

1. Connector → **Edit** → **4. Code**.
2. Turn **Code Enabled** on and paste the contents of `script.csx`.
3. In **Operations**, tick **OnEntityWorkflowChanged**, **CreateEntity** and
   **GetCustomFieldValueSchema**.
4. **Update connector**, then reopen the tab to check the code is still there.

| Operation                   | What the code does                                                               |
| --------------------------- | -------------------------------------------------------------------------------- |
| `OnEntityWorkflowChanged`   | Adds the `Location` header Power Automate needs to unsubscribe (see **Limits**)  |
| `CreateEntity`              | Builds the `custom_fields` list; adds field details to Credo AI's error messages |
| `GetCustomFieldValueSchema` | Draws the **Value** input for the custom field you picked                        |

## Step 2: Create a connection

The first time you use a Credo AI step, Power Automate asks for three values.

| Field         | Example                        | Sent as            |
| ------------- | ------------------------------ | ------------------ |
| API host/path | `your-host/api/v1/integration` | request address    |
| Tenant        | `acme`                         | `X-Tenant` header  |
| API key       | (secret)                       | `X-API-Key` header |

- **API host/path has no `https://`, but it must end with `/api/v1/integration`.** The connector replaces the
  built-in address with this value, path included. Leaving the path out gives `404`.
- Check it in the connector's **Test** tab: run **ListEntityTypes**. A `200` with a list means the connection
  is right.
- Connection values can't be edited. To change one, create a new connection.
- The connection is an **API key, not OAuth**, so there is no token to expire and nothing to refresh. If you
  rotate the key in Credo AI, create a new connection.

## Step 3: Build the example flow

When a use case reaches a stage you choose, create a follow-up entity.

1. **Create** → **Automated cloud flow**. Skip the name, and in the trigger search choose the **Custom** tab
   and look for **Credo AI Governance**. Pick **When an entity's workflow changes**.
2. Under **Advanced parameters**, add **Entity types** and pick **use_case**. Leave it empty for every type.
3. Add **Credo AI Governance → Get entity**, with **Entity ID** from the trigger.
4. Save the flow once and move a use case to the stage you care about. Open the run in the flow's run
   history and copy Get entity's **Current stage ID**. This is the stage your Condition will match.
5. Add a **Condition**: Get entity's **Current stage ID** **is equal to** the ID you copied.
6. In **If yes**, add **Credo AI Governance → Create entity**:
   - **Entity type**: `use_case`
   - **Name**: `Follow-up for ` followed by Get entity's **Name**
   - **Description**: anything
7. Save. Check the flow shows **On**.
8. Move a use case to that stage. The follow-up entity appears in Credo AI. Other stages run the flow but
   skip the Create step.

See [TESTING.md](./TESTING.md) for the full manual test script.

## Which events fire, and when

The trigger subscribes to three Credo AI events.

| Event                                                      | Fires when                                                                                                                                              | Does **not** fire when                                                                           |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| **Stage changed** (`entity_workflow_stage_updated`)        | The stage actually changes: a manual move, an auto-advance after a review, a scheduled transition, a recurring event, or a `set_workflow_stage` action. | Only the step or the status changed. A move to the same stage is skipped.                        |
| **Step changed** (`entity_workflow_step_updated`)          | **Every** call to the step endpoint, whether or not the step changed. This is deliberate on Credo AI's side, to preserve older behaviour.               | A manual stage move that resets the step, or a review approval or rejection that moves the step. |
| **Review status changed** (`entity_review_status_updated`) | A review's status changes, approvals and rejections included.                                                                                           | —                                                                                                |

The trigger gets all three. You cannot pick a subset in the trigger; use a **Condition** on the event type.

> **Build your flow to be safe to run twice.** The three events overlap: one change in Credo AI can deliver
> two or three of them. Setting a field to a value is safe to repeat; posting a message or creating a ticket
> is not. The event body has no event ID, so de-duplicate in your own tool, or add a **Condition** on the
> event type so only one kind starts the work. The overlap is a limitation of the current events.

The workflow step status event (`entity_workflow_step_status_updated`) is **not** used. It did not fire in
testing, even when the status changed.

## Trigger output

Credo AI sends identifiers only. Which fields are filled depends on which event fired.

- **Event type** (`type`) tells you which of the three it was
- **Entity ID**, **Entity type** — on every event
- **New stage ID**, **Previous stage ID** — stage events only
- **New step**, **Previous step** — step events only
- **Review ID**, **Review status** — review events only
- **Automated** — true when an automation made the change rather than a person
- **Actor** (user ID, email, role) — absent on an automated change
- **Time** — when the delivery was built, not when the change happened

Add these steps for the rest:

| You want                            | Add                                         | Use                                     |
| ----------------------------------- | ------------------------------------------- | --------------------------------------- |
| The entity's name and current state | **Get entity** with the trigger's Entity ID | Name, Current stage ID, step and status |
| A stage name                        | **Get workflow stage** with a stage ID      | Stage name                              |

**Use Get entity's current fields** unless you specifically want what this one event reported. They are
there whichever of the three events arrived.

## Action: Create entity

Inputs:

- **Entity type**: every type in your catalog (dropdown from your tenant)
- **Name** (required) and **Description**
- **Custom field** and **Value** (optional): one custom field per action

Outputs: entity ID, type, name, description, stage ID, step and step status. There is no URL in the reply,
so a later step can use the ID but can't link to the entity.

Errors show Credo AI's message with the field details added, so an empty Name reads
`Invalid request data provided (name: String should have at least 1 character)`.

### Custom fields

The **Custom field** dropdown lists the custom fields defined for the entity type you picked. The **Value**
input then changes with the field:

| In Credo AI         | In the flow                                       |
| ------------------- | ------------------------------------------------- |
| text input          | a text box that accepts values from earlier steps |
| select with options | a dropdown of those options                       |
| "allow multiple"    | a multi-pick of the options                       |
| number or checkbox  | a number or true/false input                      |
| user                | a text box: type a Credo AI **user ID**           |

To set more than one custom field, add another step after Create entity, or set the rest in Credo AI. A
value that is not one of a select field's options is rejected with `Value not in options`. Every custom
field is optional here, because the API's definitions carry no "required" flag.

## Limits

- **Unsubscribe does not work yet.** Power Automate removes a flow's webhook by calling the address in the
  `Location` header of the subscribe reply, and it sends no API key. `script.csx` adds that header, but
  `DELETE /webhooks/{id}` needs a key, so it returns `401` and the webhook stays. Turning a flow off or
  deleting it leaves its webhook in Credo AI. This stays blocked until Credo AI provides an unsubscribe
  address that works without a key. See [Cleanup](#cleanup).
- **Subscriptions cannot be narrowed server-side.** `POST /webhooks` accepts an event type and an entity
  type and nothing else, so there is no stage, step or status filter. Every change of the chosen types
  starts the flow; narrow it with a **Condition**. Unlike a Zapier app, a connector cannot drop the event
  before the flow runs, so each one counts as a flow run.
- **The events overlap.** See the warning under [Which events fire, and when](#which-events-fire-and-when).
- **Statuses are a fixed list.** The six workflow step statuses are `assessing`, `reviewing_assessment`,
  `collecting_evidence`, `reviewing_evidence`, `cleared` and `rejected`. No API lists them, so they are
  fixed here and in your Conditions.
- **No names, links or previous status in the event.** Use **Get entity** and **Get workflow stage** for
  names. There is no "previous step status": no Credo AI event carries it, so store it in your own tool.
- **Create entity creates; it never updates or deletes.** It uses the generic `POST /entities` route, so
  type-specific fields such as a model's Summary or a use case's Owner can't be set from here.
- **One custom field per Create entity step**, and no option list for a select field outside the **Value**
  input.

## Still to come

Everything above works today except where marked. The items below are Credo AI platform capabilities this
connector cannot provide on its own. Credo AI does not offer them today.

| Open item                                               | What changes when it lands                                                             |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| An unsubscribe address that works without an API key    | Turning a flow off or deleting it removes its webhook.                                 |
| A stage, step or status filter on webhook subscriptions | Credo AI filters before delivery, so a flow no longer runs for changes you don't want. |
| Less overlap between the three workflow events          | One change delivers one event, so a flow no longer has to be safe to run twice.        |
| Whole objects, or names, on the webhook                 | Get entity and Get workflow stage are no longer needed for names.                      |
| An endpoint that lists workflow step statuses           | The status list is read from your tenant instead of fixed here.                        |
| Type-specific fields on the generic create route        | Create entity can set a model's Summary or a use case's Owner for every catalog type.  |

Still to verify:

- [ ] The **Value** input redraws when you pick a custom field ([TESTING.md](./TESTING.md) §1).
- [ ] The subscription is deleted when a flow is turned off, and when it is deleted. Expected to fail until
      the unsubscribe address lands ([TESTING.md](./TESTING.md) §3).
- [ ] A full pass of [TESTING.md](./TESTING.md) against a tenant on the current version.

## Cleanup

If a flow is turned off or deleted and its webhook is still listed, the webhook keeps sending events to a
callback address that nothing listens to. With the limit above, this happens every time.

To remove one: list them with `GET /webhooks`, then call `DELETE /webhooks/{id}` with the same `X-API-Key`
and `X-Tenant` headers. You can also use the connector's **Test** tab, operation **DeleteWebhook**.

## Files

```
apiDefinition.swagger.json   # operations, trigger, schemas
apiProperties.json           # connection fields, host and X-Tenant policies, which operations run code
script.csx                   # unsubscribe header, custom field input, readable errors (Step 1b)
TESTING.md                   # manual test script
```
