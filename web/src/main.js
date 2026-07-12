import { Clerk } from "@clerk/clerk-js";
import { ClerkUI } from "@clerk/ui/entry";
import "./styles.css";
import "./operator.css";
import "./a11y.css";

const demoUrl = import.meta.env.VITE_CONSTELLA_DEMO_URL || "https://marvelous-porpoise-859.convex.site/reels/hermes-1783849165258-07b8e1ea-v1";
const telegramUrl = import.meta.env.VITE_TELEGRAM_URL || "https://t.me/mayankcrewbot";
const operationsUrl = import.meta.env.VITE_CONSTELLA_OPERATIONS_URL || "https://marvelous-porpoise-859.convex.site/api/operations";
const publishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;

document.querySelectorAll("[data-demo-link]").forEach((link) => link.setAttribute("href", demoUrl));
document.querySelectorAll("[data-telegram-link]").forEach((link) => link.setAttribute("href", telegramUrl));

const signInButton = document.getElementById("sign-in-button");
const getStartedButton = document.getElementById("get-started-button");
const finalSignupButton = document.getElementById("final-signup-button");
const profileButton = document.getElementById("profile-button");
const userButton = document.getElementById("user-button");
const workspace = document.getElementById("workspace");
const toast = document.getElementById("auth-toast");
const opsLoading = document.getElementById("ops-loading");
const opsError = document.getElementById("ops-error");
const opsFreshness = document.getElementById("ops-freshness");
let operationsSnapshot = null;
let operationsLoaded = false;
let currentClerkUser = null;
let operatorToken = window.sessionStorage.getItem("constella_operator_token") || "";
let operatorActionBusy = false;

const appearance = {
  variables: {
    colorPrimary: "#2563FF",
    colorText: "#0B132B",
    colorBackground: "#F7F8FA",
    borderRadius: "1rem",
    fontFamily: "Inter, sans-serif",
  },
};

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("toast-visible");
  window.setTimeout(() => toast.classList.remove("toast-visible"), 3600);
}

function configureAuthUnavailable(message) {
  document.documentElement.dataset.clerk = "unavailable";
  [signInButton, getStartedButton, finalSignupButton].forEach((button) => {
    button.addEventListener("click", () => showToast(message));
  });
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

function formatWhen(timestamp) {
  if (!timestamp) return "Not yet";
  const delta = Date.now() - timestamp;
  if (delta >= 0 && delta < 60_000) return "just now";
  if (delta >= 0 && delta < 3_600_000) return `${Math.floor(delta / 60_000)}m ago`;
  if (delta >= 0 && delta < 86_400_000) return `${Math.floor(delta / 3_600_000)}h ago`;
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(timestamp);
}

function formatDuration(ms) {
  if (ms === null || ms === undefined) return "—";
  if (ms < 60_000) return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`;
  if (ms < 3_600_000) return `${Math.round(ms / 60_000)}m`;
  return `${(ms / 3_600_000).toFixed(1)}h`;
}

function formatBytes(bytes) {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / (1024 ** index)).toFixed(index ? 1 : 0)} ${units[index]}`;
}

function statusLabel(value) {
  return String(value || "unknown").replaceAll("_", " ");
}

function statusClass(value) {
  return String(value || "unknown").replace(/[^a-z0-9_-]/gi, "-");
}

function ensureOperatorToken() {
  if (operatorToken) return operatorToken;
  const entered = window.prompt("Enter the Constella operator access code. It stays in this browser tab only.");
  if (!entered?.trim()) return "";
  operatorToken = entered.trim();
  window.sessionStorage.setItem("constella_operator_token", operatorToken);
  document.documentElement.dataset.operator = "unlocked";
  return operatorToken;
}

async function performOperatorAction(payload, successMessage) {
  if (operatorActionBusy) return;
  const token = ensureOperatorToken();
  if (!token) return;
  operatorActionBusy = true;
  document.documentElement.dataset.operatorBusy = "true";
  try {
    const response = await fetch(operationsUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-constella-operator-token": token,
      },
      body: JSON.stringify({ ...payload, actor: currentClerkUser?.id || "clerk-operator" }),
    });
    const result = await response.json().catch(() => ({}));
    if (response.status === 401) {
      operatorToken = "";
      window.sessionStorage.removeItem("constella_operator_token");
      document.documentElement.dataset.operator = "locked";
      throw new Error("That access code was not accepted. Try the current demo code.");
    }
    if (!response.ok) throw new Error(result.error || `Action failed with HTTP ${response.status}`);
    operationsLoaded = false;
    await loadOperations(true);
    showToast(successMessage);
  } catch (error) {
    console.error("Constella operator action failed", error);
    showToast(error.message || "The management action could not be completed.");
  } finally {
    operatorActionBusy = false;
    delete document.documentElement.dataset.operatorBusy;
  }
}

function editAgentBrief(agent) {
  const dialog = document.getElementById("ops-agent-dialog");
  dialog.querySelector("[data-dialog-agent-name]").textContent = agent.name;
  dialog.querySelector("textarea").value = agent.operatingBrief;
  dialog.dataset.agentId = agent.id;
  dialog.showModal();
}

function openOpsTab(name) {
  document.querySelectorAll("[data-ops-tab]").forEach((button) => {
    const active = button.dataset.opsTab === name;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-selected", String(active));
  });
  document.querySelectorAll("[data-ops-panel]").forEach((panel) => {
    panel.hidden = panel.dataset.opsPanel !== name;
  });
}

function runMarkup(run) {
  const publicationBase = operationsUrl.replace(/\/api\/operations.*$/, "");
  const publication = run.publicationSlug
    ? `<a class="ops-row-link" href="${publicationBase}/reels/${encodeURIComponent(run.publicationSlug)}" target="_blank" rel="noreferrer">Open publication ↗</a>`
    : run.status === "awaiting_approval"
      ? `<a class="ops-row-link ops-row-link-attention" href="${telegramUrl}" target="_blank" rel="noreferrer">Review in Telegram ↗</a>`
      : `<span class="ops-row-muted">Updated ${formatWhen(run.updatedAt)}</span>`;
  const request = run.pendingRequest
    ? `<div class="ops-run-request"><strong>Evidence requested:</strong> ${escapeHtml(run.pendingRequest.prompt)}</div>`
    : "";
  return `<article class="ops-run-row">
    <div class="ops-run-state"><span class="ops-status ops-status-${statusClass(run.status)}"><i></i>${escapeHtml(statusLabel(run.status))}</span><small>state v${run.stateVersion}</small></div>
    <div class="ops-run-body"><strong>${escapeHtml(run.title)}</strong><span>${escapeHtml(run.angle || run.runKey)}</span>${request}</div>
    <div class="ops-run-evidence"><strong>${run.journalCount}</strong><small>journal</small></div>
    <div class="ops-run-evidence"><strong>${run.evidenceCount}</strong><small>evidence</small></div>
    <div class="ops-run-version"><strong>v${run.artifactVersion}</strong><small>artifact</small></div>
    <div class="ops-run-action">${publication}</div>
  </article>`;
}

function renderRuns() {
  if (!operationsSnapshot) return;
  const filter = document.getElementById("ops-run-filter").value;
  const terminal = new Set(["published", "failed", "cancelled"]);
  const filtered = operationsSnapshot.runs.filter((run) => {
    if (filter === "all") return true;
    if (filter === "active") return !terminal.has(run.status);
    return run.status === filter;
  });
  const empty = `<div class="ops-empty"><strong>No matching runs</strong><span>Change the filter or start a new goal in Telegram.</span></div>`;
  document.getElementById("ops-run-list").innerHTML = filtered.length ? filtered.map(runMarkup).join("") : empty;
  document.getElementById("ops-run-preview").innerHTML = operationsSnapshot.runs.length
    ? operationsSnapshot.runs.slice(0, 4).map(runMarkup).join("")
    : empty;
}

function renderOperations(snapshot) {
  operationsSnapshot = snapshot;
  const summary = snapshot.summary;
  document.getElementById("ops-run-count").textContent = summary.runs;
  document.getElementById("ops-journal-count").textContent = summary.journalEvents;
  document.getElementById("ops-artifact-count").textContent = snapshot.artifacts.length;
  opsFreshness.innerHTML = `<i></i> Live · synced ${formatWhen(snapshot.generatedAt)}`;
  opsFreshness.classList.add("is-live");

  const stats = [
    [summary.activeRuns, "Active runs", summary.pendingApprovals ? `${summary.pendingApprovals} needs approval` : "Nothing blocked"],
    [summary.journalEvents, "Journal events", "Durable memory"],
    [summary.approvedArtifacts, "Approvals", "Immutable decisions"],
    [summary.publications, "Publications", "Delivered output"],
  ];
  document.getElementById("ops-stat-grid").innerHTML = stats.map(([value, label, detail]) =>
    `<article class="ops-stat"><strong>${value}</strong><span>${label}</span><small>${detail}</small></article>`,
  ).join("");

  document.getElementById("ops-agent-list").innerHTML = snapshot.agents.map((agent) => `
    <div class="ops-agent">
      <span class="ops-agent-avatar ops-agent-${statusClass(agent.status)}">${escapeHtml(agent.name.slice(0, 1))}</span>
      <div class="ops-agent-identity"><strong>${escapeHtml(agent.name)}</strong><span>${escapeHtml(agent.role)}</span><small title="${escapeHtml(agent.operatingBrief)}">Brief v${agent.configVersion}: ${escapeHtml(agent.operatingBrief)}</small></div>
      <div class="ops-agent-detail"><span class="ops-status ops-status-${statusClass(agent.status)}"><i></i>${escapeHtml(agent.status)}</span><small>Runtime: ${escapeHtml(agent.runtimeStatus)} · ${escapeHtml(agent.detail)}</small></div>
      <div class="ops-agent-controls"><button type="button" data-agent-edit="${escapeHtml(agent.id)}">Edit brief</button><button class="${agent.status === "paused" ? "is-resume" : ""}" type="button" data-agent-toggle="${escapeHtml(agent.id)}">${agent.status === "paused" ? "Resume" : "Pause"}</button></div>
    </div>`).join("");

  const pending = snapshot.runs.filter((run) => run.status === "awaiting_approval");
  const latestApproval = snapshot.approvals[0];
  document.getElementById("ops-approval-inbox").innerHTML = pending.length
    ? pending.map((run) => {
      const artifact = snapshot.artifacts.find((candidate) => candidate.runId === run.id);
      return `<div class="ops-approval-item"><span class="ops-attention-icon">!</span><div><strong>${escapeHtml(run.title)}</strong><small>Artifact v${run.artifactVersion} · exact-version decision required</small>${artifact?.mediaUrl ? `<a href="${escapeHtml(artifact.mediaUrl)}" target="_blank" rel="noreferrer">Review output ↗</a>` : ""}<div class="ops-review-actions"><button type="button" data-artifact-review="approve" data-run-id="${escapeHtml(run.id)}">Approve v${run.artifactVersion}</button><button type="button" data-artifact-review="request_changes" data-run-id="${escapeHtml(run.id)}">Request changes</button></div></div></div>`;
    }).join("")
    : `<div class="ops-approval-clear"><span>✓</span><strong>Inbox clear</strong><small>${latestApproval ? `Last approval ${formatWhen(latestApproval.approvedAt)} via ${escapeHtml(latestApproval.channel)}` : "No artifact is waiting for a decision"}</small></div>`;

  const telemetry = snapshot.telemetry;
  const measures = [
    [formatDuration(telemetry.averagePublishedCycleMs), "Average publish cycle", "created → delivered"],
    [formatDuration(telemetry.latestRunElapsedMs), "Latest run latency", "observed durable transitions"],
    [telemetry.narrationCharacters.toLocaleString(), "Narration characters", "ElevenLabs cost unit"],
    [formatDuration(telemetry.renderedDurationMs), "Rendered video", "HyperFrames output duration"],
    [formatBytes(telemetry.storedBytes), "Stored evidence", "Convex asset bytes"],
    [telemetry.approvalRate === null ? "—" : `${Math.round(telemetry.approvalRate * 100)}%`, "Approval coverage", "approved / versioned renders"],
  ];
  document.getElementById("ops-telemetry-grid").innerHTML = measures.map(([value, label, detail]) =>
    `<div class="ops-measure"><strong>${value}</strong><span>${label}</span><small>${detail}</small></div>`,
  ).join("");

  renderRuns();
  document.getElementById("ops-journal-list").innerHTML = snapshot.journal.length
    ? snapshot.journal.map((event) => `<article class="ops-event"><span class="ops-event-dot"></span><div class="ops-event-time">${formatWhen(event.occurredAt)}<small>${escapeHtml(event.source)}</small></div><div class="ops-event-body"><span>${escapeHtml(statusLabel(event.kind))}</span><strong>${escapeHtml(event.summary)}</strong>${event.details ? `<p>${escapeHtml(event.details)}</p>` : ""}</div></article>`).join("")
    : `<div class="ops-empty"><strong>No journal events yet</strong><span>Send a milestone to Logbook in Telegram.</span></div>`;

  const publications = new Map(snapshot.publications.map((item) => [item.runId, item]));
  const approvals = new Map(snapshot.approvals.map((item) => [item.runId, item]));
  const publicationBase = operationsUrl.replace(/\/api\/operations.*$/, "");
  document.getElementById("ops-artifact-list").innerHTML = snapshot.artifacts.length
    ? snapshot.artifacts.map((artifact) => {
      const publication = publications.get(artifact.runId);
      const approval = approvals.get(artifact.runId);
      const target = publication ? `${publicationBase}/reels/${encodeURIComponent(publication.slug)}` : artifact.mediaUrl;
      return `<article class="ops-artifact">
        <div class="ops-artifact-preview">${artifact.mediaUrl ? `<video src="${escapeHtml(artifact.mediaUrl)}" muted preload="metadata"></video>` : `<span>CONSTELLA</span>`}<div>v${artifact.artifactVersion ?? "—"}</div></div>
        <div class="ops-artifact-body"><span class="ops-status ${approval ? "ops-status-published" : "ops-status-awaiting_approval"}"><i></i>${approval ? "approved" : "unapproved"}</span><strong>${publication ? escapeHtml(publication.title) : escapeHtml(statusLabel(artifact.kind))}</strong><small>${artifact.width || "—"}×${artifact.height || "—"} · ${formatDuration(artifact.durationMs)} · ${formatBytes(artifact.sizeBytes)}</small>${target ? `<a href="${escapeHtml(target)}" target="_blank" rel="noreferrer">${publication ? "Open publication" : "Inspect asset"} ↗</a>` : ""}</div>
      </article>`;
    }).join("")
    : `<div class="ops-empty"><strong>No rendered artifacts yet</strong><span>Correspondent creates one after it has enough evidence.</span></div>`;
}

async function loadOperations(force = false) {
  if (operationsLoaded && !force) return;
  opsLoading.hidden = false;
  opsError.hidden = true;
  document.querySelectorAll(".ops-panel").forEach((panel) => panel.classList.add("is-loading"));
  try {
    const response = await fetch(operationsUrl, { cache: "no-store", headers: { accept: "application/json" } });
    if (!response.ok) throw new Error(`Convex returned HTTP ${response.status}`);
    const snapshot = await response.json();
    if (!snapshot?.summary || !Array.isArray(snapshot.runs)) throw new Error("Invalid operations snapshot");
    renderOperations(snapshot);
    operationsLoaded = true;
    opsLoading.hidden = true;
    document.querySelectorAll(".ops-panel").forEach((panel) => panel.classList.remove("is-loading"));
  } catch (error) {
    console.error("Constella operations load failed", error);
    opsLoading.hidden = true;
    opsError.hidden = false;
    document.getElementById("ops-error-message").textContent = error.message || "Try refreshing.";
    opsFreshness.innerHTML = "<i></i> Data unavailable";
  }
}

document.querySelectorAll("[data-ops-tab]").forEach((button) => button.addEventListener("click", () => openOpsTab(button.dataset.opsTab)));
document.querySelectorAll("[data-open-tab]").forEach((button) => button.addEventListener("click", () => openOpsTab(button.dataset.openTab)));
document.getElementById("ops-run-filter").addEventListener("change", renderRuns);
document.getElementById("ops-refresh").addEventListener("click", () => loadOperations(true));
document.getElementById("ops-retry").addEventListener("click", () => loadOperations(true));
document.getElementById("ops-unlock").addEventListener("click", () => {
  if (operatorToken) {
    operatorToken = "";
    window.sessionStorage.removeItem("constella_operator_token");
    document.documentElement.dataset.operator = "locked";
    document.getElementById("ops-unlock").textContent = "Unlock controls";
    showToast("Operator controls locked for this tab.");
    return;
  }
  if (ensureOperatorToken()) {
    document.getElementById("ops-unlock").textContent = "Controls unlocked";
    showToast("Operator code loaded for this browser tab.");
  }
});
document.getElementById("ops-export").addEventListener("click", () => {
  if (!operationsSnapshot) return;
  const blob = new Blob([JSON.stringify(operationsSnapshot, null, 2)], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `constella-operations-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(link.href);
});

const agentDialog = document.createElement("dialog");
agentDialog.id = "ops-agent-dialog";
agentDialog.className = "ops-dialog";
agentDialog.innerHTML = `<form method="dialog"><div class="eyebrow"><span></span> Operating brief</div><h3>Edit <span data-dialog-agent-name>agent</span></h3><p>This brief is persisted in Convex and versioned with the operator identity.</p><label>Instructions<textarea rows="7" minlength="20" maxlength="800" required></textarea></label><div class="ops-dialog-actions"><button class="button button-ghost button-compact" value="cancel">Cancel</button><button class="button button-primary button-compact" id="ops-save-agent" value="default">Save live brief</button></div></form>`;
document.body.append(agentDialog);
agentDialog.addEventListener("close", () => {
  if (agentDialog.returnValue !== "default") return;
  const agent = operationsSnapshot?.agents.find((candidate) => candidate.id === agentDialog.dataset.agentId);
  const operatingBrief = agentDialog.querySelector("textarea").value.trim();
  if (!agent || operatingBrief.length < 20) return;
  performOperatorAction({ action: "agent.update", agentId: agent.id, status: agent.status, operatingBrief }, `${agent.name} brief saved and versioned.`);
});

document.getElementById("ops-agent-list").addEventListener("click", (event) => {
  const edit = event.target.closest("[data-agent-edit]");
  const toggle = event.target.closest("[data-agent-toggle]");
  if (edit) {
    const agent = operationsSnapshot?.agents.find((candidate) => candidate.id === edit.dataset.agentEdit);
    if (agent) editAgentBrief(agent);
  }
  if (toggle) {
    const agent = operationsSnapshot?.agents.find((candidate) => candidate.id === toggle.dataset.agentToggle);
    if (!agent) return;
    const status = agent.status === "paused" ? "running" : "paused";
    performOperatorAction({ action: "agent.update", agentId: agent.id, status, operatingBrief: agent.operatingBrief }, `${agent.name} ${status === "paused" ? "paused" : "resumed"}. The workflow guard is active.`);
  }
});

document.getElementById("ops-approval-inbox").addEventListener("click", (event) => {
  const button = event.target.closest("[data-artifact-review]");
  if (!button) return;
  const decision = button.dataset.artifactReview;
  const label = decision === "approve" ? "Approve this exact artifact version?" : "Send this run back to scripting for changes?";
  if (!window.confirm(label)) return;
  performOperatorAction({ action: "artifact.review", contentRunId: button.dataset.runId, decision }, decision === "approve" ? "Artifact approval persisted in Convex." : "Run returned to Correspondent for changes.");
});

if (!publishableKey) {
  configureAuthUnavailable("Sign-up is temporarily unavailable.");
} else {
  try {
    const clerk = new Clerk(publishableKey);
    await clerk.load({ ui: { ClerkUI } });
    document.documentElement.dataset.clerk = "ready";

    const openSignUp = () => clerk.openSignUp({ appearance });
    signInButton.addEventListener("click", () => clerk.openSignIn({ appearance }));
    getStartedButton.addEventListener("click", () => clerk.user ? workspace.scrollIntoView({ behavior: "smooth" }) : openSignUp());
    finalSignupButton.addEventListener("click", () => clerk.user ? workspace.scrollIntoView({ behavior: "smooth" }) : openSignUp());
    profileButton.addEventListener("click", () => clerk.openUserProfile({ appearance }));

    const syncIdentity = () => {
      const user = clerk.user;
      currentClerkUser = user;
      signInButton.hidden = Boolean(user);
      userButton.replaceChildren();
      if (user) {
        clerk.mountUserButton(userButton, { appearance, showName: false });
        workspace.hidden = false;
        const name = user.firstName || user.username || user.primaryEmailAddress?.emailAddress?.split("@")[0];
        document.getElementById("workspace-greeting").textContent = name ? `Welcome, ${name}.` : "Welcome to Constella.";
        loadOperations();
      } else {
        workspace.hidden = true;
        operationsLoaded = false;
      }
    };

    syncIdentity();
    clerk.addListener(syncIdentity);
  } catch (error) {
    console.error("Constella sign-up initialization failed.", error);
    configureAuthUnavailable("Sign-up is temporarily unavailable. Open Telegram to try the live assistant.");
  }
}

const observer = new IntersectionObserver((entries) => {
  entries.forEach((entry) => entry.isIntersecting && entry.target.classList.add("revealed"));
}, { threshold: 0.12 });
document.querySelectorAll(".feature-card, .process-grid article, .proof-card").forEach((element) => observer.observe(element));
