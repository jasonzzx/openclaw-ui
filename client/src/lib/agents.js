// Reading and editing the agent roster.
//
// OpenClaw 2026.8 replaced the `agents.list` array with `agents.entries`, an
// object keyed by agent id. `agents.list` still loads because it has an active
// migration, but that only lasts a couple of months past the retirement, so we
// read either shape and always write the keyed one.
//
// Everything here hands callers the flat `{ id, ...entry }` shape the pages
// already expect, so the org chart and the cards didn't need to change when the
// schema did.

export function agentsShape(config) {
  const hasEntries = !!config?.agents?.entries && typeof config.agents.entries === 'object';
  const hasList = Array.isArray(config?.agents?.list);
  if (hasEntries && hasList) return 'both';
  if (hasEntries) return 'entries';
  if (hasList) return 'legacy-list';
  return 'none';
}

// True while the config still carries the retired array. The Agents page goes
// read-only in this state: writing `entries` alongside `list` would leave both
// keys present, and OpenClaw's own `doctor --fix` does far more than rename the
// key (it materializes bindings and heartbeat/system-agent owners too), so a
// half-migration from here would be worse than none.
export function isLegacyShape(config) {
  const shape = agentsShape(config);
  return shape === 'legacy-list' || shape === 'both';
}

// The returned objects are shallow copies: nested `model`/`subagents` are shared
// with the draft, so treat them as read-only and mutate through the helpers.
export function listAgents(config) {
  const entries = config?.agents?.entries;
  if (entries && typeof entries === 'object') {
    return Object.entries(entries).map(([id, entry]) => ({ id, ...entry }));
  }
  if (Array.isArray(config?.agents?.list)) return config.agents.list;
  return [];
}

export function getAgent(config, id) {
  if (!id) return undefined;
  return listAgents(config).find((agent) => agent.id === id);
}

export function agentCount(config) {
  return listAgents(config).length;
}

// --- org chart -------------------------------------------------------------
// A manager→report edge is also OpenClaw's delegation permission, so the chart
// and `subagents.allowAgents` are the same data.

export const managerOf = (agentId, agents) =>
  agents.find((agent) => agent.subagents?.allowAgents?.includes(agentId))?.id || '';

export const createsCycle = (agentId, managerId, agents) => {
  let current = managerId;
  const visited = new Set();
  while (current && !visited.has(current)) {
    if (current === agentId) return true;
    visited.add(current);
    current = managerOf(current, agents);
  }
  return false;
};

// --- routing ---------------------------------------------------------------
// `default: true` is gone; a fleet with `ownership: "explicit"` has no ambient
// fallback, so which channels reach an agent is now purely a bindings question.

// A binding with no `type` is a route — the schema calls that the legacy route
// form, and it's exactly what `openclaw doctor --fix` writes when it migrates a
// `default: true` marker.
export const isRouteBinding = (binding) => binding?.type !== 'acp';

export function routesFor(config, agentId) {
  return (config?.bindings || [])
    .filter((b) => isRouteBinding(b) && b.agentId === agentId)
    .map((b) => b.match?.channel)
    .filter(Boolean);
}

// Only for preselecting a dropdown — never written to the config. The agent
// carrying the most channel routes is the closest thing to the old default.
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

// --- writes ----------------------------------------------------------------
// All of these mutate a draft in place; callers run them inside `mutate(...)`.

export function agentEntries(draft) {
  draft.agents = draft.agents || {};
  draft.agents.entries = draft.agents.entries || {};
  return draft.agents.entries;
}

export function upsertAgent(draft, id, patch) {
  const entries = agentEntries(draft);
  entries[id] = entries[id] || {};
  patch(entries[id]);
  // The key is the id; carrying it in the body too would be a schema violation.
  delete entries[id].id;
  return entries[id];
}

export function removeAgent(draft, id) {
  const entries = agentEntries(draft);
  delete entries[id];
  Object.values(entries).forEach((entry) => pruneReport(entry, id));
  if (draft.bindings) {
    draft.bindings = draft.bindings.filter((b) => b.agentId !== id);
    if (!draft.bindings.length) delete draft.bindings;
  }
}

// Drops one report edge, cleaning up only the keys we own — `subagents` also
// holds maxConcurrent, maxSpawnDepth and friends that this UI doesn't model.
function pruneReport(entry, reportId) {
  const allowed = entry.subagents?.allowAgents;
  if (!Array.isArray(allowed)) return;
  const next = allowed.filter((candidate) => candidate !== reportId);
  if (next.length) {
    entry.subagents.allowAgents = next;
    return;
  }
  delete entry.subagents.allowAgents;
  if (!Object.keys(entry.subagents).length) delete entry.subagents;
}

// Points one agent at a manager, moving the edge if it already had a different
// one. Bails out when nothing would change, so saving an unrelated field can't
// reorder someone else's allowAgents list and show up as a spurious diff.
export function setManager(draft, childId, managerId) {
  const entries = agentEntries(draft);
  const agents = Object.entries(entries).map(([id, entry]) => ({ id, ...entry }));
  if (managerOf(childId, agents) === (managerId || '')) return;

  Object.values(entries).forEach((entry) => pruneReport(entry, childId));
  if (!managerId || !entries[managerId]) return;
  const manager = entries[managerId];
  manager.subagents = manager.subagents || {};
  manager.subagents.allowAgents = manager.subagents.allowAgents || [];
  if (!manager.subagents.allowAgents.includes(childId)) {
    manager.subagents.allowAgents.push(childId);
  }
}
