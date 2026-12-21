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

  const resizeObservers = [];
  window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      resizeObservers.push(this);
    }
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

  return { dom, window, $, resizeObservers };
}

function stubAnimations(window, { finish = () => Promise.resolve() } = {}) {
  const calls = [];
  window.Element.prototype.animate = function (keyframes, timing) {
    const animation = {
      target: this,
      keyframes,
      timing,
      canceled: false,
      cancel() {
        this.canceled = true;
      },
      finished: finish(this),
    };
    calls.push(animation);
    return animation;
  };
  return calls;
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

test("close('win') animates back from the real window size, not the empty shell", () => {
  const { window, $ } = createEnv();
  const calls = stubAnimations(window, {
    finish: () => new Promise(() => {}),
  });

  const originalRect = window.Element.prototype.getBoundingClientRect;
  window.Element.prototype.getBoundingClientRect = function () {
    if (
      this.classList &&
      this.classList.contains("b-xpopup__content-container")
    ) {
      const content = this.querySelector(".b-xpopup__content");
      const isChild = !!(
        content && content.querySelector(".child-content")
      );
      const isParent = !!(
        content && content.querySelector(".parent-content")
      );
      const height = isChild ? 150 : isParent ? 120 : 40;
      const top = isChild ? 309 : isParent ? 324 : 364;
      return {
        width: 400,
        height,
        top,
        left: 0,
        right: 400,
        bottom: top + height,
      };
    }
    return { width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0 };
  };

  try {
    $.xpopup.open({
      type: "inline",
      headerCaption: "Parent",
      html: '<div class="parent-content">Parent</div>',
      boxAnimation: false,
      bgAnimation: false,
    });

    $.xpopup.open({
      type: "inline",
      headerCaption: "Child",
      backBtn: true,
      html: '<div class="child-content">Child</div>',
      boxAnimation: false,
      bgAnimation: false,
      resizeAnimation: false,
    });

    $.xpopup.close("win");

    const containerAnimations = calls.filter((c) =>
      c.target.classList.contains("b-xpopup__content-container"),
    );
    assert.equal(containerAnimations.length, 1);
    assert.equal(containerAnimations[0].keyframes[0].height, "150px");
    assert.equal(containerAnimations[0].keyframes[1].height, "120px");
  } finally {
    window.Element.prototype.getBoundingClientRect = originalRect;
    if ($.xpopup.isOpen()) {
      $.xpopup.close();
    }
  }
});

test("back() restores parent window opened with html option", () => {
  const { window, $ } = createEnv();
  const content = () =>
    window.document.querySelector(".b-xpopup__content").textContent.trim();

  const firstId = $.xpopup.open({
    type: "inline",
    headerCaption: "First",
    html: '<div class="html-parent">Parent html</div>',
    boxAnimation: false,
    bgAnimation: false,
    resizeAnimation: false,
  });

  $.xpopup.open({
    type: "inline",
    headerCaption: "Second",
    backBtn: true,
    html: '<div class="html-child">Child html</div>',
    boxAnimation: false,
    bgAnimation: false,
    resizeAnimation: false,
  });

  assert.equal(content(), "Child html");

  $.xpopup.back();
  assert.equal($.xpopup.getCurrentWindow().id, firstId);
  assert.equal(content(), "Parent html");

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

test("resizeAnimation animates update() size changes by default", () => {
  const { window, $ } = createEnv({
    body: `<div id="pop-resize" style="display:none">Old</div>`,
  });
  const calls = stubAnimations(window, {
    finish: () => new Promise(() => {}),
  });
  const containerCalls = () =>
    calls.filter((c) =>
      c.target.classList.contains("b-xpopup__content-container"),
    );

  const originalCss = $.fn.css;
  const originalOuterHeight = $.fn.outerHeight;
  const hasNewContent = () =>
    !!window.document.querySelector(".b-xpopup__content .resize-new");
  $.fn.css = function (...args) {
    if (
      args.length === 1 &&
      (args[0] === "padding-top" || args[0] === "padding-bottom") &&
      this[0] &&
      this[0].classList &&
      this[0].classList.contains("b-xpopup__box")
    ) {
      return "0px";
    }
    return originalCss.apply(this, args);
  };
  $.fn.outerHeight = function (...args) {
    if (
      this[0] &&
      this[0].classList &&
      this[0].classList.contains("b-xpopup__content-container")
    ) {
      return hasNewContent() ? 200 : 120;
    }
    return originalOuterHeight.apply(this, args);
  };

  let container;
  let oldTop;
  try {
    $.xpopup.open({
      type: "inline",
      content: "#pop-resize",
      headerCaption: "Old",
      boxAnimation: false,
      bgAnimation: false,
    });

    // Первое открытие не анимируется
    assert.equal(containerCalls().length, 0);

    container = window.document.querySelector(
      ".b-xpopup__content-container",
    );
    oldTop = parseFloat(container.style.top);
    assert.equal(oldTop, (window.innerHeight - 120) / 2);

    const rectFor = (isNew) => ({
      width: isNew ? 420 : 300,
      height: isNew ? 200 : 120,
      top: isNew ? 284 : 324,
      left: 0,
      right: isNew ? 420 : 300,
      bottom: isNew ? 484 : 444,
    });
    container.getBoundingClientRect = () => rectFor(hasNewContent());

    $.xpopup.update({ html: '<div class="resize-new">New</div>' });

    assert.equal(containerCalls().length, 1);
    const animation = containerCalls()[0];
    const newTop = (window.innerHeight - 200) / 2;
    assert.equal(animation.timing.duration, 280);
    assert.equal(animation.timing.easing, "cubic-bezier(0.2, 0, 0, 1)");
    assert.deepEqual(JSON.parse(JSON.stringify(animation.keyframes)), [
      {
        height: "120px",
        top: oldTop + "px",
        minHeight: "120px",
        maxHeight: "120px",
      },
      {
        height: "200px",
        top: newTop + "px",
        minHeight: "200px",
        maxHeight: "200px",
      },
    ]);

    // Закрытие прерывает анимацию
    $.xpopup.close();
    assert.equal(animation.canceled, true);
    assert.equal(window.document.querySelector(".b-xpopup__box"), null);
  } finally {
    $.fn.css = originalCss;
    $.fn.outerHeight = originalOuterHeight;
    if ($.xpopup.isOpen()) {
      $.xpopup.close();
    }
  }
});

test("resizeAnimation: false keeps instant resize on update()", () => {
  const { window, $ } = createEnv({
    body: `<div id="pop-resize-off" style="display:none">Old</div>`,
  });
  const calls = stubAnimations(window);
  const containerCalls = () =>
    calls.filter((c) =>
      c.target.classList.contains("b-xpopup__content-container"),
    );

  const originalOuterHeight = $.fn.outerHeight;
  const hasNewContent = () =>
    !!window.document.querySelector(".b-xpopup__content .resize-new");
  $.fn.outerHeight = function (...args) {
    if (
      this[0] &&
      this[0].classList &&
      this[0].classList.contains("b-xpopup__content-container")
    ) {
      return hasNewContent() ? 200 : 120;
    }
    return originalOuterHeight.apply(this, args);
  };

  try {
    $.xpopup.open({
      type: "inline",
      content: "#pop-resize-off",
      headerCaption: "Old",
      boxAnimation: false,
      bgAnimation: false,
      resizeAnimation: false,
    });

    const container = window.document.querySelector(
      ".b-xpopup__content-container",
    );
    container.getBoundingClientRect = () => ({
      width: hasNewContent() ? 420 : 300,
      height: hasNewContent() ? 200 : 120,
      top: hasNewContent() ? 284 : 324,
      left: 0,
      right: 420,
      bottom: 484,
    });

    $.xpopup.update({ html: '<div class="resize-new">New</div>' });

    assert.equal(containerCalls().length, 0);
  } finally {
    $.fn.outerHeight = originalOuterHeight;
    $.xpopup.close();
  }
});

test("box opening animation works for independent boxes", () => {
  const { window, $ } = createEnv();
  const calls = stubAnimations(window);

  $.xpopup.open({
    type: "inline",
    content: "<div>Box one</div>",
    headerCaption: "One",
    boxId: 1,
    boxAnimationOpen: "fade-in",
    bgAnimation: false,
    resizeAnimation: false,
  });
  $.xpopup.open({
    type: "inline",
    content: "<div>Box two</div>",
    headerCaption: "Two",
    boxId: 2,
    boxAnimationOpen: "fade-in",
    bgAnimation: false,
    resizeAnimation: false,
  });

  const boxAnimations = calls.filter((c) =>
    c.target.classList.contains("b-xpopup__content-container"),
  );
  assert.equal(boxAnimations.length, 2);
  assert.equal(boxAnimations[0].timing.duration, 300);
  assert.equal(boxAnimations[1].timing.duration, 300);

  $.xpopup.close();
});

test("prefers-reduced-motion disables opening and resize animations", () => {
  const { window, $ } = createEnv({
    body: `<div id="pop-reduced" style="display:none">Content</div>`,
  });
  const calls = stubAnimations(window);
  window.matchMedia = (media) => ({
    matches: media.includes("prefers-reduced-motion"),
    media,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  });

  $.xpopup.open({
    type: "inline",
    content: "#pop-reduced",
    headerCaption: "Reduced",
    bgAnimation: true,
  });
  $.xpopup.update({ html: "<div>Changed</div>" });

  const containerCalls = calls.filter((c) =>
    c.target.classList.contains("b-xpopup__content-container"),
  );
  assert.equal(containerCalls.length, 0);
  $.xpopup.close();
});

test("resizeAnimation moves outside close button together with window", () => {
  const { window, $ } = createEnv({
    body: `<div id="pop-resize-outside" style="display:none">Old</div>`,
  });
  const calls = stubAnimations(window, {
    finish: () => new Promise(() => {}),
  });

  const originalCss = $.fn.css;
  const originalOuterHeight = $.fn.outerHeight;
  const originalRect = window.Element.prototype.getBoundingClientRect;
  const hasNewContent = () =>
    !!window.document.querySelector(".b-xpopup__content .resize-new");

  $.fn.css = function (...args) {
    if (
      args.length === 1 &&
      (args[0] === "padding-top" || args[0] === "padding-bottom") &&
      this[0] &&
      this[0].classList &&
      this[0].classList.contains("b-xpopup__box")
    ) {
      return "0px";
    }
    return originalCss.apply(this, args);
  };
  $.fn.outerHeight = function (...args) {
    if (
      this[0] &&
      this[0].classList &&
      this[0].classList.contains("b-xpopup__content-container")
    ) {
      return hasNewContent() ? 200 : 120;
    }
    return originalOuterHeight.apply(this, args);
  };
  window.Element.prototype.getBoundingClientRect = function () {
    const isNew = hasNewContent();
    if (this.classList && this.classList.contains("b-xpopup__box")) {
      return {
        width: window.innerWidth,
        height: window.innerHeight,
        top: 0,
        left: 0,
        right: window.innerWidth,
        bottom: window.innerHeight,
      };
    }
    if (
      this.classList &&
      this.classList.contains("b-xpopup__content-container")
    ) {
      return {
        width: isNew ? 420 : 300,
        height: isNew ? 200 : 120,
        top: isNew ? 284 : 324,
        left: 0,
        right: isNew ? 420 : 300,
        bottom: isNew ? 484 : 444,
      };
    }
    if (
      this.classList &&
      this.classList.contains("b-xpopup__close_type_outside")
    ) {
      return {
        width: 30,
        height: 30,
        left: isNew ? 435 : 315,
        top: isNew ? 50 : 90,
        right: isNew ? 465 : 345,
        bottom: isNew ? 80 : 120,
      };
    }
    return { width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0 };
  };

  try {
    $.xpopup.open({
      type: "inline",
      content: "#pop-resize-outside",
      headerCaption: "Old",
      closeBtnType: "outside",
      boxAnimation: false,
      bgAnimation: false,
    });

    $.xpopup.update({ html: '<div class="resize-new">New</div>' });

    const containerAnim = calls.find((c) =>
      c.target.classList.contains("b-xpopup__content-container"),
    );
    const buttonAnim = calls.find((c) =>
      c.target.classList.contains("b-xpopup__close_type_outside"),
    );
    assert.ok(containerAnim);
    assert.ok(buttonAnim);
    assert.equal(buttonAnim.timing.duration, 280);
    assert.equal(buttonAnim.timing.easing, "cubic-bezier(0.2, 0, 0, 1)");
    assert.deepEqual(JSON.parse(JSON.stringify(buttonAnim.keyframes)), [
      { translate: "0px 40px" },
      { translate: "0px 0px" },
    ]);
  } finally {
    window.Element.prototype.getBoundingClientRect = originalRect;
    $.fn.css = originalCss;
    $.fn.outerHeight = originalOuterHeight;
    if ($.xpopup.isOpen()) {
      $.xpopup.close();
    }
  }
});

test("resizeAnimation ignores ResizeObserver and cancels on window resize", async () => {
  const { window, $, resizeObservers } = createEnv({
    body: `<div id="pop-resize-ro" style="display:none">Old</div>`,
  });
  const calls = stubAnimations(window, {
    finish: () => new Promise(() => {}),
  });
  const containerCalls = () =>
    calls.filter((c) =>
      c.target.classList.contains("b-xpopup__content-container"),
    );

  const originalCss = $.fn.css;
  const originalOuterHeight = $.fn.outerHeight;
  const hasNewContent = () =>
    !!window.document.querySelector(".b-xpopup__content .resize-new");
  $.fn.css = function (...args) {
    if (
      args.length === 1 &&
      (args[0] === "padding-top" || args[0] === "padding-bottom") &&
      this[0] &&
      this[0].classList &&
      this[0].classList.contains("b-xpopup__box")
    ) {
      return "0px";
    }
    return originalCss.apply(this, args);
  };
  $.fn.outerHeight = function (...args) {
    if (
      this[0] &&
      this[0].classList &&
      this[0].classList.contains("b-xpopup__content-container")
    ) {
      return hasNewContent() ? 200 : 120;
    }
    return originalOuterHeight.apply(this, args);
  };

  try {
    $.xpopup.open({
      type: "inline",
      content: "#pop-resize-ro",
      headerCaption: "Old",
      boxAnimation: false,
      bgAnimation: false,
    });

    const container = window.document.querySelector(
      ".b-xpopup__content-container",
    );
    container.getBoundingClientRect = () => ({
      width: hasNewContent() ? 420 : 300,
      height: hasNewContent() ? 200 : 120,
      top: hasNewContent() ? 284 : 324,
      left: 0,
      right: hasNewContent() ? 420 : 300,
      bottom: hasNewContent() ? 484 : 444,
    });

    $.xpopup.update({ html: '<div class="resize-new">New</div>' });
    assert.equal(containerCalls().length, 1);
    const animation = containerCalls()[0];

    // Побочный пересчёт и ResizeObserver не сбрасывают стили во время анимации
    container.style.width = "777px";
    $.xpopup.getWindowCtrl()._updateContainerSizes();
    assert.equal(container.style.width, "777px");

    const observer = resizeObservers[resizeObservers.length - 1];
    observer.callback([]);
    assert.equal(container.style.width, "777px");
    assert.equal(containerCalls().length, 1);

    // Ресайз окна браузера прерывает анимацию и пересчитывает размеры
    window.dispatchEvent(new window.Event("resize"));
    await new Promise((resolve) =>
      window.requestAnimationFrame(() => resolve()),
    );

    assert.equal(animation.canceled, true);
    assert.notEqual(container.style.width, "777px");
  } finally {
    $.fn.css = originalCss;
    $.fn.outerHeight = originalOuterHeight;
    if ($.xpopup.isOpen()) {
      $.xpopup.close();
    }
  }
});

test("closing during opening animation starts from current visual state", () => {
  const { window, $ } = createEnv();
  const calls = stubAnimations(window, {
    finish: () => new Promise(() => {}),
  });

  const originalGetComputedStyle = window.getComputedStyle;
  try {
    $.xpopup.open({
      type: "inline",
      content: "<div>Opening</div>",
      headerCaption: "Title",
      boxAnimationOpen: "fade-in",
      bgAnimation: false,
    });

    const containerAnims = () =>
      calls.filter((c) =>
        c.target.classList.contains("b-xpopup__content-container"),
      );
    assert.equal(containerAnims().length, 1);
    const openAnim = containerAnims()[0];

    window.getComputedStyle = function (el) {
      if (
        el &&
        el.classList &&
        el.classList.contains("b-xpopup__content-container")
      ) {
        return { opacity: "0.4", transform: "none", top: "0px" };
      }
      return originalGetComputedStyle.call(window, el);
    };

    $.xpopup.close();

    const closeAnim = containerAnims()[1];
    assert.ok(closeAnim);
    assert.equal(openAnim.canceled, true);
    assert.equal(closeAnim.keyframes[0].opacity, 0.4);
  } finally {
    window.getComputedStyle = originalGetComputedStyle;
  }
});

test("resizeAnimation skips image windows", () => {
  const { window, $ } = createEnv();
  const calls = stubAnimations(window);

  const originalRect = window.Element.prototype.getBoundingClientRect;
  let updated = false;
  window.Element.prototype.getBoundingClientRect = function () {
    if (
      this.classList &&
      this.classList.contains("b-xpopup__content-container")
    ) {
      return {
        width: updated ? 420 : 300,
        height: updated ? 250 : 200,
        top: updated ? 260 : 280,
        left: 0,
        right: updated ? 420 : 300,
        bottom: updated ? 510 : 480,
      };
    }
    return { width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0 };
  };

  try {
    const id = $.xpopup.open({
      type: "image",
      content: "/first.jpg",
      headerCaption: "First",
      boxAnimation: false,
      bgAnimation: false,
    });
    let winData = $.xpopup.getWindow(id);
    winData.$img.trigger("error");
    assert.ok(window.document.querySelector(".b-xpopup-image"));

    const containerAnimCount = () =>
      calls.filter((c) =>
        c.target.classList.contains("b-xpopup__content-container"),
      ).length;
    const before = containerAnimCount();

    $.xpopup.update({ content: "/second.jpg" });
    winData = $.xpopup.getWindow(id);
    updated = true;
    winData.$img.trigger("error");

    assert.equal(containerAnimCount(), before);
  } finally {
    window.Element.prototype.getBoundingClientRect = originalRect;
    if ($.xpopup.isOpen()) {
      $.xpopup.close();
    }
  }
});
