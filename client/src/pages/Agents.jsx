import React, { useMemo, useState } from 'react';
import { Section, Field, Badge, Learn, Modal, Callout } from '../components/ui.jsx';
import {
  listAgents,
  isLegacyShape,
  managerOf,
  createsCycle,
  routesFor,
  upsertAgent,
  removeAgent,
  setManager,
} from '../lib/agents.js';

const KNOWN_MODELS = [
  'anthropic/claude-opus-4-8',
  'anthropic/claude-sonnet-5',
  'anthropic/claude-haiku-4-5',
];

const InheritBadge = ({ overridden }) =>
  overridden ? <Badge kind="accent">override</Badge> : <Badge>inherited</Badge>;

// Which channels reach this agent. Replaces the old ★ default badge: with
// `agents.ownership: "explicit"` there is no catch-all agent any more, so the
// useful question is what actually routes here.
function RouteBadges({ channels }) {
  if (!channels.length) return <Badge>no channel route</Badge>;
  if (channels.length <= 2) {
    return (
      <>
        {channels.map((c) => (
          <Badge kind="accent" key={c}>
            {c}
          </Badge>
        ))}
      </>
    );
  }
  return <Badge kind="accent">{channels.length} channels</Badge>;
}

export default function Agents({ config, mutate, go }) {
  const defaults = config.agents?.defaults || {};
  const agents = listAgents(config);
  const legacy = isLegacyShape(config);
  const [editing, setEditing] = useState(null); // { original: agent|null, form: {...} }

  const modelSuggestions = useMemo(() => {
    const fromConfig = Object.keys(defaults.models || {});
    const inUse = agents.flatMap((a) => [a.model?.primary, ...(a.model?.fallbacks || [])]);
    return [...new Set([...fromConfig, defaults.model?.primary, ...inUse, ...KNOWN_MODELS])].filter(
      Boolean
    );
  }, [config]);

  const openEditor = (agent) =>
    setEditing({
      original: agent || null,
      form: {
        id: agent?.id || '',
        name: agent?.name || '',
        description: agent?.description || '',
        managerId: agent ? managerOf(agent.id, agents) : '',
        workspace: agent?.workspace || '',
        primary: agent?.model?.primary || '',
        fallbacks: (agent?.model?.fallbacks || []).join('\n'),
      },
    });

  const saveAgent = () => {
    const { original, form } = editing;
    const id = form.id.trim();
    if (!id) return alert('Agent id is required.');
    if (!/^[a-z0-9][a-z0-9_-]*$/i.test(id))
      return alert('Agent id should be a simple slug (letters, digits, - or _).');
    if (!original && agents.some((a) => a.id === id))
      return alert(`An agent with id "${id}" already exists.`);

    mutate((c) => {
      upsertAgent(c, id, (entry) => {
        if (form.name.trim()) entry.name = form.name.trim();
        else delete entry.name;
        if (form.description.trim()) entry.description = form.description.trim();
        else delete entry.description;

        // blank = inherit from defaults (key removed entirely)
        if (form.workspace.trim()) entry.workspace = form.workspace.trim();
        else delete entry.workspace;

        // Touch only the two model keys this form owns. `model` also carries
        // params, agentRuntime and per-model policy that the UI doesn't show,
        // so replacing or deleting the whole object would silently drop them.
        const fallbacks = form.fallbacks
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean);
        const model = entry.model || {};
        if (form.primary.trim()) model.primary = form.primary.trim();
        else delete model.primary;
        if (fallbacks.length) model.fallbacks = fallbacks;
        else delete model.fallbacks;
        if (Object.keys(model).length) entry.model = model;
        else delete entry.model;
      });

      // This org-chart edge is also the native OpenClaw delegation permission.
      setManager(c, id, form.managerId);
    });
    setEditing(null);
  };

  const deleteAgent = (agent) => {
    const routes = routesFor(config, agent.id);
    const routeWarning = routes.length
      ? `\n\n${routes.join(', ')} currently route${routes.length === 1 ? 's' : ''} to this agent. Removing it leaves ${routes.length === 1 ? 'that channel' : 'those channels'} unrouted, so incoming messages there won't be answered.`
      : '';
    if (
      !window.confirm(
        `Remove agent "${agent.id}" from the config?\n\nIts workspace folder and session history stay on disk — only the config entry is removed.${routeWarning}`
      )
    )
      return;
    mutate((c) => removeAgent(c, agent.id));
  };

  const setDefaults = (fn) =>
    mutate((c) => {
      c.agents = c.agents || {};
      c.agents.defaults = c.agents.defaults || {};
      fn(c.agents.defaults);
    });

  const aliasRows = Object.entries(defaults.models || {});

  return (
    <>
      <h1 className="page-title">Agents</h1>
      <p className="page-desc">
        Agents are independent AI workers behind one Gateway. Each one resolves its settings in two
        steps: <b>its own overrides</b> win, and anything left blank is <b>inherited from
        defaults</b> — the badges below show which is which.
      </p>

      {legacy && (
        <Callout kind="warn">
          This config still uses the retired <code>agents.list</code> array. OpenClaw replaced it
          with <code>agents.entries</code>, and editing agents here is disabled until it's
          migrated — writing the new shape alongside the old one would leave both keys in the
          file. Run <code>openclaw doctor --fix</code> in a terminal, then reload. Doctor also
          converts the old <code>default: true</code> marker into real channel routing, which a
          rename alone can't do.
        </Callout>
      )}

      <Learn title="Defaults vs. overrides — how inheritance works">
        <p>
          <code>agents.defaults</code> is the template every agent starts from. Each key under{' '}
          <code>agents.entries</code> is an agent id, and the entry itself only needs the fields
          it wants to override; anything it doesn't set (workspace, model…) falls through to the
          defaults. This keeps the config small: change the default model once, and every
          non-overriding agent follows.
        </p>
        <ul>
          <li>
            <b>Workspace</b> — the agent's home folder. It's the agent's persistent memory
            (notes, files, <code>AGENTS.md</code> instructions) and the sandbox where its tools
            run. Give each agent its own workspace so they don't share memory.
          </li>
          <li>
            <b>Primary model</b> — the model used for every turn, as{' '}
            <code>provider/model-id</code>.
          </li>
          <li>
            <b>Fallbacks</b> — tried in order when the primary fails (rate limit, outage). A
            cheap, reliable fallback keeps your assistant responsive.
          </li>
          <li>
            <b>Aliases</b> — short names for models, so in chat you can say{' '}
            <code>/model pro</code> instead of the full id.
          </li>
        </ul>
      </Learn>

      <Section
        title="Shared defaults"
        subtitle="Every agent inherits these unless it overrides them. Edits here affect all inheriting agents at once."
      >
        <div className="grid-2">
          <Field label="Default workspace" hint="Base folder for agents that don't set their own.">
            <input
              type="text"
              value={defaults.workspace || ''}
              onChange={(e) => setDefaults((d) => (d.workspace = e.target.value))}
            />
          </Field>
          <Field label="Default primary model" hint="Used by every agent without its own model.">
            <input
              type="text"
              list="model-suggestions"
              value={defaults.model?.primary || ''}
              onChange={(e) =>
                setDefaults((d) => {
                  d.model = d.model || {};
                  d.model.primary = e.target.value;
                })
              }
            />
          </Field>
        </div>
        <Field
          label="Default fallback models"
          hint="One per line, tried top to bottom when the primary model errors out."
        >
          <textarea
            rows={2}
            value={(defaults.model?.fallbacks || []).join('\n')}
            onChange={(e) =>
              setDefaults((d) => {
                d.model = d.model || {};
                const arr = e.target.value.split('\n').map((s) => s.trim()).filter(Boolean);
                if (arr.length) d.model.fallbacks = arr;
                else delete d.model.fallbacks;
              })
            }
          />
        </Field>

        <Field
          label="Model aliases"
          hint={
            <>
              Short names usable anywhere a model is referenced (e.g. in chat:{' '}
              <code>/model flash</code>).
            </>
          }
        >
          {aliasRows.map(([modelId, meta]) => (
            <div className="alias-row" key={modelId}>
              <input type="text" value={modelId} disabled />
              <input
                type="text"
                placeholder="alias"
                value={meta?.alias || ''}
                onChange={(e) =>
                  setDefaults((d) => {
                    d.models[modelId] = { ...d.models[modelId], alias: e.target.value };
                  })
                }
              />
              <button
                className="btn sm danger"
                title="Remove alias"
                onClick={() => setDefaults((d) => delete d.models[modelId])}
              >
                ✕
              </button>
            </div>
          ))}
          <AliasAdder
            suggestions={modelSuggestions}
            onAdd={(modelId, alias) =>
              setDefaults((d) => {
                d.models = d.models || {};
                d.models[modelId] = alias ? { alias } : {};
              })
            }
          />
        </Field>
      </Section>

      <Section
        title={`Your agents (${agents.length})`}
        subtitle="The badge on each card shows which channels route to that agent. Messages from a channel with no binding aren't answered by anyone."
      >
        <div className="agent-grid">
          {agents.map((a) => {
            const model = a.model?.primary || defaults.model?.primary;
            const workspace = a.workspace || defaults.workspace;
            const routes = routesFor(config, a.id);
            return (
              <div key={a.id} className="agent-card">
                <div className="head">
                  <span className="aname">
                    🤖 {a.name || a.id}
                    {a.name && <span className="agent-id">{a.id}</span>}
                  </span>
                  <RouteBadges channels={routes} />
                </div>
                <div className="prop">
                  <span className="pk">role</span>
                  <span className="pv" title={a.description}>
                    {a.description || '—'}
                  </span>
                </div>
                <div className="prop">
                  <span className="pk">model</span>
                  <span className="pv" title={model}>
                    {model || '—'}
                  </span>
                  <InheritBadge overridden={!!a.model?.primary} />
                </div>
                <div className="prop">
                  <span className="pk">workspace</span>
                  <span className="pv" title={workspace}>
                    {workspace || '—'}
                  </span>
                  <InheritBadge overridden={!!a.workspace} />
                </div>
                <div className="prop">
                  <span className="pk">fallbacks</span>
                  <span className="pv">
                    {(a.model?.fallbacks || defaults.model?.fallbacks || []).length || 'none'}
                  </span>
                  <InheritBadge overridden={!!a.model?.fallbacks} />
                </div>
                <div className="actions">
                  <button
                    className="btn sm"
                    disabled={legacy}
                    title={legacy ? 'Run openclaw doctor --fix first' : undefined}
                    onClick={() => openEditor(a)}
                  >
                    Edit
                  </button>
                  <button
                    className="btn sm danger"
                    disabled={legacy || agents.length === 1}
                    title={
                      legacy
                        ? 'Run openclaw doctor --fix first'
                        : agents.length === 1
                          ? 'You need at least one agent'
                          : undefined
                    }
                    onClick={() => deleteAgent(a)}
                  >
                    Delete
                  </button>
                </div>
              </div>
            );
          })}
          {!legacy && (
            <div className="agent-card new" onClick={() => openEditor(null)}>
              ＋ New agent
            </div>
          )}
        </div>
      </Section>

      <Section
        title="Organization chart"
        subtitle="Manager → direct-report links also grant the manager permission to delegate tasks to those agents."
      >
        <OrgChart agents={agents} onEdit={openEditor} disabled={legacy} />
      </Section>

      <datalist id="model-suggestions">
        {modelSuggestions.map((m) => (
          <option key={m} value={m} />
        ))}
      </datalist>

      {editing && (
        <Modal
          title={
            editing.original
              ? `Edit agent “${editing.original.name || editing.original.id}”`
              : 'New agent'
          }
          onClose={() => setEditing(null)}
          footer={
            <>
              <button className="btn" onClick={() => setEditing(null)}>
                Cancel
              </button>
              <button className="btn primary" onClick={saveAgent}>
                {editing.original ? 'Update' : 'Create'} (review before saving)
              </button>
            </>
          }
        >
          <Callout kind="info">
            Nothing is written yet — this only edits the draft. You'll review a diff before
            anything touches <code>openclaw.json</code>.
          </Callout>
          <Field
            label="Agent id"
            hint="A stable slug used for routing, CLI commands, sessions, and logs. It cannot be changed after creation."
          >
            <input
              type="text"
              placeholder="e.g. research"
              value={editing.form.id}
              disabled={!!editing.original}
              onChange={(e) => setEditing((s) => ({ ...s, form: { ...s.form, id: e.target.value } }))}
            />
          </Field>
          <Field
            label="Agent name"
            hint="The editable, human-friendly name shown in the UI and used by OpenClaw as this agent's display identity."
          >
            <input
              type="text"
              placeholder="e.g. Atlas, Research Assistant"
              value={editing.form.name}
              onChange={(e) =>
                setEditing((s) => ({ ...s, form: { ...s.form, name: e.target.value } }))
              }
            />
          </Field>
          <Field
            label="Role / title"
            hint="A short company-style title or responsibility shown in the organization chart."
          >
            <input
              type="text"
              placeholder="e.g. CEO, Research Lead, Finance Analyst"
              value={editing.form.description}
              onChange={(e) =>
                setEditing((s) => ({ ...s, form: { ...s.form, description: e.target.value } }))
              }
            />
          </Field>
          <Field
            label="Reports to"
            hint="Choose this agent's manager. OpenClaw will allow that manager to delegate work to this agent."
          >
            <select
              value={editing.form.managerId}
              onChange={(e) =>
                setEditing((s) => ({ ...s, form: { ...s.form, managerId: e.target.value } }))
              }
            >
              <option value="">No manager (top level)</option>
              {agents
                .filter(
                  (agent) =>
                    agent.id !== editing.form.id &&
                    !createsCycle(editing.form.id, agent.id, agents)
                )
                .map((agent) => (
                  <option key={agent.id} value={agent.id}>
                    {agent.name || agent.id}
                    {agent.name ? ` (${agent.id})` : ''}
                  </option>
                ))}
            </select>
          </Field>
          {editing.original && (
            <Field
              label="Routing"
              hint="Which channels reach this agent. OpenClaw no longer has a catch-all default agent, so routing is set per channel on the Channels page."
            >
              <div className="row">
                {routesFor(config, editing.original.id).length ? (
                  <span>
                    Reached from{' '}
                    <b>{routesFor(config, editing.original.id).join(', ')}</b>.
                  </span>
                ) : (
                  <span className="muted">
                    Not routed from any channel — this agent only answers delegation from
                    another agent, and the Chat console.
                  </span>
                )}
                <button
                  className="btn sm"
                  style={{ marginLeft: 'auto' }}
                  onClick={() => {
                    setEditing(null);
                    go('channels');
                  }}
                >
                  Edit routing →
                </button>
              </div>
            </Field>
          )}
          <Field
            label="Workspace"
            hint={
              <>
                Leave blank to inherit <code>{defaults.workspace || 'the default workspace'}</code>.
                Tip: give each agent its own folder, e.g.{' '}
                <code>~/.openclaw/workspace-{editing.form.id || '<id>'}</code>, so agents keep
                separate memory.
              </>
            }
          >
            <input
              type="text"
              placeholder="(inherit from defaults)"
              value={editing.form.workspace}
              onChange={(e) =>
                setEditing((s) => ({ ...s, form: { ...s.form, workspace: e.target.value } }))
              }
            />
          </Field>
          <Field
            label="Primary model"
            hint={
              <>
                Format <code>provider/model-id</code>. Leave blank to inherit{' '}
                <code>{defaults.model?.primary || 'the default model'}</code>.
              </>
            }
          >
            <input
              type="text"
              list="model-suggestions"
              placeholder="(inherit from defaults)"
              value={editing.form.primary}
              onChange={(e) =>
                setEditing((s) => ({ ...s, form: { ...s.form, primary: e.target.value } }))
              }
            />
          </Field>
          <Field
            label="Fallback models"
            hint="One per line. Tried in order when the primary fails — leave empty to inherit."
          >
            <textarea
              rows={3}
              placeholder="(inherit from defaults)"
              value={editing.form.fallbacks}
              onChange={(e) =>
                setEditing((s) => ({ ...s, form: { ...s.form, fallbacks: e.target.value } }))
              }
            />
          </Field>
        </Modal>
      )}
    </>
  );
}

function OrgChart({ agents, onEdit, disabled }) {
  if (!agents.length) {
    return <Callout kind="info">Create an agent to start building your organization.</Callout>;
  }

  const knownIds = new Set(agents.map((agent) => agent.id));
  const parentById = new Map();
  const duplicateReports = new Set();
  agents.forEach((manager) => {
    (manager.subagents?.allowAgents || []).forEach((reportId) => {
      if (reportId === '*' || !knownIds.has(reportId)) return;
      if (parentById.has(reportId)) duplicateReports.add(reportId);
      else parentById.set(reportId, manager.id);
    });
  });

  const childrenById = new Map(agents.map((agent) => [agent.id, []]));
  parentById.forEach((managerId, reportId) => childrenById.get(managerId)?.push(reportId));
  const roots = agents.filter((agent) => !parentById.has(agent.id));
  const rendered = new Set();

  const renderNode = (agent, ancestry = new Set()) => {
    if (!agent || ancestry.has(agent.id)) return null;
    rendered.add(agent.id);
    const nextAncestry = new Set(ancestry).add(agent.id);
    const reports = (childrenById.get(agent.id) || [])
      .map((id) => agents.find((candidate) => candidate.id === id))
      .filter(Boolean);
    return (
      <li key={agent.id}>
        <button className="org-person" disabled={disabled} onClick={() => onEdit(agent)}>
          <span className="org-name">{agent.name || agent.id}</span>
          <span className="org-id">{agent.id}</span>
          <span className="org-role">{agent.description || 'Agent'}</span>
          {reports.length > 0 && (
            <span className="org-reports">
              {reports.length} direct report{reports.length === 1 ? '' : 's'}
            </span>
          )}
        </button>
        {reports.length > 0 && <ul>{reports.map((report) => renderNode(report, nextAncestry))}</ul>}
      </li>
    );
  };

  const trees = roots.map((root) => renderNode(root));
  const disconnected = agents.filter((agent) => !rendered.has(agent.id));

  return (
    <>
      {duplicateReports.size > 0 && (
        <Callout kind="warn">
          Some agents have multiple configured managers. The chart shows the first manager for:{' '}
          <code>{[...duplicateReports].join(', ')}</code>.
        </Callout>
      )}
      <div className="org-chart">
        <ul>{trees}</ul>
        {disconnected.length > 0 && (
          <div className="org-unplaced">
            <span className="muted">Unplaced or cyclic agents:</span>
            {disconnected.map((agent) => (
              <button key={agent.id} className="btn sm" onClick={() => onEdit(agent)}>
                {agent.name || agent.id}
              </button>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

function AliasAdder({ suggestions, onAdd }) {
  const [modelId, setModelId] = useState('');
  const [alias, setAlias] = useState('');
  return (
    <div className="alias-row">
      <input
        type="text"
        list="model-suggestions"
        placeholder="provider/model-id"
        value={modelId}
        onChange={(e) => setModelId(e.target.value)}
      />
      <input type="text" placeholder="alias" value={alias} onChange={(e) => setAlias(e.target.value)} />
      <button
        className="btn sm"
        title="Add model alias"
        disabled={!modelId.trim()}
        onClick={() => {
          onAdd(modelId.trim(), alias.trim());
          setModelId('');
          setAlias('');
        }}
      >
        ＋
      </button>
    </div>
  );
}
