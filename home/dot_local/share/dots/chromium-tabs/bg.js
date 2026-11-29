// The Playwright Extension keeps a session's tabs in a tab group and turns it grey once the session ends; the CLI cannot close them itself, since it reopens a blank tab whenever it has none, so the tabs of an ended agent group close here. The group's title is the session's name, so the playwright-cli wrapper colours every agent group cyan, and a group seen cyan is an agent's. An unnamed session's group keeps the extension's own "Playwright · <client>" title.
const AGENT = 'cyan';
const unnamed = (group) => (group.title ?? '').startsWith('Playwright · ');

// The ids live in session storage, so a restarted service worker still knows them.
const agents = chrome.storage.session.get('agents').then(({ agents = [] }) => new Set(agents));
async function learn(group) {
  const known = await agents;
  known.add(group.id);
  await chrome.storage.session.set({ agents: [...known] });
}

async function closeTabs(group) {
  const tabs = await chrome.tabs.query({ groupId: group.id });
  await chrome.tabs.remove(tabs.map((tab) => tab.id)).catch(() => {});
}

chrome.tabGroups.onUpdated.addListener(async (group) => {
  if (group.color === AGENT) return learn(group);
  if (group.color === 'grey' && ((await agents).has(group.id) || unnamed(group))) await closeTabs(group);
});

// No session is live when the browser starts, so a cyan group then is one a crashed or restarted browser left.
chrome.runtime.onStartup.addListener(async () => {
  for (const group of await chrome.tabGroups.query({})) {
    if (group.color === AGENT || (group.color === 'grey' && unnamed(group))) await closeTabs(group);
  }
});
// A reload can come mid-session, so it only learns the cyan groups.
chrome.runtime.onInstalled.addListener(async () => {
  for (const group of await chrome.tabGroups.query({})) {
    if (group.color === AGENT) await learn(group);
    else if (group.color === 'grey' && unnamed(group)) await closeTabs(group);
  }
});
