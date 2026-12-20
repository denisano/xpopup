import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import jqueryFactory from "jquery";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CORE_SCRIPTS = [
  "jquery.xpopup.js",
  "xpopup_utils.js",
  "xpopup_storage.js",
];
const FULL_SCRIPTS = [
  ...CORE_SCRIPTS,
  "xpopup_window_ctrl.js",
  "xpopup_types.js",
];

function wait(ms = 20) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createEnv({
  url = "http://localhost/",
  body = "",
  scripts = FULL_SCRIPTS,
} = {}) {
  const dom = new JSDOM(
    `<!doctype html><html><head></head><body>${body}</body></html>`,
    {
      url,
      runScripts: "outside-only",
      pretendToBeVisual: true,
    },
  );
  const { window } = dom;

  if (!window.matchMedia) {
    window.matchMedia = (media) => ({
      matches: false,
      media,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
    });
  }

  window.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };

  window.Element.prototype.animate = function () {
    return {
      finished: Promise.resolve(),
      cancel() {},
      play() {},
      pause() {},
    };
  };

  const $ = jqueryFactory(window);
  window.$ = window.jQuery = $;

  for (const name of scripts) {
    const source = fs.readFileSync(
      path.join(ROOT, "src", "js", name),
      "utf8",
    );
    window.eval(source);
  }

  return { dom, window, $ };
}

test("isPhone/isTablet are recomputed after viewport changes", () => {
  const { window, $ } = createEnv({ scripts: CORE_SCRIPTS });
  Object.defineProperty(window.navigator, "userAgent", {
    value:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148",
    configurable: true,
  });
  Object.defineProperty(window, "innerWidth", {
    value: 390,
    configurable: true,
    writable: true,
  });
  window.ontouchstart = null;

  const utils = $.xpopup.getUtils();
  assert.equal(utils.isPhone(), true);

  window.innerWidth = 1200;
  assert.equal(utils.isPhone(), false);

  window.innerWidth = 800;
  assert.equal(utils.isPhone(), false);
  assert.equal(utils.isTablet(), true);

  window.innerWidth = 1400;
  assert.equal(utils.isTablet(), false);
});

test("isScrollbarOverlay does not cache measurements", () => {
  const { window, $ } = createEnv({ scripts: CORE_SCRIPTS });
  const utils = $.xpopup.getUtils();
  const proto = window.HTMLElement.prototype;

  let offsetWidth = 100;
  let clientWidth = 85;
  Object.defineProperty(proto, "offsetWidth", {
    get() {
      return offsetWidth;
    },
    configurable: true,
  });
  Object.defineProperty(proto, "clientWidth", {
    get() {
      return clientWidth;
    },
    configurable: true,
  });

  assert.equal(utils.isScrollbarOverlay(), false);

  offsetWidth = 100;
  clientWidth = 100;
  assert.equal(utils.isScrollbarOverlay(), true);
});

test("missing plugins are handled safely without TypeErrors", () => {
  const { $ } = createEnv({ scripts: CORE_SCRIPTS });
  const api = $.xpopup;

  assert.equal(api.pluginGet("missing"), null);
  assert.equal(api.pluginGetContentTypePlugin("missing"), null);
  assert.equal(api.pluginInvoke("missing", "doSomething"), null);
  assert.doesNotThrow(() => api.pluginInvokeAll("window_ready", null));
  assert.doesNotThrow(() =>
    api.setGlobalSettings({ "content_type.missing": { skin: "lite" } }),
  );
  assert.doesNotThrow(() =>
    api.open({ type: "inline", content: "#missing" }),
  );
  assert.doesNotThrow(() => api.close());
  assert.equal(api.isOpen(), false);
});

test("storage compares numeric and string ids consistently", () => {
  const { $ } = createEnv({ scripts: CORE_SCRIPTS });
  const st = $.xpopup.getStorage();

  st.activateBox(1);
  const winData = {
    id: 42,
    opts: { id: 42 },
    autoDetectedOptions: {},
  };
  st.addWindowToBox(winData);

  assert.equal(st.getWindowIndex("42"), 0);
  assert.equal(st.getBoxWindow("42").id, 42);
  assert.equal(
    st.findWindows({ id: "42" }).length,
    1,
    "string id should find numeric window id",
  );
  assert.equal(
    st.findWindows({ id: "42", opened: true }).length,
    1,
    "unknown filter keys should not discard windows",
  );
});

test("gallery preload cache and timer are cleared on close", async () => {
  const items = Array.from(
    { length: 10 },
    (_, i) =>
      `<a href="https://example.com/${i}.jpg" rel="xbox[test]" class="b-xpopup-gallery">${i}</a>`,
  ).join("");
  const { window, $ } = createEnv({
    body: `<div id="gallery">${items}</div>`,
  });
  const triggerEl = window.document.querySelector(".b-xpopup-gallery");

  $.xpopup.open(
    {
      type: "image",
      content: triggerEl.getAttribute("href"),
      preloader: true,
      boxAnimation: false,
      bgAnimation: false,
    },
    triggerEl,
  );

  const winData = $.xpopup.getStorage().getCurrentWindow();
  assert.ok(winData._galleryPreloadCache, "preload cache should be created");
  assert.ok(winData._galleryPreloadTimer, "delayed preload should be scheduled");

  $.xpopup.close();

  assert.equal(winData._galleryPreloadCache, null);
  assert.equal(winData._galleryPreloadTimer, null);

  await wait(650);
  assert.equal(winData._galleryPreloadCache, null);
  assert.equal(winData._galleryPreloadTimer, null);
});

test("autorun opens direct xpopup hash link", async () => {
  const { window, $ } = createEnv({
    url: "http://localhost/#xpopup=type:inline,content:%23pop1",
    body: `<div id="pop1" style="display:none">Hello</div>`,
    scripts: [...FULL_SCRIPTS, "xpopup_autorun.js"],
  });

  await wait(50);
  assert.equal($.xpopup.isOpen(), true);
  window.close();
});

test("autorun ignores hash tabs inside popup and closes on empty hash", async () => {
  const { window, $ } = createEnv({
    body: `<div id="pop1" style="display:none">Hello</div>`,
    scripts: [...FULL_SCRIPTS, "xpopup_autorun.js"],
  });
  await wait(30);

  $.xpopup.open({
    type: "inline",
    content: "#pop1",
    boxAnimation: false,
    bgAnimation: false,
  });
  assert.equal($.xpopup.isOpen(), true);

  window.location.hash = "#tab-2";
  await wait(50);
  assert.equal(
    $.xpopup.isOpen(),
    true,
    "clicking an in-page hash tab must not close popup",
  );

  window.location.hash = "";
  await wait(50);
  assert.equal($.xpopup.isOpen(), false);
});

test("autorun closes popup when navigating back past xpopup hash", async () => {
  const { window, $ } = createEnv({
    url: "http://localhost/#section",
    body: `<div id="pop1" style="display:none">Hello</div>`,
    scripts: [...FULL_SCRIPTS, "xpopup_autorun.js"],
  });
  await wait(30);

  window.location.hash = "xpopup=type:inline,content:%23pop1";
  await wait(50);
  assert.equal($.xpopup.isOpen(), true);

  window.location.hash = "#tab-2";
  await wait(50);
  assert.equal($.xpopup.isOpen(), true);

  window.history.back();
  await wait(100);
  assert.equal($.xpopup.isOpen(), true, "back to xpopup hash keeps popup open");

  window.history.back();
  await wait(100);
  assert.equal(
    $.xpopup.isOpen(),
    false,
    "back to non-xpopup hash closes popup",
  );
  window.close();
});
