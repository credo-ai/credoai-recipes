'use strict';

// Hidden trigger: feeds any custom field whose type is `user`. Those fields
// hold a user id, which nobody can type from memory, so the Zap editor shows
// the directory instead.
const perform = async (z) => {
  const response = await z.request({ url: '/users' });
  return ((response.data && response.data.items) || []).map((u) => {
    const full = [u.given_name, u.family_name].filter(Boolean).join(' ');
    // Email is the one field always present and always unique, so it is the
    // fallback and it is shown alongside the name to tell namesakes apart.
    return { id: u.id, name: full ? `${full} (${u.email})` : u.email };
  });
};

module.exports = {
  key: 'user',
  noun: 'User',
  display: {
    label: 'New User',
    description: 'Lists the users in your tenant.',
    hidden: true,
  },
  operation: {
    perform,
    sample: { id: 'User100000000000000000', name: 'Jane Doe (jane.doe@example.com)' },
  },
};
