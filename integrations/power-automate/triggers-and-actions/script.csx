// Custom code for the Credo AI connector (Code tab / `paconn --script script.csx`).
//
// Power Automate removes a webhook trigger's subscription by calling the URL in the
// `Location` header of the subscribe reply (201). Credo AI's POST /webhooks returns the
// new webhook's `id` in the body but sends no `Location` header, so turning a flow off
// or deleting it left the webhook behind. This script adds the header, built from the
// body `id`, to the subscribe reply of the trigger only.
//
// It also serves CreateEntity: validation errors get their field details added to the message,
// and the custom field input is built here:
//   - GetCustomFieldValueSchema builds the Value input for the chosen field (text, one
//     option, or several options), so the form matches the field's type.
//   - CreateEntity turns custom_field_id + custom_field_value into the
//     custom_fields array the API expects.
// Every other operation passes through untouched.

public class Script : ScriptBase
{
    private const string SubscribeOperationId = "OnEntityWorkflowChanged";
    private const string CreateEntityOperationId = "CreateEntity";
    private const string ValueSchemaOperationId = "GetCustomFieldValueSchema";

    public override async Task<HttpResponseMessage> ExecuteAsync()
    {
        if (this.Context.OperationId == ValueSchemaOperationId)
        {
            return await BuildValueSchemaAsync().ConfigureAwait(false);
        }

        if (this.Context.OperationId == CreateEntityOperationId)
        {
            await BuildCustomFieldsAsync().ConfigureAwait(false);
        }

        var response = await this.Context.SendAsync(this.Context.Request, this.CancellationToken)
            .ConfigureAwait(false);

        if (this.Context.OperationId == CreateEntityOperationId)
        {
            await AddValidationDetailAsync(response).ConfigureAwait(false);
            return response;
        }

        if (this.Context.OperationId != SubscribeOperationId
            || response.StatusCode != HttpStatusCode.Created
            || response.Headers.Contains("Location")
            || response.Content == null)
        {
            return response;
        }

        var body = await response.Content.ReadAsStringAsync().ConfigureAwait(false);
        string id = null;
        try
        {
            id = JObject.Parse(body).Value<string>("id");
        }
        catch (Exception)
        {
            // Not JSON: leave the reply as it is.
        }

        if (!string.IsNullOrEmpty(id))
        {
            // The subscribe call is POST <base>/webhooks, so the webhook is <base>/webhooks/{id}.
            var webhooks = this.Context.Request.RequestUri.GetLeftPart(UriPartial.Path).TrimEnd('/');
            response.Headers.TryAddWithoutValidation("Location", webhooks + "/" + id);
        }

        return response;
    }

    // Credo AI puts the useful part of a validation error (which field, what is wrong) in
    // error.validation_errors and leaves error.message generic. Power Automate shows only the
    // message, so append the details to it. Leaves successful and non-JSON replies alone.
    private static async Task AddValidationDetailAsync(HttpResponseMessage response)
    {
        if (response.IsSuccessStatusCode || response.Content == null)
        {
            return;
        }

        var raw = await response.Content.ReadAsStringAsync().ConfigureAwait(false);
        JObject body;
        try
        {
            body = JObject.Parse(raw);
        }
        catch (Exception)
        {
            return;
        }

        var error = body["error"] as JObject;
        var problems = error == null ? null : error["validation_errors"] as JArray;
        if (problems == null || problems.Count == 0)
        {
            return;
        }

        var parts = new List<string>();
        foreach (var token in problems)
        {
            var problem = token as JObject;
            if (problem == null)
            {
                continue;
            }
            var loc = problem["loc"] as JArray;
            var field = loc == null || loc.Count == 0 ? "" : loc[loc.Count - 1].ToString();
            var msg = problem.Value<string>("msg") ?? "";
            parts.Add(string.IsNullOrEmpty(field) ? msg : field + ": " + msg);
        }

        if (parts.Count == 0)
        {
            return;
        }

        var message = error.Value<string>("message") ?? "Invalid request";
        error["message"] = message + " (" + string.Join("; ", parts) + ")";
        response.Content = new StringContent(
            body.ToString(Newtonsoft.Json.Formatting.None), Encoding.UTF8, "application/json");
    }

    // Create entity: the form has two flat inputs, custom_field_id and
    // custom_field_value {field_value}. The API wants
    // custom_fields: [{custom_field_id, value}]. Leaves the request alone when no field is picked.
    private async Task BuildCustomFieldsAsync()
    {
        var request = this.Context.Request;
        if (request.Content == null)
        {
            return;
        }

        var raw = await request.Content.ReadAsStringAsync().ConfigureAwait(false);
        JObject body;
        try
        {
            body = JObject.Parse(raw);
        }
        catch (Exception)
        {
            return;
        }

        var fieldId = body.Value<string>("custom_field_id");
        var holder = body["custom_field_value"] as JObject;
        body.Remove("custom_field_id");
        body.Remove("custom_field_value");

        if (!string.IsNullOrEmpty(fieldId) && holder != null && holder["field_value"] != null)
        {
            var item = new JObject();
            item["custom_field_id"] = fieldId;
            item["value"] = holder["field_value"];
            var list = new JArray();
            list.Add(item);
            body["custom_fields"] = list;
        }

        request.Content = new StringContent(
            body.ToString(Newtonsoft.Json.Formatting.None), Encoding.UTF8, "application/json");
    }

    // Value input: asks the API for the entity type's custom fields and answers with a
    // JSON schema for the chosen one, so the form shows the right input for its type.
    private async Task<HttpResponseMessage> BuildValueSchemaAsync()
    {
        var request = this.Context.Request;
        var uri = request.RequestUri;
        var entityType = ReadQuery(uri, "entity_type");
        var fieldId = ReadQuery(uri, "custom_field_id");

        // The form asks for this as soon as it opens, before a field is picked.
        // Answer with an empty form so no Value input shows yet.
        if (string.IsNullOrEmpty(fieldId))
        {
            var empty = new JObject();
            empty["type"] = "object";
            empty["properties"] = new JObject();
            var emptyResponse = new HttpResponseMessage(HttpStatusCode.OK);
            emptyResponse.Content = new StringContent(
                empty.ToString(Newtonsoft.Json.Formatting.None), Encoding.UTF8, "application/json");
            return emptyResponse;
        }

        var path = uri.GetLeftPart(UriPartial.Path);
        var suffix = "/custom_fields/value_schema";
        if (path.EndsWith(suffix))
        {
            path = path.Substring(0, path.Length - suffix.Length);
        }
        var target = path + "/custom_fields";
        if (!string.IsNullOrEmpty(entityType))
        {
            target += "?entity_type=" + Uri.EscapeDataString(entityType);
        }
        request.RequestUri = new Uri(target);

        var response = await this.Context.SendAsync(request, this.CancellationToken).ConfigureAwait(false);
        if (response.StatusCode != HttpStatusCode.OK || response.Content == null)
        {
            return response;
        }

        JObject field = null;
        try
        {
            var parsed = JObject.Parse(await response.Content.ReadAsStringAsync().ConfigureAwait(false));
            var items = parsed["items"] as JArray;
            if (items != null)
            {
                foreach (var token in items)
                {
                    var candidate = token as JObject;
                    if (candidate != null && candidate.Value<string>("id") == fieldId)
                    {
                        field = candidate;
                        break;
                    }
                }
            }
        }
        catch (Exception)
        {
            // Not JSON: fall through to the plain text input.
        }

        var name = field == null ? "Value" : (field.Value<string>("name") ?? "Value");
        var fieldType = field == null ? "string" : (field.Value<string>("type") ?? "string");
        var options = field == null ? null : field["options"] as JArray;
        var multiple = field != null && field["multiple"] != null && field.Value<bool>("multiple");

        var valueSchema = new JObject();
        valueSchema["title"] = name;
        if (options != null && options.Count > 0)
        {
            var enumList = new JArray();
            foreach (var option in options)
            {
                enumList.Add(option.ToString());
            }
            if (multiple)
            {
                valueSchema["type"] = "array";
                var itemSchema = new JObject();
                itemSchema["type"] = "string";
                itemSchema["enum"] = enumList;
                valueSchema["items"] = itemSchema;
                valueSchema["description"] = "Pick one or more options.";
            }
            else
            {
                valueSchema["type"] = "string";
                valueSchema["enum"] = enumList;
                valueSchema["description"] = "Pick an option, or use a value from an earlier step.";
            }
        }
        else
        {
            valueSchema["type"] = (fieldType == "integer" || fieldType == "number" || fieldType == "boolean")
                ? fieldType : "string";
            valueSchema["description"] = fieldType == "user"
                ? "A Credo AI user ID. Use a value from an earlier step."
                : "Type a value, or use a value from an earlier step.";
        }

        var properties = new JObject();
        properties["field_value"] = valueSchema;
        var schema = new JObject();
        schema["type"] = "object";
        schema["properties"] = properties;

        var result = new HttpResponseMessage(HttpStatusCode.OK);
        result.Content = new StringContent(
            schema.ToString(Newtonsoft.Json.Formatting.None), Encoding.UTF8, "application/json");
        return result;
    }

    private static string ReadQuery(Uri uri, string key)
    {
        var query = uri.Query;
        if (string.IsNullOrEmpty(query))
        {
            return null;
        }
        foreach (var pair in query.TrimStart('?').Split('&'))
        {
            var parts = pair.Split(new[] { '=' }, 2);
            if (parts.Length == 2 && parts[0] == key)
            {
                return Uri.UnescapeDataString(parts[1].Replace('+', ' '));
            }
        }
        return null;
    }
}
