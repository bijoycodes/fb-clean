// Opens each queued profile/group in one worker window and asks content/actions.js to act on it.
"use strict";

const ACTIONS = ["unfriend", "leave", "unfollow"];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const ping = tabId => chrome.tabs.sendMessage(tabId, { type: "FBCLEAN_PING" }).catch(() => null);

async function openInWorker(url) {
  const { workerTabId } = await chrome.storage.session.get("workerTabId");
  if (workerTabId !== undefined && await chrome.tabs.get(workerTabId).catch(() => null)) {
    const before = await ping(workerTabId);
    await chrome.tabs.update(workerTabId, { url });
    return { tabId: workerTabId, oldInstance: before?.instance };
  }
  const win = await chrome.windows.create({ url, type: "popup", width: 1100, height: 800 });
  const tabId = win.tabs[0].id;
  await chrome.storage.session.set({ workerTabId: tabId });
  return { tabId };
}

async function runOne({ url, name, action }) {
  if (!ACTIONS.includes(action) || !String(url).startsWith("https://www.facebook.com/")) {
    return { status: "failed", message: "Invalid request." };
  }
  const { tabId, oldInstance } = await openInWorker(url);
  const end = Date.now() + 30000;
  while (Date.now() < end) {
    await sleep(400);
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab) return { status: "blocked", message: "The worker window was closed." };
    if (tab.status !== "complete") continue;
    const reply = await ping(tabId);
    // A new instance id proves that the new page answered, not the previous one.
    if (!reply || reply.instance === oldInstance) continue;
    return await chrome.tabs.sendMessage(tabId, { type: "FBCLEAN_PERFORM", name, action });
  }
  return { status: "failed", message: "The page did not finish loading." };
}

async function closeWorker() {
  const { workerTabId } = await chrome.storage.session.get("workerTabId");
  await chrome.storage.session.remove("workerTabId");
  if (workerTabId !== undefined) await chrome.tabs.remove(workerTabId).catch(() => {});
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "FBCLEAN_RUN_ONE") {
    runOne(message).then(sendResponse, error => sendResponse({ status: "failed", message: String(error?.message || error) }));
    return true;
  }
  if (message?.type === "FBCLEAN_CLOSE_WORKER") {
    closeWorker().then(() => sendResponse(true), () => sendResponse(false));
    return true;
  }
});
