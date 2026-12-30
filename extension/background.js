"use strict";

// Accept data from our top-level Netflix content script, never a destination URL.
function destination(message, sender) {
  if (
    sender.id !== chrome.runtime.id ||
    sender.frameId !== 0 ||
    !Number.isInteger(sender.tab?.id) ||
    sender.tab.id < 0 ||
    !Number.isInteger(sender.tab.windowId) ||
    sender.tab.windowId < 0 ||
    !URL.canParse(sender.url) ||
    !message ||
    Object.keys(message).length !== 2
  )
    return;
  const source = new URL(sender.url);
  if (
    source.protocol !== "https:" ||
    source.port ||
    sender.origin !== source.origin ||
    !/(^|\.)netflix\.com$/.test(source.hostname)
  )
    return;

  const { type, value } = message;
  if (typeof value !== "string") return;
  if (type === "imdb-search" && value.trim() && value.length <= 1024 && !/\p{Cc}/u.test(value)) {
    return "https://www.imdb.com/find/?" + new URLSearchParams({ q: value });
  }
  if (type === "imdb-title" && /^tt\d{7,10}$/.test(value)) {
    return "https://www.imdb.com/title/" + value + "/";
  }
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  const url = destination(message, sender);
  if (!url) return false;
  chrome.tabs.create({ url, windowId: sender.tab.windowId, active: true }).then(
    () => reply(true),
    () => reply(false),
  );
  return true;
});
