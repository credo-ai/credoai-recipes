'use strict';

// Every request goes to the customer's own Credo AI integration service, so
// relative URLs are resolved against the base URL they entered when connecting.
const addAuth = (request, z, bundle) => {
  const { apiBaseUrl, apiKey, tenant } = bundle.authData || {};
  if (apiBaseUrl && request.url && !/^https?:\/\//.test(request.url)) {
    request.url = `${apiBaseUrl.replace(/\/+$/, '')}${request.url}`;
  }
  if (apiKey) request.headers['X-API-Key'] = apiKey;
  if (tenant) request.headers['X-Tenant'] = tenant;
  request.headers.Accept = 'application/json';
  return request;
};

// The API reports errors as `{"error": {"message", "validation_errors": [...]}}`.
// Surface a readable sentence in Zapier instead of a bare status code. Older
// routes use `{"detail": ...}`, so that is the fallback.
const describe = (data) => {
  const error = data && data.error;
  if (error && typeof error.message === 'string') {
    const problems = (Array.isArray(error.validation_errors)
      ? error.validation_errors
      : []
    )
      .map((v) => {
        const field = Array.isArray(v.loc)
          ? v.loc.filter((part) => part !== 'body').join('.')
          : '';
        return field ? `${field}: ${v.msg}` : v.msg;
      })
      .filter(Boolean);
    return problems.length
      ? `${error.message}: ${problems.join('; ')}`
      : error.message;
  }
  const detail = data && data.detail;
  if (typeof detail === 'string') return detail;
  return detail ? JSON.stringify(detail) : null;
};

const readableErrors = (response, z) => {
  if (response.status >= 400) {
    const message =
      describe(response.data) || `Credo AI returned HTTP ${response.status}`;
    throw new z.errors.Error(message, 'CredoApiError', response.status);
  }
  return response;
};

module.exports = { befores: [addAuth], afters: [readableErrors] };
