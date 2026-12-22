// Performs one cleanup action on the profile/group page that is currently open.
// Runs in the worker window that background.js controls.
(() => {
  "use strict";
  if (globalThis.__fbCleanActions) return;

  const instance = crypto.randomUUID();
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const result = (status, message) => ({ status, message });

  // Facebook's own English labels. The Facebook interface must be in English.
  const ACTIONS = {
    unfriend: {
      state: /^(friends|add friend|cancel request|confirm request|respond)$/i,
      active: /^friends$/i,
      item: /^unfriend$/i,
      confirm: /^(confirm|unfriend)$/i,
      dialog: /unfriend|as your friend/i,
      inactive: "Not in your friends list (or the Friends button was not found)."
    },
    leave: {
      state: /^(joined|join group|join|cancel request)$/i,
      active: /^joined$/i,
      item: /^leave group$/i,
      confirm: /^leave( group)?$/i,
      dialog: /leave/i,
      inactive: "You are not a member (or the Joined button was not found)."
    },
    unfollow: {
      state: /^(joined|join group|join|cancel request)$/i,
      active: /^joined$/i,
      item: /^unfollow( group)?$/i,
      undone: /^follow( group)?$/i,
      inactive: "You are not a member (or the Joined button was not found)."
    }
  };

  const BLOCK_PATH = /^\/(checkpoint|login|captcha)/i;
  const BLOCK_TEXT = /temporarily blocked|can.t use this feature|going too fast|misusing this feature|security check|confirm your identity/i;
  const ADMIN_TEXT = /\badmin|delete (this |the )?group/i;

  const visible = el => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
  const all = (selector, root = document) => [...root.querySelectorAll(selector)].filter(visible);
  const labels = el => [el.getAttribute("aria-label"), (el.innerText || "").trim().split("\n")[0]]
    .map(s => (s || "").replace(/\s+/g, " ").trim()).filter(Boolean);
  const matches = (el, re) => labels(el).some(label => re.test(label));
  const simplify = s => String(s || "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "");

  async function waitFor(fn, timeout = 8000) {
    const end = Date.now() + timeout;
    for (;;) {
      const value = fn();
      if (value) return value;
      if (Date.now() >= end) return null;
      await sleep(200);
    }
  }

  function isBlocked() {
    return BLOCK_PATH.test(location.pathname) ||
      all('[role="dialog"], [role="alertdialog"], [role="alert"]').some(el => BLOCK_TEXT.test(el.innerText));
  }

  // The first relationship button in the page is the one in the profile/group header.
  function stateButton(spec) {
    return all('[role="main"] [role="button"], [role="main"] button').find(el => matches(el, spec.state));
  }
  const isActive = spec => {
    const button = stateButton(spec);
    return Boolean(button && matches(button, spec.active));
  };
  const menuItem = re => all('[role="menuitem"], [role="menu"] [role="button"]').find(el => matches(el, re));

  // Groups show their name in an h1. Profiles have no h1: the name is a button in the
  // header, before the Friends button. Later buttons belong to posts, so they are ignored.
  function pageMatches(name, spec) {
    const wanted = simplify(name);
    if (!wanted) return false;
    if (all("h1").some(h => simplify(h.innerText).includes(wanted))) return true;
    const button = stateButton(spec);
    return Boolean(button) && all('[role="main"] [role="button"], [role="main"] h2').some(el =>
      (el.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING) &&
      labels(el).some(label => simplify(label) === wanted));
  }

  function closeOverlays() {
    const cancel = all('[role="dialog"] [role="button"], [role="dialog"] button').find(el => matches(el, /^cancel$/i));
    if (cancel) cancel.click();
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, bubbles: true }));
  }

  function findDialog(spec) {
    for (const dialog of all('[role="dialog"], [role="alertdialog"]')) {
      if (!spec.dialog.test(dialog.innerText)) continue;
      const button = all('[role="button"], button', dialog).find(el => matches(el, spec.confirm));
      if (button) return { dialog, button };
    }
    return null;
  }

  async function attempt(name, spec) {
    if (!await waitFor(() => isBlocked() || pageMatches(name, spec), 15000)) {
      return result("skipped", "The page name does not match the selected entry, so nothing was clicked.");
    }
    if (isBlocked()) return result("blocked", "Facebook is asking for a login or check, or has limited this action.");
    const button = await waitFor(() => stateButton(spec), 10000);
    if (!button || !matches(button, spec.active)) return result("skipped", spec.inactive);

    button.click();
    const item = await waitFor(() => menuItem(spec.item));
    if (!item) {
      if (spec.undone && menuItem(spec.undone)) return result("skipped", "Already unfollowed.");
      return result("failed", "The menu option was not found. Facebook must be in English, or its layout has changed.");
    }
    item.click();

    if (spec.undone) {
      // Unfollowing keeps the Joined button, so reopen the menu and check that it now offers Follow.
      await sleep(1500);
      if (isBlocked()) return result("blocked", "Facebook has limited this action.");
      if (!menuItem(spec.undone) && !menuItem(spec.item)) stateButton(spec)?.click();
      return await waitFor(() => menuItem(spec.undone))
        ? result("done", "Unfollowed")
        : result("failed", "Unfollow was clicked but could not be verified. Check this group yourself.");
    }

    const step = await waitFor(() => isBlocked() || findDialog(spec) || !isActive(spec));
    if (isBlocked()) return result("blocked", "Facebook has limited this action.");
    if (!step) return result("failed", "Facebook's confirmation box was not found.");
    if (step.button) {
      if (spec === ACTIONS.leave && ADMIN_TEXT.test(step.dialog.innerText)) {
        return result("skipped", "You appear to be an admin of this group. Leave it yourself.");
      }
      step.button.click();
    }

    const finished = await waitFor(() => {
      if (isBlocked()) return "blocked";
      return !findDialog(spec) && !isActive(spec) ? "done" : null;
    }, 12000);
    if (finished === "blocked") return result("blocked", "Facebook has limited this action.");
    if (!finished) return result("failed", "Confirmed, but the change could not be verified. Check it yourself.");
    return result("done", spec === ACTIONS.leave ? "Left group" : "Unfriended");
  }

  async function perform({ name, action }) {
    const spec = Object.hasOwn(ACTIONS, action) ? ACTIONS[action] : null;
    if (!spec) return result("failed", "Unknown action.");
    try {
      const outcome = await attempt(name, spec);
      if (outcome.status !== "blocked") closeOverlays();
      return outcome;
    } catch (error) {
      return result("failed", String(error?.message || error));
    }
  }

  globalThis.__fbCleanActions = true;
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === "FBCLEAN_PING") { sendResponse({ instance }); return; }
    if (message?.type === "FBCLEAN_PERFORM") { perform(message).then(sendResponse); return true; }
  });
})();
