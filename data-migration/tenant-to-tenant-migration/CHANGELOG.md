# Changelog

Versions follow [semantic versioning](https://semver.org). Each release lists what changed for someone running the kit.

## 0.2.4 (2026-12-12)

- Fixed: a trigger that fires on any answer to a text or date question failed on the live run with a 422
  (`options Input should be a valid list`), because its condition has no answer options. The kit now sends an empty
  option list, which the platform treats the same. The dry run didn't show this failure. Re-run `load triggers` to add
  the triggers that failed, before you publish their questionnaire.
- Fixed: a custom model's owner was taken from the user who created it, so a model whose owner had changed got the
  wrong owner on the target. The kit now copies the owner shown on the model. A model owned only by a team, or by
  more than one user, gets a warning in the extract. If you loaded models with an earlier version, compare their
  owners with the source and change any that differ by hand.
- The publish reminder at the end of a controls, policy packs or questionnaires load now counts an item whose latest
  source version is a draft over a published version as published on the source. Before, it said, for example,
  `0 of 2 were published on the source` although both were, with only the warning below it naming them.

## 0.2.3 (2026-12-01)

- Use cases: the load now warns when one owner or stakeholder may be emailed 25 or more times, since Credo AI emails
  the owner of each new use case and each stakeholder added. See Notification emails in the README.
- Fixed: a custom model with no source on the source tenant failed with `has no source on the source tenant`,
  although the platform allows a model without one. Such a model is now created without a source, and no source is
  created for it.
- Use cases: residual risk values are now copied. The target accepts a residual value only on a risk scenario with
  a linked control, so the kit sets it after linking the scenario's controls, and a re-run sets any that still differ.
  Before, the load listed every residual value that differed from inherent for you to set by hand; it now lists only
  those on a scenario with no linked control.
- Fixed: control evidence on use cases wasn't copied for most built-in controls, because a built-in control's evidence
  requirements can have different IDs on each tenant. The kit now matches a requirement by its label, question,
  description and evidence type when the IDs differ. Re-run `load use_cases` to add the evidence that was missed.
- Fixed: control evidence on a custom policy pack control wasn't copied when the pack's controls have only generated
  IDs, which the target assigns anew. The kit now finds the control in the same pack on the target by its
  description and evidence requirements.

## 0.2.2 (2026-11-30)

- Fixed: a trigger action that changes the risk classification of one entity type (for example, use cases only)
  failed on the live run with `entity_type_id ... is not an entity type`, because entity type IDs differ between
  tenants. The kit now maps the entity type by name. The dry run didn't show this failure. If you extracted triggers
  with an earlier version, run `python migrate.py extract triggers` again, then `load triggers`: a re-run adds only
  the actions that failed.

## 0.2.1 (2026-11-27)

- The kit is now also available from the public [credoai-recipes](https://github.com/credo-ai/credoai-recipes)
  repository, in `data-migration/tenant-to-tenant-migration/`. No change in behavior: the code was reformatted to that
  repository's style.

## 0.2.0 (2026-11-25)

- New entity `risk_type_weights`: copies the risk type weighting used by the risk scoring classification, matching
  risk types by name. It loads right after `risk_types`, and it replaces the target's weighting (the log lists the
  previous one).
- Fixed: risk scenarios, controls and policy packs that apply only to some entity types (for example, use cases
  only) were created applying to every entity type. They now keep the source's "Applies to".
- Fixed: a custom risk type without a description failed to load.
- Fixed: in a `load all` dry run, triggers on new questionnaires were reported as failed ("couldn't be read on the
  target"), and triggers whose actions add a new control or policy pack as "isn't on the target". The dry run now
  predicts them as the first live run will, as documented.
- Fixed: the use case extract stopped when a use case was attached to a questionnaire version the source can't return
  (seen on an archived questionnaire). It now warns that those answers aren't copied and goes on.
- Risk type weighting: when some of the source's weights are on risk types hidden or deleted there, the rest are
  scaled to total 100% (keeping their ratios) instead of being rejected by the target.
- Answers: a single selection now copies between a single select and a multi-select question when it is one of the
  target question's options.
- Fixed: the end of a triggers load listed a questionnaire as ready to publish even when one of its own triggers
  hadn't loaded (for example, one waiting on another questionnaire to be published). Such questionnaires are now
  left off that list, and a separate line says not to publish them yet.
- New `--raise-roles` option for `load`: raises users already on the target to their source role where the target's
  built-in role (user, reviewer, admin) is lower. Without it, the users load lists those users and changes nothing.

## 0.1.0 (2026-11-03)

First release. Copies configuration and content from one Credo AI tenant (the source) to another (the target). The
source is only read; nothing is written to the target unless a load is run with `--live`.

**What it copies**, in load order:

- Risk types and custom fields
- Controls, policy packs and custom risk scenarios (controls and packs as drafts)
- Questionnaires, with their section and question IDs kept (as drafts)
- Vendors, users and teams
- Triggers and actions (Triggers & Actions v3 tenants)
- Models, with their sources and vendor links, and custom domains
- Use cases: owner and other stakeholders, custom field values, risk classification, policy packs, risk scenarios,
  control evidence, domains, model and vendor links, questionnaires and answers, workflow stage and step
- Answers on custom models and vendors

**How it behaves**

- Every load is a dry run unless `--live` is given, and `--live` also needs `--target` naming the target tenant.
- Re-running is safe: items already copied are skipped, and an interrupted use case is completed on the next run.
- Existing items on the target are never changed. Shared reference data (risk types, custom fields, domains, users,
  and teams by exact name) with the same name or ID is reused; content with the same name (models, use cases) is
  skipped with a warning.
- Target answers are never overwritten. Answers on an older questionnaire version are matched to the target's version
  by question text, and text answers become selections where they match an option.
- Triggers are paused (Partial Pause) on migrated use cases, so the copies match the source; the run summary says how
  to turn them back on.
- `check` shows each tenant's Triggers & Actions version and whether the target would email invitations to new users.
- A live users load stops if the target may email invitations, unless `--allow-invites` is given.
- Answer and custom field values are never written to the logs.

**Known limits**

- Built-in (Credo-supplied) items aren't copied; they are already on every tenant, with their answers.
- Not copied: workflow stage configuration (stages are matched by name), roles, comments, tasks, reviews, audit history,
  file answers, and residual risk values (the platform derives them).
- Answers to user questions aren't copied, because users differ between tenants; the log lists them.
- Drafts the kit creates must be published on the target before items that use them can be loaded; the load lists them.
- Model sources the kit creates can't be deleted afterwards.
