// src/state.ts
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
var moduleHome = path.dirname(fileURLToPath(import.meta.url));
function statuslineHome() {
  return process.env.COWCODE_STATUSLINE_HOME || moduleHome;
}
function stateDir() {
  return path.join(statuslineHome(), "state");
}
function cacheDir() {
  return path.join(statuslineHome(), "cache");
}
async function canonicalPath(target) {
  try {
    return await fs.realpath(target);
  } catch {
    return path.resolve(target);
  }
}
async function candidateDirs(input) {
  const values = [
    input.workspace?.current_dir,
    input.cwd,
    input.workspace?.project_dir,
    ...input.workspace?.added_dirs ?? []
  ];
  const out = [];
  for (const value of values) {
    if (typeof value !== "string" || !value.trim()) continue;
    const canonical = await canonicalPath(value.trim());
    if (!out.includes(canonical)) out.push(canonical);
  }
  return out;
}
function isWithin(child, parent) {
  if (child === parent) return true;
  const relative = path.relative(parent, child);
  return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
}
function matches(state, candidates) {
  return state.dirs.some(
    (dir) => candidates.some((candidate) => isWithin(candidate, dir) || isWithin(dir, candidate))
  );
}
function parseState(value) {
  if (!value || typeof value !== "object") return null;
  const raw = value;
  if (typeof raw.workflow_id !== "string" || !raw.workflow_id) return null;
  if (typeof raw.server !== "string" || !raw.server) return null;
  if (!Array.isArray(raw.dirs) || raw.dirs.some((dir) => typeof dir !== "string")) return null;
  return {
    workflow_id: raw.workflow_id,
    dirs: raw.dirs,
    server: raw.server,
    auth_required: raw.auth_required === true,
    updated_at: typeof raw.updated_at === "string" ? raw.updated_at : ""
  };
}
async function resolveState(candidates) {
  if (candidates.length === 0) return null;
  let entries;
  try {
    entries = await fs.readdir(stateDir());
  } catch {
    return null;
  }
  const matchesFound = [];
  for (const entry of entries) {
    if (!entry.endsWith(".json")) continue;
    try {
      const raw = await fs.readFile(path.join(stateDir(), entry), "utf8");
      const state = parseState(JSON.parse(raw));
      if (state && matches(state, candidates)) matchesFound.push(state);
    } catch {
    }
  }
  if (matchesFound.length === 0) return null;
  matchesFound.sort((a, b) => Date.parse(b.updated_at || "") - Date.parse(a.updated_at || "") || 0);
  return matchesFound[0] ?? null;
}
async function removeState(workflowID) {
  try {
    await fs.unlink(path.join(stateDir(), `${workflowID}.json`));
  } catch {
  }
}
async function forgetWorkflow(workflowID) {
  await removeState(workflowID);
  try {
    await fs.unlink(path.join(cacheDir(), `${workflowID}.json`));
  } catch {
  }
}
async function readCache(workflowID) {
  try {
    const raw = await fs.readFile(path.join(cacheDir(), `${workflowID}.json`), "utf8");
    const value = JSON.parse(raw);
    if (!value || typeof value.fetched_at !== "number" || !value.board?.workflow?.id) return null;
    value.board.tasks = Array.isArray(value.board.tasks) ? value.board.tasks : [];
    value.board.reviews = Array.isArray(value.board.reviews) ? value.board.reviews : [];
    return value;
  } catch {
    return null;
  }
}
async function writeCache(workflowID, cache) {
  await writeJSONAtomic(path.join(cacheDir(), `${workflowID}.json`), cache);
}
async function writeJSONAtomic(file, value) {
  const dir = path.dirname(file);
  await fs.mkdir(dir, { recursive: true, mode: 448 });
  const temp = path.join(dir, `.${path.basename(file)}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`);
  try {
    await fs.writeFile(temp, JSON.stringify(value), { mode: 384 });
    await fs.rename(temp, file);
  } catch (error) {
    await fs.unlink(temp).catch(() => void 0);
    throw error;
  }
}

// src/fetch.ts
function cacheTTL() {
  const value = Number.parseInt(process.env.COWCODE_STATUSLINE_CACHE_MS ?? "", 10);
  return Number.isFinite(value) && value >= 0 ? value : 1200;
}
function timeoutMS() {
  const value = Number.parseInt(process.env.COWCODE_STATUSLINE_TIMEOUT_MS ?? "", 10);
  return Number.isFinite(value) && value > 0 ? value : 800;
}
function normalizeBoard(value) {
  if (!value || typeof value !== "object") return null;
  const board = value;
  if (!board.workflow || typeof board.workflow.id !== "string") return null;
  return {
    ...board,
    tasks: Array.isArray(board.tasks) ? board.tasks : [],
    reviews: Array.isArray(board.reviews) ? board.reviews : []
  };
}
async function fetchBoard(state) {
  const cached = await readCache(state.workflow_id);
  if (cached && Date.now() - cached.fetched_at < cacheTTL()) {
    return { kind: "ok", board: cached.board, stale: false };
  }
  if (state.auth_required && !process.env.COWCODE_TOKEN) {
    return cached ? { kind: "ok", board: cached.board, stale: true, warning: "auth" } : { kind: "auth" };
  }
  const headers = { Accept: "application/json" };
  if (process.env.COWCODE_TOKEN) {
    headers.Authorization = `Bearer ${process.env.COWCODE_TOKEN}`;
  }
  try {
    const url = new URL(`/v1/workflows/${encodeURIComponent(state.workflow_id)}/board`, state.server);
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMS()) });
    if (response.status === 404) return { kind: "missing" };
    if (!response.ok) throw new Error(`runtime returned ${response.status}`);
    const board = normalizeBoard(await response.json());
    if (!board) throw new Error("invalid workflow board");
    await writeCache(state.workflow_id, { fetched_at: Date.now(), board }).catch(() => void 0);
    return { kind: "ok", board, stale: false };
  } catch {
    return cached ? { kind: "ok", board: cached.board, stale: true, warning: "offline" } : { kind: "offline" };
  }
}

// src/grace.ts
var TERMINAL_STATUSES = /* @__PURE__ */ new Set(["completed", "failed", "cancelled"]);
var DEFAULT_GRACE_MS = 5 * 60 * 1e3;
function graceMS() {
  const value = Number.parseInt(process.env.COWCODE_STATUSLINE_GRACE_MS ?? "", 10);
  return Number.isFinite(value) && value >= 0 ? value : DEFAULT_GRACE_MS;
}
function timestamp(value) {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}
function terminalExpired(board, now = Date.now(), grace = graceMS()) {
  if (!TERMINAL_STATUSES.has(board.workflow.status)) return false;
  const since = timestamp(board.workflow.finished_at) ?? timestamp(board.workflow.updated_at);
  if (since === null) return true;
  return now - since > grace;
}

// src/format.ts
var RESET = "\x1B[0m";
var COLORS = {
  accent: "\x1B[38;2;217;119;87m",
  green: "\x1B[38;2;126;198;153m",
  yellow: "\x1B[38;2;229;192;123m",
  red: "\x1B[38;2;224;108;117m",
  blue: "\x1B[38;2;86;182;194m",
  dim: "\x1B[38;2;139;139;139m"
};
function colorsEnabled() {
  return process.env.NO_COLOR === void 0 && process.env.COWCODE_STATUSLINE_PLAIN !== "1" && process.env.TERM !== "dumb";
}
function paint(text, tone = "plain", bold = false) {
  if (!text) return "";
  if (!colorsEnabled()) return text;
  let prefix = bold ? "\x1B[1m" : "";
  if (tone !== "plain" && tone !== "bold") prefix += COLORS[tone];
  if (!prefix) return text;
  return `${prefix}${text}${RESET}`;
}
function stripAnsi(text) {
  return text.replace(/\x1b\[[0-9;]*m/g, "");
}
function charWidth(codePoint) {
  if (codePoint === 8203 || codePoint === 8204 || codePoint === 8205) return 0;
  if (codePoint === 65038 || codePoint === 65039) return 0;
  if (codePoint >= 768 && codePoint <= 879 || codePoint >= 6832 && codePoint <= 6911 || codePoint >= 7616 && codePoint <= 7679 || codePoint >= 8400 && codePoint <= 8447 || codePoint >= 65056 && codePoint <= 65071) {
    return 0;
  }
  if (codePoint >= 4352 && (codePoint <= 4447 || codePoint === 9001 || codePoint === 9002 || codePoint >= 11904 && codePoint <= 42191 || codePoint >= 44032 && codePoint <= 55203 || codePoint >= 63744 && codePoint <= 64255 || codePoint >= 65040 && codePoint <= 65049 || codePoint >= 65072 && codePoint <= 65135 || codePoint >= 65280 && codePoint <= 65376 || codePoint >= 65504 && codePoint <= 65510 || codePoint >= 127744 && codePoint <= 128591 || codePoint >= 129280 && codePoint <= 129535 || codePoint >= 131072 && codePoint <= 262141)) {
    return 2;
  }
  return 1;
}
function visualWidth(text) {
  let width = 0;
  for (const char of stripAnsi(text)) width += charWidth(char.codePointAt(0) ?? 0);
  return width;
}
function cutToWidth(text, maxWidth) {
  if (maxWidth <= 0) return "";
  let width = 0;
  let out = "";
  for (const char of text) {
    const next = charWidth(char.codePointAt(0) ?? 0);
    if (width + next > maxWidth) break;
    width += next;
    out += char;
  }
  return out;
}
function renderLine(segments, maxWidth) {
  if (maxWidth <= 0) return "";
  const total = segments.reduce((width, segment) => width + visualWidth(segment.text), 0);
  if (total <= maxWidth) {
    return segments.map((segment) => paint(segment.text, segment.tone, segment.bold)).join("") + (colorsEnabled() ? RESET : "");
  }
  const parts = [];
  let remaining = maxWidth - 1;
  for (const segment of segments) {
    const width = visualWidth(segment.text);
    if (width <= remaining) {
      parts.push(paint(segment.text, segment.tone, segment.bold));
      remaining -= width;
      continue;
    }
    const cut = cutToWidth(segment.text, remaining);
    if (cut) parts.push(paint(cut, segment.tone, segment.bold));
    parts.push(paint("\u2026", "dim"));
    remaining = 0;
    break;
  }
  if (remaining > 0) parts.push(paint("\u2026", "dim"));
  return parts.join("") + (colorsEnabled() ? RESET : "");
}
function elapsedSince(start, now) {
  if (!start) return "";
  const timestamp2 = Date.parse(start);
  if (!Number.isFinite(timestamp2)) return "";
  return formatElapsed(Math.max(0, Math.floor((now - timestamp2) / 1e3)));
}
function formatElapsed(seconds) {
  if (seconds < 60) return `0:${String(seconds).padStart(2, "0")}`;
  if (seconds < 3600) {
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  }
  return `${Math.floor(seconds / 3600)}h${String(Math.floor(seconds % 3600 / 60)).padStart(2, "0")}m`;
}
function progressBar(done, total, cells = 8) {
  if (total <= 0) return "";
  const filled = Math.max(0, Math.min(cells, Math.round(done / total * cells)));
  return `${"\u25B0".repeat(filled)}${"\u25B1".repeat(cells - filled)}`;
}
var SPINNER_FRAMES = ["\u280B", "\u2819", "\u2839", "\u2838", "\u283C", "\u2834", "\u2826", "\u2827", "\u2807", "\u280F"];
function spinner(now) {
  return SPINNER_FRAMES[Math.floor(now / 120) % SPINNER_FRAMES.length] ?? "\u280B";
}
function shortId(id) {
  return id.slice(0, 8);
}
function terminalWidth() {
  const columns = Number.parseInt(process.env.COLUMNS ?? "", 10);
  if (Number.isFinite(columns) && columns > 20) {
    return Math.min(Math.max(columns - 2, 40), 110);
  }
  return 78;
}

// src/render.ts
var STAGE_LABELS = {
  designing: "\u6280\u672F\u65B9\u6848",
  reviewing: "\u4E13\u5BB6\u8BC4\u5BA1",
  breaking_down: "\u4EFB\u52A1\u62C6\u89E3",
  implementing: "\u5B9E\u73B0"
};
var STAGE_ORDER = ["designing", "reviewing", "breaking_down", "implementing"];
var STATE_ICONS = {
  done: "\u2713",
  active: "\u25D0",
  paused: "\u275A\u275A",
  failed: "\u2716",
  pending: "\xB7"
};
var STATE_TONES = {
  done: "green",
  active: "accent",
  paused: "yellow",
  failed: "red",
  pending: "dim"
};
function reviewExperts(review) {
  if (!review) return [];
  if (Array.isArray(review.experts)) return review.experts;
  if (typeof review.experts === "string") {
    try {
      const parsed = JSON.parse(review.experts);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}
function latestReview(reviews) {
  let latest;
  for (const review of reviews) {
    if (!latest || review.round >= latest.round) latest = review;
  }
  return latest;
}
function blockers(experts) {
  return experts.reduce(
    (total, expert) => total + (expert.findings ?? []).filter((finding) => finding.severity === "blocker").length,
    0
  );
}
function completedExperts(experts) {
  return experts.filter((expert) => expert.status === "succeeded").length;
}
function taskTotals(tasks) {
  const done = tasks.filter((task) => task.status === "succeeded" || task.status === "skipped").length;
  return {
    total: tasks.length,
    done,
    running: tasks.find((task) => task.status === "running"),
    failed: tasks.some((task) => task.status === "failed" || task.status === "cancelled")
  };
}
function normalizeStage(status) {
  return STAGE_ORDER.find((stage) => stage === status);
}
function inferStage(workflow, tasks, reviews) {
  if (tasks.length > 0) {
    if (tasks.some((task) => ["running", "succeeded", "failed", "cancelled", "skipped"].includes(task.status))) {
      return "implementing";
    }
    return "breaking_down";
  }
  const review = latestReview(reviews);
  if (review?.status === "passed" || review?.status === "revised") return "breaking_down";
  if (reviews.length > 0 || workflow.review_round > 0) return "reviewing";
  return "designing";
}
function baseStage(workflow, tasks, reviews) {
  if (workflow.status === "completed") return "done";
  if (workflow.status === "paused") return normalizeStage(workflow.paused_from) ?? inferStage(workflow, tasks, reviews);
  if (workflow.status === "failed" || workflow.status === "cancelled") {
    return normalizeStage(workflow.paused_from) ?? inferStage(workflow, tasks, reviews);
  }
  return normalizeStage(workflow.status) ?? inferStage(workflow, tasks, reviews);
}
function stageStates(workflow, tasks, review, base) {
  const hasDesign = workflow.design !== void 0 && workflow.design !== null;
  const reviewPassed = review?.status === "passed" || review?.status === "revised";
  const states = {
    designing: "pending",
    reviewing: "pending",
    breaking_down: "pending",
    implementing: "pending"
  };
  if (base === "done") {
    return { designing: "done", reviewing: "done", breaking_down: "done", implementing: "done" };
  }
  const completedThrough = {
    designing: hasDesign || base !== "designing",
    reviewing: reviewPassed || tasks.length > 0 || base === "breaking_down" || base === "implementing",
    breaking_down: tasks.length > 0 && (base === "implementing" || workflow.status === "completed"),
    implementing: false
  };
  for (const stage of STAGE_ORDER) {
    if (stage === base) {
      if (workflow.status === "paused") states[stage] = "paused";
      else if (workflow.status === "failed" || workflow.status === "cancelled") states[stage] = "failed";
      else states[stage] = "active";
    } else if (completedThrough[stage]) {
      states[stage] = "done";
    }
  }
  return states;
}
var PRODUCT_STAGE_LABELS = {
  discovering: "\u9700\u6C42\u7406\u89E3",
  drafting: "\u4EA7\u54C1\u65B9\u6848",
  reviewing: "\u4EA7\u54C1\u8BC4\u5BA1",
  accepting: "\u9700\u6C42\u9A8C\u6536",
  analyzing: "\u6570\u636E\u5206\u6790"
};
function productAction(board) {
  const summary = board.product_summary?.action;
  if (summary === "plan" || summary === "accept" || summary === "analytics") return summary;
  const action = board.workflow.config?.action;
  if (action === "accept" || action === "analytics") return action;
  return "plan";
}
function productStages(action) {
  if (action === "accept") return ["accepting"];
  if (action === "analytics") return ["analyzing"];
  return ["discovering", "drafting", "reviewing"];
}
function productActiveStage(board) {
  const workflow = board.workflow;
  const stages = productStages(productAction(board));
  if (workflow.status === "completed") return "done";
  const from = workflow.status === "paused" || workflow.status === "failed" || workflow.status === "cancelled" ? workflow.paused_from : workflow.status;
  const found = stages.find((stage) => stage === from);
  if (found) return found;
  if (stages.length === 1) return stages[0];
  if (board.product_summary?.has_plan) return "reviewing";
  if (board.product_summary?.has_discovery) return "drafting";
  return "discovering";
}
function productStageStates(board, base) {
  const workflow = board.workflow;
  const stages = productStages(productAction(board));
  const states = {
    discovering: "pending",
    drafting: "pending",
    reviewing: "pending",
    accepting: "pending",
    analyzing: "pending"
  };
  if (base === "done") {
    for (const stage of stages) states[stage] = "done";
    return states;
  }
  const activeIndex = stages.indexOf(base);
  stages.forEach((stage, index) => {
    if (stage === base) {
      if (workflow.status === "paused") states[stage] = "paused";
      else if (workflow.status === "failed" || workflow.status === "cancelled") states[stage] = "failed";
      else states[stage] = "active";
    } else if (index < activeIndex) {
      states[stage] = "done";
    }
  });
  if (board.product_summary?.has_discovery && states.discovering === "pending") states.discovering = "done";
  if (board.product_summary?.has_plan && states.drafting === "pending") states.drafting = "done";
  return states;
}
function productAcceptanceLabel(verdict) {
  switch (verdict) {
    case "pass":
      return { text: "\u901A\u8FC7", tone: "green" };
    case "partial":
      return { text: "\u90E8\u5206\u901A\u8FC7", tone: "yellow" };
    case "fail":
      return { text: "\u672A\u901A\u8FC7", tone: "red" };
    case "not_verifiable":
      return { text: "\u65E0\u6CD5\u9A8C\u6536", tone: "yellow" };
    default:
      return { text: "\u672A\u77E5", tone: "yellow" };
  }
}
function productLineOne(board, review, now, warning) {
  const workflow = board.workflow;
  const summary = board.product_summary;
  const action = productAction(board);
  const base = productActiveStage(board);
  const experts = reviewExperts(review);
  const blockCount = blockers(experts);
  const round = review?.round ?? workflow.review_round ?? 1;
  const maxRounds = workflow.max_review_rounds || 1;
  const line = [];
  if (workflow.status === "completed") {
    if (action === "accept") {
      const verdict = productAcceptanceLabel(summary?.acceptance_verdict);
      line.push({ text: "\u2713 ", tone: "green" }, { text: "\u9700\u6C42\u9A8C\u6536\u5B8C\u6210", tone: "green", bold: true });
      pushSeparator(line);
      line.push({ text: verdict.text, tone: verdict.tone, bold: true });
      if (summary?.acceptance_total) {
        pushSeparator(line);
        line.push({ text: `${summary.acceptance_pass ?? 0}/${summary.acceptance_total} \u901A\u8FC7`, tone: "dim" });
      }
    } else if (action === "analytics") {
      line.push({ text: "\u2713 ", tone: "green" }, { text: "\u6570\u636E\u5206\u6790\u5B8C\u6210", tone: "green", bold: true });
    } else {
      line.push({ text: "\u2713 ", tone: "green" }, { text: "\u4EA7\u54C1\u65B9\u6848\u5DF2\u5B8C\u6210", tone: "green", bold: true });
      const revision = workflow.product_revision ?? 0;
      if (revision > 0) line.push({ text: ` v${revision + 1}`, tone: "dim" });
      if (summary?.discovery_verdict) {
        pushSeparator(line);
        line.push({ text: `\u76F8\u4F3C\u529F\u80FD: ${summary.discovery_verdict}`, tone: "dim" });
      }
    }
    const finished = workflow.finished_at ? Date.parse(workflow.finished_at) : Number.NaN;
    const totalTime = elapsedSince(workflow.created_at, Number.isFinite(finished) ? finished : now);
    if (totalTime) {
      pushSeparator(line);
      line.push({ text: `\u7528\u65F6 ${totalTime}`, tone: "dim" });
    }
  } else if (workflow.status === "paused") {
    line.push({ text: "\u275A\u275A ", tone: "yellow" }, { text: "\u5DF2\u6682\u505C", tone: "yellow", bold: true });
    pushSeparator(line);
    const pausedStage = base === "reviewing" && review?.status === "revising" ? "\u4FEE\u8BA2\u4EA7\u54C1\u65B9\u6848" : base === "done" ? "\u4EA7\u54C1\u5DE5\u4F5C\u6D41" : PRODUCT_STAGE_LABELS[base];
    line.push({ text: pausedStage, tone: "dim" });
    if (base === "reviewing") {
      pushSeparator(line);
      line.push({ text: `\u7B2C ${round}/${maxRounds} \u8F6E`, tone: "dim" });
      if (experts.length > 0) {
        pushSeparator(line);
        pushExpertGlyphs(line, experts);
      }
      pushBlockerCount(line, blockCount);
    }
    pushSeparator(line);
    line.push({ text: pauseReasonLabel(workflow.pause_reason), tone: "yellow" });
  } else if (workflow.status === "failed" || workflow.status === "cancelled") {
    const cancelled = workflow.status === "cancelled";
    line.push({ text: "\u2716 ", tone: "red" }, { text: cancelled ? "\u5DF2\u53D6\u6D88" : "\u5931\u8D25", tone: "red", bold: true });
    if (base !== "done") {
      pushSeparator(line);
      line.push({ text: PRODUCT_STAGE_LABELS[base], tone: "dim" });
    }
    const detail = workflow.error || workflow.pause_detail;
    if (detail) {
      pushSeparator(line);
      line.push({ text: detail, tone: "dim" });
    }
  } else if (workflow.status === "reviewing") {
    if (review?.status === "revising") {
      line.push({ text: "\u25C6 ", tone: "accent" }, { text: "\u4FEE\u8BA2\u4EA7\u54C1\u65B9\u6848", tone: "accent", bold: true });
      if (experts.length > 0) {
        pushSeparator(line);
        pushExpertGlyphs(line, experts);
      }
      pushBlockerCount(line, blockCount);
      pushSpinner(line, now, review.updated_at ?? review.created_at);
    } else {
      line.push({ text: "\u25C6 ", tone: "accent" }, { text: `\u4EA7\u54C1\u8BC4\u5BA1 \u7B2C ${round}/${maxRounds} \u8F6E`, tone: "accent", bold: true });
      if (experts.length > 0) {
        pushSeparator(line);
        pushExpertGlyphs(line, experts);
      }
      pushBlockerCount(line, blockCount);
      pushSpinner(line, now, review?.created_at);
    }
  } else if (workflow.status === "drafting") {
    const revision = workflow.product_revision ?? 0;
    line.push({ text: "\u25C6 ", tone: "accent" }, { text: "\u751F\u6210\u4EA7\u54C1\u65B9\u6848", tone: "accent", bold: true });
    if (revision > 0) line.push({ text: ` v${revision + 1}`, tone: "dim" });
    pushSpinner(line, now, timingStart(board, ["product:plan", "product:revision"]) ?? workflow.updated_at);
  } else if (workflow.status === "discovering") {
    line.push({ text: "\u25C6 ", tone: "accent" }, { text: "\u7406\u89E3\u73B0\u6709\u4EA7\u54C1", tone: "accent", bold: true });
    pushSpinner(line, now, timingStart(board, ["product:discovery"]) ?? workflow.created_at);
  } else if (workflow.status === "accepting") {
    line.push({ text: "\u25C6 ", tone: "accent" }, { text: "\u9700\u6C42\u9A8C\u6536", tone: "accent", bold: true });
    pushSpinner(line, now, timingStart(board, ["product:acceptance"]) ?? workflow.updated_at);
  } else if (workflow.status === "analyzing") {
    line.push({ text: "\u25C6 ", tone: "accent" }, { text: "\u4EA7\u54C1\u6570\u636E\u5206\u6790", tone: "accent", bold: true });
    pushSpinner(line, now, timingStart(board, ["product:analytics"]) ?? workflow.updated_at);
  } else {
    line.push({ text: "\u25C6 ", tone: "accent" }, { text: workflow.status || "\u672A\u77E5\u72B6\u6001", tone: "accent", bold: true });
  }
  if (warning) {
    pushSeparator(line);
    line.push({ text: warning === "auth" ? "\u26A0 \u7F3A\u5C11 token" : "\u26A0 \u79BB\u7EBF", tone: warning === "auth" ? "yellow" : "red" });
  }
  return line;
}
function productLineTwo(board) {
  const workflow = board.workflow;
  const action = productAction(board);
  const stages = productStages(action);
  const base = productActiveStage(board);
  const states = productStageStates(board, base);
  const reached = base === "done" ? stages : stages.slice(0, stages.indexOf(base) + 1);
  const line = [];
  reached.forEach((key, index) => {
    if (index > 0) line.push({ text: "   ", tone: "dim" });
    const state = states[key];
    line.push({ text: `${STATE_ICONS[state]} `, tone: STATE_TONES[state] });
    line.push({ text: PRODUCT_STAGE_LABELS[key], tone: STATE_TONES[state], bold: state === "active" || state === "paused" || state === "failed" });
    if (key === "drafting" && (workflow.product_revision ?? 0) > 0) {
      line.push({ text: ` v${(workflow.product_revision ?? 0) + 1}`, tone: "dim" });
    }
    if (key === "reviewing") {
      const round = latestReview(board.reviews)?.round ?? workflow.review_round;
      if (round > 0) line.push({ text: ` ${round}/${workflow.max_review_rounds || 1}`, tone: "dim" });
    }
  });
  if (action === "plan" && board.product_summary?.has_plan) {
    pushSeparator(line);
    line.push({ text: "PRD \u2713 \u6D41\u7A0B \u2713 \u539F\u578B \u2713", tone: "dim" });
  }
  if (workflow.status === "paused") {
    line.push({ text: "   \u2192 ", tone: "dim" }, { text: `/cowcode:resume ${shortId(workflow.id)}`, tone: "accent" });
  }
  return line;
}
var DESIGN_STAGE_LABELS = {
  discovering: "\u8BBE\u8BA1\u8C03\u7814",
  drafting: "\u8BBE\u8BA1\u65B9\u6848",
  reviewing: "\u8BBE\u8BA1\u8BC4\u5BA1"
};
var DESIGN_STAGE_ORDER = ["discovering", "drafting", "reviewing"];
function designActiveStage(board) {
  const workflow = board.workflow;
  const summary = board.design_summary;
  if (workflow.status === "completed") return "done";
  const from = workflow.status === "paused" || workflow.status === "failed" || workflow.status === "cancelled" ? workflow.paused_from : workflow.status;
  const found = DESIGN_STAGE_ORDER.find((stage) => stage === from);
  if (found) return found;
  if (summary?.has_build) return "reviewing";
  if (summary?.has_plan) return "drafting";
  return "discovering";
}
function designStageStates(board, base) {
  const workflow = board.workflow;
  const summary = board.design_summary;
  const states = {
    discovering: "pending",
    drafting: "pending",
    reviewing: "pending"
  };
  if (base === "done") {
    return { discovering: "done", drafting: "done", reviewing: "done" };
  }
  const activeIndex = DESIGN_STAGE_ORDER.indexOf(base);
  DESIGN_STAGE_ORDER.forEach((stage, index) => {
    if (stage === base) {
      if (workflow.status === "paused") states[stage] = "paused";
      else if (workflow.status === "failed" || workflow.status === "cancelled") states[stage] = "failed";
      else states[stage] = "active";
    } else if (index < activeIndex) {
      states[stage] = "done";
    }
  });
  if (summary?.has_discovery && states.discovering === "pending") states.discovering = "done";
  if (summary?.has_plan && states.drafting === "pending") states.drafting = "done";
  return states;
}
function designLineOne(board, review, now, warning) {
  const workflow = board.workflow;
  const summary = board.design_summary;
  const base = designActiveStage(board);
  const experts = reviewExperts(review);
  const blockCount = blockers(experts);
  const round = review?.round ?? workflow.review_round ?? 1;
  const maxRounds = workflow.max_review_rounds || 1;
  const line = [];
  if (workflow.status === "completed") {
    line.push({ text: "\u2713 ", tone: "green" }, { text: "\u8BBE\u8BA1\u5DF2\u5B8C\u6210", tone: "green", bold: true });
    const revision = summary?.revision ?? 0;
    if (revision > 0) line.push({ text: ` v${revision + 1}`, tone: "dim" });
    if ((summary?.page_count ?? 0) > 0) {
      pushSeparator(line);
      line.push({ text: `${summary?.page_count} \u9875`, tone: "dim" });
    }
    if (summary?.has_figma_assets) {
      pushSeparator(line);
      line.push({ text: "Figma \u2713", tone: "dim" });
    }
    const finished = workflow.finished_at ? Date.parse(workflow.finished_at) : Number.NaN;
    const totalTime = elapsedSince(workflow.created_at, Number.isFinite(finished) ? finished : now);
    if (totalTime) {
      pushSeparator(line);
      line.push({ text: `\u7528\u65F6 ${totalTime}`, tone: "dim" });
    }
  } else if (workflow.status === "paused") {
    line.push({ text: "\u275A\u275A ", tone: "yellow" }, { text: "\u5DF2\u6682\u505C", tone: "yellow", bold: true });
    pushSeparator(line);
    const pausedStage = base === "reviewing" && review?.status === "revising" ? "\u4FEE\u8BA2\u8BBE\u8BA1\u65B9\u6848" : base === "done" ? "\u8BBE\u8BA1\u5DE5\u4F5C\u6D41" : DESIGN_STAGE_LABELS[base];
    line.push({ text: pausedStage, tone: "dim" });
    if (base === "reviewing") {
      pushSeparator(line);
      line.push({ text: `\u7B2C ${round}/${maxRounds} \u8F6E`, tone: "dim" });
      if (experts.length > 0) {
        pushSeparator(line);
        pushExpertGlyphs(line, experts);
      }
      pushBlockerCount(line, blockCount);
    }
    pushSeparator(line);
    line.push({ text: pauseReasonLabel(workflow.pause_reason), tone: "yellow" });
  } else if (workflow.status === "failed" || workflow.status === "cancelled") {
    const cancelled = workflow.status === "cancelled";
    line.push({ text: "\u2716 ", tone: "red" }, { text: cancelled ? "\u5DF2\u53D6\u6D88" : "\u5931\u8D25", tone: "red", bold: true });
    if (base !== "done") {
      pushSeparator(line);
      line.push({ text: DESIGN_STAGE_LABELS[base], tone: "dim" });
    }
    const detail = workflow.error || workflow.pause_detail;
    if (detail) {
      pushSeparator(line);
      line.push({ text: detail, tone: "dim" });
    }
  } else if (workflow.status === "reviewing") {
    if (review?.status === "revising") {
      line.push({ text: "\u25C6 ", tone: "accent" }, { text: "\u4FEE\u8BA2\u8BBE\u8BA1\u65B9\u6848", tone: "accent", bold: true });
      if (experts.length > 0) {
        pushSeparator(line);
        pushExpertGlyphs(line, experts);
      }
      pushBlockerCount(line, blockCount);
      pushSpinner(line, now, review.updated_at ?? review.created_at);
    } else {
      line.push({ text: "\u25C6 ", tone: "accent" }, { text: `\u8BBE\u8BA1\u8BC4\u5BA1 \u7B2C ${round}/${maxRounds} \u8F6E`, tone: "accent", bold: true });
      if (experts.length > 0) {
        pushSeparator(line);
        pushExpertGlyphs(line, experts);
      }
      pushBlockerCount(line, blockCount);
      pushSpinner(line, now, review?.created_at);
    }
  } else if (workflow.status === "drafting") {
    const hasPlan = summary?.has_plan ?? false;
    line.push({ text: "\u25C6 ", tone: "accent" }, { text: hasPlan ? "\u751F\u6210 UI / \u539F\u578B" : "\u751F\u6210\u8BBE\u8BA1\u65B9\u6848", tone: "accent", bold: true });
    const revision = summary?.revision ?? 0;
    if (revision > 0) line.push({ text: ` v${revision + 1}`, tone: "dim" });
    pushSpinner(line, now, timingStart(board, ["ux:plan", "ux:build", "ux:revision"]) ?? workflow.updated_at);
  } else if (workflow.status === "discovering") {
    line.push({ text: "\u25C6 ", tone: "accent" }, { text: "\u8BBE\u8BA1\u8C03\u7814", tone: "accent", bold: true });
    pushSpinner(line, now, workflow.created_at);
  } else {
    line.push({ text: "\u25C6 ", tone: "accent" }, { text: workflow.status || "\u672A\u77E5\u72B6\u6001", tone: "accent", bold: true });
  }
  if (warning) {
    pushSeparator(line);
    line.push({ text: warning === "auth" ? "\u26A0 \u7F3A\u5C11 token" : "\u26A0 \u79BB\u7EBF", tone: warning === "auth" ? "yellow" : "red" });
  }
  return line;
}
function designLineTwo(board) {
  const workflow = board.workflow;
  const summary = board.design_summary;
  const base = designActiveStage(board);
  const states = designStageStates(board, base);
  const reached = base === "done" ? DESIGN_STAGE_ORDER : DESIGN_STAGE_ORDER.slice(0, DESIGN_STAGE_ORDER.indexOf(base) + 1);
  const line = [];
  reached.forEach((key, index) => {
    if (index > 0) line.push({ text: "   ", tone: "dim" });
    const state = states[key];
    line.push({ text: `${STATE_ICONS[state]} `, tone: STATE_TONES[state] });
    line.push({ text: DESIGN_STAGE_LABELS[key], tone: STATE_TONES[state], bold: state === "active" || state === "paused" || state === "failed" });
    if (key === "drafting" && (summary?.revision ?? 0) > 0) {
      line.push({ text: ` v${(summary?.revision ?? 0) + 1}`, tone: "dim" });
    }
    if (key === "reviewing") {
      const round = latestReview(board.reviews)?.round ?? workflow.review_round;
      if (round > 0) line.push({ text: ` ${round}/${workflow.max_review_rounds || 1}`, tone: "dim" });
    }
  });
  if (summary?.has_build) {
    pushSeparator(line);
    line.push({ text: `\u9875\u9762 ${summary.page_count ?? 0} \xB7 \u539F\u578B \u2713`, tone: "dim" });
  }
  if (workflow.status === "paused") {
    line.push({ text: "   \u2192 ", tone: "dim" }, { text: `/cowcode:resume ${shortId(workflow.id)}`, tone: "accent" });
  }
  return line;
}
function pushSeparator(segments) {
  segments.push({ text: " \xB7 ", tone: "dim" });
}
function pushSpinner(segments, now, start) {
  const elapsed = elapsedSince(start, now);
  pushSeparator(segments);
  segments.push({ text: spinner(now), tone: "accent" });
  if (elapsed) segments.push({ text: ` ${elapsed}`, tone: "dim" });
}
function pushExpertGlyphs(segments, experts) {
  if (experts.length === 0) return;
  segments.push({ text: "\u4E13\u5BB6 ", tone: "dim" });
  for (const expert of experts.slice(0, 6)) {
    if (expert.status === "succeeded") {
      segments.push({ text: "\u25CF", tone: expert.verdict === "fail" ? "red" : "green" });
    } else if (expert.status === "running") {
      segments.push({ text: "\u25D0", tone: "accent" });
    } else if (expert.status === "failed") {
      segments.push({ text: "\u2716", tone: "red" });
    } else {
      segments.push({ text: "\u25CB", tone: "dim" });
    }
  }
  segments.push({ text: ` ${completedExperts(experts)}/${experts.length}`, tone: "dim" });
}
function pushBlockerCount(segments, count) {
  if (count <= 0) return;
  pushSeparator(segments);
  segments.push({ text: `${count} blocker`, tone: "red" });
}
function taskBar(done, total) {
  const bar = progressBar(done, total);
  if (!bar) return [];
  const filled = bar.indexOf("\u25B1");
  const split = filled === -1 ? bar.length : filled;
  return [
    { text: bar.slice(0, split), tone: "accent" },
    { text: bar.slice(split), tone: "dim" },
    { text: ` ${done}/${total}`, tone: "dim" }
  ];
}
function timingStart(board, keys) {
  for (const key of keys) {
    const timing = board.timings?.[key];
    const start = timing?.started_at ?? timing?.created_at;
    if (start) return start;
  }
  return void 0;
}
function runningTaskStart(board) {
  const running = board.tasks?.find((task) => task.status === "running");
  return running?.updated_at;
}
function qaStageStart(board, kind) {
  const layer = board.qa_summary?.layer;
  if (!layer) return void 0;
  const keys = kind === "execution" ? [`qa:execution:${layer}`, `qa:layer:${layer}`] : [`qa:regression:${layer}`];
  return timingStart(board, keys);
}
function taskRef(task) {
  if (!task) return "";
  const key = task.task_key ? `${task.task_key} ` : "";
  return `${key}${task.title}`.trim();
}
function pauseReasonLabel(reason) {
  switch (reason) {
    case "user_paused":
      return "\u7528\u6237\u6682\u505C";
    case "review_blocked":
      return "\u8BC4\u5BA1\u963B\u65AD";
    case "reviewer_failed":
      return "\u8BC4\u5BA1\u5931\u8D25";
    case "revision_error":
      return "\u65B9\u6848\u4FEE\u8BA2\u5931\u8D25";
    case "review_start_error":
      return "\u8BC4\u5BA1\u542F\u52A8\u5931\u8D25";
    case "task_failed":
      return "\u4EFB\u52A1\u5931\u8D25";
    case "task_blocked":
      return "\u4EFB\u52A1\u53D7\u963B";
    case "task_infra_failed":
      return "\u57FA\u7840\u8BBE\u65BD\u5931\u8D25";
    case "discovery_failed":
      return "\u9700\u6C42\u7406\u89E3\u5931\u8D25";
    case "plan_failed":
    case "plan_invalid":
      return "\u4EA7\u54C1\u65B9\u6848\u751F\u6210\u5931\u8D25";
    case "product_review_blocked":
      return "\u4EA7\u54C1\u8BC4\u5BA1\u963B\u65AD";
    case "product_reviewer_failed":
      return "\u4EA7\u54C1\u8BC4\u5BA1\u5931\u8D25";
    case "product_revision_failed":
    case "product_revision_invalid":
      return "\u4EA7\u54C1\u65B9\u6848\u4FEE\u8BA2\u5931\u8D25";
    case "acceptance_failed":
    case "acceptance_invalid":
      return "\u9700\u6C42\u9A8C\u6536\u5931\u8D25";
    case "analytics_failed":
    case "analytics_invalid":
      return "\u6570\u636E\u5206\u6790\u5931\u8D25";
    case "product_docs_failed":
      return "\u4EA7\u54C1\u6587\u6863\u5199\u5165\u5931\u8D25";
    case "workspace_error":
      return "\u5DE5\u4F5C\u533A\u9519\u8BEF";
    case "figma_source_failed":
      return "Figma \u8BFB\u53D6\u5931\u8D25";
    case "ux_discovery_failed":
      return "\u8BBE\u8BA1\u8C03\u7814\u5931\u8D25";
    case "ux_plan_failed":
    case "ux_plan_invalid":
      return "\u8BBE\u8BA1\u65B9\u6848\u751F\u6210\u5931\u8D25";
    case "ux_build_failed":
    case "ux_build_invalid":
      return "UI/\u539F\u578B\u751F\u6210\u5931\u8D25";
    case "ux_revision_failed":
    case "ux_revision_invalid":
      return "\u8BBE\u8BA1\u4FEE\u8BA2\u5931\u8D25";
    case "ux_reviewer_failed":
      return "\u8BBE\u8BA1\u8BC4\u5BA1\u5931\u8D25";
    case "ux_docs_failed":
      return "\u8BBE\u8BA1\u6587\u6863\u5199\u5165\u5931\u8D25";
    case "qa_analysis_failed":
    case "qa_analysis_invalid":
      return "\u6D4B\u8BD5\u5206\u6790\u5931\u8D25";
    case "qa_plan_failed":
    case "qa_plan_invalid":
      return "\u6D4B\u8BD5\u7528\u4F8B\u751F\u6210\u5931\u8D25";
    case "qa_revision_failed":
    case "qa_revision_invalid":
      return "\u6D4B\u8BD5\u7528\u4F8B\u4FEE\u8BA2\u5931\u8D25";
    case "qa_reviewer_failed":
      return "\u7528\u4F8B\u8BC4\u5BA1\u5931\u8D25";
    case "qa_layer_failed":
    case "qa_layer_invalid":
      return "\u6D4B\u8BD5\u6267\u884C\u5931\u8D25";
    case "qa_fix_approval":
      return "\u7B49\u5F85\u786E\u8BA4\u4FEE\u590D";
    case "qa_fix_task_failed":
      return "\u7F3A\u9677\u4FEE\u590D\u4EFB\u52A1\u5931\u8D25";
    case "qa_regression_failed":
    case "qa_regression_invalid":
      return "\u56DE\u5F52\u9A8C\u8BC1\u5931\u8D25";
    case "qa_docs_failed":
      return "\u6D4B\u8BD5\u6587\u6863\u5199\u5165\u5931\u8D25";
    default:
      return reason || "\u5DF2\u6682\u505C";
  }
}
function reviewTitle(review, round, maxRounds) {
  switch (review?.status) {
    case "passed":
      return { text: "\u4E13\u5BB6\u8BC4\u5BA1 \u5DF2\u901A\u8FC7", tone: "green" };
    case "revised":
      return { text: `\u4E13\u5BB6\u8BC4\u5BA1 \u7B2C ${round} \u8F6E\u5B8C\u6210`, tone: "green" };
    case "paused":
      return { text: "\u4E13\u5BB6\u8BC4\u5BA1\u5DF2\u6682\u505C", tone: "yellow" };
    case "failed":
      return { text: "\u4E13\u5BB6\u8BC4\u5BA1\u5931\u8D25", tone: "red" };
    default:
      return { text: `\u4E13\u5BB6\u8BC4\u5BA1 \u7B2C ${round}/${maxRounds} \u8F6E`, tone: "accent" };
  }
}
function lineOne(board, review, now, warning) {
  const workflow = board.workflow;
  const experts = reviewExperts(review);
  const blockCount = blockers(experts);
  const totals = taskTotals(board.tasks);
  const round = review?.round ?? workflow.review_round ?? 1;
  const maxRounds = workflow.max_review_rounds || 1;
  const line = [];
  switch (workflow.status) {
    case "completed": {
      line.push({ text: "\u2713 ", tone: "green" }, { text: "\u5DF2\u5B8C\u6210", tone: "green", bold: true });
      if (totals.total > 0) {
        pushSeparator(line);
        line.push({ text: `${totals.done}/${totals.total} \u4EFB\u52A1`, tone: "dim" });
      }
      const finished = workflow.finished_at ? Date.parse(workflow.finished_at) : Number.NaN;
      const totalTime = elapsedSince(workflow.created_at, Number.isFinite(finished) ? finished : now);
      if (totalTime) {
        pushSeparator(line);
        line.push({ text: `\u7528\u65F6 ${totalTime}`, tone: "dim" });
      }
      break;
    }
    case "paused": {
      line.push({ text: "\u275A\u275A ", tone: "yellow" }, { text: "\u5DF2\u6682\u505C", tone: "yellow", bold: true });
      pushSeparator(line);
      line.push({ text: STAGE_LABELS[baseStage(workflow, board.tasks, board.reviews)] ?? "\u5DE5\u4F5C\u6D41", tone: "dim" });
      if (baseStage(workflow, board.tasks, board.reviews) === "reviewing") {
        pushSeparator(line);
        line.push({ text: `\u7B2C ${round}/${maxRounds} \u8F6E`, tone: "dim" });
        if (experts.length > 0) {
          pushSeparator(line);
          pushExpertGlyphs(line, experts);
        }
        pushBlockerCount(line, blockCount);
      } else if (baseStage(workflow, board.tasks, board.reviews) === "implementing" && totals.total > 0) {
        pushSeparator(line);
        line.push(...taskBar(totals.done, totals.total));
      }
      pushSeparator(line);
      line.push({ text: pauseReasonLabel(workflow.pause_reason), tone: "yellow" });
      break;
    }
    case "failed":
    case "cancelled": {
      const cancelled = workflow.status === "cancelled";
      line.push(
        { text: "\u2716 ", tone: "red" },
        { text: cancelled ? "\u5DF2\u53D6\u6D88" : "\u5931\u8D25", tone: "red", bold: true }
      );
      const stage = baseStage(workflow, board.tasks, board.reviews);
      if (stage !== "done") {
        pushSeparator(line);
        line.push({ text: STAGE_LABELS[stage], tone: "dim" });
      }
      const detail = workflow.error || workflow.pause_detail;
      if (detail) {
        pushSeparator(line);
        line.push({ text: detail, tone: "dim" });
      }
      break;
    }
    case "designing": {
      line.push({ text: "\u25C6 ", tone: "accent" }, { text: "\u751F\u6210\u6280\u672F\u65B9\u6848", tone: "accent", bold: true });
      if (workflow.design_revision > 0) {
        line.push({ text: ` v${workflow.design_revision + 1}`, tone: "dim" });
      }
      pushSpinner(line, now, workflow.created_at);
      break;
    }
    case "reviewing": {
      if (review?.status === "revising") {
        line.push({ text: "\u25C6 ", tone: "accent" }, { text: "\u4FEE\u8BA2\u6280\u672F\u65B9\u6848", tone: "accent", bold: true });
        if (experts.length > 0) {
          pushSeparator(line);
          pushExpertGlyphs(line, experts);
        }
        pushBlockerCount(line, blockCount);
        pushSpinner(line, now, review.updated_at ?? review.created_at);
        break;
      }
      const title = reviewTitle(review, round, maxRounds);
      line.push({ text: "\u25C6 ", tone: title.tone }, { text: title.text, tone: title.tone, bold: true });
      if (experts.length > 0) {
        pushSeparator(line);
        pushExpertGlyphs(line, experts);
      }
      pushBlockerCount(line, blockCount);
      pushSpinner(line, now, review?.created_at);
      break;
    }
    case "breaking_down": {
      line.push({ text: "\u25C6 ", tone: "accent" }, { text: "\u62C6\u89E3\u5F00\u53D1\u4EFB\u52A1", tone: "accent", bold: true });
      if (totals.total > 0) {
        pushSeparator(line);
        line.push({ text: `${totals.total} \u9879\u5DF2\u751F\u6210`, tone: "dim" });
      }
      pushSpinner(line, now, timingStart(board, ["task-breakdown"]) ?? workflow.updated_at);
      break;
    }
    case "implementing": {
      line.push({ text: "\u25C6 ", tone: "accent" }, { text: "\u4EFB\u52A1\u5B9E\u73B0", tone: "accent", bold: true });
      if (totals.total > 0) {
        pushSeparator(line);
        line.push(...taskBar(totals.done, totals.total));
        const current = totals.running ?? board.next_task ?? void 0;
        const ref = taskRef(current);
        if (ref) {
          pushSeparator(line);
          line.push({ text: `${totals.running ? "\u5F53\u524D" : "\u4E0B\u4E00\u9879"} `, tone: "dim" }, { text: ref, tone: "plain" });
          const timing = current ? board.task_timings?.[current.task_key] : void 0;
          if (timing && timing.elapsed_seconds > 0) {
            const parts = [`\u7D2F\u8BA1 ${formatElapsed(Math.round(timing.elapsed_seconds))}`];
            if (timing.suspended_seconds >= 60) {
              parts.push(`\u6D3B\u8DC3 ${formatElapsed(Math.round(timing.active_seconds))}`);
            }
            if (timing.attempts > 1) parts.push(`${timing.attempts} \u6B21`);
            pushSeparator(line);
            line.push({ text: parts.join(" \xB7 "), tone: "dim" });
          }
        }
      }
      pushSpinner(line, now, totals.running?.updated_at ?? workflow.updated_at);
      break;
    }
    default: {
      line.push({ text: "\u25C6 ", tone: "accent" }, { text: workflow.status || "\u672A\u77E5\u72B6\u6001", tone: "accent", bold: true });
      break;
    }
  }
  if (warning) {
    pushSeparator(line);
    line.push(
      { text: warning === "auth" ? "\u26A0 \u7F3A\u5C11 token" : "\u26A0 \u79BB\u7EBF", tone: warning === "auth" ? "yellow" : "red" }
    );
  }
  return line;
}
function lineTwo(board) {
  const workflow = board.workflow;
  const review = latestReview(board.reviews);
  const stage = baseStage(workflow, board.tasks, board.reviews);
  const states = stageStates(workflow, board.tasks, review, stage);
  const reached = stage === "done" ? STAGE_ORDER : STAGE_ORDER.slice(0, STAGE_ORDER.indexOf(stage) + 1);
  const line = [];
  reached.forEach((key, index) => {
    if (index > 0) line.push({ text: "   ", tone: "dim" });
    const state = states[key];
    line.push({ text: `${STATE_ICONS[state]} `, tone: STATE_TONES[state] });
    line.push({ text: STAGE_LABELS[key], tone: STATE_TONES[state], bold: state === "active" || state === "paused" || state === "failed" });
    if (key === "designing" && workflow.design_revision > 0) {
      line.push({ text: ` v${workflow.design_revision + 1}`, tone: "dim" });
    }
    if (key === "reviewing") {
      const round = review?.round ?? workflow.review_round;
      if (round > 0) line.push({ text: ` ${round}/${workflow.max_review_rounds || 1}`, tone: "dim" });
    }
    if (key === "breaking_down" && board.tasks.length > 0) {
      line.push({ text: ` ${board.tasks.length}`, tone: "dim" });
    }
  });
  if (workflow.status === "paused") {
    line.push(
      { text: "   \u2192 ", tone: "dim" },
      { text: `/cowcode:resume ${shortId(workflow.id)}`, tone: "accent" }
    );
  }
  return line;
}
var QA_STAGE_LABELS = {
  discovering: "\u6D4B\u8BD5\u5206\u6790",
  drafting: "\u7528\u4F8B\u8BBE\u8BA1",
  reviewing: "\u7528\u4F8B\u8BC4\u5BA1",
  qa_executing: "\u6D4B\u8BD5\u6267\u884C",
  qa_fixing: "\u7F3A\u9677\u4FEE\u590D",
  qa_regressing: "\u56DE\u5F52\u9A8C\u8BC1",
  qa_reporting: "\u6D4B\u8BD5\u62A5\u544A"
};
var QA_STAGE_ORDER = ["discovering", "drafting", "reviewing", "qa_executing", "qa_fixing", "qa_regressing", "qa_reporting"];
function qaActiveStage(board) {
  const workflow = board.workflow;
  if (workflow.status === "completed") return "done";
  const from = workflow.status === "paused" || workflow.status === "failed" || workflow.status === "cancelled" ? workflow.paused_from : workflow.status;
  const found = QA_STAGE_ORDER.find((stage) => stage === from);
  if (found) return found;
  const summary = board.qa_summary;
  if (summary?.has_plan) return "reviewing";
  if (summary?.has_analysis) return "drafting";
  return "discovering";
}
function qaStageStates(board, base) {
  const workflow = board.workflow;
  const summary = board.qa_summary;
  const states = {
    discovering: "pending",
    drafting: "pending",
    reviewing: "pending",
    qa_executing: "pending",
    qa_fixing: "pending",
    qa_regressing: "pending",
    qa_reporting: "pending"
  };
  if (base === "done") {
    for (const stage of QA_STAGE_ORDER) states[stage] = "done";
    return states;
  }
  const activeIndex = QA_STAGE_ORDER.indexOf(base);
  QA_STAGE_ORDER.forEach((stage, index) => {
    if (stage === base) {
      if (workflow.status === "paused") states[stage] = "paused";
      else if (workflow.status === "failed" || workflow.status === "cancelled") states[stage] = "failed";
      else states[stage] = "active";
    } else if (index < activeIndex) {
      states[stage] = "done";
    }
  });
  if (summary?.has_analysis && states.discovering === "pending") states.discovering = "done";
  if (summary?.has_plan && states.drafting === "pending") states.drafting = "done";
  return states;
}
function qaLayerText(board) {
  const summary = board.qa_summary;
  const layer = summary?.layer || board.workflow.qa_layer;
  if (!layer) return "";
  const entry = summary?.layers?.find((item) => item.layer === layer);
  if (!entry) return layer;
  return `${layer} ${entry.passed}/${entry.total}`;
}
function qaLineOne(board, review, now, warning) {
  const workflow = board.workflow;
  const summary = board.qa_summary;
  const base = qaActiveStage(board);
  const experts = reviewExperts(review);
  const blockCount = blockers(experts);
  const round = review?.round ?? workflow.review_round ?? 1;
  const maxRounds = workflow.max_review_rounds || 1;
  const line = [];
  if (workflow.status === "completed") {
    line.push({ text: "\u2713 ", tone: "green" }, { text: "\u6D4B\u8BD5\u5DF2\u5B8C\u6210", tone: "green", bold: true });
    if ((summary?.cases_total ?? 0) > 0) {
      pushSeparator(line);
      line.push({ text: `${summary?.cases_passed}/${summary?.cases_total} \u901A\u8FC7`, tone: "dim" });
    }
    if ((summary?.defects_open ?? 0) > 0) {
      pushSeparator(line);
      line.push({ text: `${summary?.defects_open} \u7F3A\u9677\u672A\u5173\u95ED`, tone: "yellow" });
    } else {
      pushSeparator(line);
      line.push({ text: "\u65E0\u672A\u5173\u95ED\u7F3A\u9677", tone: "green" });
    }
    const finished = workflow.finished_at ? Date.parse(workflow.finished_at) : Number.NaN;
    const totalTime = elapsedSince(workflow.created_at, Number.isFinite(finished) ? finished : now);
    if (totalTime) {
      pushSeparator(line);
      line.push({ text: `\u7528\u65F6 ${totalTime}`, tone: "dim" });
    }
  } else if (workflow.status === "paused") {
    line.push({ text: "\u275A\u275A ", tone: "yellow" }, { text: "\u5DF2\u6682\u505C", tone: "yellow", bold: true });
    pushSeparator(line);
    line.push({ text: base === "done" ? "\u6D4B\u8BD5\u5DE5\u4F5C\u6D41" : QA_STAGE_LABELS[base], tone: "dim" });
    if (summary?.fix_approval_pending) {
      pushSeparator(line);
      line.push({ text: `\u5F85\u786E\u8BA4\u4FEE\u590D ${summary.defects_open ?? 0} \u4E2A\u7F3A\u9677`, tone: "yellow" });
    } else {
      pushSeparator(line);
      line.push({ text: pauseReasonLabel(workflow.pause_reason), tone: "yellow" });
    }
  } else if (workflow.status === "failed" || workflow.status === "cancelled") {
    const cancelled = workflow.status === "cancelled";
    line.push({ text: "\u2716 ", tone: "red" }, { text: cancelled ? "\u5DF2\u53D6\u6D88" : "\u5931\u8D25", tone: "red", bold: true });
    if (base !== "done") {
      pushSeparator(line);
      line.push({ text: QA_STAGE_LABELS[base], tone: "dim" });
    }
    const detail = workflow.error || workflow.pause_detail;
    if (detail) {
      pushSeparator(line);
      line.push({ text: detail, tone: "dim" });
    }
  } else if (workflow.status === "qa_executing") {
    line.push({ text: "\u25C6 ", tone: "accent" }, { text: "\u6D4B\u8BD5\u6267\u884C", tone: "accent", bold: true });
    pushSpinner(line, now, qaStageStart(board, "execution") ?? workflow.updated_at);
    const layer = qaLayerText(board);
    if (layer) {
      pushSeparator(line);
      line.push({ text: layer, tone: "dim" });
    }
    if ((summary?.cases_failed ?? 0) > 0) {
      pushSeparator(line);
      line.push({ text: `${summary?.cases_failed} \u5931\u8D25`, tone: "yellow" });
    }
  } else if (workflow.status === "qa_fixing") {
    const fixRound = summary?.fix_round ?? 0;
    const fixRoundsMax = summary?.fix_rounds_max ?? 0;
    const roundLabel = fixRound > 0 ? ` \u7B2C ${fixRound}${fixRoundsMax > 0 ? `/${fixRoundsMax}` : ""} \u8F6E` : "";
    line.push({ text: "\u25C6 ", tone: "accent" }, { text: `\u7F3A\u9677\u4FEE\u590D${roundLabel}`, tone: "accent", bold: true });
    pushSpinner(line, now, runningTaskStart(board) ?? workflow.updated_at);
    pushSeparator(line);
    line.push({ text: `\u672A\u5173\u95ED ${summary?.defects_open ?? 0}`, tone: "dim" });
    const fixTasks = summary?.fix_tasks ?? [];
    if (fixTasks.length > 0) {
      const terminal = fixTasks.filter((task) => task.status === "succeeded" || task.status === "failed" || task.status === "skipped" || task.status === "cancelled").length;
      pushSeparator(line);
      line.push({ text: `\u4FEE\u590D\u4EFB\u52A1 ${terminal}/${fixTasks.length}`, tone: "dim" });
      const running = fixTasks.find((task) => task.status === "running");
      if (running) {
        const shortKey = running.task_key.replace(/^qa-fix-r\d+-/, "");
        pushSeparator(line);
        line.push({ text: `\u5F53\u524D ${shortKey}`, tone: "plain" });
        if (running.defect_ids?.length) {
          pushSeparator(line);
          line.push({ text: running.defect_ids.slice(0, 2).join(", "), tone: "dim" });
        }
      }
    }
    if (summary?.fix_approval_pending) {
      pushSeparator(line);
      line.push({ text: "\u7B49\u5F85\u786E\u8BA4", tone: "yellow" });
    }
  } else if (workflow.status === "qa_regressing") {
    line.push({ text: "\u25C6 ", tone: "accent" }, { text: "\u56DE\u5F52\u9A8C\u8BC1", tone: "accent", bold: true });
    pushSpinner(line, now, qaStageStart(board, "regression") ?? workflow.updated_at);
    const layer = qaLayerText(board);
    if (layer) {
      pushSeparator(line);
      line.push({ text: layer, tone: "dim" });
    }
  } else if (workflow.status === "qa_reporting") {
    line.push({ text: "\u25C6 ", tone: "accent" }, { text: "\u751F\u6210\u6D4B\u8BD5\u62A5\u544A", tone: "accent", bold: true });
    pushSpinner(line, now, workflow.updated_at);
  } else if (workflow.status === "reviewing") {
    if (review?.status === "revising") {
      line.push({ text: "\u25C6 ", tone: "accent" }, { text: "\u4FEE\u8BA2\u6D4B\u8BD5\u7528\u4F8B", tone: "accent", bold: true });
      if (experts.length > 0) {
        pushSeparator(line);
        pushExpertGlyphs(line, experts);
      }
      pushBlockerCount(line, blockCount);
      pushSpinner(line, now, review.updated_at ?? review.created_at);
    } else {
      line.push({ text: "\u25C6 ", tone: "accent" }, { text: `\u7528\u4F8B\u8BC4\u5BA1 \u7B2C ${round}/${maxRounds} \u8F6E`, tone: "accent", bold: true });
      if (experts.length > 0) {
        pushSeparator(line);
        pushExpertGlyphs(line, experts);
      }
      pushBlockerCount(line, blockCount);
      pushSpinner(line, now, review?.created_at);
    }
  } else if (workflow.status === "drafting") {
    line.push({ text: "\u25C6 ", tone: "accent" }, { text: "\u751F\u6210\u6D4B\u8BD5\u7528\u4F8B", tone: "accent", bold: true });
    const revision = summary?.revision ?? 0;
    if (revision > 0) line.push({ text: ` v${revision + 1}`, tone: "dim" });
    pushSpinner(line, now, timingStart(board, ["qa:plan", "qa:revision"]) ?? workflow.updated_at);
  } else if (workflow.status === "discovering") {
    line.push({ text: "\u25C6 ", tone: "accent" }, { text: "\u6D4B\u8BD5\u5206\u6790", tone: "accent", bold: true });
    pushSpinner(line, now, workflow.created_at);
  } else {
    line.push({ text: "\u25C6 ", tone: "accent" }, { text: workflow.status || "\u672A\u77E5\u72B6\u6001", tone: "accent", bold: true });
  }
  if (warning) {
    pushSeparator(line);
    line.push({ text: warning === "auth" ? "\u26A0 \u7F3A\u5C11 token" : "\u26A0 \u79BB\u7EBF", tone: warning === "auth" ? "yellow" : "red" });
  }
  return line;
}
function qaLineTwo(board) {
  const workflow = board.workflow;
  const summary = board.qa_summary;
  const base = qaActiveStage(board);
  const states = qaStageStates(board, base);
  const reached = base === "done" ? QA_STAGE_ORDER : QA_STAGE_ORDER.slice(0, QA_STAGE_ORDER.indexOf(base) + 1);
  const line = [];
  reached.forEach((key, index) => {
    if (index > 0) line.push({ text: "  ", tone: "dim" });
    const state = states[key];
    line.push({ text: `${STATE_ICONS[state]} `, tone: STATE_TONES[state] });
    line.push({ text: QA_STAGE_LABELS[key], tone: STATE_TONES[state], bold: state === "active" || state === "paused" || state === "failed" });
    if (key === "drafting" && (summary?.revision ?? 0) > 0) {
      line.push({ text: ` v${(summary?.revision ?? 0) + 1}`, tone: "dim" });
    }
    if (key === "reviewing") {
      const round = latestReview(board.reviews)?.round ?? workflow.review_round;
      if (round > 0) line.push({ text: ` ${round}/${workflow.max_review_rounds || 1}`, tone: "dim" });
    }
  });
  if ((summary?.cases_total ?? 0) > 0) {
    pushSeparator(line);
    line.push({ text: `\u7528\u4F8B ${summary?.cases_passed ?? 0}/${summary?.cases_total}`, tone: "dim" });
  }
  if ((summary?.defects_open ?? 0) > 0 || (summary?.defects_fixed ?? 0) > 0) {
    pushSeparator(line);
    line.push({ text: `\u7F3A\u9677 ${summary?.defects_open ?? 0} \u5F00 / ${summary?.defects_fixed ?? 0} \u4FEE`, tone: "dim" });
  }
  if ((summary?.regressions ?? 0) > 0) {
    pushSeparator(line);
    line.push({ text: `\u56DE\u5F52 ${summary?.regressions} \u8F6E`, tone: "dim" });
  }
  if (workflow.status === "paused") {
    line.push({ text: "   \u2192 ", tone: "dim" }, { text: `/cowcode:resume ${shortId(workflow.id)}`, tone: "accent" });
  }
  return line;
}
function pushRecoveryTag(line, workflow) {
  const recovery = workflow.recovery;
  if (!recovery?.active) return;
  if (["paused", "failed", "cancelled", "completed"].includes(workflow.status)) return;
  pushSeparator(line);
  const attempt = recovery.attempt ?? 0;
  const max = recovery.max ?? 0;
  const text = attempt > 0 && max > 0 ? `\u81EA\u52A8\u6062\u590D\u4E2D ${attempt}/${max}` : "\u81EA\u52A8\u6062\u590D\u4E2D";
  line.push({ text, tone: "yellow" });
}
function renderStatusline(board, options = {}) {
  const now = options.now ?? Date.now();
  const maxWidth = options.maxWidth ?? terminalWidth();
  const review = latestReview(board.reviews ?? []);
  const workflow = board.workflow;
  const firstLine = workflow.kind === "product" ? productLineOne(board, review, now, options.warning) : workflow.kind === "design" ? designLineOne(board, review, now, options.warning) : workflow.kind === "qa" ? qaLineOne(board, review, now, options.warning) : lineOne(board, review, now, options.warning);
  pushRecoveryTag(firstLine, workflow);
  const secondLine = workflow.kind === "product" ? productLineTwo(board) : workflow.kind === "design" ? designLineTwo(board) : workflow.kind === "qa" ? qaLineTwo(board) : lineTwo(board);
  return [renderLine(firstLine, maxWidth), renderLine(secondLine, maxWidth)].filter(Boolean).join("\n");
}
function idleStatusline(maxWidth = terminalWidth()) {
  return renderLine(
    [
      { text: "\u25C7 ", tone: "dim" },
      { text: "cowcode", tone: "dim" },
      { text: " \xB7 \u7A7A\u95F2", tone: "dim" }
    ],
    maxWidth
  );
}
function unavailableStatusline(message, maxWidth = terminalWidth()) {
  return renderLine(
    [
      { text: "\u26A0 ", tone: "red" },
      { text: "cowcode", tone: "dim" },
      { text: " \xB7 ", tone: "dim" },
      { text: message, tone: "yellow" }
    ],
    maxWidth
  );
}

// src/main.ts
function output(text) {
  process.stdout.write(text.endsWith("\n") ? text : `${text}
`);
}
async function readInput() {
  let raw = "";
  process.stdin.setEncoding("utf8");
  const reading = (async () => {
    for await (const chunk of process.stdin) {
      raw += chunk;
      if (raw.length > 2e5) break;
    }
  })();
  await Promise.race([reading, new Promise((resolve) => setTimeout(resolve, 250))]);
  process.stdin.destroy();
  if (!raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}
async function main() {
  const input = await readInput();
  const candidates = await candidateDirs(input);
  const state = await resolveState(candidates);
  if (!state) {
    output(idleStatusline());
    return;
  }
  const result = await fetchBoard(state);
  switch (result.kind) {
    case "ok":
      if (terminalExpired(result.board)) {
        await forgetWorkflow(state.workflow_id);
        output(idleStatusline());
        return;
      }
      output(renderStatusline(result.board, { warning: result.warning }));
      return;
    case "missing":
      await forgetWorkflow(state.workflow_id);
      output(idleStatusline());
      return;
    case "auth":
      output(unavailableStatusline("\u7F3A\u5C11 COWCODE_TOKEN"));
      return;
    case "offline":
      output(unavailableStatusline("runtime \u79BB\u7EBF"));
      return;
  }
}
main().catch((error) => {
  if (process.env.COWCODE_STATUSLINE_DEBUG === "1") {
    console.error(error);
  }
  output(idleStatusline());
});
