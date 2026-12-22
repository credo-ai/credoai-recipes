# Credo AI for Zapier

Connect Credo AI to 6,000+ apps through [Zapier](https://zapier.com), with no server to run. This is a Zapier
app: you upload it to your own Zapier account and then use it in Zaps.

## What it does

| Type        | Name                    | Plain English                                                                  |
| ----------- | ----------------------- | ------------------------------------------------------------------------------ |
| **Trigger** | Entity Workflow Changed | Starts a Zap when an entity's stage, step or review status changes in Credo AI |
| **Action**  | Create Entity           | Creates an entity of any type in your catalog, with its custom fields          |

An **entity** is anything you govern in Credo AI. The trigger has four optional filters — **Entity types**,
**Events**, **Stages** and **Statuses** — and every one of them means "any" when you leave it empty. Entity
types and stages are read live from your tenant, custom types and renamed stages included. The action
creates **any** type in your catalog — use case, model, vendor, agent, MCP, deployment platform — and its
form is built from your tenant's own custom field definitions.

Examples:

- Use case reaches "Under Review" → post a message in Slack or open a Jira ticket.
- A review is approved → update the row in your own system of record.
- New row in Google Sheets or new Jira issue → create a use case in Credo AI.

## How it works

```
 Credo AI ──(webhook)──▶ Zapier ──▶ any app           Trigger
 any app ──▶ Zapier ──(POST /entities)──▶ Credo AI    Action
```

- **Trigger (push, not polling).** When you turn a Zap on, Zapier registers a webhook in Credo AI
  (`POST /webhooks`) pointing at a Zapier URL. When something moves, Credo AI pushes the event to Zapier right
  away. Turning the Zap off deletes the webhook.
- **The event is a ping; the entity is the truth.** Each of the three events carries a different, partial
  body, so the trigger reads `GET /entities/{id}` on every delivery and reports where the entity actually
  stands now. That is also what the Stages and Statuses filters match on, so one filter works across all
  three events.
- **Action.** One route creates every type: `POST /entities` takes the type as a value. The form redraws
  when you change the type, because custom fields are defined per entity type — Zapier reads them from
  `GET /custom_fields?entity_type=...` and builds a field for each one, with the right input control.
- **Auth.** Every request carries your API key and tenant as headers (`X-API-Key`, `X-Tenant`). Credo AI
  errors are shown in Zapier as readable messages, for example `name: field required`.

## What you need

- A Credo AI tenant and an **API key** with access to the integration API.
- The **integration API base URL**, including the version prefix, for example
  `https://your-tenant.credo.ai/api/v1/integration`.
- A Zapier account. To push the app yourself you also need **Node.js 18 or newer** — Zapier runs the app on
  its own managed runtime, so your local version matters only for `npm test` and `zapier push`.

## Connect your account in Zapier

When you add Credo AI to a Zap, Zapier asks for four values:

| Field        | Example                                           | Required                              |
| ------------ | ------------------------------------------------- | ------------------------------------- |
| API base URL | `https://your-tenant.credo.ai/api/v1/integration` | yes                                   |
| Tenant       | `your-tenant`                                     | yes                                   |
| API key      | your key                                          | yes                                   |
| App base URL | `https://app.credo.ai`                            | no — only used to build links back in |

**App base URL** is where your Credo AI web app lives. The API returns no links, so the action builds the
`url` field of its output from this. Leave it blank and that field comes back empty; everything else still
works.

Zapier tests the connection by listing entity types. A bad key or tenant fails right there.

The connection is an **API key, not OAuth**, so there is no token to expire and nothing to refresh. Zapier
stores the key with the connection; if you rotate it in Credo AI, reconnect the account in Zapier.

## Deploy the app to Zapier

```bash
cd integrations/zapier/triggers-and-actions
npm install
npm install -g zapier-platform-cli
zapier login
zapier register "Credo AI"   # first time only; this writes .zapierapprc
zapier push
```

After `zapier push`, the app appears as a private integration in your Zapier account. Share it with teammates
with `zapier invite <email>`.

## Run the tests

```bash
npm test
```

Tests mock the Credo AI API with `nock`, so they need no credentials.

## Files

| File                               | Role                                                                |
| ---------------------------------- | ------------------------------------------------------------------- |
| `index.js`                         | Wires everything together                                           |
| `authentication.js`                | The three connection fields and the connection test                 |
| `middleware.js`                    | Adds base URL and auth headers; turns API errors readable           |
| `triggers/entity_stage_changed.js` | The trigger: subscribe, unsubscribe, filter, receive the event      |
| `triggers/entity_types.js`         | Hidden helper: every entity type, for both dropdowns                |
| `triggers/workflow_stage.js`       | Hidden helper: your tenant's workflow stages, for the Stages filter |
| `triggers/user.js`                 | Hidden helper: your tenant's users, for `user` custom fields        |
| `creates/create_entity.js`         | The action                                                          |
| `custom_fields.js`                 | Turns your custom field definitions into Zapier form fields         |
| `constants.js`                     | The three events, the workflow step statuses, the link builder      |
| `.env.example`                     | Placeholders for local testing; copy to `.env`, never commit it     |

## Which events fire, and when

The trigger subscribes to three Credo AI events. Confirmed with the Credo AI platform team on 2026-12-17.

| Event                     | Fires when                                                                                                                                              | Does **not** fire when                                                                           |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| **Stage changed**         | The stage actually changes: a manual move, an auto-advance after a review, a scheduled transition, a recurring event, or a `set_workflow_stage` action. | Only the step or the status changed. A move to the same stage is skipped.                        |
| **Step changed**          | **Every** call to the step endpoint, whether or not the step changed. This is deliberate on Credo AI's side, to preserve older behaviour.               | A manual stage move that resets the step, or a review approval or rejection that moves the step. |
| **Review status changed** | A review's status changes, approvals and rejections included.                                                                                           | —                                                                                                |

Pick a subset in the **Events** filter, or leave it empty to get all three.

> **Build your Zap to be safe to run twice.** The three events overlap: one change in Credo AI can deliver
> two or three of them. Zapier already drops duplicate retries of the _same_ delivery, but it cannot know
> that a stage event and a step event describe the same action. Setting a field to a value is safe to repeat;
> posting a message or creating a ticket is not — de-duplicate in your own tool, or filter down to a single
> event type. Credo AI has a feature request open to reduce the overlap.

## Trigger output

Credo AI sends identifiers only. The trigger looks the names up and adds them before the Zap sees the event,
so a later step can use either.

From the event itself — which fields are present depends on which event fired:

- `data.entity_id`, `data.entity_type` — on every event
- `data.workflow_stage_id`, `data.previous_workflow_stage_id` — stage events only
- `data.review_id`, `data.status` — review events only
- `data.automated` — true when an automation made the move rather than a person
- `data.user.email`, `data.user.role` — absent on an automated move
- `time` — when the delivery was built, not when the change happened

Added by the connector:

| Field                               | Looked up with              | Present on                                |
| ----------------------------------- | --------------------------- | ----------------------------------------- |
| `what_changed`                      | the event name              | every event — `stage`, `step` or `review` |
| `data.entity_name`                  | `GET /entities/{id}`        | every event                               |
| `data.entity_url`                   | built from **App base URL** | every event                               |
| `data.current_workflow_stage_id`    | `GET /entities/{id}`        | every event                               |
| `data.current_workflow_stage_name`  | `GET /workflow_stages/{id}` | every event                               |
| `data.current_workflow_step`        | `GET /entities/{id}`        | every event                               |
| `data.current_workflow_step_status` | `GET /entities/{id}`        | every event                               |
| `data.workflow_stage_name`          | `GET /workflow_stages/{id}` | stage events only                         |
| `data.previous_workflow_stage_name` | `GET /workflow_stages/{id}` | stage events only                         |

**Use the `current_` fields** unless you specifically want what this one event reported. They are filled in
from the entity record, so they are there whichever of the three events arrived, and they are what the
Stages and Statuses filters match on.

The **name** lookups are best effort. One that fails leaves that field empty and the Zap still runs. They are
HTTP calls, not Zap steps: they add latency, not tasks.

The **entity** read is different, because it is what the Stages and Statuses filters match on. If it fails
while either filter is set, the connector cannot tell whether the event matches, so it drops the event rather
than guess. With both filters empty, a failed entity read still delivers the event with its ids.

Entity names now work for every catalog type, `agent`, `mcp` and `deployment_platform` included, because the
trigger reads the generic `/entities/{id}` route rather than a per-type one.

### Previous status is not available

There is no "previous step status" field, and there cannot be one: no Credo AI event carries it, and the
entity record only knows where the entity stands now. If you need before-and-after, store the previous value
in your own tool between runs.

## Action output

Create Entity returns everything Credo AI returned, plus the link it does not:

- `id` — the entity ID
- `entity_type` — the type you picked
- `name`, `description`
- `workflow_stage_id`, `workflow_stage_step`, `workflow_stage_step_status` — where it starts
- `url` — a link to the entity in the web app, or empty if no App base URL is connected

### Custom fields

The form is built from your tenant's definitions, so nothing here is hardcoded. Each definition becomes one
optional Zapier field:

| In Credo AI         | In the Zap editor               |
| ------------------- | ------------------------------- |
| text input          | text box                        |
| select with options | dropdown of those options       |
| number              | number field                    |
| date picker         | date/time picker                |
| checkbox            | true/false                      |
| user                | dropdown of your tenant's users |
| "allow multiple"    | a list you can add rows to      |

Zapier enforces the type as you fill it in, so a date field will not accept free text and a dropdown only
offers real options.

**Multi-answer fields take comma-joined text.** Apps upstream often hand several answers back as one string —
a Google Forms Checkboxes question arrives as `Personal data, Health data` in a single field. Map it straight
in; the connector splits it into separate options. It only does so when every piece is a real option for that
field, so an option containing a comma is passed through untouched. No Formatter step needed. Fields are sent as `custom_field_id` / `value` pairs; anything you leave blank is left
out of the request entirely rather than sent as empty.

Every custom field is **optional in Zapier**, because the API's definitions carry no "required" flag. If your
tenant makes a custom field mandatory, a create can pass validation in Zapier and still be rejected by
Credo AI — the error comes back in the Zap run.

## Example Zap

When a use case reaches a stage you choose, create a follow-up entity.

1. **Trigger:** Credo AI → **Entity Workflow Changed**.
   - **Entity types:** `use_case` (empty means all types)
   - **Events:** `Stage changed` (empty means all three)
   - **Stages:** pick the stage you care about from the dropdown — it is read from your tenant
   - **Statuses:** leave empty
2. Move a use case to that stage in Credo AI, then use **Test trigger** in Zapier.
3. **Action:** Credo AI → **Create Entity**.
   - **Entity type:** `use_case`
   - **Name:** `Follow-up for ` plus the trigger's `data entity name`
   - **Description:** anything
4. Turn the Zap on and move a use case to that stage. The follow-up entity appears in Credo AI.

No Filter step is needed: the Stages and Statuses filters run inside the trigger, and a change that does not
match them never starts the Zap and never costs you a task.

**Test trigger shows a sample, not your data.** The integration API has no endpoint that lists past events,
so Zapier's **Test trigger** returns the example delivery baked into the app. To see your own data, turn the
Zap on and make a real change in Credo AI.

See [TESTING.md](./TESTING.md) for the full manual test script.

## Limits

- **Subscriptions cannot be narrowed server-side.** `POST /webhooks` accepts an event type and an entity type
  and nothing else — no stage, step or status filter. The connector therefore filters on arrival and stops
  the run before it becomes a Zapier task, so this costs you nothing but a little latency. Credo AI has a
  feature request open for a server-side filter.
- **The events overlap.** See the warning under [Which events fire, and when](#which-events-fire-and-when).
- **Statuses are a fixed list.** The **Statuses** dropdown is a platform-wide set of six values that is the
  same in every tenant, and there is no API that lists them, so the connector ships them. **Stages** are
  genuinely per tenant and are fetched live. If Credo AI ever adds a status, this app needs a new version.
- **Stage names repeat in the dropdown.** Each entity type has its own stage rows, so selecting several types
  can show "Intake" more than once. They are different stages with different ids and the filter is correct;
  only the labels look alike.
- **No previous status.** See [above](#previous-status-is-not-available).
- **Create Entity** creates; it never updates or deletes.
- **No per-type fields.** The action uses the generic `POST /entities` route so that it works for every type
  in your catalog, including ones added after this app was built. The trade is that type-specific fields are
  out of reach: a Model's **Summary** and **Status**, a Use Case's **Owner** and **Source** can't be set from
  Zapier. Set them in Credo AI, or through a custom field.
- **Custom fields are always optional here.** See [Custom fields](#custom-fields).
- **`time` is when the delivery was built**, not when the change happened. No event carries a change
  timestamp. If you need the moment of the change, read it from the entity in Credo AI.
- **Check the webhook is gone after you turn a Zap off.** Turning a Zap off or deleting it deletes its
  webhook — that is what the connector asks Credo AI to do. Subscriptions left behind by apps that were
  removed without their Zaps being turned off first have been seen, so if you are replacing an app or
  rotating versions, list `GET /webhooks` once and delete anything you no longer recognise. See
  [TESTING.md](./TESTING.md) §4.

## Still to come

Everything above works today. The items below are Credo AI platform capabilities this connector cannot
provide on its own — they are open with the platform team, and the connector will use each one as it lands.
Until then it works around them, at the cost noted.

| Open item                                                     | What changes when it lands                                                                                                                 |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| A stage, step or status filter on webhook subscriptions       | **Stages** and **Statuses** get applied by Credo AI before delivery instead of on arrival. Less traffic. No change to how you build a Zap. |
| Less overlap between the three workflow events                | One change in Credo AI delivers one event, so a Zap no longer has to be safe to run twice.                                                 |
| An endpoint that lists workflow step statuses                 | The **Statuses** dropdown is read from your tenant instead of shipped inside this app.                                                     |
| Previous status on the event, or whole objects on the webhook | A **previous status** output field becomes possible, and most of the lookups this connector makes go away.                                 |
| Type-specific fields on the generic create route              | Create Entity reaches a Model's **Summary** or a Use Case's **Owner** without giving up support for every catalog type.                    |

Still to verify on this app before it stops being a draft:

- [ ] The subscription is deleted when a Zap is turned off, and when a Zap is deleted — [TESTING.md](./TESTING.md) §4.
- [ ] A full pass of [TESTING.md](./TESTING.md) against a tenant on the current version.

## Upgrading an existing Zap

`zapier migrate` moves Zaps to a new version of this app but **does not re-run the subscription step**. A Zap
that was created on 1.0.2 keeps its old single-event webhook and will still see only stage changes. To pick
up the new events, **toggle the Zap off and on** in Zapier. That deletes the old webhook and registers a new
one.
