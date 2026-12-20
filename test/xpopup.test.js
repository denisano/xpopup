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

test("open() returns window id and window getters expose winData", () => {
  const { window, $ } = createEnv({
    body: `<div id="pop1" style="display:none">Hello</div>`,
  });

  const id = $.xpopup.open({
    type: "inline",
    content: "#pop1",
    headerCaption: "One",
    boxAnimation: false,
    bgAnimation: false,
  });

  assert.equal(typeof id, "string");
  assert.ok(id.length > 0);
  assert.equal($.xpopup.getCurrentWindow().id, id);
  assert.equal($.xpopup.getWindow(id).id, id);
  assert.equal($.xpopup.getWindow("missing-id"), null);
  assert.equal($.xpopup.getWindows().length, 1);
  assert.equal($.xpopup.getWindows()[0].id, id);

  $.xpopup.close();
  assert.equal($.xpopup.getCurrentWindow(), null);
  assert.equal(window.document.querySelector("#pop1") !== null, true);
});

test("update() changes options without losing content DOM state", () => {
  const { window, $ } = createEnv({
    body: `<div id="pop1" style="display:none"><input id="keep-input" value="initial"></div>`,
  });

  const id = $.xpopup.open({
    type: "inline",
    content: "#pop1",
    headerCaption: "One",
    boxAnimation: false,
    bgAnimation: false,
  });

  const input = window.document.querySelector("#keep-input");
  input.value = "typed by user";

  $.xpopup.update({
    headerCaption: "Two",
    skin: "vk",
    footerActions: [{ text: "Закрыть", xtype: "close" }],
  });

  assert.equal($.xpopup.getWindow(id).opts.headerCaption, "Two");
  assert.equal(
    window.document
      .querySelector(".b-xpopup__header-caption")
      .textContent.trim(),
    "Two",
  );
  assert.equal(
    window.document.querySelector("#keep-input").value,
    "typed by user",
  );
  assert.equal(
    window.document
      .querySelector(".b-xpopup__box")
      .classList.contains("b-xpopup_skin_vk"),
    true,
  );
  assert.ok(window.document.querySelector(".b-xpopup__footer"));

  $.xpopup.close();
});

test("update() replaces inline content and restores previous inline node", () => {
  const { window, $ } = createEnv({
    body: `
      <div id="pop1" style="display:none">First content</div>
      <div id="pop2" style="display:none">Second content</div>
    `,
  });

  const id = $.xpopup.open({
    type: "inline",
    content: "#pop1",
    headerCaption: "Inline",
    boxAnimation: false,
    bgAnimation: false,
  });

  assert.equal(
    window.document.querySelector(".b-xpopup__content").textContent.trim(),
    "First content",
  );

  $.xpopup.update({ content: "#pop2" });
  assert.equal(
    window.document.querySelector(".b-xpopup__content").textContent.trim(),
    "Second content",
  );
  assert.equal(
    window.document.querySelector(".b-x-popup__content #pop1"),
    null,
  );
  // Старый inline-узел возвращён на исходное место в документе
  assert.ok(window.document.querySelector("body > #pop1"));
  assert.equal($.xpopup.getWindow(id).opts.content, "#pop2");

  $.xpopup.update({ html: '<div class="raw-html">Raw HTML content</div>' });
  assert.equal(
    window.document.querySelector(".b-x-popup__content .raw-html")
      ?.textContent,
    undefined,
  );
  assert.equal(
    window.document.querySelector(".b-xpopup__content .raw-html").textContent,
    "Raw HTML content",
  );
  // #pop2 тоже возвращён в документ после замены на raw HTML
  assert.ok(window.document.querySelector("body > #pop2"));

  $.xpopup.close();
  assert.ok(window.document.querySelector("body > #pop1"));
  assert.ok(window.document.querySelector("body > #pop2"));
});

test("chained inline windows replace previous content instead of appending", () => {
  const { window, $ } = createEnv();

  const contentContainer = () =>
    window.document.querySelector(".b-xpopup__content");

  const firstId = $.xpopup.open({
    type: "inline",
    headerCaption: "Step 1",
    content: '<div class="step-one">Step one</div>',
    boxAnimation: false,
    bgAnimation: false,
  });

  assert.equal(contentContainer().children.length, 1);
  assert.equal(contentContainer().textContent.trim(), "Step one");

  // Открываем второе окно несколько раз — контент не должен накапливаться.
  for (let i = 0; i < 3; i++) {
    $.xpopup.open({
      type: "inline",
      headerCaption: "Step 2",
      backBtn: true,
      content: '<div class="step-two">Step two</div>',
      boxAnimation: false,
      bgAnimation: false,
    });

    assert.equal(contentContainer().children.length, 1);
    assert.equal(contentContainer().textContent.trim(), "Step two");
  }

  // Возврат по цепочке также заменяет контент, а не добавляет его.
  for (let i = 0; i < 5 && $.xpopup.getCurrentWindow().id !== firstId; i++) {
    $.xpopup.back();
    assert.equal(contentContainer().children.length, 1);
  }
  assert.equal($.xpopup.getCurrentWindow().id, firstId);
  assert.equal(contentContainer().children.length, 1);
  assert.equal(contentContainer().textContent.trim(), "Step one");

  $.xpopup.close();
});

test("update() updates content of a background window by id", () => {
  const { window, $ } = createEnv({
    body: `
      <div id="parent1" style="display:none">Parent 1</div>
      <div id="parent2" style="display:none">Parent 2</div>
      <div id="child" style="display:none">Child</div>
    `,
  });

  const parentId = $.xpopup.open({
    id: "api-parent",
    type: "inline",
    content: "#parent1",
    headerCaption: "Parent",
    boxAnimation: false,
    bgAnimation: false,
  });
  assert.equal(parentId, "api-parent");

  const childId = $.xpopup.open({
    type: "inline",
    content: "#child",
    headerCaption: "Child",
    boxAnimation: false,
    bgAnimation: false,
  });
  assert.notEqual(childId, parentId);
  assert.equal($.xpopup.getCurrentWindow().id, childId);

  // Фоновое (не текущее) окно обновляем по id
  const updated = $.xpopup.update(
    { headerCaption: "Parent updated", content: "#parent2" },
    parentId,
  );
  assert.equal(updated.id, parentId);
  assert.equal($.xpopup.getWindow(parentId).opts.headerCaption, "Parent updated");
  // Текущее окно осталось прежним
  assert.equal(
    window.document.querySelector(".b-xpopup__content").textContent.trim(),
    "Child",
  );

  $.xpopup.back();
  assert.equal($.xpopup.getCurrentWindow().id, parentId);
  assert.equal(
    window.document
      .querySelector(".b-xpopup__header-caption")
      .textContent.trim(),
    "Parent updated",
  );
  assert.equal(
    window.document.querySelector(".b-xpopup__content").textContent.trim(),
    "Parent 2",
  );

  $.xpopup.close();
});

test("update() reloads iframe content source and supports id-first call", () => {
  const { window, $ } = createEnv();

  const id = $.xpopup.open({
    type: "iframe",
    content: "https://example.com/first",
    headerCaption: "Frame",
    boxAnimation: false,
    bgAnimation: false,
  });

  $.xpopup.update(id, { content: "https://example.com/second" });

  assert.equal(
    window.document
      .querySelector(".b-xpopup__content iframe")
      .getAttribute("src"),
    "https://example.com/second",
  );

  assert.equal($.xpopup.update({ content: "x" }, "unknown-id"), null);
  assert.equal($.xpopup.update(null), null);

  $.xpopup.close();
});

test("update() reloads AJAX content and ignores stale responses", async () => {
  const { window, $ } = createEnv();

  const calls = [];
  $.ajax = (opts) => {
    const req = {
      opts,
      aborted: false,
      abort() {
        this.aborted = true;
      },
    };
    calls.push(req);
    return req;
  };

  const id = $.xpopup.open({
    type: "ajax",
    content: "https://example.com/first",
    headerCaption: "AJAX",
    boxAnimation: false,
    bgAnimation: false,
  });

  assert.equal(calls.length, 1);

  $.xpopup.update({ content: "https://example.com/second" });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].aborted, true);
  assert.equal(calls[1].opts.url, "https://example.com/second");

  // Запоздалый ответ старого запроса не должен затирать новый контент
  calls[0].opts.success("<div class='ajax-first'>Stale</div>", "success", calls[0]);
  assert.equal(
    window.document.querySelector(".b-xpopup__content .ajax-first"),
    null,
  );

  calls[1].opts.success("<div class='ajax-second'>Second</div>", "success", calls[1]);
  assert.equal(
    window.document.querySelector(".b-xpopup__content .ajax-second")
      .textContent,
    "Second",
  );
  assert.equal($.xpopup.getWindow(id).opts.content, "https://example.com/second");

  // Повторное обновление уже загруженного окна
  $.xpopup.update({ content: "https://example.com/third" });
  assert.equal(calls.length, 3);
  calls[2].opts.success("<div class='ajax-third'>Third</div>", "success", calls[2]);
  assert.equal(
    window.document.querySelector(".b-xpopup__content .ajax-third")
      .textContent,
    "Third",
  );

  $.xpopup.close();
});

test("update() keeps window height while new content is loading", () => {
  const { window, $ } = createEnv();

  const calls = [];
  $.ajax = (opts) => {
    const req = {
      opts,
      abort() {},
    };
    calls.push(req);
    return req;
  };

  $.xpopup.open({
    type: "ajax",
    content: "https://example.com/first",
    headerCaption: "AJAX",
    boxAnimation: false,
    bgAnimation: false,
  });

  const originalOuterHeight = $.fn.outerHeight;
  $.fn.outerHeight = function () {
    return 320;
  };

  try {
    $.xpopup.update({ content: "https://example.com/second" });

    const container = window.document.querySelector(
      ".b-xpopup__content-container",
    );
    assert.equal(container.style.minHeight, "320px");

    calls[1].opts.success(
      "<div class='ajax-second'>Second</div>",
      "success",
      calls[1],
    );
    assert.equal(container.style.minHeight, "");
    assert.equal(
      window.document.querySelector(".b-xpopup__content .ajax-second")
        .textContent,
      "Second",
    );
  } finally {
    $.fn.outerHeight = originalOuterHeight;
    $.xpopup.close();
  }
});

test("update() changes content type and ignores unknown id-only open", () => {
  const { window, $ } = createEnv({
    body: `<div id="pop-type" style="display:none">Inline type</div>`,
  });

  const id = $.xpopup.open({
    type: "inline",
    content: "#pop-type",
    headerCaption: "Type",
    boxAnimation: false,
    bgAnimation: false,
  });

  $.xpopup.update({
    type: "iframe",
    content: "https://example.com/embed",
  });

  assert.ok(window.document.querySelector(".b-xpopup__content iframe"));
  assert.equal($.xpopup.getWindow(id).opts.type, "iframe");
  assert.ok(window.document.querySelector("body > #pop-type"));

  $.xpopup.close();

  assert.throws(
    () => $.xpopup.open({ id: "missing-window" }),
    (err) => err.name === "SyntaxError",
  );
  assert.equal($.xpopup.update({}), null);
  assert.equal($.xpopup.update({ headerCaption: "x" }, "missing-window"), null);
});
