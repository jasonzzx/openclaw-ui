# Improvement opportunities

The project is now aligned with OpenClaw `2026.9.2`. The items below are suggested
next steps, ordered by likely user value.

## High priority

1. **Drive forms from OpenClaw's config schema.** The hand-written editors cover only a
   subset of a fast-moving schema. Fetching `openclaw gateway config.schema` and rendering
   supported fields from its metadata would reduce release-by-release maintenance and
   preserve unfamiliar plugin settings.
2. **Add automated compatibility tests.** Generate representative configs, validate them
   with the pinned CLI, and test the JSON returned by `gateway status` and `agent`. Run the
   suite against both the pinned stable release and OpenClaw's `extended-stable` tag.
3. **Use CLI operations for secret-bearing channel setup.** The Telegram editor currently
   stores a bot token directly in `openclaw.json`. Prefer OpenClaw's credential/SecretRef
   flows and keep the UI config API from returning secrets to the browser.
4. **Enforce validation on apply, not only preview.** The server should validate the exact
   payload again inside the write request so a caller cannot bypass the preview endpoint.

## Medium priority

5. **Expose update and compatibility health.** Compare the pinned version, detected CLI
   version, and npm stable/extended-stable channels; show release notes and a clear,
   user-confirmed update path.
6. **Replace port probing with Gateway health checks.** A listening TCP port does not prove
   that the OpenClaw Gateway is healthy. Use `gateway status --json --require-rpc` and surface
   its capability, config-audit, and plugin-version-drift details. (Partly done: status now
   probes when the port is up, which is what supplies the running Gateway's version.)
7. **Support richer routing.** Add account-, peer-, guild-, and role-level route matching,
   preserve binding order, and display the newer persistent ACP binding type without editing
   it accidentally.
8. **Improve plugin management.** Read installed/available plugin data from the CLI instead
   of treating `plugins.entries` as installation state. Separate install, enable, configure,
   update, and uninstall actions.

## Engineering and UX

9. **Add server and component tests.** Cover atomic writes, backup restore, mtime conflicts,
   CLI discovery, malformed CLI output, route editing, and preservation of unknown fields.
10. **Add structured error reporting.** Return stable error codes from the API, redact
    secrets from CLI stderr, and provide copyable diagnostics with the OpenClaw/UI versions.
11. **Make accessibility a release gate.** Add keyboard navigation, visible focus states,
    semantic dialog behavior, screen-reader labels, and automated contrast checks.
12. **Add import/export and recovery tools.** Offer a redacted support bundle, config
    download/upload with validation, backup retention controls, and a guided `doctor` report.
