# Credo AI Integration Recipes

Runnable integration examples for connecting your systems to the Credo AI platform.

Each recipe is self-contained — clone, configure, and run.

---

## Available integrations

| Target System                                                         | Integration Pattern       | Delivery Type                                          | Status                                                        |
| --------------------------------------------------------------------- | ------------------------- | ------------------------------------------------------ | ------------------------------------------------------------- |
| [JIRA](./jira/use-case-creation)                                      | Use Case Intake           | Cookbook (run your own server)                         | ✅ Available                                                  |
| [ServiceNow](./servicenow/use-case-creation)                          | Use Case Intake           | Native Integration (runs inside ServiceNow, no server) | ✅ Available                                                  |
| [Splunk](./splunk/shadow-ai-event-ingestion)                          | Shadow AI Event Ingestion | Cookbook (run your own poller, no inbound webhook)     | 🧪 Preview — talks to a backend API directly                  |
| [AWS Bedrock](./aws-bedrock/ai-inventory-sync)                        | AI Inventory Sync         | Cookbook (run your own scheduled job, no server)       | ✅ Available                                                  |
| [Azure AI Foundry](./azure-ai-foundry/ai-governance-sync)             | AI Governance Sync        | Cookbook (run your own scheduled job, no server)       | ✅ Available                                                  |
| [GitHub](./github/deploy-gate)                                        | Deploy Gate               | Cookbook (run your own server + GitHub Actions)        | 🧪 Preview                                                    |
| [Email](./email/governance-notifications)                             | Governance Notifications  | Cookbook (run your own server)                         | ✅ Available                                                  |
| [Databricks (Workspace Registry)](./databricks/mlflow-model-registry) | Model Registry Sync       | Cookbook (run your own server, inbound webhook)        | 🧪 Preview — legacy Workspace Model Registry only             |
| [Databricks (Unity Catalog)](./databricks/unity-catalog-registry)     | Model Registry Sync       | Cookbook (run your own poller, no inbound webhook)     | 🧪 Preview — polling; Unity Catalog has no webhooks           |
| [Microsoft Agent 365](./microsoft-agent-365/agent-governance-sync)    | Agent Governance Sync     | Cookbook (run your own scheduled job, no server)       | 🧪 Preview — block and unblock use Microsoft's beta Graph API |
| [Zapier](./zapier/triggers-and-actions)                               | Triggers and Actions      | Zapier app (push it to your own Zapier account)        | 🧪 Preview — open platform items, see its README              |

More systems and patterns are on the [request board](https://github.com/credo-ai/credoai-recipes/issues/new?template=integration_request.md) — see [Request an integration](#request-an-integration) below.

---

## How to use a recipe

**Cookbook-delivery integrations** (you run a server):

```bash
git clone https://github.com/credo-ai/credoai-recipes.git
cd credoai-recipes/integrations/jira/use-case-creation
cp .env.example .env
# Edit .env with your credentials
cd server/python
pip install -r requirements.txt
uvicorn main:app --port 5000
```

**Native-integration-delivery integrations** (no server — you paste config/script into the target system):

```bash
git clone https://github.com/credo-ai/credoai-recipes.git
cd credoai-recipes/integrations/servicenow/use-case-creation
```

Then follow the README — it walks through the System Properties, Script Include, and Business Rule you create directly inside ServiceNow.

---

## Request an integration

Don't see what you need? [Open an issue](https://github.com/credo-ai/credoai-recipes/issues/new?template=integration_request.md) using the Integration Request template. If enough customers ask for the same thing, it becomes the next cookbook.

---

## Resources

- Docs: [sdk.credo.ai](https://sdk.credo.ai)
- Developer Slack: `#credo-ai-integrations`
- Support: support.credo.ai
