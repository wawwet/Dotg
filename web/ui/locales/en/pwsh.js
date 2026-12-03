// pwsh · en
export default {
  unknownReason: "unknown reason",
  privateSuffix: " (app-managed)",
  progress: {
    waiting: "Preparing",
    downloading: "Downloading {received} / {total} MB{pct}",
    pct: " ({n}%)",
    extracting: "Extracting",
    verifying: "Verifying the signature",
    testing: "Test run",
    done: "Installed",
    failed: "Not installed: {error}",
  },
  found: "PowerShell {version}{private} detected. The agent switches to it when idle",
  notFound: "No working PowerShell 7 detected yet",
  notFoundInstalling: "No working PowerShell 7 yet; installing one for the agent",
  reinstalling: "Reinstalling PowerShell 7…",
  installing: "Installing PowerShell 7…",
  using: "The agent uses PowerShell {version}",
  modeSystem: "Switched back to the system default. Takes effect when the agent is idle",
  modePrivate: "Switched to the app-managed PowerShell 7",
};
