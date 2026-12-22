<img src="icons/icon128.png" alt="fb-clean logo" width="96" height="96">

# fb-clean

A Chrome extension that lists your Facebook friends and groups, then automatically unfriends, leaves or unfollows the ones you select. Version 0.4.0, Manifest V3.

fb-clean is an independent project. It is not made or endorsed by Facebook or Meta.

## Install or update
1. Download or clone this repository.
2. Open `chrome://extensions` and enable Developer mode.
3. Click **Load unpacked** and select this folder. If it is already installed, click its reload icon.
4. Refresh any open Facebook tabs.

## Use
1. Set Facebook's language to **English** and log in.
2. Click the fb-clean icon, then **Open dashboard**. If you are not on Facebook, the button is **Go to Facebook friends**; click the icon again once that page loads.
3. Choose **Friends** or **Groups**. The dashboard opens again on that page.
4. Scroll down so Facebook loads the entries you need, then click **Scan this page**.
5. Search and tick entries.
6. Click an action, check the names, and confirm once:
   - Friends: **Unfriend**
   - Groups: **Leave**, or **Unfollow** to stay a member but stop seeing its posts
7. Keep the dashboard tab and the worker window open and visible. Each entry shows its result. **Stop** ends the run after the current entry.

**Open in tabs** opens the selected entries so you can do the action yourself.

## How automatic actions work
- `background.js` opens each entry in one worker window. `content/actions.js` clicks Facebook's own buttons there, including its confirmation box.
- `content/cleaner.js` is the dashboard. It processes entries one at a time, with a 10 second pause between them (`DELAY_MS`).
- Nothing is clicked if the page name does not match the selected entry, or if you are not a friend or member.
- Groups are skipped when Facebook's leave box mentions admins or deleting the group.
- The run stops if Facebook shows a login, security check or "temporarily blocked" message, if the worker window is closed, or after 20 failures in a row.
- Closing the dashboard, or closing or reloading its tab, also ends the run after the current entry.

## Risks and limits
- Removals are real. Undoing one means sending a new friend request or asking to join again.
- Facebook's terms restrict automated actions, and it may limit or lock accounts that remove many entries quickly. Start with one entry and use small batches.
- Only entries currently loaded on the page are scanned. Facebook changes its markup often, so scans can miss entries or include wrong ones, and buttons may stop being found.

## Privacy
No backend, remote API, analytics, or requests to anyone except Facebook. The scanned list and selection stay in the page's memory and are lost on reload. Chrome session storage holds the worker window's tab id. The Facebook tab's session storage briefly holds one flag that reopens the dashboard after you switch between Friends and Groups.

## Logo
The source is `icons/logo.svg`. The PNG sizes are exported from it, and `content/cleaner.js` draws the same shape in the dashboard header.
