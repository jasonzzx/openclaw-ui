// Server-side mirror of the read half of client/src/lib/agents.js.
//
// The server can't import from client/ (separate workspace, no shared package),
// and this is small enough that duplicating it beats adding a third workspace
// and a Vite alias just to share three functions. Keep the two in sync.

export function agentsShape(config) {
  const hasEntries = !!config?.agents?.entries && typeof config.agents.entries === 'object';
  const hasList = Array.isArray(config?.agents?.list);
  if (hasEntries && hasList) return 'both';
  if (hasEntries) return 'entries';
  if (hasList) return 'legacy-list';
  return 'none';
}

export function listAgents(config) {
  const entries = config?.agents?.entries;
  if (entries && typeof entries === 'object') {
    return Object.entries(entries).map(([id, entry]) => ({ id, ...entry }));
  }
  if (Array.isArray(config?.agents?.list)) return config.agents.list;
  return [];
}

// A binding with no `type` is a route — that's the legacy route form the schema
// documents, and what `openclaw doctor --fix` writes.
const isRouteBinding = (binding) => binding?.type !== 'acp';

// Preselect hint only; never written back to the config.
export function primaryAgentId(config) {
  const counts = new Map();
  for (const b of config?.bindings || []) {
    if (!isRouteBinding(b) || !b.agentId) continue;
    counts.set(b.agentId, (counts.get(b.agentId) || 0) + 1);
  }
  let best = null;
  let bestCount = 0;
  for (const [id, count] of counts) {
    if (count > bestCount) {
      best = id;
      bestCount = count;
    }
  }
  return best ?? listAgents(config)[0]?.id ?? null;
}
