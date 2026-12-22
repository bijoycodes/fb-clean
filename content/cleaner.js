(() => {
  "use strict";
  if (window.__fbCleanLoaded) return;
  window.__fbCleanLoaded = true;

  const state = { kind: "unknown", entries: [], selected: new Set(), panel: null, filter: "", results: new Map(), scanned: false, run: null };
  const DELAY_MS = 10000; // pause between two removals
  const MAX_FAILURES = 20; // stop after this many failures in a row
  const VERBS = { unfriend: "Unfriend", leave: "Leave", unfollow: "Unfollow" };
  const RESERVED_PATHS = new Set(["friends", "groups", "watch", "marketplace", "reel", "reels", "gaming", "messages", "notifications", "bookmarks", "events", "pages", "saved", "memories", "settings", "help", "me", "home.php", "stories", "ads", "privacy", "policies", "login", "search"]);
  const RESERVED_GROUPS = new Set(["joins", "feed", "discover", "create", "search", "notifications", "categories", "you"]);
  const PAGES = { friends: "https://www.facebook.com/friends/list/", groups: "https://www.facebook.com/groups/joins/" };
  const REOPEN_KEY = "fb-clean-reopen"; // reopens the dashboard after its tabs load another page
  const GENERIC_LABEL = /^(view|visit|open|see) (group|profile)$/i;
  const norm = s => String(s || "").replace(/\s+/g, " ").trim();
  const cleanUrl = href => {
    try {
      const u = new URL(href, location.href);
      if (u.hostname !== "www.facebook.com") return "";
      // profile.php needs its id, otherwise every such friend becomes the same link.
      const id = u.pathname === "/profile.php" ? u.searchParams.get("id") : null;
      if (u.pathname === "/profile.php" && !id) return "";
      u.search = id ? `?id=${encodeURIComponent(id)}` : "";
      u.hash = "";
      return u.href;
    } catch { return ""; }
  };

  function currentKind() {
    const path = location.pathname.toLowerCase();
    if (path.includes("/groups")) return "groups";
    if (path.includes("/friends")) return "friends";
    return "unknown";
  }

  function findCards(kind) {
    const links = [...document.querySelectorAll('a[href]')].filter(a => !a.closest('[role="banner"], #fbc-root'));
    const candidates = [];
    const seen = new Set();
    for (const link of links) {
      const href = cleanUrl(link.href);
      const label = norm((link.innerText || "").trim().split("\n")[0] || link.getAttribute("aria-label"));
      if (!href || !label || label.length < 2 || label.length > 90 || GENERIC_LABEL.test(label)) continue;
      const path = new URL(href).pathname.toLowerCase();
      const group = path.match(/^\/groups\/([^/]+)\/?$/);
      const profile = path.match(/^\/([a-z0-9._-]+)\/?$/);
      const valid = kind === "friends"
        ? profile && !RESERVED_PATHS.has(profile[1])
        : group && !RESERVED_GROUPS.has(group[1]);
      if (!valid) continue;
      const card = link.closest('[role="listitem"], [role="article"], li') || link.parentElement?.parentElement;
      if (!card || card === document.body) continue;
      const cardText = norm(card.innerText);
      if (cardText.length > 1200) continue;
      const key = `${kind}|${href}`;
      if (seen.has(key)) continue;
      seen.add(key);
      candidates.push({ id: key, name: label, url: href, kind, context: cardText.slice(0, 240) });
    }
    return candidates;
  }

  function scan() {
    if (state.run) return;
    const kind = currentKind();
    state.kind = kind;
    state.entries = kind === "unknown" ? [] : findCards(kind);
    state.scanned = true;
    state.selected.clear();
    state.results.clear();
    setProgress("");
    buildRows();
  }

  function make(tag, cls, text) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  function svg(tag, attrs, ...children) {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
    el.append(...children);
    return el;
  }

  // Same drawing as icons/logo.svg, built here so the page needs no access to extension files.
  function logo() {
    const person = (fill, clip) => svg("g", { fill, "clip-path": `url(#${clip})` },
      svg("circle", { cx: 64, cy: 43, r: 22 }), svg("path", { d: "M21 107c0-23 18-37 43-37s43 14 43 37z" }));
    return svg("svg", { viewBox: "0 0 128 128", class: "fbc-logo", "aria-hidden": "true" },
      svg("defs", {},
        svg("clipPath", { id: "fbc-keep" }, svg("path", { d: "M0 0H70L48 128H0z" })),
        svg("clipPath", { id: "fbc-wiped" }, svg("path", { d: "M79 0H128V128H57z" }))),
      person("#fff", "fbc-keep"), person("#6FD3C0", "fbc-wiped"));
  }

  function button(cls, text, onClick) {
    const el = make("button", cls, text);
    el.type = "button";
    el.addEventListener("click", onClick);
    return el;
  }

  const plural = (count, kind = state.kind) => `${count} ${kind === "groups" ? "group" : "friend"}${count === 1 ? "" : "s"}`;
  const selectedEntries = () => state.entries.filter(e => state.selected.has(e.id));
  const initial = name => (name.match(/[\p{L}\p{N}]/u) || ["?"])[0].toUpperCase();

  function closeDashboard() {
    stopRun();
    state.panel?.remove();
    state.panel = null;
    state.ui = null;
  }

  function goTo(kind) {
    try { sessionStorage.setItem(REOPEN_KEY, "1"); } catch { /* the popup can still reopen it */ }
    location.href = PAGES[kind];
  }

  function openDashboard() {
    if (state.panel) { closeDashboard(); return; }
    if (!state.scanned) state.kind = currentKind();

    const root = make("div");
    root.id = "fbc-root";
    const panel = make("section", "fbc-panel");
    panel.setAttribute("aria-label", "fb-clean dashboard");

    const head = make("header", "fbc-head");
    const close = button("fbc-close", "×", closeDashboard);
    close.setAttribute("aria-label", "Close dashboard");
    const tabs = make("nav", "fbc-tabs");
    const friendsTab = button("fbc-tab", "Friends", () => goTo("friends"));
    const groupsTab = button("fbc-tab", "Groups", () => goTo("groups"));
    tabs.append(friendsTab, groupsTab);
    head.append(logo(), make("span", "fbc-name", "fb-clean"), tabs, close);

    const tools = make("div", "fbc-tools");
    const search = make("input", "fbc-search");
    search.type = "search";
    search.placeholder = "Search names";
    search.setAttribute("aria-label", "Search names");
    search.value = state.filter;
    search.addEventListener("input", () => { state.filter = norm(search.value).toLowerCase(); sync(); });
    const scanBtn = button("fbc-btn fbc-quiet", "Scan this page", scan);
    tools.append(search, scanBtn);

    const pickBar = make("div", "fbc-pick");
    const summary = make("span", "fbc-summary");
    const selectBtn = button("fbc-link", "Select all shown", () => { filteredEntries().filter(e => state.results.get(e.id)?.status !== "done").forEach(e => state.selected.add(e.id)); sync(); });
    const clearBtn = button("fbc-link", "Clear", () => { state.selected.clear(); sync(); });
    pickBar.append(summary, selectBtn, clearBtn);

    const list = make("div", "fbc-list");
    const foot = make("footer", "fbc-foot");
    const progress = make("div", "fbc-progress");
    progress.setAttribute("role", "status");
    const track = make("div", "fbc-track");
    const bar = make("div", "fbc-bar");
    track.append(bar);
    const confirmBox = make("div", "fbc-confirm");
    const actions = make("div", "fbc-actions");
    const actionBtns = {};
    for (const action of Object.keys(VERBS)) {
      actionBtns[action] = button(`fbc-btn ${action === "unfollow" ? "fbc-main" : "fbc-danger"}`, "", () => askRun(action));
    }
    const queueBtn = button("fbc-btn fbc-quiet", "Open in tabs", processQueue);
    const stopBtn = button("fbc-btn fbc-main", "Stop", stopRun);
    actions.append(...Object.values(actionBtns), queueBtn, stopBtn);
    foot.append(progress, track, confirmBox, actions);

    panel.append(head, tools, pickBar, list, foot);
    root.append(panel);
    document.documentElement.append(root);
    state.panel = root;
    state.confirming = null;
    state.ui = { summary, list, tools, pickBar, foot, progress, track, bar, confirmBox, actions, scanBtn, selectBtn, clearBtn, queueBtn, actionBtns, stopBtn, friendsTab, groupsTab, rows: new Map() };
    setProgress(state.progress || "");
    buildRows();
  }

  function filteredEntries() {
    return state.entries.filter(e => e.name.toLowerCase().includes(state.filter) || e.context.toLowerCase().includes(state.filter));
  }

  function emptyState() {
    const box = make("div", "fbc-empty");
    const say = (title, text) => box.append(make("strong", "", title), make("p", "", text));
    if (currentKind() === "unknown") {
      say("Choose what to clean", "Open your friends or your groups. This dashboard will open again there.");
      const row = make("div", "fbc-empty-row");
      row.append(button("fbc-btn fbc-main", "Go to friends", () => goTo("friends")), button("fbc-btn fbc-main", "Go to groups", () => goTo("groups")));
      box.append(row);
    } else if (state.scanned) {
      say("Nothing found on this page", "Wait for your list to load, scroll down a little, then scan again.");
    } else {
      say("Scroll, then scan", "Facebook loads your list as you scroll. Scroll until you see the people or groups you want to remove, then scan.");
      box.append(button("fbc-btn fbc-main", "Scan this page", scan));
    }
    return box;
  }

  // Rows are built once per scan. sync() then only updates them, so focus and scroll stay put.
  function buildRows() {
    if (!state.ui) return;
    const { list, rows } = state.ui;
    rows.clear();
    list.replaceChildren();
    if (!state.entries.length) list.append(emptyState());
    for (const entry of state.entries) {
      const row = make("div", "fbc-item");
      const label = make("label", "fbc-item-label");
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.addEventListener("change", () => {
        checkbox.checked ? state.selected.add(entry.id) : state.selected.delete(entry.id);
        sync();
      });
      const text = make("span", "fbc-item-text");
      const name = make("span", "fbc-item-name", entry.name);
      name.dir = "auto";
      const outcome = make("span", "fbc-result");
      text.append(name, outcome);
      const avatar = make("span", "fbc-avatar", initial(entry.name));
      avatar.setAttribute("aria-hidden", "true");
      label.append(checkbox, avatar, text);
      const open = make("a", "fbc-link", "Open");
      open.href = entry.url;
      open.target = "_blank";
      open.rel = "noopener noreferrer";
      open.setAttribute("aria-label", `Open ${entry.name}`);
      row.append(label, open);
      list.append(row);
      rows.set(entry.id, { row, checkbox, outcome });
    }
    state.ui.noMatch = make("div", "fbc-empty", "No names match your search.");
    list.append(state.ui.noMatch);
    sync();
  }

  function sync() {
    if (!state.ui) return;
    const ui = state.ui;
    const running = Boolean(state.run);
    const count = state.selected.size;
    const shown = new Set(filteredEntries().map(e => e.id));
    for (const [id, { row, checkbox, outcome }] of ui.rows) {
      const result = state.results.get(id);
      row.hidden = !shown.has(id);
      checkbox.checked = state.selected.has(id);
      checkbox.disabled = running || result?.status === "done";
      row.dataset.status = state.run?.current === id ? "working" : result?.status || "";
      outcome.textContent = state.run?.current === id ? "Working on it" : result?.message || "";
    }
    ui.noMatch.hidden = !state.entries.length || shown.size > 0;
    ui.tools.hidden = ui.pickBar.hidden = !state.entries.length;
    ui.summary.textContent = count ? `${count} of ${state.entries.length} selected` : `${plural(state.entries.length)} found`;
    ui.scanBtn.disabled = ui.selectBtn.disabled = ui.friendsTab.disabled = ui.groupsTab.disabled = running;
    ui.clearBtn.disabled = running || !count;
    for (const [action, btn] of Object.entries(ui.actionBtns)) {
      btn.hidden = running || (action === "unfriend") !== (state.kind === "friends");
      btn.disabled = !count;
      btn.textContent = count ? `${VERBS[action]} ${plural(count)}` : VERBS[action];
    }
    ui.queueBtn.hidden = running;
    ui.queueBtn.disabled = !count;
    ui.stopBtn.hidden = !running;
    ui.stopBtn.disabled = Boolean(state.run?.stopped);
    ui.track.hidden = !running;
    ui.bar.style.width = running ? `${100 * state.run.index / state.run.total}%` : "0";
    ui.foot.hidden = !state.entries.length;
    if (state.confirming && (!count || running)) state.confirming = null;
    ui.confirmBox.hidden = !state.confirming;
    ui.actions.hidden = Boolean(state.confirming);
    if (state.confirming) renderConfirm();
    for (const [kind, tab] of [["friends", ui.friendsTab], ["groups", ui.groupsTab]]) {
      if (state.kind === kind) tab.setAttribute("aria-current", "page"); else tab.removeAttribute("aria-current");
    }
  }

  function renderConfirm() {
    const action = state.confirming;
    const queue = selectedEntries();
    const names = queue.slice(0, 5).map(e => e.name).join(", ") + (queue.length > 5 ? ` and ${queue.length - 5} more` : "");
    const undo = {
      unfriend: "To undo this, you must send a new friend request.",
      leave: "To undo this, you must ask to join again.",
      unfollow: "You stay a member but stop seeing posts."
    }[action];
    const row = make("div", "fbc-actions");
    row.append(
      button(`fbc-btn ${action === "unfollow" ? "fbc-main" : "fbc-danger"}`, `Yes, ${VERBS[action].toLowerCase()} ${plural(queue.length)}`, () => { state.confirming = null; runAction(action); }),
      button("fbc-btn fbc-quiet", "Cancel", () => { state.confirming = null; sync(); state.ui.actionBtns[action].focus(); }));
    state.ui.confirmBox.replaceChildren(
      make("strong", "", `${VERBS[action]} ${plural(queue.length)}?`),
      make("p", "fbc-confirm-names", names),
      make("p", "", `${undo} Facebook may limit your account if you remove many at once, so use small batches.`),
      row);
  }

  function askRun(action) {
    if (state.run || !state.selected.size) return;
    state.confirming = action;
    setProgress("");
    sync();
    state.ui.confirmBox.querySelector(".fbc-quiet").focus();
  }

  async function processQueue() {
    const queue = state.entries.filter(e => state.selected.has(e.id));
    if (!queue.length) return;
    const confirmed = queue.length <= 5 || confirm(`Open ${queue.length} new tabs?`);
    if (!confirmed) return;
    for (const entry of queue) {
      window.open(entry.url, "_blank", "noopener");
      await new Promise(resolve => setTimeout(resolve, 350));
    }
  }

  function setProgress(text) {
    state.progress = text;
    if (state.ui) state.ui.progress.textContent = text;
  }

  function stopRun() {
    if (!state.run || state.run.stopped) return;
    state.run.stopped = true;
    setProgress("Stopping after this one");
    sync();
  }

  async function runAction(action) {
    if (state.run) return;
    const queue = state.entries.filter(e => state.selected.has(e.id));
    if (!queue.length) return;
    const run = state.run = { stopped: false, index: 0, total: queue.length, current: null };
    let done = 0, failures = 0, reason = "";
    for (const [index, entry] of queue.entries()) {
      run.current = entry.id;
      setProgress(`${index + 1} of ${queue.length}: ${entry.name}`);
      sync();
      state.ui?.rows.get(entry.id)?.row.scrollIntoView({ block: "nearest" });
      const outcome = await chrome.runtime.sendMessage({ type: "FBCLEAN_RUN_ONE", url: entry.url, name: entry.name, action })
        .catch(error => ({ status: "failed", message: String(error?.message || error) }))
        || { status: "failed", message: "No answer from the worker window." };
      run.current = null;
      run.index = index + 1;
      state.results.set(entry.id, outcome);
      if (outcome.status === "done") { done++; state.selected.delete(entry.id); }
      failures = outcome.status === "failed" ? failures + 1 : 0;
      sync();
      if (outcome.status === "blocked") { reason = `Stopped: ${outcome.message}`; break; }
      if (failures >= MAX_FAILURES) { reason = `Stopped after ${MAX_FAILURES} failures in a row.`; break; }
      if (index === queue.length - 1) break;
      if (!run.stopped) setProgress(`${index + 1} of ${queue.length} finished. Next in ${DELAY_MS / 1000} seconds.`);
      const next = Date.now() + DELAY_MS;
      while (!run.stopped && Date.now() < next) await new Promise(resolve => setTimeout(resolve, 250));
      if (run.stopped) { reason = "Stopped by you."; break; }
    }
    state.run = null;
    // After a block, leave the worker window open so the user can see what Facebook is asking.
    if (!reason.startsWith("Stopped: ")) chrome.runtime.sendMessage({ type: "FBCLEAN_CLOSE_WORKER" }).catch(() => {});
    setProgress(`${done} of ${queue.length} done. ${reason}`.trim());
    sync();
  }

  try {
    if (sessionStorage.getItem(REOPEN_KEY)) {
      sessionStorage.removeItem(REOPEN_KEY);
      openDashboard();
    }
  } catch { /* storage is blocked, so open it from the popup */ }

  chrome.runtime.onMessage.addListener(message => {
    if (message?.type === "FBCLEAN_OPEN_DASHBOARD") openDashboard();
  });
})();