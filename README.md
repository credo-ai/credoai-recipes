# Credo AI Recipes

Runnable examples for the [Credo AI](https://www.credo.ai) platform. Three kinds live here:

- **Integrations** (`integrations/`) — connect an external system (JIRA, ServiceNow, ...) to Credo AI.
  Each one is a full cookbook: README, env vars, and either a runnable server or an in-platform script.
- **Data migration** (`data-migration/`) — self-serve tools for getting your data into Credo AI:
  bulk-import use cases and assets from a spreadsheet, or move data between tenants.
- **Recipes** — standalone Python scripts or Jupyter notebooks showing how to do one thing end to end
  against the Credo AI SDK directly.

All are small, self-contained, and runnable from a clean checkout. If something needs credentials, it
reads them from the environment and says so up front.

## Integrations

| Target System                                                                      | Integration Pattern       | Delivery Type                            | Status                                              |
| ---------------------------------------------------------------------------------- | ------------------------- | ---------------------------------------- | --------------------------------------------------- |
| [JIRA](./integrations/jira/use-case-creation)                                      | Use Case Intake           | Cookbook (run your own server)           | ✅ Available                                        |
| [ServiceNow](./integrations/servicenow/use-case-creation)                          | Use Case Intake           | Native Integration (no server)           | ✅ Available                                        |
| [Splunk](./integrations/splunk/shadow-ai-event-ingestion)                          | Shadow AI Event Ingestion | Cookbook (run your own poller)           | 🧪 Preview — talks to a backend API directly        |
| [AWS Bedrock](./integrations/aws-bedrock/ai-inventory-sync)                        | AI Inventory Sync         | Cookbook (run your own scheduled job)    | ✅ Available                                        |
| [Azure AI Foundry](./integrations/azure-ai-foundry/ai-governance-sync)             | AI Governance Sync        | Cookbook (run your own scheduled job)    | ✅ Available                                        |
| [Email](./integrations/email/governance-notifications)                             | Governance Notifications  | Cookbook (run your own server)           | ✅ Available                                        |
| [Databricks (Workspace Registry)](./integrations/databricks/mlflow-model-registry) | Model Registry Sync       | Cookbook (run your own server)           | 🧪 Preview — legacy Workspace Model Registry only   |
| [Databricks (Unity Catalog)](./integrations/databricks/unity-catalog-registry)     | Model Registry Sync       | Cookbook (run your own poller)           | 🧪 Preview — polling; Unity Catalog has no webhooks |
| [Zapier](./integrations/zapier/triggers-and-actions)                               | Triggers and Actions      | Zapier app (push to your Zapier account) | 🧪 Preview — open platform items                    |

See [integrations/README.md](./integrations/README.md) for the full quick start.

## Data Migration

| Recipe                                                                    | What it does                                                                                                            | Status       |
| ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------ |
| [Use Case Bulk Import](./data-migration/use-case-bulk-import)             | Upload a spreadsheet of use cases (plus models, vendors, questionnaire answers, custom fields, and risk scenario links) | ✅ Available |
| [Tenant-to-Tenant Migration](./data-migration/tenant-to-tenant-migration) | Copy governance data from one Credo AI tenant to another                                                                | ✅ Available |

See [data-migration/README.md](./data-migration/README.md) for which one to use and the conventions they share.

## Prerequisites

- [mise](https://mise.jdx.dev/) — installs the toolchain pinned in `.tool-versions` and loads the env
  files declared in `mise.toml`
- [uv](https://docs.astral.sh/uv/) — Python dependency management (installed by mise)

## Setup

```bash
mise trust
mise install
uv sync
pre-commit install --install-hooks
cp example.env .local.env   # only if a recipe needs credentials
```

`mise install` installs everything in `.tool-versions` (Python, uv, prettier, yamllint, yamlfmt,
pre-commit). `uv sync` creates `.venv` from `uv.lock`. `pre-commit install` wires the hooks into git so
they run on every commit.

If this is your first time committing, generate the secrets baseline once:

```bash
detect-secrets scan > .secrets.baseline
```

## Running a recipe

```bash
# Notebooks
uv run jupyter lab

# Scripts
uv run python path/to/recipe.py
```

Recipes are committed **without notebook outputs** — `nbstripout` strips them on commit. Run a notebook
yourself to see its results.

## Contributing a recipe

1. Add your recipe as a `.py` script or `.ipynb` notebook.
2. Add any new dependencies with `uv add --group dev <package>` so `uv.lock` stays in sync.
3. Document what the recipe does, what it needs, and any caveats — in the notebook's first Markdown cell
   or the script's module docstring.
4. If it needs credentials, add commented placeholders to `example.env`. Never commit real values.
5. Run `pre-commit run --all-files` and fix anything it flags.
6. Open a PR against `main`.

## Development

CI runs the same hooks on every pull request, but only against the files the PR changes. Run the full tree
locally before opening one:

```bash
# Run every hook against the entire tree
pre-commit run --all-files

# Lint and format Python and notebooks
uv run ruff check --fix .
uv run ruff format .
```

See [CLAUDE.md](./CLAUDE.md) for the full tooling reference and repo conventions.
