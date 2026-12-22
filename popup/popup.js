const FRIENDS_URL = "https://www.facebook.com/friends/list/";
const button = document.getElementById("dashboard");
const activeTab = async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
const onFacebook = tab => Boolean(tab?.url?.startsWith("https://www.facebook.com/"));

activeTab().then(tab => {
  if (!onFacebook(tab)) button.textContent = "Go to Facebook friends";
});

button.addEventListener("click", async () => {
  const tab = await activeTab();
  if (!onFacebook(tab)) {
    await chrome.tabs.create({ url: FRIENDS_URL });
    window.close();
    return;
  }
  try {
    await chrome.tabs.sendMessage(tab.id, { type: "FBCLEAN_OPEN_DASHBOARD" });
    window.close();
  } catch {
    document.getElementById("status").textContent = "Refresh the Facebook tab, then try again.";
  }
});
