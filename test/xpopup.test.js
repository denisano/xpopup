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
  "xpopup_window_image.js",
  "xpopup_window_ui.js",
  "xpopup_window_size.js",
  "xpopup_window_anim.js",
  "xpopup_window_ctrl.js",
  "xpopup_gallery.js",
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

/**
 * Подменяет window.matchMedia для управления системной темой в тестах.
 * Возвращает setDark() для эмуляции смены prefers-color-scheme.
 */
function installThemeMatchMedia(window, dark = false) {
  const listeners = new Set();
  const mq = {
    matches: dark,
    media: "(prefers-color-scheme: dark)",
    addEventListener(type, handler) {
      if (type === "change") listeners.add(handler);
    },
    removeEventListener(type, handler) {
      if (type === "change") listeners.delete(handler);
    },
    addListener(handler) {
      listeners.add(handler);
    },
    removeListener(handler) {
      listeners.delete(handler);
    },
  };

  window.matchMedia = (media) => {
    if (media === mq.media) return mq;
    return {
      matches: false,
      media,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
    };
  };

  return {
    mq,
    setDark(value) {
      mq.matches = value;
      Array.from(listeners).forEach((handler) =>
        handler({ matches: value, media: mq.media }),
      );
    },
    listenerCount: () => listeners.size,
  };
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
  const { window } = createEnv({ scripts: CORE_SCRIPTS });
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

  const utils = window.XPopup.getUtils();
  assert.equal(utils.isPhone(), true);

  window.innerWidth = 1200;
  assert.equal(utils.isPhone(), false);

  window.innerWidth = 800;
  assert.equal(utils.isPhone(), false);
  assert.equal(utils.isTablet(), true);

  window.innerWidth = 1400;
  assert.equal(utils.isTablet(), false);
});

test("isScrollbarOverlay detects platform without creating DOM layout", () => {
  const { window } = createEnv({ scripts: CORE_SCRIPTS });
  const utils = window.XPopup.getUtils();
  let createCalls = 0;
  const originalCreateElement = window.document.createElement.bind(
    window.document,
  );
  window.document.createElement = function (...args) {
    createCalls++;
    return originalCreateElement(...args);
  };
  Object.defineProperty(window.HTMLElement.prototype, "offsetWidth", {
    get() {
      throw new Error("layout measurement must not be used");
    },
    configurable: true,
  });

  const cases = [
    {
      name: "Windows",
      ua: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0 Safari/537.36",
      platform: "Win32",
      touch: 0,
      expected: false,
    },
    {
      name: "Linux",
      ua: "Mozilla/5.0 (X11; Linux x86_64) Chrome/120.0 Safari/537.36",
      platform: "Linux x86_64",
      touch: 0,
      expected: false,
    },
    {
      name: "macOS",
      ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15",
      platform: "MacIntel",
      touch: 0,
      expected: true,
    },
    {
      name: "iOS",
      ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148",
      platform: "iPhone",
      touch: 5,
      expected: true,
    },
    {
      name: "Android",
      ua: "Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile Safari/537.36",
      platform: "Linux armv8l",
      touch: 5,
      expected: true,
    },
    {
      name: "Unknown",
      ua: "CustomBrowser/1.0",
      platform: "",
      touch: 0,
      expected: true,
    },
  ];

  for (const item of cases) {
    Object.defineProperty(window.navigator, "userAgent", {
      value: item.ua,
      configurable: true,
    });
    Object.defineProperty(window.navigator, "platform", {
      value: item.platform,
      configurable: true,
    });
    Object.defineProperty(window.navigator, "maxTouchPoints", {
      value: item.touch,
      configurable: true,
    });
    Object.defineProperty(window.navigator, "userAgentData", {
      value: undefined,
      configurable: true,
    });
    assert.equal(utils.isScrollbarOverlay(), item.expected, item.name);
  }
  assert.equal(createCalls, 0);
});

test("missing plugins are handled safely without TypeErrors", () => {
  const { window } = createEnv({ scripts: CORE_SCRIPTS });
  const api = window.XPopup;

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

test("global XPopup exposes API and $.xpopup is a deprecated alias", () => {
  const { window, $ } = createEnv({
    scripts: [...FULL_SCRIPTS, "xpopup_autorun.js"],
  });
  const warnings = [];
  const originalWarn = window.console.warn;
  window.console.warn = (...args) => warnings.push(args.join(" "));

  try {
    assert.equal(typeof window.XPopup, "object");
    assert.equal(window.eval("globalThis.XPopup"), window.XPopup);
    assert.equal(window.eval("XPopup"), window.XPopup);
    assert.equal(warnings.length, 0, "загрузка скриптов не должна ругаться");

    const id = window.XPopup.open({
      type: "inline",
      content: "<div>Global API</div>",
      boxAnimation: false,
      bgAnimation: false,
    });
    assert.ok(id);
    assert.equal(window.XPopup.isOpen(), true);
    window.XPopup.close();
    assert.equal(window.XPopup.isOpen(), false);
    assert.equal(warnings.length, 0, "XPopup работает без deprecation-warning");

    // Первое обращение к $.xpopup возвращает тот же API и один раз предупреждает
    assert.equal($.xpopup, window.XPopup);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /\$\.xpopup is deprecated/);
    assert.match(warnings[0], /Use XPopup instead/);

    // Повторные обращения не спамят предупреждениями
    assert.equal($.xpopup.isOpen(), false);
    assert.equal(warnings.length, 1);

    // Старый setter продолжает работать для совместимости
    const replacement = { custom: true };
    $.xpopup = replacement;
    assert.equal($.xpopup, replacement);
    assert.equal(warnings.length, 1);
  } finally {
    window.console.warn = originalWarn;
  }

  window.close();
});

test("storage compares numeric and string ids consistently", () => {
  const { window } = createEnv({ scripts: CORE_SCRIPTS });
  const st = window.XPopup.getStorage();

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

test("storage picks next box id above all numeric boxes", () => {
  const { window } = createEnv({ scripts: CORE_SCRIPTS });
  const st = window.XPopup.getStorage();

  assert.equal(st.getNextBoxId(), 1, "empty storage starts from 1");

  st.activateBox(1);
  st.addWindowToBox({ id: "w1", opts: {}, autoDetectedOptions: {} });
  st.activateBox("2");
  st.addWindowToBox({ id: "w2", opts: {}, autoDetectedOptions: {} });
  st.activateBox(4);
  st.addWindowToBox({ id: "w4", opts: {}, autoDetectedOptions: {} });

  // Активен бокс 2, но id нового бокса должен быть выше существующего 4.
  st.activateBox(2);
  assert.equal(st.getNextBoxId(), 5);

  // Нечисловой id не участвует в поиске максимума.
  st.activateBox("custom");
  assert.equal(st.getNextBoxId(), 5);

  assert.equal(st.activateBox("next"), 5);
  assert.equal(st.activeBoxId, 5);
  assert.equal(st.getBox().id, 5);

  const onlyCustom = new window.XPopup._XpopupStorage();
  onlyCustom.activateBox("custom");
  assert.equal(
    onlyCustom.getNextBoxId(),
    1,
    "without numeric boxes the next id is 1",
  );
});

function finishImageLoad(window, winData) {
  const img = winData.$img && winData.$img[0];
  assert.ok(img, "image loader element should exist");
  Object.defineProperty(img, "complete", { value: true, configurable: true });
  Object.defineProperty(img, "width", { value: 100, configurable: true });
  winData.$img.trigger("load");
}

function loadPreloaded(winData) {
  const meta = winData && winData._gallery;
  if (!meta || !meta.cache) return;
  Object.keys(meta.cache).forEach((src) => {
    const entry = meta.cache[src];
    if (entry && entry.status === "loading" && entry.img && entry.img.onload) {
      entry.img.onload();
    }
  });
}

function galleryMarkup(count, { id = "test" } = {}) {
  const items = Array.from({ length: count }, (_, i) => {
    const n = i + 1;
    return `<a href="https://example.com/${n}.jpg" rel="xbox[${id}]" class="b-xpopup-gallery" title="Image ${n}">${n}</a>`;
  }).join("");
  return `<div id="gallery">${items}</div>`;
}

function openGallery($, window, options = {}) {
  const triggerEl = window.document.querySelector(".b-xpopup-gallery");
  window.XPopup.open(
    {
      type: "image",
      boxAnimation: false,
      bgAnimation: false,
      ...options,
    },
    triggerEl,
  );
  const winData = window.XPopup.getStorage().getCurrentWindow();
  finishImageLoad(window, winData);
  return { triggerEl, winData };
}

function pointerEvent(window, type, { x, y, pointerId = 1, pointerType = "touch" }) {
  const event = new window.Event(type, { bubbles: true, cancelable: true });
  Object.defineProperties(event, {
    clientX: { value: x },
    clientY: { value: y },
    pointerId: { value: pointerId },
    pointerType: { value: pointerType },
    isPrimary: { value: true },
    button: { value: 0 },
  });
  return event;
}

function wheelEvent(window, deltaX, deltaY = 0, { momentum = false } = {}) {
  const event = new window.WheelEvent("wheel", {
    deltaX,
    deltaY,
    bubbles: true,
    cancelable: true,
  });
  Object.defineProperty(event, "momentum", { value: momentum });
  return event;
}

test("gallery preload cache and timer are cleared on close", async () => {
  const { window, $ } = createEnv({
    body: galleryMarkup(10),
  });
  const { winData } = openGallery($, window, { preloader: true });
  const meta = winData._gallery;
  const elements = window.XPopup.getStorage().getElements();

  assert.ok(meta && meta.cache, "preload cache should be created");
  assert.ok(meta.preloadTimer, "delayed preload should be scheduled");
  assert.equal(Object.keys(meta.cache).length, 6);
  assert.ok(elements._galleryScene, "gallery scene should be attached");

  window.XPopup.close();

  assert.equal(winData._gallery, null);
  assert.equal(meta.cache, null);
  assert.equal(meta.preloadTimer, null);
  assert.equal(elements._galleryScene, null);

  await wait(650);
  assert.equal(meta.cache, null);
  assert.equal(meta.preloadTimer, null);
});

test("closing cancels pending size frames and gallery wheel state", async () => {
  const { window, $ } = createEnv({ body: galleryMarkup(3) });
  const { winData } = openGallery($, window);
  loadPreloaded(winData);

  const el = window.XPopup.getStorage().getElements();
  const state = el._galleryScene;
  const img = window.document.querySelector(".b-xpopup-image__img");

  // Начинаем wheel-жест, не дожидаясь его завершения.
  img.dispatchEvent(wheelEvent(window, 20));
  assert.ok(state.wheel, "wheel gesture should be active");
  assert.ok(state._wheelFinishTimer, "wheel settle timer should be scheduled");

  // Планируем кадры пересчёта размеров и sticky header.
  window.dispatchEvent(new window.Event("resize"));
  el.$box.trigger("scroll");
  assert.ok(el._sizeRaf, "resize should schedule a size frame");
  assert.ok(el._scrollRaf, "scroll should schedule a sticky-header frame");

  window.XPopup.close();

  assert.equal(el._sizeRaf, null);
  assert.equal(el._scrollRaf, null);
  assert.equal(el._resizeObserver, null);
  assert.equal(state._wheelFinishTimer, null);
  assert.equal(el._galleryScene, null);
  assert.equal(winData._gallery, null);

  // Запоздалые кадры/таймеры после закрытия ничего не меняют.
  await new Promise((resolve) =>
    window.requestAnimationFrame(() => resolve()),
  );
  await wait(160);
  assert.equal(winData._gallery, null);
  assert.equal(el._galleryScene, null);
});

test("closing during gallery drag removes window drag listeners", async () => {
  const { window, $ } = createEnv({ body: galleryMarkup(3) });
  const { winData } = openGallery($, window);
  loadPreloaded(winData);

  const el = window.XPopup.getStorage().getElements();
  const state = el._galleryScene;
  const img = window.document.querySelector(".b-xpopup-image__img");
  const added = [];
  const removed = [];
  for (const [method, log] of [
    ["addEventListener", added],
    ["removeEventListener", removed],
  ]) {
    const original = window[method].bind(window);
    window[method] = (type, handler, options) => {
      if (type.indexOf("pointer") === 0) log.push({ type, handler });
      return original(type, handler, options);
    };
  }

  img.dispatchEvent(
    pointerEvent(window, "pointerdown", {
      x: 300,
      y: 200,
      pointerType: "mouse",
    }),
  );
  img.dispatchEvent(
    pointerEvent(window, "pointermove", {
      x: 250,
      y: 200,
      pointerType: "mouse",
    }),
  );
  assert.ok(state.drag, "drag should be active");

  window.XPopup.close();

  assert.equal(state._dragMoveHandler, null);
  assert.equal(el._galleryScene, null);
  assert.equal(winData._gallery, null);
  for (const item of added) {
    assert.ok(
      removed.some(
        (entry) => entry.type === item.type && entry.handler === item.handler,
      ),
      "window " + item.type + " listener should be removed on close",
    );
  }
});

test("image gallery navigates smoothly in a single window with arrows, keyboard and queue", async () => {
  const { window, $ } = createEnv({ body: galleryMarkup(3) });
  const calls = stubAnimations(window);
  const { winData } = openGallery($, window);
  const st = window.XPopup.getStorage();
  const gallery = window.XPopup.pluginGet("gallery");
  const winId = winData.id;

  loadPreloaded(winData);
  calls.length = 0;

  assert.equal(st.getBox().windows.length, 1);
  assert.equal($(".b-xpopup__image-title").text(), "Image 1");
  assert.equal($(".b-xpopup__gallery-counter").text(), "1 / 3");
  assert.equal($(".b-xpopup-image__slide").length, 1);
  assert.ok($(".b-xpopup__arrow_right").length);
  assert.ok($(".b-xpopup__arrow_left").length);

  // Быстрые клики подряд ставятся в очередь и обрабатываются по одному.
  gallery.go("right");
  gallery.go("right");
  await wait(20);

  assert.equal(winData._gallery.index, 2);
  assert.equal($(".b-xpopup__image-title").text(), "Image 3");
  assert.equal($(".b-xpopup__gallery-counter").text(), "3 / 3");
  assert.equal($(".b-xpopup-image__slide").length, 1);
  assert.ok(
    $(".b-xpopup-image__slide img").attr("src").endsWith("/3.jpg"),
  );
  assert.ok(winData.opts.content.endsWith("/3.jpg"));
  assert.equal(st.getBox().windows.length, 1);
  assert.equal(st.getCurrentWindow().id, winId);
  assert.equal(st.getCurrentWindow(), winData);
  assert.ok(
    calls.some((c) => c.timing && c.timing.duration === 260),
    "arrow navigation should animate slides",
  );
  assert.ok(
    calls.every((c) =>
      c.keyframes.every(
        (frame) =>
          Object.keys(frame).length === 1 &&
          String(frame.transform).startsWith("translate3d("),
      ),
    ),
    "slides should move only through translate3d",
  );

  // Переход по кругу (galleryLoop по умолчанию включён): с последнего на первый.
  $(".b-xpopup__arrow_right").trigger("click");
  await wait(20);
  assert.equal(winData._gallery.index, 0);
  assert.equal($(".b-xpopup__image-title").text(), "Image 1");

  // Клавиатура: стрелка вправо и влево.
  $(window.document).trigger($.Event("keyup", { keyCode: 39 }));
  await wait(20);
  assert.equal(winData._gallery.index, 1);
  assert.equal($(".b-xpopup__image-title").text(), "Image 2");

  $(window.document).trigger($.Event("keyup", { keyCode: 37 }));
  await wait(20);
  assert.equal(winData._gallery.index, 0);
  assert.equal($(".b-xpopup__gallery-counter").text(), "1 / 3");
  assert.equal(st.getBox().windows.length, 1);
});

test("gallery transition still commits when WAAPI finish notification stalls", async () => {
  const { window, $ } = createEnv({ body: galleryMarkup(3) });
  stubAnimations(window, { finish: () => new Promise(() => {}) });
  const { winData } = openGallery($, window);
  loadPreloaded(winData);
  const gallery = window.XPopup.pluginGet("gallery");
  const state = window.XPopup.getStorage().getElements()._galleryScene;

  gallery.go("right");

  assert.ok(state.transition, "transition should be in progress");
  assert.equal(winData._gallery.index, 0);
  assert.equal($(".b-xpopup-image__slide").length, 2);

  // Страховочный таймер завершает переход чуть позже длительности (260ms).
  await wait(380);

  assert.equal(state.transition, null);
  assert.equal(winData._gallery.index, 1);
  assert.equal($(".b-xpopup__image-title").text(), "Image 2");
  assert.equal($(".b-xpopup-image__slide").length, 1);
  assert.equal(state.slide.style.transform, "");
});

test("galleryLoop:false hides arrows at edges and keeps the current image", async () => {
  const { window, $ } = createEnv({ body: galleryMarkup(3) });
  const { winData } = openGallery($, window, { galleryLoop: false });
  loadPreloaded(winData);

  assert.equal($(".b-xpopup__arrow_left").length, 0);
  assert.equal($(".b-xpopup__arrow_right").length, 1);

  $(".b-xpopup__arrow_right").trigger("click");
  await wait(20);
  $(".b-xpopup__arrow_right").trigger("click");
  await wait(20);

  assert.equal(winData._gallery.index, 2);
  assert.equal($(".b-xpopup__image-title").text(), "Image 3");
  assert.equal($(".b-xpopup__gallery-counter").text(), "3 / 3");
  assert.equal($(".b-xpopup__arrow_right").length, 0);
  assert.equal($(".b-xpopup__arrow_left").length, 1);

  // На краю без loop навигация вправо не меняет кадр.
  $(window.document).trigger($.Event("keyup", { keyCode: 39 }));
  await wait(20);
  assert.equal(winData._gallery.index, 2);

  $(window.document).trigger($.Event("keyup", { keyCode: 37 }));
  await wait(20);
  assert.equal(winData._gallery.index, 1);
  assert.equal($(".b-xpopup__image-title").text(), "Image 2");
});

test("gallery follows horizontal trackpad wheel and ignores inertia after commit", async () => {
  const { window, $ } = createEnv({ body: galleryMarkup(3) });
  stubAnimations(window);
  const { winData } = openGallery($, window);
  loadPreloaded(winData);

  const el = window.XPopup.getStorage().getElements();
  const state = el._galleryScene;
  const img = window.document.querySelector(".b-xpopup-image__img");
  const width = window.innerWidth;

  const first = wheelEvent(window, 50);
  img.dispatchEvent(first);
  assert.equal(first.defaultPrevented, true, "horizontal wheel should be handled");
  assert.ok(state.wheel, "wheel gesture should be tracked");
  assert.equal(state.slide.style.transform, "translate3d(-50px, 0px, 0px)");
  assert.equal(
    state.neighbor.slide.style.transform,
    `translate3d(${width - 50}px, 0px, 0px)`,
  );

  // Порог (120px при ширине 1024) пересечён — переход стартует сразу,
  // не дожидаясь окончания инерции трекпада.
  const second = wheelEvent(window, 90);
  img.dispatchEvent(second);
  assert.equal(second.defaultPrevented, true);
  assert.equal(state.wheel, null);
  assert.equal(state.wheelLocked, true);
  await wait(20);
  assert.equal(winData._gallery.index, 1);
  assert.equal($(".b-xpopup__image-title").text(), "Image 2");
  assert.equal(el.$content.find(".b-xpopup-image__slide").length, 1);

  const currentImg = () =>
    window.document.querySelector(".b-xpopup-image__img");

  // Инерционные события того же направления не листают дальше.
  const inertia = wheelEvent(window, 80, 0, { momentum: true });
  currentImg().dispatchEvent(inertia);
  assert.equal(inertia.defaultPrevented, true);
  await wait(20);
  assert.equal(winData._gallery.index, 1);
  assert.equal(state.wheel, null);

  // Свайп в обратную сторону во время инерции — новый жест.
  currentImg().dispatchEvent(wheelEvent(window, -130));
  await wait(20);
  assert.equal(winData._gallery.index, 0);
  assert.equal($(".b-xpopup__image-title").text(), "Image 1");

  // После паузы (хвост инерции закончился) новый свайп снова работает.
  await wait(200);
  currentImg().dispatchEvent(wheelEvent(window, 130));
  await wait(20);
  assert.equal(winData._gallery.index, 1);
});

test("gallery accepts second same-direction wheel swipe during transition", async () => {
  const { window, $ } = createEnv({ body: galleryMarkup(3) });
  const finishes = [];
  stubAnimations(window, {
    finish: () => new Promise((resolve) => finishes.push(resolve)),
  });
  const { winData } = openGallery($, window);
  loadPreloaded(winData);

  const el = window.XPopup.getStorage().getElements();
  const state = el._galleryScene;
  const currentImg = () =>
    window.document.querySelector(".b-xpopup-image__img");
  const flushAnimations = async () => {
    const pending = finishes.splice(0);
    pending.forEach((resolve) => resolve());
    await wait(20);
  };

  // Первый свайп: 70 + 60 = 130px, порог 120px пересечён.
  currentImg().dispatchEvent(wheelEvent(window, 70));
  currentImg().dispatchEvent(wheelEvent(window, 60));
  assert.ok(state.transition, "first transition should be in progress");
  assert.equal(state.wheelLocked, true);

  // Палец отпущен, трекпад прислал инерцию: она игнорируется.
  currentImg().dispatchEvent(wheelEvent(window, 85, 0, { momentum: true }));
  assert.equal(winData._gallery.index, 0);
  assert.equal(state.wheelPending, null);

  // Второй свайп в ту же сторону, пока первый переход ещё идёт.
  currentImg().dispatchEvent(wheelEvent(window, 130));
  assert.equal(state.wheelLocked, true);
  assert.equal(state.wheelPending, null);
  assert.equal(state.processing, true);
  assert.equal(state.queue.length, 1);
  assert.equal(state.queue[0], "right");
  assert.equal(winData._gallery.index, 0);

  await flushAnimations();
  assert.equal(winData._gallery.index, 1);
  assert.equal($(".b-xpopup__image-title").text(), "Image 2");
  assert.ok(state.transition, "second transition should start after first");

  await flushAnimations();
  assert.equal(winData._gallery.index, 2);
  assert.equal($(".b-xpopup__image-title").text(), "Image 3");
  assert.equal(state.processing, false);
  assert.equal(state.transition, null);
  assert.equal(el.$content.find(".b-xpopup-image__slide").length, 1);
});

test("gallery keeps partial wheel swipe when transition ends mid-gesture", async () => {
  const { window, $ } = createEnv({ body: galleryMarkup(3) });
  const finishes = [];
  stubAnimations(window, {
    finish: () => new Promise((resolve) => finishes.push(resolve)),
  });
  const { winData } = openGallery($, window);
  loadPreloaded(winData);

  const state = window.XPopup.getStorage().getElements()._galleryScene;
  const currentImg = () =>
    window.document.querySelector(".b-xpopup-image__img");
  const flushAnimations = async () => {
    const pending = finishes.splice(0);
    pending.forEach((resolve) => resolve());
    await wait(20);
  };

  currentImg().dispatchEvent(wheelEvent(window, 120));
  assert.ok(state.transition);
  currentImg().dispatchEvent(wheelEvent(window, 30, 0, { momentum: true }));

  // Часть второго свайпа пришлась на переход, часть — уже после него.
  currentImg().dispatchEvent(wheelEvent(window, 70));
  assert.ok(state.wheelPending);
  assert.equal(state.wheelLocked, false);

  await flushAnimations();
  assert.equal(winData._gallery.index, 1);
  assert.ok(state.wheelPending, "partial offset should survive transition");

  currentImg().dispatchEvent(wheelEvent(window, 60));
  assert.equal(state.wheelPending, null);
  assert.ok(state.transition, "second transition should start");

  await flushAnimations();
  assert.equal(winData._gallery.index, 2);
  assert.equal(state.transition, null);
  assert.equal(state.processing, false);
});

test("gallery queues reverse wheel swipe during transition after inertia", async () => {
  const { window, $ } = createEnv({ body: galleryMarkup(3) });
  const finishes = [];
  stubAnimations(window, {
    finish: () => new Promise((resolve) => finishes.push(resolve)),
  });
  const { winData } = openGallery($, window);
  loadPreloaded(winData);

  const state = window.XPopup.getStorage().getElements()._galleryScene;
  const currentImg = () =>
    window.document.querySelector(".b-xpopup-image__img");
  const flushAnimations = async () => {
    const pending = finishes.splice(0);
    pending.forEach((resolve) => resolve());
    await wait(20);
  };

  currentImg().dispatchEvent(wheelEvent(window, 130));
  assert.ok(state.transition);
  currentImg().dispatchEvent(wheelEvent(window, 40, 0, { momentum: true }));

  // Обратный свайп во время перехода тоже должен поставиться в очередь.
  currentImg().dispatchEvent(wheelEvent(window, -130));
  assert.equal(state.wheelLocked, true);
  assert.equal(state.wheelLockedSign, -1);

  await flushAnimations();
  assert.equal(winData._gallery.index, 1);
  await flushAnimations();
  assert.equal(winData._gallery.index, 0);
  assert.equal($(".b-xpopup__image-title").text(), "Image 1");
  assert.equal(state.processing, false);
  assert.equal(state.transition, null);
});

test("gallery reuses cached image elements when navigating", async () => {
  const { window, $ } = createEnv({ body: galleryMarkup(3) });
  stubAnimations(window);
  const { winData } = openGallery($, window);
  loadPreloaded(winData);

  const meta = winData._gallery;
  const gallery = window.XPopup.pluginGet("gallery");
  const secondImg = meta.cache[meta.items[1].src].img;
  const firstCachedImg = meta.cache[meta.items[0].src].img;

  gallery.go("right");
  await wait(20);
  assert.equal(
    window.document.querySelector(".b-xpopup-image__img"),
    secondImg,
    "preloaded element should be shown without creating a new img",
  );

  gallery.go("left");
  await wait(20);
  assert.equal(
    window.document.querySelector(".b-xpopup-image__img"),
    firstCachedImg,
    "previous frame element should be reused from cache",
  );
});

test("gallery horizontal wheel below threshold returns and vertical wheel is ignored", async () => {
  const { window, $ } = createEnv({ body: galleryMarkup(3) });
  stubAnimations(window);
  const { winData } = openGallery($, window, { imageZoomScale: false });
  loadPreloaded(winData);

  const el = window.XPopup.getStorage().getElements();
  const state = el._galleryScene;
  const img = window.document.querySelector(".b-xpopup-image__img");

  const partial = wheelEvent(window, 30);
  img.dispatchEvent(partial);
  assert.equal(partial.defaultPrevented, true);
  assert.equal(state.slide.style.transform, "translate3d(-30px, 0px, 0px)");
  await wait(180);
  assert.equal(winData._gallery.index, 0);
  assert.equal(state.wheel, null);
  assert.equal(state.slide.style.transform, "");
  assert.equal(el.$content.find(".b-xpopup-image__slide").length, 1);

  // Вертикальная прокрутка не листает и не перехватывается галереей.
  const vertical = wheelEvent(window, 0, 100);
  img.dispatchEvent(vertical);
  assert.equal(vertical.defaultPrevented, false);
  assert.equal(state.wheel, null);
  assert.equal(winData._gallery.index, 0);
});

test("gallery navigation during wheel gesture returns and then navigates", async () => {
  const { window, $ } = createEnv({ body: galleryMarkup(3) });
  stubAnimations(window);
  const { winData } = openGallery($, window);
  loadPreloaded(winData);

  const el = window.XPopup.getStorage().getElements();
  const state = el._galleryScene;
  const img = window.document.querySelector(".b-xpopup-image__img");
  const gallery = window.XPopup.pluginGet("gallery");

  img.dispatchEvent(wheelEvent(window, 40));
  assert.ok(state.wheel);
  gallery.go("right");
  assert.equal(state.wheel, null);
  assert.equal(winData._gallery.index, 0);

  await wait(20);
  assert.equal(winData._gallery.index, 1);
  assert.equal(state.slide.style.transform, "");
  assert.equal(el.$content.find(".b-xpopup-image__slide").length, 1);
});

test("image gallery drag follows pointer, commits past threshold and suppresses click", async () => {
  const { window, $ } = createEnv({ body: galleryMarkup(3) });
  const { winData } = openGallery($, window);
  loadPreloaded(winData);

  const el = window.XPopup.getStorage().getElements();
  const state = el._galleryScene;
  const img = window.document.querySelector(".b-xpopup-image__img");
  const width = window.innerWidth;

  img.dispatchEvent(pointerEvent(window, "pointerdown", { x: 600, y: 300 }));
  window.dispatchEvent(pointerEvent(window, "pointermove", { x: 400, y: 300 }));

  assert.ok(state.drag, "drag state should be active");
  assert.equal(state.drag.mode, "horizontal");
  assert.equal(state.slide.style.transform, "translate3d(-200px, 0px, 0px)");
  assert.equal(
    state.neighbor.slide.style.transform,
    `translate3d(${width - 200}px, 0px, 0px)`,
  );
  assert.equal(el.$content.find(".b-xpopup-image__slide").length, 2);

  window.dispatchEvent(pointerEvent(window, "pointerup", { x: 400, y: 300 }));
  await wait(20);

  assert.equal(winData._gallery.index, 1);
  assert.equal($(".b-xpopup__image-title").text(), "Image 2");
  assert.equal(el.$content.find(".b-xpopup-image__slide").length, 1);
  assert.equal(state.slide.style.transform, "");
  assert.ok(state.suppressClickUntil > Date.now());

  const click = new window.Event("click", { bubbles: true, cancelable: true });
  window.document
    .querySelector(".b-xpopup-image__img")
    .dispatchEvent(click);
  assert.equal(click.defaultPrevented, true);
});

test("gallery horizontal drag is cancelled by pinch or second pointer", async () => {
  const { window, $ } = createEnv({ body: galleryMarkup(3) });
  const { winData } = openGallery($, window);
  loadPreloaded(winData);

  const el = window.XPopup.getStorage().getElements();
  const state = el._galleryScene;
  const img = window.document.querySelector(".b-xpopup-image__img");

  img.dispatchEvent(pointerEvent(window, "pointerdown", { x: 600, y: 300, pointerId: 1 }));
  window.dispatchEvent(pointerEvent(window, "pointermove", { x: 500, y: 300, pointerId: 1 }));
  assert.equal(state.drag.mode, "horizontal");
  assert.equal(state.slide.style.transform, "translate3d(-100px, 0px, 0px)");

  // Второй палец запускает pinch и прерывает горизонтальный drag.
  img.dispatchEvent(pointerEvent(window, "pointerdown", { x: 300, y: 300, pointerId: 2 }));
  assert.equal(state.drag, null, "drag should be cancelled by second pointer");
  assert.ok(el._zoom && el._zoom.pinch, "zoom pinch should be active");
  assert.equal(winData._gallery.index, 0);
  await wait(20);
  assert.equal(state.slide.style.transform, "");
  assert.equal(el.$content.find(".b-xpopup-image__slide").length, 1);
});

test("gallery navigation during drag cancels drag and then navigates", async () => {
  const { window, $ } = createEnv({ body: galleryMarkup(3) });
  stubAnimations(window);
  const { winData } = openGallery($, window);
  loadPreloaded(winData);

  const el = window.XPopup.getStorage().getElements();
  const state = el._galleryScene;
  const img = window.document.querySelector(".b-xpopup-image__img");
  const gallery = window.XPopup.pluginGet("gallery");

  img.dispatchEvent(pointerEvent(window, "pointerdown", { x: 600, y: 300 }));
  window.dispatchEvent(pointerEvent(window, "pointermove", { x: 500, y: 300 }));
  assert.equal(state.slide.style.transform, "translate3d(-100px, 0px, 0px)");

  // Стрелка/клавиатура во время активного drag не конфликтуют с ним.
  gallery.go("right");
  assert.equal(state.drag, null, "drag should be cancelled by navigation");
  assert.equal(winData._gallery.index, 0, "current frame waits for drag return");

  await wait(20);
  assert.equal(winData._gallery.index, 1);
  assert.equal($(".b-xpopup__image-title").text(), "Image 2");
  assert.equal(state.slide.style.transform, "");
  assert.equal(el.$content.find(".b-xpopup-image__slide").length, 1);
});

test("image gallery drag returns below threshold and resists at no-loop edge", async () => {
  const { window, $ } = createEnv({ body: galleryMarkup(3) });
  const { winData } = openGallery($, window, { galleryLoop: false });
  loadPreloaded(winData);

  const el = window.XPopup.getStorage().getElements();
  const state = el._galleryScene;
  const img = window.document.querySelector(".b-xpopup-image__img");

  // Небольшой свайп влево: ниже порога — плавный возврат на текущий кадр.
  img.dispatchEvent(pointerEvent(window, "pointerdown", { x: 600, y: 300 }));
  window.dispatchEvent(pointerEvent(window, "pointermove", { x: 540, y: 300 }));
  assert.equal(state.slide.style.transform, "translate3d(-60px, 0px, 0px)");
  window.dispatchEvent(pointerEvent(window, "pointerup", { x: 540, y: 300 }));
  await wait(20);
  assert.equal(winData._gallery.index, 0);
  assert.equal(state.slide.style.transform, "");
  assert.equal(el.$content.find(".b-xpopup-image__slide").length, 1);

  // На первом кадре без loop свайп вправо упирается в край с сопротивлением.
  state.suppressClickUntil = 0;
  img.dispatchEvent(pointerEvent(window, "pointerdown", { x: 400, y: 300 }));
  window.dispatchEvent(pointerEvent(window, "pointermove", { x: 600, y: 300 }));
  const match = /translate3d\((-?[\d.]+)px/.exec(state.slide.style.transform);
  assert.ok(match, "slide should be shifted with resistance");
  const offset = parseFloat(match[1]);
  assert.ok(offset > 0 && offset < 200, "edge offset should be resisted");
  window.dispatchEvent(pointerEvent(window, "pointerup", { x: 600, y: 300 }));
  await wait(20);
  assert.equal(winData._gallery.index, 0);
  assert.equal(state.slide.style.transform, "");
});

test("image gallery vertical swipe still closes the window", async () => {
  const { window, $ } = createEnv({ body: galleryMarkup(3) });
  openGallery($, window);
  const img = window.document.querySelector(".b-xpopup-image__img");

  img.dispatchEvent(pointerEvent(window, "pointerdown", { x: 400, y: 400 }));
  window.dispatchEvent(pointerEvent(window, "pointermove", { x: 405, y: 280 }));
  window.dispatchEvent(pointerEvent(window, "pointerup", { x: 405, y: 280 }));
  await wait(20);

  assert.equal(window.XPopup.isOpen(), false);
});

test("gallery waits for frame, shows error slide and keeps navigating past it", async () => {
  const { window, $ } = createEnv({ body: galleryMarkup(4) });
  const { winData } = openGallery($, window, { preloader: false });
  const meta = winData._gallery;
  const secondSrc = meta.items[1].src;
  const thirdSrc = meta.items[2].src;

  assert.equal(meta.cache[secondSrc], undefined);
  $(".b-xpopup__arrow_right").trigger("click");

  // Пока кадр грузится — остаёмся на текущем.
  assert.equal(meta.index, 0);
  assert.equal($(".b-xpopup__image-title").text(), "Image 1");
  const loading = meta.cache[secondSrc];
  assert.ok(loading && loading.status === "loading");

  // Ошибка загрузки показывает карточку ошибки и не блокирует листание.
  loading.img.onerror();
  await wait(20);
  assert.equal(meta.index, 1);
  assert.equal(meta.cache[secondSrc].status, "error");
  assert.equal($(".b-xpopup__image-title").text(), "Image 2");
  assert.equal($(".b-xpopup__gallery-counter").text(), "2 / 4");
  assert.equal($(".b-xpopup-image__slide_error").length, 1);
  assert.equal($(".b-xpopup-image__error").length, 1);
  assert.match($(".b-xpopup-image__error").text(), /example\.com\/2\.jpg/);
  assert.equal($(".b-xpopup-image__error em").length, 1);
  assert.equal($(".b-xpopup-image__img").length, 0);
  assert.equal($(".b-xpopup__image-action_zoom").length, 0);
  assert.equal($(".b-xpopup__arrow_left").length, 1);
  assert.equal($(".b-xpopup__arrow_right").length, 1);
  assert.equal(meta.cache[thirdSrc], undefined, "preloader:false не грузит соседей");

  // Следующий кадр загружается и листается дальше.
  $(".b-xpopup__arrow_right").trigger("click");
  const third = meta.cache[thirdSrc];
  assert.ok(third && third.status === "loading");
  third.img.onload();
  await wait(20);
  assert.equal(meta.index, 2);
  assert.equal($(".b-xpopup__image-title").text(), "Image 3");
  assert.equal($(".b-xpopup-image__img").length, 1);

  // Назад к битому кадру — он берётся из кэша ошибки без нового запроса.
  $(".b-xpopup__arrow_left").trigger("click");
  await wait(20);
  assert.equal(meta.index, 1);
  assert.equal(meta.cache[secondSrc].status, "error");
  assert.equal($(".b-xpopup-image__slide_error").length, 1);
});

test("gallery drag shows and commits error slide", async () => {
  const { window, $ } = createEnv({ body: galleryMarkup(3) });
  const { winData } = openGallery($, window, { preloader: false });
  const meta = winData._gallery;
  const gallery = window.XPopup.pluginGet("gallery");
  const el = window.XPopup.getStorage().getElements();
  const state = el._galleryScene;
  const img = window.document.querySelector(".b-xpopup-image__img");

  gallery.markError(winData, meta.items[1].src, null);

  img.dispatchEvent(pointerEvent(window, "pointerdown", { x: 600, y: 300 }));
  window.dispatchEvent(pointerEvent(window, "pointermove", { x: 400, y: 300 }));

  assert.equal(state.drag.mode, "horizontal");
  assert.equal(
    state.neighbor.slide.style.transform,
    `translate3d(${window.innerWidth - 200}px, 0px, 0px)`,
  );
  assert.equal(
    state.neighbor.slide.querySelectorAll(".b-xpopup-image__error").length,
    1,
  );

  window.dispatchEvent(pointerEvent(window, "pointerup", { x: 400, y: 300 }));
  await wait(20);

  assert.equal(meta.index, 1);
  assert.equal($(".b-xpopup__image-title").text(), "Image 2");
  assert.equal($(".b-xpopup-image__slide_error").length, 1);
  assert.equal($(".b-xpopup-image__error").length, 1);
});

test("initial broken image shows error slide and allows navigation away", async () => {
  const { window, $ } = createEnv({ body: galleryMarkup(3) });
  const trigger = window.document.querySelector(".b-xpopup-gallery");
  window.XPopup.open(
    {
      type: "image",
      boxAnimation: false,
      bgAnimation: false,
      preloader: false,
    },
    trigger,
  );
  const winData = window.XPopup.getStorage().getCurrentWindow();
  winData.$img.trigger("error");
  await wait(20);

  const meta = winData._gallery;
  assert.equal(meta.index, 0);
  assert.equal(meta.cache[meta.items[0].src].status, "error");
  assert.equal($(".b-xpopup-image__slide_error").length, 1);
  assert.equal($(".b-xpopup-image__img").length, 0);
  assert.match($(".b-xpopup-image__error").text(), /example\.com\/1\.jpg/);
  assert.equal($(".b-xpopup__image-text").text(), "");
  assert.equal($(".b-xpopup__gallery-counter").text(), "1 / 3");

  $(".b-xpopup__arrow_right").trigger("click");
  const next = meta.cache[meta.items[1].src];
  assert.ok(next && next.status === "loading");
  next.img.onload();
  await wait(20);

  assert.equal(meta.index, 1);
  assert.equal($(".b-xpopup-image__img").length, 1);
  assert.equal($(".b-xpopup-image__slide_error").length, 0);
});

test("gallery switches instantly with prefers-reduced-motion or without Element.animate", async () => {
  const { window, $ } = createEnv({ body: galleryMarkup(3) });
  window.matchMedia = (media) => ({
    matches: media.includes("prefers-reduced-motion"),
    media,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  });
  const calls = stubAnimations(window);
  const { winData } = openGallery($, window);
  loadPreloaded(winData);
  calls.length = 0;

  $(".b-xpopup__arrow_right").trigger("click");
  assert.equal(winData._gallery.index, 1);
  assert.equal($(".b-xpopup__image-title").text(), "Image 2");
  assert.equal(calls.length, 0, "no slide animation in reduced motion");

  // Без Element.animate переключение тоже мгновенное и безопасное.
  const env2 = createEnv({ body: galleryMarkup(3) });
  const opened2 = openGallery(env2.$, env2.window);
  loadPreloaded(opened2.winData);
  env2.window.Element.prototype.animate = undefined;
  env2.$(".b-xpopup__arrow_right").trigger("click");
  assert.equal(opened2.winData._gallery.index, 1);
  assert.equal(env2.$(".b-xpopup__image-title").text(), "Image 2");
});

test("image gallery updates download/share metadata and title for each frame", async () => {
  const body = `
    <div id="gallery">
      <a class="b-xpopup-gallery" data-xpopup-gallery-id="meta" href="https://example.com/a.jpg" title="A" data-xpopup-download-url="https://example.com/dl-a.jpg" data-xpopup-share="true">A</a>
      <a class="b-xpopup-gallery" data-xpopup-gallery-id="meta" href="https://example.com/b.jpg" title="B" data-xpopup-download-url="https://example.com/dl-b.jpg">B</a>
    </div>`;
  const { window, $ } = createEnv({ body });
  const { winData } = openGallery($, window);
  loadPreloaded(winData);

  assert.equal(
    $(".b-xpopup__image-action_download").attr("href"),
    "https://example.com/dl-a.jpg",
  );
  assert.equal(
    $(".b-xpopup__image-action_download .b-xpopup-ico_download").length,
    1,
  );
  assert.equal($(".b-xpopup__image-action_share").length, 1);
  assert.equal(
    $(".b-xpopup__image-action_share .b-xpopup-ico_share").length,
    1,
  );

  $(".b-xpopup__arrow_right").trigger("click");
  await wait(20);

  assert.equal(winData.opts.content, "https://example.com/b.jpg");
  assert.equal(winData.opts.downloadUrl, "https://example.com/dl-b.jpg");
  assert.equal(winData.opts.share, undefined);
  assert.equal(
    $(".b-xpopup__image-action_download").attr("href"),
    "https://example.com/dl-b.jpg",
  );
  assert.equal($(".b-xpopup__image-action_share").length, 0);
  assert.equal($(".b-xpopup__image-title").text(), "B");
});

test("single image gallery has no arrows or counter and ignores navigation", () => {
  const { window, $ } = createEnv({ body: galleryMarkup(1) });
  const { winData } = openGallery($, window);
  const gallery = window.XPopup.pluginGet("gallery");

  assert.equal($(".b-xpopup__arrow_left").length, 0);
  assert.equal($(".b-xpopup__arrow_right").length, 0);
  assert.equal($(".b-xpopup__gallery-counter").css("display"), "none");
  assert.equal(gallery.isActive(winData), false);
  assert.equal(gallery.go("right"), true);
  assert.equal(winData._gallery.index, 0);
  assert.equal(window.document.querySelectorAll(".b-xpopup-image__slide").length, 1);
});

test("gallery arrows expose accessible button semantics and keyboard activation", async () => {
  const { window, $ } = createEnv({ body: galleryMarkup(3) });
  const { winData } = openGallery($, window);
  loadPreloaded(winData);

  const left = $(".b-xpopup__arrow_left");
  const right = $(".b-xpopup__arrow_right");
  assert.equal(left.attr("role"), "button");
  assert.equal(left.attr("tabindex"), "0");
  assert.equal(left.attr("aria-label"), "Предыдущий");
  assert.equal(right.attr("role"), "button");
  assert.equal(right.attr("tabindex"), "0");
  assert.equal(right.attr("aria-label"), "Следующий");

  right.trigger($.Event("keydown", { keyCode: 13 }));
  await wait(20);
  assert.equal(winData._gallery.index, 1);
  assert.equal($(".b-xpopup__image-title").text(), "Image 2");
});

test("explicit leftArrowData still opens a chained window for regular popups", () => {
  const { window, $ } = createEnv({
    body: `<div id="one" style="display:none">One</div><div id="two" style="display:none">Two</div>`,
  });

  window.XPopup.open({
    type: "inline",
    content: "#one",
    leftArrowData: { type: "inline", content: "#two" },
    boxAnimation: false,
    bgAnimation: false,
  });

  assert.equal($(".b-xpopup__arrow_left").length, 1);
  $(".b-xpopup__arrow_left").trigger("click");
  assert.equal(window.XPopup.getStorage().getBox().windows.length, 2);
  assert.equal(
    window.XPopup.getStorage().getCurrentWindow().opts.content,
    "#two",
  );
});

test("autorun opens direct xpopup hash link", async () => {
  const { window } = createEnv({
    url: "http://localhost/#xpopup=type:inline,content:%23pop1",
    body: `<div id="pop1" style="display:none">Hello</div>`,
    scripts: [...FULL_SCRIPTS, "xpopup_autorun.js"],
  });

  await wait(50);
  assert.equal(window.XPopup.isOpen(), true);
  window.close();
});

test("autorun ignores hash tabs inside popup and closes on empty hash", async () => {
  const { window } = createEnv({
    body: `<div id="pop1" style="display:none">Hello</div>`,
    scripts: [...FULL_SCRIPTS, "xpopup_autorun.js"],
  });
  await wait(30);

  window.XPopup.open({
    type: "inline",
    content: "#pop1",
    boxAnimation: false,
    bgAnimation: false,
  });
  assert.equal(window.XPopup.isOpen(), true);

  window.location.hash = "#tab-2";
  await wait(50);
  assert.equal(
    window.XPopup.isOpen(),
    true,
    "clicking an in-page hash tab must not close popup",
  );

  window.location.hash = "";
  await wait(50);
  assert.equal(window.XPopup.isOpen(), false);
});

test("autorun closes popup when navigating back past xpopup hash", async () => {
  const { window } = createEnv({
    url: "http://localhost/#section",
    body: `<div id="pop1" style="display:none">Hello</div>`,
    scripts: [...FULL_SCRIPTS, "xpopup_autorun.js"],
  });
  await wait(30);

  window.location.hash = "xpopup=type:inline,content:%23pop1";
  await wait(50);
  assert.equal(window.XPopup.isOpen(), true);

  window.location.hash = "#tab-2";
  await wait(50);
  assert.equal(window.XPopup.isOpen(), true);

  window.history.back();
  await wait(100);
  assert.equal(window.XPopup.isOpen(), true, "back to xpopup hash keeps popup open");

  window.history.back();
  await wait(100);
  assert.equal(
    window.XPopup.isOpen(),
    false,
    "back to non-xpopup hash closes popup",
  );
  window.close();
});

test("autorun delegates data actions inside AJAX-loaded content", async () => {
  const { window, $ } = createEnv({
    body: `
      <a id="open-ajax" href="data/ajax.php" data-xpopup-open
         data-xpopup-type="ajax" data-xpopup-header-caption="AJAX"
         data-xpopup-box-animation="false" data-xpopup-bg-animation="false"
         data-xpopup-resize-animation="false">Open AJAX</a>
      <div id="nested-inline" style="display:none">
        <div class="b-xpopup-data-container"
             data-xpopup-header-caption="Nested inline">
          <button id="nested-back" type="button" data-xpopup-back>Back</button>
          <button id="nested-close" type="button" data-xpopup-close>Close</button>
        </div>
      </div>
    `,
    scripts: [...FULL_SCRIPTS, "xpopup_autorun.js"],
  });

  const calls = [];
  $.ajax = (opts) => {
    const req = {
      opts,
      abort() {},
    };
    calls.push(req);
    return req;
  };

  $("#open-ajax").trigger("click");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].opts.url, "data/ajax.php");

  calls[0].opts.success(
    `<div class="b-xpopup-data-container"
          data-xpopup-header-subcaption="Loaded"
          data-xpopup-header-actions='[{"title":"Site","url":"https://example.com/"}]'>
       <a id="ajax-open-inline" href="#nested-inline" data-xpopup-open
          data-xpopup-header-caption="Nested inline">Open inline</a>
       <button id="ajax-close" type="button" data-xpopup-close>Close</button>
     </div>`,
    "success",
    calls[0],
  );
  await wait(30);

  const $ajaxContent = $(".b-xpopup__content");
  assert.ok($ajaxContent.find("#ajax-open-inline").length);
  assert.equal(
    window.XPopup.getCurrentWindow().opts.headerSubcaption,
    "Loaded",
  );
  assert.ok($(".b-xpopup__header-actions-toggler").length);

  // Действие внутри AJAX-контента открывает вложенное inline-окно
  $ajaxContent.find("#ajax-open-inline").trigger("click");
  await wait(30);
  assert.equal(window.XPopup.getStorage().getBox().windows.length, 2);
  assert.equal(window.XPopup.getCurrentWindow().opts.headerCaption, "Nested inline");

  // data-xpopup-back возвращает к AJAX-окну (его контент загружается заново)
  $("#nested-back").trigger("click");
  await wait(20);
  assert.equal(calls.length, 2);
  calls[1].opts.success(
    `<div class="b-xpopup-data-container">
       <button id="ajax-close" type="button" data-xpopup-close>Close</button>
     </div>`,
    "success",
    calls[1],
  );
  await wait(30);
  assert.equal(window.XPopup.getCurrentWindow().opts.headerCaption, "AJAX");

  // data-xpopup-close в AJAX-контенте закрывает окно
  $(".b-xpopup__content #ajax-close").trigger("click");
  await wait(30);
  assert.equal(window.XPopup.isOpen(), false);
  window.close();
});

test("data container options override trigger data attributes", async () => {
  const { window, $ } = createEnv({
    body: `
      <a id="open-with-content-options" href="#content-options" data-xpopup-open
         data-xpopup-skin="vk" data-xpopup-header-caption="Trigger caption"
         data-xpopup-box-animation="false" data-xpopup-bg-animation="false"
         data-xpopup-resize-animation="false">Open</a>
      <div id="content-options" style="display:none">
        <div class="b-xpopup-data-container"
             data-xpopup-skin="strong"
             data-xpopup-header-caption="Content caption">
          <p>Body</p>
        </div>
      </div>
    `,
    scripts: [...FULL_SCRIPTS, "xpopup_autorun.js"],
  });

  $("#open-with-content-options").trigger("click");
  await wait(30);

  const winData = window.XPopup.getCurrentWindow();
  assert.equal(winData.opts.skin, "strong");
  assert.equal(winData.opts.headerCaption, "Content caption");
  window.XPopup.close();
  window.close();
});

test("focus moves into popup and returns to trigger on close", () => {
  const { window } = createEnv({
    body: '<button id="focus-trigger">Open</button>',
  });
  const trigger = window.document.getElementById("focus-trigger");
  trigger.focus();
  assert.equal(window.document.activeElement, trigger);

  window.XPopup.open({
    type: "inline",
    content: "<div>Focus content</div>",
    boxAnimation: false,
    bgAnimation: false,
  });

  const box = window.document.querySelector(".b-xpopup__box");
  assert.equal(window.document.activeElement, box);

  window.XPopup.close();
  assert.equal(window.document.activeElement, trigger);
});

test("closing does not steal focus moved outside popup", () => {
  const { window } = createEnv({
    body: '<button id="focus-trigger">Open</button><input id="outside-input">',
  });
  const trigger = window.document.getElementById("focus-trigger");
  const outside = window.document.getElementById("outside-input");
  trigger.focus();

  window.XPopup.open({
    type: "inline",
    content: "<div>Focus content</div>",
    boxAnimation: false,
    bgAnimation: false,
  });
  outside.focus();
  assert.equal(window.document.activeElement, outside);

  window.XPopup.close();
  assert.equal(window.document.activeElement, outside);
});

test("dialog exposes ARIA role, name and keyboard-operable controls", () => {
  const { window, $ } = createEnv({
    body: '<button id="aria-trigger" title="Триггер">Open</button>',
  });

  window.XPopup.open(
    {
      type: "inline",
      content: "<div>ARIA content</div>",
      headerCaption: "Заголовок окна",
      headerActions: [{ title: "Пункт", url: "#action" }],
      boxAnimation: false,
      bgAnimation: false,
      resizeAnimation: false,
    },
    window.document.getElementById("aria-trigger"),
  );

  const doc = window.document;
  const box = doc.querySelector(".b-xpopup__box");
  const bg = doc.querySelector(".b-xpopup__bg");
  assert.equal(box.getAttribute("role"), "dialog");
  assert.equal(box.getAttribute("aria-modal"), "true");
  assert.equal(box.getAttribute("tabindex"), "-1");
  assert.equal(bg.getAttribute("aria-hidden"), "true");

  const caption = box.querySelector(".b-xpopup__header-caption");
  assert.ok(caption);
  assert.ok(caption.id, "caption should get an id for aria-labelledby");
  assert.equal(box.getAttribute("aria-labelledby"), caption.id);
  assert.equal(box.getAttribute("aria-label"), null);
  assert.equal(doc.getElementById(caption.id), caption);
  assert.equal(caption.textContent, "Заголовок окна");

  const close = box.querySelector(".b-xpopup__close");
  assert.equal(close.getAttribute("role"), "button");
  assert.equal(close.getAttribute("tabindex"), "0");
  assert.equal(close.getAttribute("aria-label"), "Закрыть");

  const toggler = box.querySelector(".b-xpopup__header-actions-toggler");
  assert.equal(toggler.getAttribute("role"), "button");
  assert.equal(toggler.getAttribute("tabindex"), "0");
  assert.equal(toggler.getAttribute("aria-expanded"), "false");
  assert.equal(toggler.getAttribute("aria-label"), "Действия");
  $(toggler).trigger("click");
  assert.equal(toggler.getAttribute("aria-expanded"), "true");
  $(toggler).trigger("click");
  assert.equal(toggler.getAttribute("aria-expanded"), "false");

  // Enter на кастомной кнопке закрытия закрывает окно
  $(close).trigger($.Event("keydown", { keyCode: 13 }));
  assert.equal(window.XPopup.isOpen(), false);
});

test("headerActions call action callbacks and respect disabled state", () => {
  const { window, $ } = createEnv();
  let actionCalls = 0;
  let disabledCalls = 0;
  let lastCtx = null;
  let lastEvent = null;
  let lastThis = null;

  window.XPopup.open({
    type: "inline",
    content: "<div>Body</div>",
    headerCaption: "Actions",
    boxAnimation: false,
    bgAnimation: false,
    resizeAnimation: false,
    headerActions: [
      {
        id: "save",
        title: "Сохранить",
        url: "#save",
        action(ctx, e) {
          actionCalls++;
          lastCtx = ctx;
          lastEvent = e;
          lastThis = this;
          return false;
        },
      },
      {
        id: "disabled",
        title: "Недоступно",
        url: "#disabled",
        disabled: true,
        action() {
          disabledCalls++;
        },
      },
    ],
  });

  const doc = window.document;
  const box = doc.querySelector(".b-xpopup__box");
  $(box).find(".b-xpopup__header-actions-toggler").trigger("click");
  const links = box.querySelectorAll(".b-xpopup__header-action-link");
  assert.equal(links.length, 2);
  assert.equal(links[0].getAttribute("role"), "button");
  assert.equal(links[1].getAttribute("aria-disabled"), "true");
  assert.ok(links[1].classList.contains("_disabled"));

  const event = $.Event("click");
  $(links[0]).trigger(event);
  assert.equal(actionCalls, 1);
  assert.equal(lastThis, links[0]);
  assert.equal(event.isDefaultPrevented(), true);
  assert.equal(lastEvent.type, "click");
  assert.equal(lastCtx.actionId, "save");
  assert.equal(lastCtx.actionIndex, 0);
  assert.equal(lastCtx.windowId, window.XPopup.getCurrentWindow().id);
  assert.equal(lastCtx.$menu.length, 1);
  assert.equal(typeof lastCtx.updateAction, "function");
  assert.equal(typeof lastCtx.updateActions, "function");

  const disabledEvent = $.Event("click");
  $(links[1]).trigger(disabledEvent);
  assert.equal(disabledCalls, 0);
  assert.equal(disabledEvent.isDefaultPrevented(), true);

  // Простые ссылки без action не блокируют переход
  window.XPopup.update({ headerActions: [{ title: "Site", url: "https://example.com/" }] });
  const plainLink = doc.querySelector(".b-xpopup__header-action-link");
  const plainEvent = $.Event("click");
  $(plainLink).trigger(plainEvent);
  assert.equal(plainEvent.isDefaultPrevented(), false);
  window.XPopup.close();
});

test("headerActions aligns titles when only some items have icons", () => {
  const { window } = createEnv();
  window.XPopup.open({
    type: "inline",
    content: "<div>Body</div>",
    headerCaption: "Иконки",
    boxAnimation: false,
    bgAnimation: false,
    resizeAnimation: false,
    headerActions: [
      {
        id: "with-icon",
        title: "С иконкой",
        iconClass: "b-xpopup-ico b-xpopup-ico_check",
        url: "#a",
      },
      { id: "without-icon", title: "Без иконки", url: "#b" },
    ],
  });

  const doc = window.document;
  let box = doc.querySelector(".b-xpopup__box");
  let list = box.querySelector(".b-xpopup__header-actions-list");
  let links = box.querySelectorAll(".b-xpopup__header-action-link");
  assert.equal(list.classList.contains("_has-icons"), true);
  assert.equal(links.length, 2);
  assert.equal(
    links[0].querySelector(".b-xpopup__header-action-icon .b-xpopup-ico_check")
      .tagName,
    "I",
  );
  assert.equal(
    links[1].querySelector(".b-xpopup__header-action-icon").children.length,
    0,
  );
  assert.equal(
    links[1].querySelector(".b-xpopup__header-action-title").textContent,
    "Без иконки",
  );
  assert.equal(
    links[0].querySelector(".b-xpopup__header-action-title").textContent,
    "С иконкой",
  );

  // Если ни у одного пункта нет иконки, колонка не резервируется.
  window.XPopup.update({
    headerActions: [
      { title: "Первый", url: "#1" },
      { title: "Второй", url: "#2" },
    ],
  });
  box = doc.querySelector(".b-xpopup__box");
  list = box.querySelector(".b-xpopup__header-actions-list");
  assert.equal(list.classList.contains("_has-icons"), false);
  window.XPopup.close();
});

test("headerActions ajax shows busy state and updates item after success", () => {
  const { window, $ } = createEnv();
  const requests = [];
  $.ajax = (settings) => {
    requests.push(settings);
    return { abort() {} };
  };

  const events = [];
  window.XPopup.open({
    type: "inline",
    content: "<div>Body</div>",
    headerCaption: "Модерация",
    boxAnimation: false,
    bgAnimation: false,
    resizeAnimation: false,
    headerActions: [
      {
        id: "block",
        title: "Заблокировать",
        iconClass: "fas fa-ban",
        url: "/api/block.php",
        ajax: {
          method: "POST",
          data: { userId: 5 },
        },
        onSuccess(response, status, xhr, ctx) {
          events.push(["success", response, status]);
          ctx.updateAction({
            title: response.title,
            url: response.nextUrl,
            ajax: false,
            action() {
              events.push(["next"]);
              return false;
            },
          });
        },
        onComplete(xhr, status, ctx) {
          events.push(["complete", status, ctx.actionId]);
        },
      },
    ],
  });

  const doc = window.document;
  const box = doc.querySelector(".b-xpopup__box");
  const toggler = box.querySelector(".b-xpopup__header-actions-toggler");
  $(toggler).trigger("click");
  assert.equal(toggler.getAttribute("aria-expanded"), "true");
  assert.equal(toggler.getAttribute("aria-controls"), "xpopup-header-actions-items-" + window.XPopup.getCurrentWindow().id);

  let link = box.querySelector(".b-xpopup__header-action-link");
  link.focus();
  $(link).trigger("click");

  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, "/api/block.php");
  assert.equal(requests[0].method, "POST");
  assert.equal(requests[0].type, "POST");
  assert.deepEqual(requests[0].data, { userId: 5 });
  assert.equal(link.classList.contains("_loading"), true);
  assert.equal(link.getAttribute("aria-busy"), "true");

  // Повторный клик во время запроса не запускает второй запрос
  $(link).trigger("click");
  assert.equal(requests.length, 1);

  requests[0].success({ title: "Разблокировать", nextUrl: "/api/unblock.php" }, "success", {});
  requests[0].complete({}, "success");
  assert.deepEqual(events, [
    ["success", { title: "Разблокировать", nextUrl: "/api/unblock.php" }, "success"],
    ["complete", "success", "block"],
  ]);

  link = box.querySelector(".b-xpopup__header-action-link");
  assert.equal(link.textContent.trim(), "Разблокировать");
  assert.equal(link.classList.contains("_loading"), false);
  assert.equal(link.getAttribute("aria-busy"), null);
  assert.equal(link.getAttribute("href"), "/api/unblock.php");
  // Меню остаётся открытым, фокус возвращается на обновлённый пункт
  assert.equal(toggler.getAttribute("aria-expanded"), "true");
  assert.equal(box.querySelector(".b-xpopup__header-actions-items").style.display, "");
  assert.equal(doc.activeElement, link);

  $(link).trigger("click");
  assert.deepEqual(events[events.length - 1], ["next"]);
  window.XPopup.close();
});

test("headerActions ajax handles errors and programmatic updates", () => {
  const { window, $ } = createEnv({
    body: `<div id="p1" style="display:none">Parent</div><div id="p2" style="display:none">Child</div>`,
  });
  const requests = [];
  $.ajax = (settings) => {
    requests.push(settings);
    return { abort() {} };
  };

  let errors = 0;
  const parentId = window.XPopup.open({
    id: "parent-with-actions",
    type: "inline",
    content: "#p1",
    headerCaption: "Parent",
    boxAnimation: false,
    bgAnimation: false,
    resizeAnimation: false,
    headerActions: [
      { id: "load", title: "Загрузить", url: "/api/load.php" },
      { id: "later", title: "Позже", url: "#later" },
    ],
  });
  const childId = window.XPopup.open({
    type: "inline",
    content: "#p2",
    headerCaption: "Child",
    boxAnimation: false,
    bgAnimation: false,
    resizeAnimation: false,
    headerActions: [{ id: "child-action", title: "Действие", url: "#" }],
  });
  assert.notEqual(parentId, childId);

  // Программно добавляем ajax-пункт в фоновое окно по id
  window.XPopup.updateHeaderAction(
    "load",
    {
      ajax: true,
      onError(xhr, status, error, ctx) {
        errors++;
        ctx.updateAction({ title: "Ошибка" });
      },
    },
    parentId,
  );
  const parentWin = window.XPopup.getWindow(parentId);
  assert.equal(parentWin.opts.headerActions[0].title, "Загрузить");
  assert.equal(parentWin.opts.headerActions[0].ajax, true);

  // Патч-функция и удаление пункта
  window.XPopup.updateHeaderAction(
    "later",
    (item) => ({ title: item.title + "!" }),
    parentId,
  );
  assert.equal(window.XPopup.getWindow(parentId).opts.headerActions[1].title, "Позже!");
  window.XPopup.updateHeaderAction(1, () => null, parentId);
  assert.equal(window.XPopup.getWindow(parentId).opts.headerActions.length, 1);

  // Возвращаемся в родительское окно и проверяем рендер
  window.XPopup.back();
  assert.equal(window.XPopup.getCurrentWindow().id, parentId);
  const box = window.document.querySelector(".b-xpopup__box");
  let link = box.querySelector(".b-xpopup__header-action-link");
  assert.equal(link.getAttribute("href"), "/api/load.php");
  assert.equal(link.getAttribute("role"), "button");

  $(link).trigger("click");
  assert.equal(requests.length, 1);
  assert.equal(requests[0].type, "GET");
  requests[0].error({ status: 500 }, "error", "Server error");
  assert.equal(errors, 1);
  link = box.querySelector(".b-xpopup__header-action-link");
  assert.equal(link.textContent.trim(), "Ошибка");
  assert.equal(link.classList.contains("_loading"), false);
  assert.equal(link.getAttribute("aria-busy"), null);

  // Замена всего массива действий и скрытие меню через null
  window.XPopup.updateHeaderActions(
    [{ id: "only", title: "Только один", url: "#only" }],
    parentId,
  );
  assert.equal(
    box.querySelectorAll(".b-xpopup__header-action-link").length,
    1,
  );
  assert.equal(
    box.querySelector(".b-xpopup__header-action-link").textContent.trim(),
    "Только один",
  );
  window.XPopup.updateHeaderActions(null, parentId);
  assert.equal(box.querySelector(".b-xpopup__header-actions"), null);
  assert.equal(
    window.XPopup.updateHeaderAction("missing", { title: "x" }, parentId),
    null,
  );
  window.XPopup.close();
});

test("headerActions toggler and action links work from keyboard", () => {
  const { window, $ } = createEnv();
  const calls = [];
  window.XPopup.open({
    type: "inline",
    content: "<div>Body</div>",
    headerCaption: "Keys",
    boxAnimation: false,
    bgAnimation: false,
    resizeAnimation: false,
    headerActions: [
      {
        id: "k",
        title: "Кнопка",
        url: "javascript:void(0);",
        action() {
          calls.push("click");
          return false;
        },
      },
    ],
  });

  const doc = window.document;
  const box = doc.querySelector(".b-xpopup__box");
  const toggler = box.querySelector(".b-xpopup__header-actions-toggler");
  const space = $.Event("keydown", { keyCode: 32 });
  $(toggler).trigger(space);
  assert.equal(space.isDefaultPrevented(), true);
  assert.equal(toggler.getAttribute("aria-expanded"), "true");

  const link = box.querySelector(".b-xpopup__header-action-link");
  assert.equal(link.getAttribute("role"), "button");
  assert.equal(link.getAttribute("tabindex"), null);
  // Space активирует ссылку с role=button
  const linkSpace = $.Event("keydown", { keyCode: 32 });
  $(link).trigger(linkSpace);
  assert.equal(linkSpace.isDefaultPrevented(), true);
  assert.deepEqual(calls, ["click"]);
  window.XPopup.close();
});

test("headerActions positioning flips, shifts and limits height", () => {
  const { window, $ } = createEnv();
  const state = {
    toggler: { left: 700, top: 20, right: 736, bottom: 76 },
    actions: { left: 700, top: 20, right: 736, bottom: 76 },
    menu: { width: 200, height: 120 },
  };
  const originalRect = window.Element.prototype.getBoundingClientRect;
  const rectOf = (r) => ({
    left: r.left,
    top: r.top,
    right: r.right,
    bottom: r.bottom,
    width: r.right - r.left,
    height: r.bottom - r.top,
  });
  window.Element.prototype.getBoundingClientRect = function () {
    if (
      this.classList &&
      this.classList.contains("b-xpopup__header-actions-items")
    ) {
      return {
        left: 0,
        top: 0,
        right: state.menu.width,
        bottom: state.menu.height,
        width: state.menu.width,
        height: state.menu.height,
      };
    }
    if (
      this.classList &&
      this.classList.contains("b-xpopup__header-actions-toggler")
    ) {
      return rectOf(state.toggler);
    }
    if (
      this.classList &&
      this.classList.contains("b-xpopup__header-actions")
    ) {
      return rectOf(state.actions);
    }
    return { width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0 };
  };

  try {
    window.XPopup.open({
      type: "inline",
      content: "<div>Body</div>",
      headerCaption: "Позиционирование",
      boxAnimation: false,
      bgAnimation: false,
      resizeAnimation: false,
      headerActions: [
        { id: "one", title: "Пункт", url: "#one" },
        { id: "two", title: "Ещё пункт", url: "#two" },
      ],
    });

    const doc = window.document;
    const box = doc.querySelector(".b-xpopup__box");
    const toggler = box.querySelector(".b-xpopup__header-actions-toggler");
    const menu = box.querySelector(".b-xpopup__header-actions-items");
    const list = box.querySelector(".b-xpopup__header-actions-list");
    const ctrl = window.XPopup.getWindowCtrl();
    $(toggler).trigger("click");

    // Помещается снизу: исходная позиция относительно переключателя.
    assert.equal(menu.classList.contains("_above"), false);
    assert.equal(menu.style.top, "45px");
    assert.equal(menu.style.left, "-166px");
    assert.equal(menu.style.bottom, "auto");
    assert.equal(menu.style.right, "auto");
    assert.equal(
      menu.style.getPropertyValue("--xpopup-header-actions-arrow-x"),
      "184px",
    );
    assert.equal(list.style.maxHeight, "");

    // У правого края меню сдвигается влево, стрелка упирается в его край.
    state.toggler = { left: 984, top: 20, right: 1020, bottom: 76 };
    state.actions = { ...state.toggler };
    state.menu = { width: 300, height: 120 };
    ctrl._positionHeaderActions();
    assert.equal(menu.style.left, "-268px");
    assert.equal(
      menu.style.getPropertyValue("--xpopup-header-actions-arrow-x"),
      "284px",
    );

    // У левого края сдвиг вправо и ограничение стрелки.
    state.toggler = { left: 2, top: 20, right: 38, bottom: 76 };
    state.actions = { ...state.toggler };
    ctrl._positionHeaderActions();
    assert.equal(menu.style.left, "6px");
    assert.equal(
      menu.style.getPropertyValue("--xpopup-header-actions-arrow-x"),
      "16px",
    );

    // Снизу не помещается, сверху помещается — переворот вверх.
    state.toggler = { left: 700, top: 700, right: 736, bottom: 756 };
    state.actions = { ...state.toggler };
    state.menu = { width: 200, height: 200 };
    ctrl._positionHeaderActions();
    assert.equal(menu.classList.contains("_above"), true);
    assert.equal(menu.style.top, "-189px");
    assert.equal(list.style.maxHeight, "");

    // Не помещается нигде: выбирается сторона с большим запасом и scroll.
    state.toggler = { left: 700, top: 468, right: 736, bottom: 524 };
    state.actions = { ...state.toggler };
    state.menu = { width: 200, height: 700 };
    ctrl._positionHeaderActions();
    assert.equal(menu.classList.contains("_above"), true);
    assert.equal(list.style.maxHeight, "471px");
    assert.equal(list.style.overflowY, "auto");
    assert.equal(menu.style.top, "-460px");

    // Снизу места больше — остаётся снизу, тоже с ограничением высоты.
    state.toggler = { left: 700, top: 244, right: 736, bottom: 300 };
    state.actions = { ...state.toggler };
    ctrl._positionHeaderActions();
    assert.equal(menu.classList.contains("_above"), false);
    assert.equal(list.style.maxHeight, "471px");
    assert.equal(menu.style.top, "45px");
    window.XPopup.close();
  } finally {
    window.Element.prototype.getBoundingClientRect = originalRect;
    if (window.XPopup.isOpen()) window.XPopup.close();
  }
});

test("headerActions positioning does nothing with zero geometry", () => {
  const { window, $ } = createEnv();
  window.XPopup.open({
    type: "inline",
    content: "<div>Body</div>",
    headerCaption: "Нулевая геометрия",
    boxAnimation: false,
    bgAnimation: false,
    resizeAnimation: false,
    headerActions: [{ id: "one", title: "Пункт", url: "#one" }],
  });

  const box = window.document.querySelector(".b-xpopup__box");
  const toggler = box.querySelector(".b-xpopup__header-actions-toggler");
  $(toggler).trigger("click");

  const menu = box.querySelector(".b-xpopup__header-actions-items");
  assert.equal(toggler.getAttribute("aria-expanded"), "true");
  assert.equal(menu.classList.contains("_above"), false);
  assert.equal(menu.style.top, "");
  assert.equal(menu.style.left, "");
  assert.equal(menu.style.maxWidth, "");
  assert.equal(
    box.querySelector(".b-xpopup__header-actions-list").style.maxHeight,
    "",
  );
  assert.doesNotThrow(() =>
    window.XPopup.getWindowCtrl()._positionHeaderActions(),
  );
  window.XPopup.close();
});

test("headerActions keeps positioning after update and box scroll", async () => {
  const { window, $ } = createEnv();
  const state = {
    toggler: { left: 700, top: 20, right: 736, bottom: 76 },
    actions: { left: 700, top: 20, right: 736, bottom: 76 },
    menu: { width: 200, height: 160 },
  };
  const originalRect = window.Element.prototype.getBoundingClientRect;
  const rectOf = (r) => ({
    left: r.left,
    top: r.top,
    right: r.right,
    bottom: r.bottom,
    width: r.right - r.left,
    height: r.bottom - r.top,
  });
  window.Element.prototype.getBoundingClientRect = function () {
    if (
      this.classList &&
      this.classList.contains("b-xpopup__header-actions-items")
    ) {
      return {
        left: 0,
        top: 0,
        right: state.menu.width,
        bottom: state.menu.height,
        width: state.menu.width,
        height: state.menu.height,
      };
    }
    if (
      this.classList &&
      this.classList.contains("b-xpopup__header-actions-toggler")
    ) {
      return rectOf(state.toggler);
    }
    if (
      this.classList &&
      this.classList.contains("b-xpopup__header-actions")
    ) {
      return rectOf(state.actions);
    }
    return { width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0 };
  };

  try {
    window.XPopup.open({
      type: "inline",
      content: "<div>Body</div>",
      headerCaption: "Обновление",
      boxAnimation: false,
      bgAnimation: false,
      resizeAnimation: false,
      headerActions: [{ id: "one", title: "Пункт", url: "#one" }],
    });

    const doc = window.document;
    let box = doc.querySelector(".b-xpopup__box");
    $(box.querySelector(".b-xpopup__header-actions-toggler")).trigger("click");
    let menu = box.querySelector(".b-xpopup__header-actions-items");
    assert.equal(menu.classList.contains("_above"), false);

    // Прокрутка: переключатель условно оказался у нижнего края.
    state.toggler = { left: 700, top: 700, right: 736, bottom: 756 };
    state.actions = { ...state.toggler };
    $(box).trigger("scroll");
    await wait(40);
    assert.equal(menu.classList.contains("_above"), true);

    // Обновление шапки сохраняет открытое меню и пересчитывает позицию.
    state.toggler = { left: 700, top: 20, right: 736, bottom: 76 };
    state.actions = { ...state.toggler };
    window.XPopup.update({ headerCaption: "Обновлено" });
    box = doc.querySelector(".b-xpopup__box");
    menu = box.querySelector(".b-xpopup__header-actions-items");
    assert.equal(
      box.querySelector(".b-xpopup__header-actions-toggler").getAttribute(
        "aria-expanded",
      ),
      "true",
    );
    assert.equal(
      box.classList.contains("b-xpopup_has-header-actions-open"),
      true,
    );
    assert.equal(menu.classList.contains("_above"), false);
    assert.equal(menu.style.top, "45px");
    assert.equal(menu.style.left, "-166px");
    window.XPopup.close();
  } finally {
    window.Element.prototype.getBoundingClientRect = originalRect;
    if (window.XPopup.isOpen()) window.XPopup.close();
  }
});

test("headerActions releases container overflow only while menu is open", () => {
  const { window, $ } = createEnv();
  window.XPopup.open({
    type: "inline",
    content: "<div>Body</div>",
    headerCaption: "Меню",
    boxAnimation: false,
    bgAnimation: false,
    resizeAnimation: false,
    headerActions: [
      {
        id: "action",
        title: "Пункт",
        url: "#action",
        action(ctx) {
          ctx.closeMenu();
          return false;
        },
      },
    ],
  });

  const doc = window.document;
  const box = doc.querySelector(".b-xpopup__box");
  const toggler = box.querySelector(".b-xpopup__header-actions-toggler");
  const link = box.querySelector(".b-xpopup__header-action-link");
  const isOpen = () =>
    box.classList.contains("b-xpopup_has-header-actions-open");

  assert.equal(isOpen(), false);
  $(toggler).trigger("click");
  assert.equal(isOpen(), true);
  $(toggler).trigger("click");
  assert.equal(isOpen(), false);
  $(toggler).trigger("click");
  assert.equal(isOpen(), true);
  $(link).trigger("click");
  assert.equal(isOpen(), false);
  assert.equal(toggler.getAttribute("aria-expanded"), "false");
  window.XPopup.close();
});

test("Space activates role=button links while Enter stays native", () => {
  const { window, $ } = createEnv();
  window.XPopup.open({
    type: "inline",
    content:
      '<a id="aria-link-btn" href="javascript:void(0);" role="button">Action</a>',
    boxAnimation: false,
    bgAnimation: false,
    resizeAnimation: false,
  });

  const doc = window.document;
  const link = doc.getElementById("aria-link-btn");
  let clicks = 0;
  $(link).on("click", () => clicks++);

  const enterEvent = $.Event("keydown", { keyCode: 13 });
  $(link).trigger(enterEvent);
  assert.equal(enterEvent.isDefaultPrevented(), false);
  assert.equal(clicks, 0);

  const spaceEvent = $.Event("keydown", { keyCode: 32 });
  $(link).trigger(spaceEvent);
  assert.equal(spaceEvent.isDefaultPrevented(), true);
  assert.equal(clicks, 1);
  window.XPopup.close();
});

test("dialog accessible name follows header caption and trigger fallback", () => {
  const { window } = createEnv({
    body: '<button id="aria-fallback" title="Заголовок триггера">Open</button>',
  });
  const trigger = window.document.getElementById("aria-fallback");

  window.XPopup.open(
    {
      type: "inline",
      content: "<div>Body</div>",
      headerCaption: "Первый заголовок",
      boxAnimation: false,
      bgAnimation: false,
      resizeAnimation: false,
    },
    trigger,
  );

  const box = window.document.querySelector(".b-xpopup__box");
  const firstCaption = box.querySelector(".b-xpopup__header-caption");
  const firstId = firstCaption.id;
  assert.ok(firstId);

  window.XPopup.update({ headerCaption: "Второй заголовок" });
  const secondCaption = box.querySelector(".b-xpopup__header-caption");
  assert.equal(secondCaption.textContent, "Второй заголовок");
  assert.equal(box.getAttribute("aria-labelledby"), secondCaption.id);
  assert.notEqual(secondCaption.id, firstId);
  window.XPopup.close();

  // Без видимого заголовка имя берётся из title/aria-label триггера
  window.XPopup.open(
    {
      type: "inline",
      content: "<div>Body</div>",
      headerCaption: "Скрытый заголовок",
      headerHide: true,
      boxAnimation: false,
      bgAnimation: false,
      resizeAnimation: false,
    },
    trigger,
  );
  const hiddenBox = window.document.querySelector(".b-xpopup__box");
  assert.equal(hiddenBox.getAttribute("aria-labelledby"), null);
  assert.equal(
    hiddenBox.getAttribute("aria-label"),
    "Скрытый заголовок",
    "headerCaption should be used as a text label when header is hidden",
  );
  window.XPopup.update({ headerCaption: "" });
  assert.equal(
    hiddenBox.getAttribute("aria-label"),
    "Заголовок триггера",
  );
  window.XPopup.close();
});

test("focus-visible styles are defined for dialog controls", () => {
  const css = fs.readFileSync(
    path.join(ROOT, "src", "css", "xpopup.css"),
    "utf8",
  );
  assert.match(css, /--xpopup_focus_ring/);
  assert.match(css, /\.b-xpopup__close:focus-visible/);
  assert.match(css, /\.b-xpopup__arrow:focus-visible/);
  assert.match(css, /\.b-xpopup__header-actions-toggler:focus-visible/);
});

test("built-in icon set includes common action icons", () => {
  const css = fs.readFileSync(
    path.join(ROOT, "src", "css", "xpopup-icons.css"),
    "utf8",
  );
  assert.match(css, /mask-image:\s*var\(--xpopup-ico-svg\)/);
  const icons = [
    "close",
    "back",
    "actions",
    "question",
    "arrow-left",
    "arrow-right",
    "arrow-up",
    "arrow-down",
    "check",
    "circle",
    "dot",
    "info",
    "warning",
    "error",
    "plus",
    "plus-circle",
    "minus",
    "trash",
    "refresh",
    "search",
    "zoom-in",
    "zoom-out",
    "edit",
    "copy",
    "download",
    "upload",
    "share",
    "link",
    "eye",
    "eye-off",
    "pin",
    "pin-off",
    "lock",
    "unlock",
    "message",
    "mail",
    "user",
    "user-edit",
    "users",
    "heart",
    "heart-outline",
    "star",
    "star-outline",
    "settings",
    "logout",
    "qr-code",
    "sun",
    "bell",
    "bell-off",
    "calendar",
    "folder",
    "file",
  ];
  icons.forEach((name) => {
    assert.match(
      css,
      new RegExp(
        "\\.b-xpopup-ico_" +
          name.replace("-", "\\-") +
          "\\s*\\{[^}]*--xpopup-ico-svg:",
      ),
      "missing icon: " + name,
    );
  });
});

test("mobile side inset styles are defined for compact windows", () => {
  const css = fs.readFileSync(
    path.join(ROOT, "src", "css", "xpopup.css"),
    "utf8",
  );
  assert.match(css, /--xpopup__box_side_padding:\s*8px/);
  assert.match(css, /\.b-xpopup__box\.b-xpopup_mobile-inset\s*\{/);
});

test("compact windows keep side insets when they reach viewport edges unless full-height", () => {
  const cases = [
    {
      name: "compact mobile window",
      mobile: true,
      opts: { responsive: false },
      height: 200,
      expectInset: true,
      expectWidth: "374px",
    },
    {
      name: "strict compact mobile window",
      mobile: true,
      opts: { sizeMode: "strict" },
      height: 200,
      expectInset: true,
      expectWidth: "374px",
    },
    {
      name: "tall mobile window filling the viewport",
      mobile: true,
      opts: { responsive: false },
      height: 900,
      expectInset: false,
      expectWidth: "390px",
    },
    {
      name: "responsive full-height mobile window",
      mobile: true,
      opts: { responsive: true },
      height: 844,
      expectInset: false,
      expectWidth: "390px",
    },
    {
      name: "screen mode mobile window",
      mobile: true,
      opts: { sizeMode: "screen" },
      height: 844,
      expectInset: false,
      expectWidth: "390px",
    },
    {
      name: "narrow desktop window that touches viewport edges",
      mobile: false,
      opts: { responsive: false },
      height: 200,
      expectInset: true,
      expectWidth: "374px",
    },
    {
      name: "desktop window narrower than viewport keeps natural margins",
      mobile: false,
      opts: { responsive: false, width: 300 },
      height: 200,
      expectInset: false,
      expectWidth: "300px",
    },
    {
      name: "compact desktop window at 676px viewport",
      mobile: false,
      viewportWidth: 676,
      viewportHeight: 844,
      opts: { responsive: false, width: 700 },
      height: 520,
      expectInset: true,
      expectWidth: "660px",
    },
  ];

  for (const item of cases) {
    const { window, $ } = createEnv({
      body: `<div id="mobile-popup-content" style="display:none">Content</div>`,
    });

    const viewportWidth = item.viewportWidth || 390;
    window.innerWidth = viewportWidth;
    window.innerHeight = item.viewportHeight || 844;
    if (item.mobile) {
      Object.defineProperty(window.navigator, "userAgent", {
        value:
          "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36",
        configurable: true,
      });
      window.ontouchstart = null;
    } else {
      Object.defineProperty(window.navigator, "userAgent", {
        value:
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36",
        configurable: true,
      });
      delete window.ontouchstart;
    }

    const originalCss = $.fn.css;
    const originalOuterHeight = $.fn.outerHeight;
    $.fn.css = function (...args) {
      if (
        args.length === 1 &&
        typeof args[0] === "string" &&
        this[0] &&
        this[0].classList &&
        this[0].classList.contains("b-xpopup__box")
      ) {
        if (args[0] === "padding-left" || args[0] === "padding-right") {
          return this[0].classList.contains("b-xpopup_mobile-inset")
            ? "8px"
            : "0px";
        }
        if (args[0] === "padding-top" || args[0] === "padding-bottom") {
          return "0px";
        }
      }
      return originalCss.apply(this, args);
    };
    $.fn.outerHeight = function (...args) {
      if (
        this[0] &&
        this[0].classList &&
        this[0].classList.contains("b-xpopup__content-container")
      ) {
        return item.height;
      }
      return originalOuterHeight.apply(this, args);
    };

    try {
      window.XPopup.open({
        type: "inline",
        content: "#mobile-popup-content",
        headerCaption: "Mobile",
        width: 500,
        boxAnimation: false,
        bgAnimation: false,
        resizeAnimation: false,
        ...item.opts,
      });

      const box = window.document.querySelector(".b-xpopup__box");
      const container = window.document.querySelector(
        ".b-xpopup__content-container",
      );
      assert.equal(
        box.classList.contains("b-xpopup_mobile-inset"),
        item.expectInset,
        item.name,
      );
      assert.equal(container.style.width, item.expectWidth, item.name);
    } finally {
      $.fn.css = originalCss;
      $.fn.outerHeight = originalOuterHeight;
      if (window.XPopup.isOpen()) {
        window.XPopup.close();
      }
    }
  }
});

test("open() returns window id and window getters expose winData", () => {
  const { window } = createEnv({
    body: `<div id="pop1" style="display:none">Hello</div>`,
  });

  const id = window.XPopup.open({
    type: "inline",
    content: "#pop1",
    headerCaption: "One",
    boxAnimation: false,
    bgAnimation: false,
  });

  assert.equal(typeof id, "string");
  assert.ok(id.length > 0);
  assert.equal(window.XPopup.getCurrentWindow().id, id);
  assert.equal(window.XPopup.getWindow(id).id, id);
  assert.equal(window.XPopup.getWindow("missing-id"), null);
  assert.equal(window.XPopup.getWindows().length, 1);
  assert.equal(window.XPopup.getWindows()[0].id, id);

  window.XPopup.close();
  assert.equal(window.XPopup.getCurrentWindow(), null);
  assert.equal(window.document.querySelector("#pop1") !== null, true);
});

test("update() changes options without losing content DOM state", () => {
  const { window } = createEnv({
    body: `<div id="pop1" style="display:none"><input id="keep-input" value="initial"></div>`,
  });

  const id = window.XPopup.open({
    type: "inline",
    content: "#pop1",
    headerCaption: "One",
    boxAnimation: false,
    bgAnimation: false,
  });

  const input = window.document.querySelector("#keep-input");
  input.value = "typed by user";

  window.XPopup.update({
    headerCaption: "Two",
    skin: "vk",
    footerActions: [{ text: "Закрыть", xtype: "close" }],
  });

  assert.equal(window.XPopup.getWindow(id).opts.headerCaption, "Two");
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

  window.XPopup.close();
});

test("update() replaces inline content and restores previous inline node", () => {
  const { window } = createEnv({
    body: `
      <div id="pop1" style="display:none">First content</div>
      <div id="pop2" style="display:none">Second content</div>
    `,
  });

  const id = window.XPopup.open({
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

  window.XPopup.update({ content: "#pop2" });
  assert.equal(
    window.document.querySelector(".b-xpopup__content").textContent.trim(),
    "Second content",
  );
  assert.equal(
    window.document.querySelector(".b-xpopup__content #pop1"),
    null,
  );
  // Старый inline-узел возвращён на исходное место в документе
  assert.ok(window.document.querySelector("body > #pop1"));
  assert.equal(window.XPopup.getWindow(id).opts.content, "#pop2");

  window.XPopup.update({ html: '<div class="raw-html">Raw HTML content</div>' });
  assert.equal(
    window.document.querySelector(".b-xpopup__content .raw-html").textContent,
    "Raw HTML content",
  );
  // #pop2 тоже возвращён в документ после замены на raw HTML
  assert.ok(window.document.querySelector("body > #pop2"));

  window.XPopup.close();
  assert.ok(window.document.querySelector("body > #pop1"));
  assert.ok(window.document.querySelector("body > #pop2"));
});

test("chained inline windows replace previous content instead of appending", () => {
  const { window } = createEnv();

  const contentContainer = () =>
    window.document.querySelector(".b-xpopup__content");

  const firstId = window.XPopup.open({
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
    window.XPopup.open({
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
  for (let i = 0; i < 5 && window.XPopup.getCurrentWindow().id !== firstId; i++) {
    window.XPopup.back();
    assert.equal(contentContainer().children.length, 1);
  }
  assert.equal(window.XPopup.getCurrentWindow().id, firstId);
  assert.equal(contentContainer().children.length, 1);
  assert.equal(contentContainer().textContent.trim(), "Step one");

  window.XPopup.close();
});

test("close('win') animates back from the real window size, not the empty shell", () => {
  const { window } = createEnv();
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
    window.XPopup.open({
      type: "inline",
      headerCaption: "Parent",
      html: '<div class="parent-content">Parent</div>',
      boxAnimation: false,
      bgAnimation: false,
    });

    window.XPopup.open({
      type: "inline",
      headerCaption: "Child",
      backBtn: true,
      html: '<div class="child-content">Child</div>',
      boxAnimation: false,
      bgAnimation: false,
      resizeAnimation: false,
    });

    window.XPopup.close("win");

    const containerAnimations = calls.filter((c) =>
      c.target.classList.contains("b-xpopup__content-container"),
    );
    assert.equal(containerAnimations.length, 1);
    assert.equal(containerAnimations[0].keyframes[0].height, "150px");
    assert.equal(containerAnimations[0].keyframes[1].height, "120px");
  } finally {
    window.Element.prototype.getBoundingClientRect = originalRect;
    if (window.XPopup.isOpen()) {
      window.XPopup.close();
    }
  }
});

test("back() restores parent window opened with html option", () => {
  const { window } = createEnv();
  const content = () =>
    window.document.querySelector(".b-xpopup__content").textContent.trim();

  const firstId = window.XPopup.open({
    type: "inline",
    headerCaption: "First",
    html: '<div class="html-parent">Parent html</div>',
    boxAnimation: false,
    bgAnimation: false,
    resizeAnimation: false,
  });

  window.XPopup.open({
    type: "inline",
    headerCaption: "Second",
    backBtn: true,
    html: '<div class="html-child">Child html</div>',
    boxAnimation: false,
    bgAnimation: false,
    resizeAnimation: false,
  });

  assert.equal(content(), "Child html");

  window.XPopup.back();
  assert.equal(window.XPopup.getCurrentWindow().id, firstId);
  assert.equal(content(), "Parent html");

  window.XPopup.close();
});

test("update() updates content of a background window by id", () => {
  const { window } = createEnv({
    body: `
      <div id="parent1" style="display:none">Parent 1</div>
      <div id="parent2" style="display:none">Parent 2</div>
      <div id="child" style="display:none">Child</div>
    `,
  });

  const parentId = window.XPopup.open({
    id: "api-parent",
    type: "inline",
    content: "#parent1",
    headerCaption: "Parent",
    boxAnimation: false,
    bgAnimation: false,
  });
  assert.equal(parentId, "api-parent");

  const childId = window.XPopup.open({
    type: "inline",
    content: "#child",
    headerCaption: "Child",
    boxAnimation: false,
    bgAnimation: false,
  });
  assert.notEqual(childId, parentId);
  assert.equal(window.XPopup.getCurrentWindow().id, childId);

  // Фоновое (не текущее) окно обновляем по id
  const updated = window.XPopup.update(
    { headerCaption: "Parent updated", content: "#parent2" },
    parentId,
  );
  assert.equal(updated.id, parentId);
  assert.equal(window.XPopup.getWindow(parentId).opts.headerCaption, "Parent updated");
  // Текущее окно осталось прежним
  assert.equal(
    window.document.querySelector(".b-xpopup__content").textContent.trim(),
    "Child",
  );

  window.XPopup.back();
  assert.equal(window.XPopup.getCurrentWindow().id, parentId);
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

  window.XPopup.close();
});

test("update() reloads iframe content source and supports id-first call", () => {
  const { window } = createEnv();

  const id = window.XPopup.open({
    type: "iframe",
    content: "https://example.com/first",
    headerCaption: "Frame",
    boxAnimation: false,
    bgAnimation: false,
  });

  window.XPopup.update(id, { content: "https://example.com/second" });

  assert.equal(
    window.document
      .querySelector(".b-xpopup__content iframe")
      .getAttribute("src"),
    "https://example.com/second",
  );

  assert.equal(window.XPopup.update({ content: "x" }, "unknown-id"), null);
  assert.equal(window.XPopup.update(null), null);

  window.XPopup.close();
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

  const id = window.XPopup.open({
    type: "ajax",
    content: "https://example.com/first",
    headerCaption: "AJAX",
    boxAnimation: false,
    bgAnimation: false,
  });

  assert.equal(calls.length, 1);

  window.XPopup.update({ content: "https://example.com/second" });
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
  assert.equal(window.XPopup.getWindow(id).opts.content, "https://example.com/second");

  // Повторное обновление уже загруженного окна
  window.XPopup.update({ content: "https://example.com/third" });
  assert.equal(calls.length, 3);
  calls[2].opts.success("<div class='ajax-third'>Third</div>", "success", calls[2]);
  assert.equal(
    window.document.querySelector(".b-xpopup__content .ajax-third")
      .textContent,
    "Third",
  );

  window.XPopup.close();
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

  window.XPopup.open({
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
    window.XPopup.update({ content: "https://example.com/second" });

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
    window.XPopup.close();
  }
});

test("update() changes content type and ignores unknown id-only open", () => {
  const { window } = createEnv({
    body: `<div id="pop-type" style="display:none">Inline type</div>`,
  });

  const id = window.XPopup.open({
    type: "inline",
    content: "#pop-type",
    headerCaption: "Type",
    boxAnimation: false,
    bgAnimation: false,
  });

  window.XPopup.update({
    type: "iframe",
    content: "https://example.com/embed",
  });

  assert.ok(window.document.querySelector(".b-xpopup__content iframe"));
  assert.equal(window.XPopup.getWindow(id).opts.type, "iframe");
  assert.ok(window.document.querySelector("body > #pop-type"));

  window.XPopup.close();

  assert.throws(
    () => window.XPopup.open({ id: "missing-window" }),
    (err) => err.name === "SyntaxError",
  );
  assert.equal(window.XPopup.update({}), null);
  assert.equal(window.XPopup.update({ headerCaption: "x" }, "missing-window"), null);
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
      return hasNewContent() ? 170 : 120;
    }
    return originalOuterHeight.apply(this, args);
  };

  let container;
  let oldTop;
  try {
    window.XPopup.open({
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
      height: isNew ? 170 : 120,
      top: isNew ? 299 : 324,
      left: 0,
      right: isNew ? 420 : 300,
      bottom: isNew ? 469 : 444,
    });
    container.getBoundingClientRect = () => rectFor(hasNewContent());

    window.XPopup.update({ html: '<div class="resize-new">New</div>' });

    assert.equal(containerCalls().length, 1);
    const animation = containerCalls()[0];
    const newTop = (window.innerHeight - 170) / 2;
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
        height: "170px",
        top: newTop + "px",
        minHeight: "170px",
        maxHeight: "170px",
      },
    ]);

    // Закрытие прерывает анимацию
    window.XPopup.close();
    assert.equal(animation.canceled, true);
    assert.equal(window.document.querySelector(".b-xpopup__box"), null);
  } finally {
    $.fn.css = originalCss;
    $.fn.outerHeight = originalOuterHeight;
    if (window.XPopup.isOpen()) {
      window.XPopup.close();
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
    window.XPopup.open({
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

    window.XPopup.update({ html: '<div class="resize-new">New</div>' });

    assert.equal(containerCalls().length, 0);
  } finally {
    $.fn.outerHeight = originalOuterHeight;
    window.XPopup.close();
  }
});

test("box opening animation works for independent boxes", () => {
  const { window } = createEnv();
  const calls = stubAnimations(window);

  window.XPopup.open({
    type: "inline",
    content: "<div>Box one</div>",
    headerCaption: "One",
    boxId: 1,
    boxAnimationOpen: "fade-in",
    bgAnimation: false,
    resizeAnimation: false,
  });
  window.XPopup.open({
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

  window.XPopup.close();
});

test("independent boxes keep separate focus and close one by one", () => {
  const { window } = createEnv({
    body: '<button id="box-trigger-1">One</button><button id="box-trigger-2">Two</button>',
  });
  const doc = window.document;
  const trigger1 = doc.getElementById("box-trigger-1");
  const trigger2 = doc.getElementById("box-trigger-2");
  const base = {
    type: "inline",
    boxAnimation: false,
    bgAnimation: false,
    resizeAnimation: false,
  };

  trigger1.focus();
  window.XPopup.open(
    {
      ...base,
      boxId: 1,
      content: "<div>Box one</div>",
      headerCaption: "One",
    },
    trigger1,
  );
  const box1 = Array.from(doc.querySelectorAll(".b-xpopup__box")).find(
    (box) => box.textContent.includes("Box one"),
  );
  assert.ok(box1);
  assert.equal(box1.getAttribute("role"), "dialog");
  assert.equal(doc.activeElement, box1);

  trigger2.focus();
  window.XPopup.open(
    {
      ...base,
      boxId: 2,
      content: "<div>Box two</div>",
      headerCaption: "Two",
    },
    trigger2,
  );
  const boxes = Array.from(doc.querySelectorAll(".b-xpopup__box"));
  const box2 = boxes.find((box) => box.textContent.includes("Box two"));
  assert.equal(boxes.length, 2);
  assert.ok(box2);
  assert.notEqual(box1, box2);
  assert.equal(doc.activeElement, box2);
  assert.equal(
    doc.getElementById(
      box2.getAttribute("aria-labelledby"),
    ).textContent,
    "Two",
  );

  // Закрываем активный второй бокс: первый остаётся и сохраняет свои данные.
  window.XPopup.close("box");
  assert.equal(doc.querySelectorAll(".b-xpopup__box").length, 1);
  assert.equal(doc.activeElement, trigger2);
  assert.equal(window.XPopup.isOpen(), true);
  assert.equal(window.XPopup.getCurrentWindow().opts.headerCaption, "One");

  // Фокус снова внутри первого бокса — закрытие возвращает его первому триггеру.
  box1.focus();
  assert.equal(doc.activeElement, box1);
  window.XPopup.close("box");
  assert.equal(doc.querySelectorAll(".b-xpopup__box").length, 0);
  assert.equal(window.XPopup.isOpen(), false);
  assert.equal(doc.activeElement, trigger1);
});

test("boxId: 'next' opens a new box above the active one", () => {
  const { window } = createEnv();
  const api = window.XPopup;
  const st = api.getStorage();
  const base = {
    type: "inline",
    boxAnimation: false,
    bgAnimation: false,
    resizeAnimation: false,
  };

  const firstId = api.open({
    ...base,
    html: "<div>Base window</div>",
  });
  assert.equal(st.activeBoxId, 1);
  assert.equal(api.getWindow(firstId).boxId, 1);

  const nextOptions = {
    ...base,
    boxId: "next",
    html: "<div>Next window</div>",
    headerCaption: "Next",
  };
  const secondId = api.open(nextOptions);
  assert.equal(st.activeBoxId, 2);
  assert.deepEqual(
    Array.from(st._boxes, (box) => box.id),
    [1, 2],
  );
  assert.equal(nextOptions.boxId, "next", "options object is not mutated");
  assert.equal(api.getWindow(secondId).boxId, 2);
  assert.equal(api.getWindow(secondId).opts.boxId, 2);
  assert.equal(
    window.document.querySelectorAll(".b-xpopup__box").length,
    2,
  );

  // Дочернее окно без boxId остаётся в том же боксе и не получает маркер.
  const childId = api.open({
    ...base,
    html: "<div>Child window</div>",
  });
  assert.equal(st._boxes.length, 2);
  assert.equal(st.activeBoxId, 2);
  assert.equal(api.getWindow(childId).boxId, 2);
  assert.equal(api.getWindow(childId).opts.boxId, 2);
  assert.equal(api.getWindow(childId).parentId, secondId);

  api.close("win");
  assert.equal(st._boxes.length, 2);
  assert.equal(st.activeBoxId, 2);
  assert.equal(api.getCurrentWindow().id, secondId);

  // Повторное открытие с тем же объектом опций создаёт следующий бокс.
  const thirdId = api.open(nextOptions);
  assert.equal(nextOptions.boxId, "next");
  assert.deepEqual(
    Array.from(st._boxes, (box) => box.id),
    [1, 2, 3],
  );
  assert.equal(st.activeBoxId, 3);
  assert.equal(api.getWindow(thirdId).opts.boxId, 3);

  // Закрытие верхних боксов оставляет нижележащие.
  api.close("box");
  assert.deepEqual(
    Array.from(st._boxes, (box) => box.id),
    [1, 2],
  );
  assert.equal(st.activeBoxId, 2);
  api.close("box");
  assert.deepEqual(
    Array.from(st._boxes, (box) => box.id),
    [1],
  );
  assert.equal(api.isOpen(), true);
  assert.equal(api.getCurrentWindow().opts.boxId, 1);
  api.close("box");
  assert.equal(api.isOpen(), false);
});

test("boxId: 'next' chooses an id above existing boxes when active + 1 is taken", () => {
  const { window } = createEnv();
  const api = window.XPopup;
  const st = api.getStorage();
  const base = {
    type: "inline",
    boxAnimation: false,
    bgAnimation: false,
    resizeAnimation: false,
  };

  api.open({ ...base, boxId: 1, html: "<div>Box 1</div>" });
  api.open({ ...base, boxId: 2, html: "<div>Box 2</div>" });
  api.open({ ...base, boxId: 4, html: "<div>Box 4</div>" });

  // Активен бокс 2, но id 3 ещё не занят: новый бокс всё равно должен
  // оказаться выше существующего бокса 4.
  st.activateBox(2);
  api.open({ ...base, boxId: "next", html: "<div>Box next</div>" });

  assert.deepEqual(
    Array.from(st._boxes, (box) => box.id),
    [1, 2, 4, 5],
  );
  assert.equal(st.activeBoxId, 5);
  assert.equal(api.getCurrentWindow().opts.boxId, 5);

  const nextBox = window.document.querySelector(".b-xpopup__box_box-id_5");
  const box4 = window.document.querySelector(".b-xpopup__box_box-id_4");
  assert.ok(nextBox);
  assert.ok(box4);
  assert.ok(Number(nextBox.style.zIndex) > Number(box4.style.zIndex));

  api.close("box");
  api.close("box");
  api.close("box");
  api.close("box");
  assert.equal(api.isOpen(), false);
});

test("boxId: 'next' stays resolved after delayed render and update", async () => {
  const { window } = createEnv({
    body: `<div id="next-delayed" style="display:none"><div class="next-delayed-body">Delayed</div></div>`,
  });
  const api = window.XPopup;
  const st = api.getStorage();
  const options = {
    type: "inline",
    boxId: "next",
    content: "#next-delayed",
    minLoadingTimeout: 30,
    boxAnimation: false,
    bgAnimation: false,
    resizeAnimation: false,
  };

  const id = api.open(options);
  assert.equal(st._boxes.length, 1);
  assert.equal(st.activeBoxId, 1);
  assert.equal(api.getWindow(id).opts.boxId, 1);
  assert.equal(options.boxId, "next");

  await wait(70);

  assert.equal(st._boxes.length, 1);
  assert.equal(st.activeBoxId, 1);
  assert.equal(api.getCurrentWindow().opts.boxId, 1);
  assert.equal(options.boxId, "next");
  assert.ok(
    window.document.querySelector(".b-xpopup__content .next-delayed-body"),
  );

  api.update({ html: '<div class="next-updated-body">Updated</div>' });

  assert.equal(st._boxes.length, 1);
  assert.equal(st.activeBoxId, 1);
  assert.equal(api.getCurrentWindow().opts.boxId, 1);
  assert.ok(
    window.document.querySelector(".b-xpopup__content .next-updated-body"),
  );
  api.close();
});

test("boxId: 'next' is not resolved by lookup and update APIs", () => {
  const { window } = createEnv();
  const api = window.XPopup;
  const st = api.getStorage();
  const id = api.open({
    type: "inline",
    html: "<div>Base window</div>",
    boxAnimation: false,
    bgAnimation: false,
    resizeAnimation: false,
  });

  assert.equal(api.getWindow(id, "next"), null);
  assert.equal(api.getCurrentWindow("next"), null);
  assert.equal(api.getWindows("next").length, 0);
  assert.equal(api.update({ headerCaption: "Wrong box" }, id, "next"), null);

  // boxId в update() игнорируется и не создаёт новый бокс.
  api.update({ boxId: "next", headerCaption: "Renamed" });
  assert.equal(st._boxes.length, 1);
  assert.equal(st.activeBoxId, 1);
  assert.equal(api.getCurrentWindow().opts.boxId, 1);
  assert.equal(api.getCurrentWindow().opts.headerCaption, "Renamed");

  api.close();
});

test("data-xpopup-box-id='next' opens new boxes above the active one", async () => {
  const { window, $ } = createEnv({
    body: `
      <button id="open-next-data" type="button"
         data-xpopup-open data-xpopup-type="inline" data-xpopup-box-id="next"
         data-xpopup-header-caption="Next data box"
         data-xpopup-html="<div class='next-data-body'>Data next</div>"
         data-xpopup-box-animation="false"
         data-xpopup-bg-animation="false"
         data-xpopup-resize-animation="false">Open next</button>
    `,
    scripts: [...FULL_SCRIPTS, "xpopup_autorun.js"],
  });
  const api = window.XPopup;
  const st = api.getStorage();

  api.open({
    type: "inline",
    html: "<div>Base window</div>",
    boxAnimation: false,
    bgAnimation: false,
    resizeAnimation: false,
  });
  assert.equal(st.activeBoxId, 1);
  assert.equal(st._boxes.length, 1);

  $("#open-next-data").trigger("click");
  await wait(30);

  assert.deepEqual(
    Array.from(st._boxes, (box) => box.id),
    [1, 2],
  );
  assert.equal(st.activeBoxId, 2);
  assert.equal(api.getCurrentWindow().opts.boxId, 2);
  assert.equal(api.getCurrentWindow().triggerOptions.boxId, "next");
  assert.equal(
    window.document.querySelectorAll(".b-xpopup__content .next-data-body")
      .length,
    1,
  );

  // Повторный клик открывает следующий бокс и не забирает контент у прежнего.
  $("#open-next-data").trigger("click");
  await wait(30);

  assert.deepEqual(
    Array.from(st._boxes, (box) => box.id),
    [1, 2, 3],
  );
  assert.equal(st.activeBoxId, 3);
  assert.equal(api.getCurrentWindow().opts.boxId, 3);
  assert.equal(
    window.document.querySelectorAll(".b-xpopup__content .next-data-body")
      .length,
    2,
  );

  api.close();
  window.close();
});

test("prefers-reduced-motion disables opening and resize animations", () => {
  const { window } = createEnv({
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

  window.XPopup.open({
    type: "inline",
    content: "#pop-reduced",
    headerCaption: "Reduced",
    bgAnimation: true,
  });
  window.XPopup.update({ html: "<div>Changed</div>" });

  const containerCalls = calls.filter((c) =>
    c.target.classList.contains("b-xpopup__content-container"),
  );
  assert.equal(containerCalls.length, 0);
  window.XPopup.close();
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
      return hasNewContent() ? 170 : 120;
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
        height: isNew ? 170 : 120,
        top: isNew ? 299 : 324,
        left: 0,
        right: isNew ? 420 : 300,
        bottom: isNew ? 469 : 444,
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
        top: isNew ? 65 : 90,
        right: isNew ? 465 : 345,
        bottom: isNew ? 95 : 120,
      };
    }
    return { width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0 };
  };

  try {
    window.XPopup.open({
      type: "inline",
      content: "#pop-resize-outside",
      headerCaption: "Old",
      closeBtnType: "outside",
      boxAnimation: false,
      bgAnimation: false,
    });

    window.XPopup.update({ html: '<div class="resize-new">New</div>' });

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
      { translate: "0px 25px" },
      { translate: "0px 0px" },
    ]);
  } finally {
    window.Element.prototype.getBoundingClientRect = originalRect;
    $.fn.css = originalCss;
    $.fn.outerHeight = originalOuterHeight;
    if (window.XPopup.isOpen()) {
      window.XPopup.close();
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
      return hasNewContent() ? 170 : 120;
    }
    return originalOuterHeight.apply(this, args);
  };

  try {
    window.XPopup.open({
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
      height: hasNewContent() ? 170 : 120,
      top: hasNewContent() ? 299 : 324,
      left: 0,
      right: hasNewContent() ? 420 : 300,
      bottom: hasNewContent() ? 469 : 444,
    });

    window.XPopup.update({ html: '<div class="resize-new">New</div>' });
    assert.equal(containerCalls().length, 1);
    const animation = containerCalls()[0];

    // Побочный пересчёт и ResizeObserver не сбрасывают стили во время анимации
    container.style.width = "777px";
    window.XPopup.getWindowCtrl()._updateContainerSizes();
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
    if (window.XPopup.isOpen()) {
      window.XPopup.close();
    }
  }
});

test("closing during opening animation starts from current visual state", () => {
  const { window } = createEnv();
  const calls = stubAnimations(window, {
    finish: () => new Promise(() => {}),
  });

  const originalGetComputedStyle = window.getComputedStyle;
  try {
    window.XPopup.open({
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

    window.XPopup.close();

    const closeAnim = containerAnims()[1];
    assert.ok(closeAnim);
    assert.equal(openAnim.canceled, true);
    assert.equal(closeAnim.keyframes[0].opacity, 0.4);
  } finally {
    window.getComputedStyle = originalGetComputedStyle;
  }
});

test("resizeAnimation skips image windows", () => {
  const { window } = createEnv();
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
    const id = window.XPopup.open({
      type: "image",
      content: "/first.jpg",
      headerCaption: "First",
      boxAnimation: false,
      bgAnimation: false,
    });
    let winData = window.XPopup.getWindow(id);
    winData.$img.trigger("error");
    assert.ok(window.document.querySelector(".b-xpopup-image"));

    const containerAnimCount = () =>
      calls.filter((c) =>
        c.target.classList.contains("b-xpopup__content-container"),
      ).length;
    const before = containerAnimCount();

    window.XPopup.update({ content: "/second.jpg" });
    winData = window.XPopup.getWindow(id);
    updated = true;
    winData.$img.trigger("error");

    assert.equal(containerAnimCount(), before);
  } finally {
    window.Element.prototype.getBoundingClientRect = originalRect;
    if (window.XPopup.isOpen()) {
      window.XPopup.close();
    }
  }
});

test("getPlatform/getSystemSkin detect platforms and map to system skins", () => {
  const { window } = createEnv({ scripts: CORE_SCRIPTS });
  const utils = window.XPopup.getUtils();

  const cases = [
    {
      name: "iPhone",
      ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148",
      platform: "iPhone",
      touch: 5,
      expected: ["ios", "ios"],
    },
    {
      name: "iPadOS desktop UA",
      ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15",
      platform: "MacIntel",
      touch: 5,
      expected: ["ios", "ios"],
    },
    {
      name: "Android",
      ua: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36",
      platform: "Linux armv8l",
      touch: 5,
      expected: ["android", "material3"],
    },
    {
      name: "Windows",
      ua: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36",
      platform: "Win32",
      touch: 0,
      expected: ["windows", "windows"],
    },
    {
      name: "Linux",
      ua: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36",
      platform: "Linux x86_64",
      touch: 0,
      expected: ["linux", "linux-gnome"],
    },
    {
      name: "macOS",
      ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15",
      platform: "MacIntel",
      touch: 0,
      expected: ["macos", "macos"],
    },
    {
      name: "Unknown",
      ua: "CustomBrowser/1.0",
      platform: "",
      touch: 0,
      expected: ["other", "default"],
    },
  ];

  for (const item of cases) {
    Object.defineProperty(window.navigator, "userAgent", {
      value: item.ua,
      configurable: true,
    });
    Object.defineProperty(window.navigator, "platform", {
      value: item.platform,
      configurable: true,
    });
    Object.defineProperty(window.navigator, "maxTouchPoints", {
      value: item.touch,
      configurable: true,
    });
    Object.defineProperty(window.navigator, "userAgentData", {
      value: undefined,
      configurable: true,
    });

    assert.equal(utils.getPlatform(), item.expected[0], item.name);
    assert.equal(utils.getSystemSkin(), item.expected[1], item.name);
  }
});

test("darkMode auto resolves system theme and falls back to light without matchMedia", () => {
  const { window } = createEnv({ scripts: CORE_SCRIPTS });
  const utils = window.XPopup.getUtils();

  delete window.matchMedia;
  assert.equal(utils.prefersDarkMode(), false);
  assert.equal(utils.resolveDarkMode("auto"), false);

  const theme = installThemeMatchMedia(window, false);
  assert.equal(utils.resolveDarkMode("auto"), false);

  theme.setDark(true);
  assert.equal(utils.resolveDarkMode("auto"), true);
  assert.equal(utils.resolveDarkMode("dark"), true);
  assert.equal(utils.resolveDarkMode("light"), false);
  assert.equal(utils.resolveDarkMode(), false);

  const skins = ["vk", "lite"];
  const resolved = utils.resolveSkin(skins, "dark");
  assert.deepEqual(resolved, ["vk-dark", "lite"]);
  assert.deepEqual(skins, ["vk", "lite"], "declared skin options are not mutated");

  theme.setDark(false);
  assert.deepEqual(utils.resolveSkin(skins, "auto"), ["vk", "lite"]);
  theme.setDark(true);
  assert.deepEqual(utils.resolveSkin(skins, "auto"), ["vk-dark", "lite"]);
});

test("darkMode: 'auto' updates open window skin live without reloading content", () => {
  const {
    window,
  } = createEnv({
    body: `<div id="pop-auto" style="display:none"><input id="auto-input" value="init"></div>`,
  });
  const theme = installThemeMatchMedia(window, false);

  window.XPopup.open({
    type: "inline",
    content: "#pop-auto",
    skin: "vk",
    darkMode: "auto",
    headerCaption: "Auto theme",
    boxAnimation: false,
    bgAnimation: false,
    resizeAnimation: false,
  });

  const box = window.document.querySelector(".b-xpopup__box");
  const content = window.document.querySelector(".b-xpopup__content");
  const input = window.document.querySelector("#auto-input");
  input.value = "typed";

  assert.equal(box.classList.contains("b-xpopup_dark-mode_false"), true);
  assert.equal(box.classList.contains("b-xpopup_dark-mode_true"), false);
  assert.equal(box.classList.contains("b-xpopup_skin_vk"), true);
  assert.equal(theme.listenerCount(), 1);

  theme.setDark(true);
  assert.equal(box.classList.contains("b-xpopup_dark-mode_true"), true);
  assert.equal(box.classList.contains("b-xpopup_dark-mode_false"), false);
  assert.equal(box.classList.contains("b-xpopup_skin_vk"), false);
  assert.equal(box.classList.contains("b-xpopup_skin_vk-dark"), true);
  assert.equal(window.document.querySelector(".b-xpopup__content"), content);
  assert.equal(window.document.querySelector("#auto-input"), input);
  assert.equal(input.value, "typed");

  theme.setDark(false);
  assert.equal(box.classList.contains("b-xpopup_skin_vk"), true);
  assert.equal(box.classList.contains("b-xpopup_skin_vk-dark"), false);
  assert.equal(box.classList.contains("b-xpopup_dark-mode_false"), true);

  window.XPopup.close();
  assert.equal(theme.listenerCount(), 0, "theme listener is removed on close");
});

test("skin: 'auto' picks platform skin and falls back to light without matchMedia", () => {
  const { window } = createEnv();
  Object.defineProperty(window.navigator, "userAgent", {
    value:
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36",
    configurable: true,
  });
  Object.defineProperty(window.navigator, "platform", {
    value: "Linux x86_64",
    configurable: true,
  });
  Object.defineProperty(window.navigator, "maxTouchPoints", {
    value: 0,
    configurable: true,
  });

  delete window.matchMedia;
  window.XPopup.open({
    type: "inline",
    content: "<div>No matchMedia</div>",
    skin: "auto",
    darkMode: "auto",
    boxAnimation: false,
    bgAnimation: false,
    resizeAnimation: false,
  });

  let box = window.document.querySelector(".b-xpopup__box");
  assert.equal(box.classList.contains("b-xpopup_skin_linux-gnome"), true);
  assert.equal(box.classList.contains("b-xpopup_dark-mode_false"), true);
  window.XPopup.close();

  const theme = installThemeMatchMedia(window, true);
  window.XPopup.open({
    type: "inline",
    content: "<div>Dark auto</div>",
    skin: "auto",
    darkMode: "auto",
    boxAnimation: false,
    bgAnimation: false,
    resizeAnimation: false,
  });

  box = window.document.querySelector(".b-xpopup__box");
  assert.equal(box.classList.contains("b-xpopup_skin_linux-gnome-dark"), true);
  assert.equal(box.classList.contains("b-xpopup_dark-mode_true"), true);

  theme.setDark(false);
  assert.equal(box.classList.contains("b-xpopup_skin_linux-gnome"), true);
  assert.equal(box.classList.contains("b-xpopup_skin_linux-gnome-dark"), false);
  assert.equal(box.classList.contains("b-xpopup_dark-mode_false"), true);

  window.XPopup.close();
});

test("theme change updates only darkMode: 'auto' boxes", async () => {
  const { window } = createEnv();
  const theme = installThemeMatchMedia(window, false);
  const base = {
    type: "inline",
    skin: "vk",
    boxAnimation: false,
    bgAnimation: false,
    resizeAnimation: false,
  };

  window.XPopup.open({
    ...base,
    boxId: 1,
    headerCaption: "Explicit light",
    content: "<div>Explicit light</div>",
    darkMode: "light",
  });
  window.XPopup.open({
    ...base,
    boxId: 2,
    headerCaption: "Auto theme",
    content: "<div>Auto theme</div>",
    darkMode: "auto",
  });
  window.XPopup.open({
    ...base,
    boxId: 3,
    headerCaption: "Explicit dark",
    content: "<div>Explicit dark</div>",
    darkMode: "dark",
  });

  const boxes = Array.from(window.document.querySelectorAll(".b-xpopup__box"));
  assert.equal(boxes.length, 3);
  const boxByText = (text) =>
    boxes.find((box) => box.textContent.includes(text));
  const lightBox = boxByText("Explicit light");
  const autoBox = boxByText("Auto theme");
  const darkBox = boxByText("Explicit dark");

  assert.equal(lightBox.classList.contains("b-xpopup_skin_vk"), true);
  assert.equal(autoBox.classList.contains("b-xpopup_skin_vk"), true);
  assert.equal(darkBox.classList.contains("b-xpopup_skin_vk-dark"), true);
  assert.equal(theme.listenerCount(), 3);

  theme.setDark(true);
  assert.equal(lightBox.classList.contains("b-xpopup_skin_vk"), true);
  assert.equal(lightBox.classList.contains("b-xpopup_dark-mode_false"), true);
  assert.equal(autoBox.classList.contains("b-xpopup_skin_vk-dark"), true);
  assert.equal(autoBox.classList.contains("b-xpopup_dark-mode_true"), true);
  assert.equal(darkBox.classList.contains("b-xpopup_skin_vk-dark"), true);

  theme.setDark(false);
  assert.equal(darkBox.classList.contains("b-xpopup_skin_vk-dark"), true);
  assert.equal(darkBox.classList.contains("b-xpopup_dark-mode_true"), true);
  assert.equal(autoBox.classList.contains("b-xpopup_skin_vk"), true);
  assert.equal(autoBox.classList.contains("b-xpopup_dark-mode_false"), true);

  window.XPopup.close();
  await wait(20);
  assert.equal(theme.listenerCount(), 0);
});

test("update({ darkMode: 'light' }) restores light skin after darkMode: 'dark'", () => {
  const { window } = createEnv({
    body: `<div id="pop-update-dark">Content</div>`,
  });

  const id = window.XPopup.open({
    type: "inline",
    content: "#pop-update-dark",
    skin: "default",
    darkMode: "dark",
    boxAnimation: false,
    bgAnimation: false,
    resizeAnimation: false,
  });

  const box = window.document.querySelector(".b-xpopup__box");
  assert.equal(box.classList.contains("b-xpopup_skin_default-dark"), true);
  assert.equal(box.classList.contains("b-xpopup_dark-mode_true"), true);
  assert.equal(window.XPopup.getWindow(id).opts.skin, "default");

  window.XPopup.update({ darkMode: "light" });
  assert.equal(box.classList.contains("b-xpopup_skin_default"), true);
  assert.equal(box.classList.contains("b-xpopup_skin_default-dark"), false);
  assert.equal(box.classList.contains("b-xpopup_dark-mode_false"), true);

  window.XPopup.update({ darkMode: "dark" });
  assert.equal(box.classList.contains("b-xpopup_skin_default-dark"), true);
  assert.equal(box.classList.contains("b-xpopup_dark-mode_true"), true);

  window.XPopup.close();
});

test("closing one box keeps handlers of other boxes and foreign .xpopup listeners", () => {
  const { window, $ } = createEnv();
  let foreignResizeCalls = 0;
  $(window).on("resize.xpopup", () => {
    foreignResizeCalls++;
  });

  window.XPopup.open({
    boxId: 1,
    type: "inline",
    html: "<div>Box one</div>",
    boxAnimation: false,
    bgAnimation: false,
    resizeAnimation: false,
  });
  window.XPopup.open({
    boxId: 2,
    type: "inline",
    html: "<div>Box two</div>",
    boxAnimation: false,
    bgAnimation: false,
    resizeAnimation: false,
  });

  assert.equal(window.XPopup.isOpen(), true);
  assert.equal(window.document.querySelectorAll(".b-xpopup__box").length, 2);

  // Закрываем только активный второй бокс.
  window.XPopup.close("box");
  assert.equal(window.document.querySelectorAll(".b-xpopup__box").length, 1);

  // Esc у оставшегося бокса должен продолжать работать.
  $(window.document).trigger($.Event("keyup", { keyCode: 27 }));
  assert.equal(window.XPopup.isOpen(), false);

  // Пользовательская подписка с namespace .xpopup не должна сниматься.
  $(window).trigger("resize");
  assert.equal(foreignResizeCalls, 1);
});

test("closing during inline minLoadingTimeout does not detach source or render", async () => {
  const { window } = createEnv({
    body: `<div id="delayed-inline" style="display:none">Delayed</div>`,
  });

  window.XPopup.open({
    type: "inline",
    content: "#delayed-inline",
    minLoadingTimeout: 30,
    boxAnimation: false,
    bgAnimation: false,
  });
  window.XPopup.close();

  await wait(70);

  assert.ok(
    window.document.querySelector("body > #delayed-inline"),
    "source node should stay in place after canceled delayed fetch",
  );
  assert.equal(window.XPopup.isOpen(), false);
});

test("stale delayed ajax success does not render a newer loading window", async () => {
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

  window.XPopup.open({
    type: "ajax",
    content: "https://example.com/first",
    minLoadingTimeout: 30,
    boxAnimation: false,
    bgAnimation: false,
  });
  calls[0].opts.success("<div class='ajax-first'>First</div>", "success", calls[0]);
  window.XPopup.close();

  window.XPopup.open({
    type: "ajax",
    content: "https://example.com/second",
    minLoadingTimeout: 150,
    boxAnimation: false,
    bgAnimation: false,
  });
  const secondWin = window.XPopup.getStorage().getBoxNewWindow();

  await wait(70);

  assert.equal(
    window.XPopup.getStorage().getBox().windowStatus,
    "loading",
    "newer window should still be loading while its own delay runs",
  );
  assert.equal(
    window.document.querySelector(".b-xpopup__content .ajax-first"),
    null,
  );
  assert.equal(secondWin.opts.html, undefined);

  // Ответ второго запроса после собственной задержки отрисовывается.
  calls[1].opts.success("<div class='ajax-second'>Second</div>", "success", calls[1]);
  await wait(180);
  assert.equal(
    window.document.querySelector(".b-xpopup__content .ajax-second")
      .textContent,
    "Second",
  );

  window.XPopup.close();
});

test("iframe plugin clears the live iframe src instead of a detached clone", () => {
  const { window } = createEnv();
  const plugin = window.XPopup.pluginGet("content_type.iframe");

  window.XPopup.open({
    type: "iframe",
    content: "https://example.com/video",
    boxAnimation: false,
    bgAnimation: false,
  });

  const iframe = window.document.querySelector(".b-xpopup__content iframe");
  assert.ok(iframe);
  assert.equal(iframe.getAttribute("src"), "https://example.com/video");

  plugin.onWindowChangeBefore();
  assert.equal(iframe.getAttribute("src"), "//about:blank");

  window.XPopup.close();
});

test("image zoom caches geometry, coalesces drag frames and flushes on pointerup", () => {
  const { window, $ } = createEnv({ body: galleryMarkup(1) });
  const { winData } = openGallery($, window);
  loadPreloaded(winData);

  assert.equal($(".b-xpopup__image-action_zoom .b-xpopup-ico_zoom-in").length, 1);

  const el = window.XPopup.getStorage().getElements();
  const img = window.document.querySelector(".b-xpopup-image__img");
  const layer = img.closest(".b-xpopup-image__anim-layer") || img.parentElement;

  let rectCalls = 0;
  layer.getBoundingClientRect = () => {
    rectCalls++;
    return {
      left: 200,
      top: 150,
      width: 200,
      height: 100,
      right: 400,
      bottom: 250,
    };
  };
  Object.defineProperty(img, "offsetWidth", {
    value: 300,
    configurable: true,
  });
  Object.defineProperty(img, "offsetHeight", {
    value: 200,
    configurable: true,
  });

  // Зум колесом с якорем в центре: scale = 2, x = y = 0.
  const wheel = wheelEvent(window, 0, -1000);
  Object.defineProperty(wheel, "clientX", { value: 300 });
  Object.defineProperty(wheel, "clientY", { value: 200 });
  img.dispatchEvent(wheel);

  assert.equal(el._zoom.scale, 2);
  assert.equal(rectCalls, 1, "geometry is read once for the zoom");
  assert.equal(
    $(".b-xpopup__image-action_zoom .b-xpopup-ico_zoom-out").length,
    1,
    "zoomed image action should switch to zoom-out icon",
  );
  assert.equal(
    img.style.transform,
    "translate3d(0.00px,0.00px,0) scale(2.0000)",
  );

  const firstGeom = img._xpopupZoomGeometry;
  assert.ok(firstGeom, "geometry should be cached");

  // Перетаскивание: transform применяется не чаще раза за кадр.
  img.dispatchEvent(
    pointerEvent(window, "pointerdown", {
      x: 400,
      y: 300,
      pointerType: "mouse",
    }),
  );
  img.dispatchEvent(
    pointerEvent(window, "pointermove", {
      x: 300,
      y: 250,
      pointerType: "mouse",
    }),
  );
  img.dispatchEvent(
    pointerEvent(window, "pointermove", {
      x: 250,
      y: 220,
      pointerType: "mouse",
    }),
  );

  assert.equal(
    img.style.transform,
    "translate3d(0.00px,0.00px,0) scale(2.0000)",
    "drag frames wait for rAF",
  );
  assert.equal(rectCalls, 1, "pointermove reuses cached geometry");

  // pointerup синхронно фиксирует финальный кадр и отменяет rAF.
  img.dispatchEvent(
    pointerEvent(window, "pointerup", {
      x: 250,
      y: 220,
      pointerType: "mouse",
    }),
  );
  assert.equal(
    img.style.transform,
    "translate3d(-150.00px,-80.00px,0) scale(2.0000)",
  );

  // Ресайз/refresh сбрасывает кэш геометрии и пересчитывает один раз.
  window.XPopup.getWindowCtrl()._refreshImageZoom();
  assert.equal(rectCalls, 2);
  assert.notEqual(img._xpopupZoomGeometry, firstGeom);
});

test("zoomed gallery swipe pans image and navigates after reaching horizontal edge", async () => {
  const { window, $ } = createEnv({ body: galleryMarkup(3) });
  const { winData } = openGallery($, window);
  loadPreloaded(winData);

  const el = window.XPopup.getStorage().getElements();
  const state = el._galleryScene;
  const img = window.document.querySelector(".b-xpopup-image__img");
  const winCtrl = window.XPopup.getWindowCtrl();
  const layer =
    img.closest(".b-xpopup-image__anim-layer") || img.parentElement;

  layer.getBoundingClientRect = () => ({
    left: 0,
    top: 0,
    width: 200,
    height: 100,
    right: 200,
    bottom: 100,
  });
  Object.defineProperty(img, "offsetWidth", {
    value: 300,
    configurable: true,
  });
  Object.defineProperty(img, "offsetHeight", {
    value: 200,
    configurable: true,
  });

  winCtrl._zoomTo(el, img, 2, 100, 50);
  assert.equal(el._zoom.scale, 2);

  img.dispatchEvent(
    pointerEvent(window, "pointerdown", { x: 600, y: 300 }),
  );
  // Первые 200px уходят на панорамирование до левого края картинки.
  img.dispatchEvent(pointerEvent(window, "pointermove", { x: 400, y: 300 }));
  assert.equal(el._zoom.x, -200);
  assert.equal(state.slide.style.transform, "");
  assert.equal(state.drag.mode, "zoom");

  // Остаток жеста за краем панорамы начинает листание галереи.
  img.dispatchEvent(pointerEvent(window, "pointermove", { x: 340, y: 300 }));
  assert.equal(state.drag.mode, "horizontal");
  assert.equal(state.slide.style.transform, "translate3d(-60px, 0px, 0px)");

  img.dispatchEvent(pointerEvent(window, "pointerup", { x: 340, y: 300 }));
  await wait(20);

  assert.equal(winData._gallery.index, 1);
  assert.equal(el._zoom.scale, 1, "zoom resets on gallery navigation");
  assert.equal($(".b-xpopup__image-title").text(), "Image 2");
});

test("gallery horizontal wheel navigates while image is zoomed", async () => {
  const { window, $ } = createEnv({ body: galleryMarkup(3) });
  const { winData } = openGallery($, window);
  loadPreloaded(winData);

  const el = window.XPopup.getStorage().getElements();
  const state = el._galleryScene;
  const img = window.document.querySelector(".b-xpopup-image__img");
  const winCtrl = window.XPopup.getWindowCtrl();

  winCtrl._zoomTo(el, img, 2);
  assert.equal(el._zoom.scale, 2);

  img.dispatchEvent(wheelEvent(window, 50));
  assert.ok(state.wheel, "horizontal wheel starts gallery gesture while zoomed");
  assert.equal(state.slide.style.transform, "translate3d(-50px, 0px, 0px)");

  img.dispatchEvent(wheelEvent(window, 80));
  assert.equal(state.wheel, null);
  await wait(20);

  assert.equal(winData._gallery.index, 1);
  assert.equal(el._zoom.scale, 1, "zoom resets on wheel navigation");
  assert.equal($(".b-xpopup__image-title").text(), "Image 2");
});

test("sticky header scroll updates are coalesced into one animation frame", async () => {
  const { window, $ } = createEnv();
  const originalCss = $.fn.css;
  let paddingReads = 0;
  $.fn.css = function (...args) {
    if (args.length === 1 && args[0] === "padding-top") {
      paddingReads++;
    }
    return originalCss.apply(this, args);
  };

  try {
    window.XPopup.open({
      type: "inline",
      html: '<div style="height: 2000px">Tall</div>',
      headerCaption: "Sticky",
      headerSticked: true,
      boxAnimation: false,
      bgAnimation: false,
      resizeAnimation: false,
    });

    const el = window.XPopup.getStorage().getElements();
    let scrollTop = 50;
    Object.defineProperty(el.$box[0], "scrollTop", {
      configurable: true,
      get() {
        return scrollTop;
      },
      set(value) {
        scrollTop = value;
      },
    });

    paddingReads = 0;
    el.$box.trigger("scroll");
    el.$box.trigger("scroll");
    el.$box.trigger("scroll");

    assert.equal(paddingReads, 0, "scroll handler defers reads to rAF");
    assert.equal(el.$box.hasClass("b-xpopup_has-sticked"), false);

    await new Promise((resolve) =>
      window.requestAnimationFrame(() => resolve()),
    );

    assert.equal(paddingReads, 1, "three scroll events share one read");
    assert.equal(el.$box.hasClass("b-xpopup_has-sticked"), true);
    assert.equal(el.$headerContainer.hasClass("_sticked"), true);

    scrollTop = 0;
    el.$box.trigger("scroll");
    await new Promise((resolve) =>
      window.requestAnimationFrame(() => resolve()),
    );
    assert.equal(el.$box.hasClass("b-xpopup_has-sticked"), false);
    assert.equal(paddingReads, 2);
  } finally {
    $.fn.css = originalCss;
    if (window.XPopup.isOpen()) {
      window.XPopup.close();
    }
  }
});

test("window resize updates box sizes at most once per frame", async () => {
  const { window, $ } = createEnv({
    body: `<div id="pop-coalesce" style="display:none">Old</div>`,
  });
  const originalCss = $.fn.css;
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

  try {
    window.XPopup.open({
      type: "inline",
      content: "#pop-coalesce",
      headerCaption: "Old",
      boxAnimation: false,
      bgAnimation: false,
      resizeAnimation: false,
    });

    const winCtrl = window.XPopup.getWindowCtrl();
    const originalUpdate = winCtrl._updateBoxSize;
    let updates = 0;
    winCtrl._updateBoxSize = function () {
      updates++;
      return originalUpdate.apply(this, arguments);
    };

    try {
      window.dispatchEvent(new window.Event("resize"));
      window.dispatchEvent(new window.Event("resize"));
      assert.equal(updates, 0, "resize work is deferred to rAF");

      await new Promise((resolve) =>
        window.requestAnimationFrame(() => resolve()),
      );
      assert.equal(updates, 1, "several resize events cause one update");
    } finally {
      winCtrl._updateBoxSize = originalUpdate;
    }
  } finally {
    $.fn.css = originalCss;
    if (window.XPopup.isOpen()) {
      window.XPopup.close();
    }
  }
});

test("large gallery bounds preload cache and ignores stale evicted loads", () => {
  const { window, $ } = createEnv({ body: galleryMarkup(20) });
  const { winData } = openGallery($, window, { preloader: true });
  const meta = winData._gallery;
  const gallery = window.XPopup.pluginGet("gallery");

  assert.equal(
    meta.preloadTimer,
    null,
    "большая галерея не ставит догрузку всех кадров по таймеру",
  );
  assert.ok(
    Object.keys(meta.cache).length <= 10,
    "кэш галереи ограничен бюджетом",
  );

  const far = gallery._requestItem(winData, 19);
  const staleOnload = far.img.onload;
  const staleOnerror = far.img.onerror;
  assert.ok(staleOnload && staleOnerror);

  // Добавляем дальние кадры, пока самый дальний (19) не будет вытеснен.
  for (let i = 18; i >= 14; i--) {
    gallery._requestItem(winData, i);
  }

  const farSrc = meta.items[19].src;
  assert.equal(meta.cache[farSrc], undefined, "дальний кадр вытеснен из кэша");
  assert.ok(Object.keys(meta.cache).length <= 10);

  assert.doesNotThrow(() => staleOnload());
  assert.equal(meta.cache[farSrc], undefined);
  assert.doesNotThrow(() => staleOnerror());
  assert.equal(meta.cache[farSrc], undefined);
  assert.ok(
    meta.cache[meta.items[meta.index].src],
    "текущий кадр защищён от вытеснения",
  );

  window.XPopup.close();
});

test("manual pluginInvokeAll picks content type from data and passes explicit context", () => {
  const { window } = createEnv({ scripts: CORE_SCRIPTS });
  const api = window.XPopup;
  const calls = [];

  api.registerPlugin("content_type.demo", {
    onWindowSettingsAlter(ctx) {
      calls.push("content:" + ctx.options.value);
      ctx.options.changedByContent = true;
    },
  });
  api.registerPlugin("custom.hook_observer", {
    onWindowSettingsAlter(ctx) {
      calls.push("custom");
      assert.equal(ctx.hook, "window_settings_alter");
      assert.equal(ctx.options, ctx.data);
      ctx.options.changedByCustom = true;
    },
  });

  const opts = { type: "demo", value: 1 };
  api.pluginInvokeAll("window_settings_alter", opts);
  assert.deepEqual(calls, ["content:1", "custom"]);
  assert.equal(opts.changedByContent, true);
  assert.equal(opts.changedByCustom, true);
});

test("plugin hooks isolate exceptions and nested calls restore outer context", () => {
  const { window } = createEnv({ scripts: CORE_SCRIPTS });
  const api = window.XPopup;
  const events = [];
  let outerCtx = null;
  let nestedCtx = null;

  api.registerPlugin("content_type.inline", {
    onWindowSettingsAlter(ctx) {
      events.push("inline-content");
      if (ctx.options && ctx.options.nested) {
        ctx.options.content = "#nested";
      }
    },
  });
  api.registerPlugin("custom.hook_inner", {
    onWindowSettingsAlter(ctx) {
      if (!ctx.data || !ctx.data.nested) return;
      nestedCtx = ctx;
      assert.equal(this.getWindowData(true), nestedCtx.options);
      assert.equal(nestedCtx.options.nested, true);
      assert.equal(
        Object.prototype.hasOwnProperty.call(nestedCtx.options, "afterHook"),
        false,
      );
      nestedCtx.options.nestedApplied = true;
      events.push("inner-nested");
    },
  });
  api.registerPlugin("custom.hook_outer", {
    onWindowSettingsAlter(ctx) {
      if (ctx.data && ctx.data.nested) return;
      outerCtx = ctx;
      events.push("outer");
      api.pluginInvokeAll("window_settings_alter", {
        type: "inline",
        content: "#outer",
        nested: true,
      });
      assert.equal(
        this.getWindowData(true),
        outerCtx.options,
        "вложенный вызов не подменяет контекст внешнего хука",
      );
      events.push("outer-restored");
    },
  });
  api.registerPlugin("custom.hook_throws", {
    onWindowSettingsAlter(ctx) {
      if (!ctx.data || !ctx.data.nested) {
        throw new Error("boom");
      }
    },
  });
  api.registerPlugin("custom.hook_after", {
    onWindowSettingsAlter(ctx) {
      const nested = !!(ctx.data && ctx.data.nested);
      events.push(nested ? "after-nested" : "after-outer");
      if (!nested && ctx.options) ctx.options.afterHook = true;
    },
  });

  const originalWarn = console.warn;
  let warned = 0;
  console.warn = () => {
    warned++;
  };
  try {
    api.pluginInvokeAll("window_settings_alter", {
      type: "inline",
      content: "#outer",
    });
  } finally {
    console.warn = originalWarn;
  }

  assert.equal(warned, 1, "ошибка одного плагина перехвачена и залогирована");
  assert.ok(outerCtx);
  assert.ok(nestedCtx);
  assert.equal(outerCtx.hook, "window_settings_alter");
  assert.equal(outerCtx.data, outerCtx.options);
  assert.equal(outerCtx.options.content, "#outer");
  assert.ok(outerCtx.elements && typeof outerCtx.elements === "object");
  assert.equal(outerCtx.options.afterHook, true);
  assert.equal(outerCtx.options.nestedApplied, undefined);
  assert.equal(nestedCtx.options.content, "#nested");
  assert.equal(nestedCtx.options.nestedApplied, true);
  assert.equal(nestedCtx.options.afterHook, undefined);
  assert.notEqual(nestedCtx.options, outerCtx.options);
  assert.deepEqual(events, [
    "inline-content",
    "outer",
    "inline-content",
    "inner-nested",
    "after-nested",
    "outer-restored",
    "after-outer",
  ]);
});

test("open() passes mutable options to onWindowSettingsAlter handlers", () => {
  const { window } = createEnv({
    body: `<div id="hook-option-content" style="display:none">Content</div>`,
  });
  const api = window.XPopup;
  let seen = 0;

  api.registerPlugin("custom.hook_option_writer", {
    onWindowSettingsAlter(ctx) {
      seen++;
      assert.equal(ctx.hook, "window_settings_alter");
      assert.equal(ctx.data, ctx.options);
      ctx.options.headerSubcaption = "Written by plugin";
    },
  });

  api.open({
    type: "inline",
    content: "#hook-option-content",
    headerCaption: "Hook window",
    boxAnimation: false,
    bgAnimation: false,
  });

  const winData = api.getStorage().getCurrentWindow();
  assert.ok(seen > 0);
  assert.equal(winData.opts.headerSubcaption, "Written by plugin");
  assert.match(
    window.document.querySelector(".b-xpopup__header-caption").textContent,
    /Hook window/,
  );
  assert.ok(
    window.document.querySelector(".b-xpopup__header-subcaption"),
    "подзаголовок из хука попал в DOM",
  );
  api.close();
});

test("extraClass and name add custom classes to the root box and update cleanly", () => {
  const { window } = createEnv({
    body: `<div id="pop-custom-class">Content</div>`,
  });

  window.XPopup.open({
    type: "inline",
    content: "#pop-custom-class",
    extraClass: "header-theme brand-header",
    name: "brand-popup",
    headerCaption: "Custom class",
    boxAnimation: false,
    bgAnimation: false,
    resizeAnimation: false,
  });

  const box = window.document.querySelector(".b-xpopup__box");
  assert.equal(box.classList.contains("header-theme"), true);
  assert.equal(box.classList.contains("brand-header"), true);
  assert.equal(box.classList.contains("b-xpopup_name_brand-popup"), true);

  window.XPopup.update({ extraClass: "header-theme", name: "brand-popup-2" });
  assert.equal(box.classList.contains("header-theme"), true);
  assert.equal(box.classList.contains("brand-header"), false);
  assert.equal(box.classList.contains("b-xpopup_name_brand-popup"), false);
  assert.equal(box.classList.contains("b-xpopup_name_brand-popup-2"), true);

  window.XPopup.update({ extraClass: "" });
  assert.equal(box.classList.contains("header-theme"), false);
  assert.equal(box.classList.contains("brand-header"), false);

  // Повторное задание тех же классов после очистки
  window.XPopup.update({ extraClass: "header-theme" });
  assert.equal(box.classList.contains("header-theme"), true);

  window.XPopup.close();
});

test("header theme CSS variables are exposed without changing skin defaults", () => {
  const iconsCss = fs.readFileSync(
    path.join(ROOT, "src", "css", "xpopup-icons.css"),
    "utf8",
  );
  for (const iconVar of [
    "ico_close_color",
    "ico_back_color",
    "ico_actions_color",
    "ico_question_color",
  ]) {
    assert.match(
      iconsCss,
      new RegExp(
        "\\.b-xpopup-ico_\\w+\\s*\\{[^}]*background-color:\\s*var\\(--xpopup__header_icon_color,\\s*var\\(--xpopup__" +
          iconVar +
          ",",
      ),
      "icon should honor --xpopup__header_icon_color: " + iconVar,
    );
  }

  const skinsCss = fs.readFileSync(
    path.join(ROOT, "src", "css", "xpopup-skins.css"),
    "utf8",
  );
  const subcaptionBlocks = skinsCss.match(
    /color:\s*var\(--xpopup__header_subcaption_color/g,
  );
  assert.equal(subcaptionBlocks.length, 22, "all skins use subcaption color var");
  assert.match(
    skinsCss,
    /\.b-xpopup_skin_ios\.b-xpopup_has-sticked \.b-xpopup__header\s*\{[^}]*background:\s*var\(--xpopup__header_sticked_background, #f2f2f7\)/,
  );
  assert.match(
    skinsCss,
    /\.b-xpopup_skin_ios-dark\.b-xpopup_has-sticked \.b-xpopup__header\s*\{[^}]*background:\s*var\(--xpopup__header_sticked_background, #1c1c1e\)/,
  );
  assert.match(
    skinsCss,
    /\.b-xpopup_skin_gos \.b-xpopup__header a:hover\s*\{[^}]*color:\s*var\(--xpopup__header_link_hover_color, #2567b3\)/,
  );
  assert.match(
    skinsCss,
    /\.b-xpopup_skin_lite \.b-xpopup__header\s*\{[^}]*text-shadow:\s*var\(--xpopup__header_text_shadow, 0 0 1px #222\)/,
  );

  // Все скины должны применять базовые переменные шапки, иначе переопределение
  // цвета фона/текста/границы не сработает для части скинов.
  const skinNames = [
    "default",
    "strong",
    "vk",
    "lite",
    "ios",
    "material3",
    "ya",
    "gos",
    "windows",
    "linux-gnome",
    "macos",
  ];
  for (const name of skinNames.concat(skinNames.map((n) => n + "-dark"))) {
    const ruleRe = new RegExp(
      "\\.b-xpopup_skin_" +
        name +
        " \\.b-xpopup__header\\s*\\{[^}]*border-bottom: var\\(--xpopup__header_border-bottom\\)",
    );
    assert.match(skinsCss, ruleRe, "skin applies header vars: " + name);
  }
});

test("loaderPlaceholder restores source and clones without duplicate ids or events", async () => {
  const { window, $ } = createEnv({
    body: `
      <div id="skeleton" style="display:flex">
        <div id="skeleton-inner" class="skeleton-inner">
          <button id="skeleton-btn" type="button">Skeleton</button>
        </div>
      </div>
    `,
  });
  const doc = window.document;
  const source = doc.getElementById("skeleton");
  const sourceBtn = doc.getElementById("skeleton-btn");
  let sourceClicks = 0;
  $(sourceBtn).on("click", () => {
    sourceClicks++;
  });

  window.XPopup.open({
    type: "inline",
    loaderPlaceholder: "#skeleton",
    minLoadingTimeout: 50,
    content: "<div class='placeholder-real'>Real content</div>",
    boxAnimation: false,
    bgAnimation: false,
    resizeAnimation: false,
  });

  assert.equal(source.style.display, "none");
  assert.equal(doc.querySelectorAll(".b-xpopup-loader-placeholder").length, 1);
  // Клон не должен дублировать id исходной заглушки.
  assert.equal(doc.querySelectorAll("#skeleton-inner").length, 1);
  assert.equal(doc.querySelectorAll("#skeleton-btn").length, 1);
  const clonedBtn = doc.querySelector(
    ".b-xpopup-loader-placeholder button",
  );
  assert.ok(clonedBtn);
  $(clonedBtn).trigger("click");
  assert.equal(sourceClicks, 0, "clone must not inherit source event handlers");

  window.XPopup.close();
  await wait(10);

  assert.equal(source.style.display, "flex", "source visibility should be restored");
  assert.equal(doc.querySelectorAll(".b-xpopup-loader-placeholder").length, 0);
});

test("rebuild and delayed render target their own box, not the active one", async () => {
  const { window } = createEnv({
    body: `<div id="delayed-box1" style="display:none"><div class="box1-body">Box one</div></div>`,
  });
  const api = window.XPopup;
  const st = api.getStorage();
  const doc = window.document;
  const base = {
    type: "inline",
    boxAnimation: false,
    bgAnimation: false,
    resizeAnimation: false,
  };

  const win1 = api.open({
    ...base,
    boxId: 1,
    content: "#delayed-box1",
    minLoadingTimeout: 30,
    headerCaption: "Box 1",
  });
  api.open({
    ...base,
    boxId: 2,
    content: "<div class='box2-body'>Box two</div>",
    headerCaption: "Box 2",
  });
  assert.equal(st.activeBoxId, 2);

  await wait(70);

  const box1 = doc.querySelector(".b-xpopup__box_box-id_1");
  const box2 = doc.querySelector(".b-xpopup__box_box-id_2");
  assert.ok(box1 && box2);
  assert.ok(box1.querySelector(".box1-body"));
  assert.ok(box2.querySelector(".box2-body"));
  assert.equal(st._boxes.length, 2);
  assert.equal(st.activeBoxId, 2, "background render must not change active box");
  assert.equal(st.getCurrentWindow(1).opts.headerCaption, "Box 1");
  assert.equal(st.getCurrentWindow(2).opts.headerCaption, "Box 2");
  assert.equal(st.getCurrentWindow(1).id, win1);

  // Прямая пересборка неактивного бокса не должна удалять активный бокс.
  api.getWindowCtrl()._buildBoxElements(st.getCurrentWindow(1));
  assert.equal(st._boxes.length, 2);
  assert.equal(st.activeBoxId, 2);
  assert.ok(
    doc.querySelector(".b-xpopup__box_box-id_2 .box2-body"),
    "active box DOM must stay intact",
  );
  assert.ok(
    doc.querySelector(".b-xpopup__box_box-id_1 .box1-body"),
    "rebuilt box should keep its content",
  );

  api.close();
});

test("window dispose events wrap cleanup and disposeContent in close() and closeWindow()", async () => {
  const { window, $ } = createEnv({
    body: `
      <div id="dispose-source" style="display:none"><div class="dispose-body">Dispose me</div></div>
      <div id="dispose-parent" style="display:none"><div class="dispose-parent-body">Parent</div></div>
    `,
  });
  const api = window.XPopup;
  const doc = window.document;
  const calls = [];

  const inline = api.pluginGet("content_type.inline");
  const originalDispose = inline.disposeContent.bind(inline);
  inline.disposeContent = function (winData, el) {
    calls.push("disposeContent");
    return originalDispose(winData, el);
  };
  api.registerPlugin("custom.dispose_probe", {
    onWindowDisposeBefore() {
      calls.push("hookBefore");
    },
    onWindowDisposeAfter() {
      calls.push("hookAfter");
    },
  });
  $(doc).on("xpopup_window_dispose_before", () => calls.push("before"));
  $(doc).on("xpopup_window_dispose_after", () => calls.push("after"));

  api.open({
    type: "inline",
    content: "#dispose-source",
    boxAnimation: false,
    bgAnimation: false,
    resizeAnimation: false,
  });
  api.close("box");
  await wait(10);
  assert.deepEqual(calls, [
    "hookBefore",
    "before",
    "disposeContent",
    "hookAfter",
    "after",
  ]);

  calls.length = 0;
  api.open({
    type: "inline",
    content: "#dispose-parent",
    headerCaption: "Parent",
    boxAnimation: false,
    bgAnimation: false,
    resizeAnimation: false,
  });
  api.open({
    type: "inline",
    html: "<div class='dispose-child'>Child</div>",
    headerCaption: "Child",
    boxAnimation: false,
    bgAnimation: false,
    resizeAnimation: false,
  });
  calls.length = 0;
  api.close("win");
  await wait(10);
  assert.deepEqual(calls.slice(0, 5), [
    "hookBefore",
    "before",
    "disposeContent",
    "hookAfter",
    "after",
  ]);
  api.close();
});

test("same explicit window id in independent boxes stays isolated", async () => {
  const { window } = createEnv();
  const api = window.XPopup;
  const st = api.getStorage();
  const doc = window.document;
  const base = {
    type: "inline",
    boxAnimation: false,
    bgAnimation: false,
    resizeAnimation: false,
  };

  const first = api.open({
    ...base,
    id: "shared-window",
    boxId: 1,
    html: "<div class='shared-one'>One</div>",
    headerCaption: "One",
    headerActions: [{ id: "one", title: "One menu", url: "#one" }],
  });
  const second = api.open({
    ...base,
    id: "shared-window",
    boxId: 2,
    html: "<div class='shared-two'>Two</div>",
    headerCaption: "Two",
    headerActions: [{ id: "two", title: "Two menu", url: "#two" }],
  });

  assert.equal(first, "shared-window");
  assert.equal(second, "shared-window");
  assert.equal(st._boxes.length, 2);
  assert.equal(api.getWindow("shared-window", 1).opts.headerCaption, "One");
  assert.equal(api.getWindow("shared-window", 2).opts.headerCaption, "Two");
  assert.equal(st.getCurrentWindow(2).opts.headerCaption, "Two");

  const box1 = doc.querySelector(".b-xpopup__box_box-id_1");
  const box2 = doc.querySelector(".b-xpopup__box_box-id_2");
  const menu1 = box1.querySelector(".b-xpopup__header-actions-items");
  const menu2 = box2.querySelector(".b-xpopup__header-actions-items");
  assert.ok(menu1 && menu2);
  assert.notEqual(menu1.id, menu2.id, "DOM ids must be unique across boxes");
  assert.equal(
    box1
      .querySelector(".b-xpopup__header-actions-toggler")
      .getAttribute("aria-controls"),
    menu1.id,
  );
  assert.equal(
    box2
      .querySelector(".b-xpopup__header-actions-toggler")
      .getAttribute("aria-controls"),
    menu2.id,
  );

  // Обновление фонового окна с тем же id не должно перерисовывать активный бокс.
  api.update({ headerCaption: "One updated" }, "shared-window", 1);
  assert.equal(
    api.getWindow("shared-window", 1).opts.headerCaption,
    "One updated",
  );
  assert.equal(
    box2.querySelector(".b-xpopup__header-caption").textContent.trim(),
    "Two",
  );
  assert.equal(
    box1.querySelector(".b-xpopup__header-caption").textContent.trim(),
    "One",
  );

  // Повторное открытие из другого бокса выбирает окно нужного бокса.
  api.open({ id: "shared-window", boxId: 1 });
  assert.equal(st.activeBoxId, 1);
  assert.equal(
    doc
      .querySelector(".b-xpopup__box_box-id_1 .b-xpopup__header-caption")
      .textContent.trim(),
    "One updated",
  );

  api.close();
});

test("boxId: 'next' starts from 1 again after all boxes are closed", () => {
  const { window } = createEnv();
  const api = window.XPopup;
  const st = api.getStorage();
  const base = {
    type: "inline",
    boxAnimation: false,
    bgAnimation: false,
    resizeAnimation: false,
  };

  api.open({ ...base, boxId: "next", html: "<div>First box</div>" });
  assert.equal(st.activeBoxId, 1);
  api.close();
  assert.equal(api.isOpen(), false);
  assert.equal(st._boxes.length, 0);
  assert.equal(st.activeBoxId, undefined);

  api.open({ ...base, boxId: "next", html: "<div>Second box</div>" });
  assert.equal(st.activeBoxId, 1);
  assert.deepEqual(
    Array.from(st._boxes, (box) => box.id),
    [1],
  );
  assert.equal(api.getCurrentWindow().boxId, 1);
  assert.equal(api.getCurrentWindow().opts.boxId, 1);
  api.close();
});

test("autorun reads only data-xpopup-* attributes from trigger", () => {
  const { window, $ } = createEnv({
    body: `
      <a id="autorun-only-xpopup" href="#autorun-inline" data-xpopup-open
         data-xpopup-type="inline"
         data-xpopup-header-caption="Only xpopup"
         data-xpopup-box-animation="false"
         data-xpopup-bg-animation="false"
         data-xpopup-resize-animation="false"
         data-track-id="abc"
         data-analytics-label="nope"
         data-foo="bar">Open</a>
      <div id="autorun-inline" style="display:none">Inline content</div>
    `,
    scripts: [...FULL_SCRIPTS, "xpopup_autorun.js"],
  });

  $("#autorun-only-xpopup").trigger("click");
  const winData = window.XPopup.getCurrentWindow();
  assert.ok(winData);
  assert.equal(winData.opts.headerCaption, "Only xpopup");
  assert.equal(winData.triggerOptions.trackId, undefined);
  assert.equal(winData.triggerOptions.analyticsLabel, undefined);
  assert.equal(winData.triggerOptions.foo, undefined);
  assert.equal(winData.opts.trackId, undefined);
  assert.equal(winData.opts.analyticsLabel, undefined);
  assert.equal(winData.opts.foo, undefined);
  window.XPopup.close();
});

test("parseJson returns an error result for malformed JSON and utils tolerate malformed data-post", () => {
  const { window } = createEnv({ scripts: CORE_SCRIPTS });
  const utils = window.XPopup.getUtils();

  const malformed = utils.parseJson('{"broken":');
  assert.equal(malformed.status, 0);
  assert.equal(typeof malformed.data, "string");
  assert.ok(malformed.data.length > 0);

  const parsed = utils.parseJson('{"ok":true}');
  assert.equal(parsed.ok, true);
  assert.equal(utils.parseJson(null), null);
  const nonString = { raw: true };
  assert.equal(utils.parseJson(nonString), nonString);
  assert.equal(utils.parseJson("plain text"), "plain text");

  window.document.body.innerHTML =
    '<a id="post-link" data-post="a=1&bad=%E0%A4%A&good=%D0%BF%D1%80%D0%B8%D0%B2%D0%B5%D1%82"></a>';
  const params = utils.extractDataPostParams(
    window.document.getElementById("post-link"),
  );
  assert.equal(params.a, "1");
  assert.equal(params.bad, "%E0%A4%A");
  assert.equal(params.good, "привет");
});

test("malformed string actions and eventsCommands are ignored without crashing", () => {
  const { window } = createEnv();
  const api = window.XPopup;
  const calls = [];
  const originalAddEventCommands = api.addEventCommands.bind(api);
  api.addEventCommands = (eventName, commands) => {
    calls.push({ eventName, commands });
    return originalAddEventCommands(eventName, commands);
  };

  const base = {
    type: "inline",
    boxAnimation: false,
    bgAnimation: false,
    resizeAnimation: false,
  };

  const id = api.open({
    ...base,
    headerCaption: "Malformed",
    headerActions: '{"broken":',
    footerActions: '{"broken":',
    eventsCommands: '{"broken":',
    html: "<div>Malformed options</div>",
  });
  assert.equal(typeof id, "string");
  assert.equal(calls.length, 0);
  assert.equal(window.document.querySelector(".b-xpopup__header-actions"), null);
  assert.equal(window.document.querySelector(".b-xpopup__footer"), null);
  assert.equal(api.getCurrentWindow().opts.headerActions, undefined);
  assert.equal(api.getCurrentWindow().opts.footerActions, undefined);
  api.close();

  // Не-объектные (например, массивы) eventsCommands не должны превращаться
  // в набор событий по индексам массива.
  api.open({
    ...base,
    eventsCommands: "[1,2,3]",
    html: "<div>Array commands</div>",
  });
  assert.equal(calls.length, 0);
  api.close();

  // Корректные string-опции продолжают работать.
  api.open({
    ...base,
    headerCaption: "Valid",
    headerActions: '[{"title":"Action","url":"#action"}]',
    footerActions: '[{"text":"Footer"}]',
    eventsCommands: '{"box_closed":"reload"}',
    html: "<div>Valid options</div>",
  });
  assert.ok(calls.length >= 1);
  assert.equal(calls[0].eventName, "xpopup_box_closed");
  assert.equal(calls[0].commands.length, 1);
  assert.equal(calls[0].commands[0].command, "reload");
  assert.ok(window.document.querySelector(".b-xpopup__header-actions"));
  assert.equal(
    window.document.querySelector(".b-xpopup__footer").textContent.trim(),
    "Footer",
  );
  api.close();
});

test("_buildWindowResultOptions clones opts and footer rendering does not mutate items", () => {
  const { window } = createEnv();
  const api = window.XPopup;
  const winCtrl = api.getWindowCtrl();
  const calls = [];
  const originalAddEventCommands = api.addEventCommands;
  api.addEventCommands = (eventName, commands) => {
    calls.push({ eventName, commands });
  };

  const headerActionsJson = '[{"title":"Action","url":"#action"}]';
  const footerActionsJson = '[{"text":"Footer"}]';
  const windowData = {
    id: "clone-check",
    opts: {
      type: "inline",
      skin: "default",
      darkMode: "light",
      headerActions: headerActionsJson,
      footerActions: footerActionsJson,
      eventsCommands: '{"box_closed":"reload"}',
    },
    passedOptions: {},
    triggerOptions: {},
    autoDetectedOptions: {},
  };

  const built = winCtrl._buildWindowResultOptions(windowData);
  assert.notEqual(built, windowData.opts);
  assert.equal(windowData.opts.headerActions, headerActionsJson);
  assert.equal(windowData.opts.footerActions, footerActionsJson);
  assert.equal(windowData.opts.eventsCommands, '{"box_closed":"reload"}');
  assert.equal(built.headerActions.length, 1);
  assert.equal(built.footerActions.length, 1);
  assert.equal(windowData.opts.mainClass, undefined);
  built.headerCaption = "mutated";
  assert.equal(windowData.opts.headerCaption, undefined);
  api.addEventCommands = originalAddEventCommands;

  const closeItem = { xtype: "close" };
  const callerOptions = {
    type: "inline",
    boxAnimation: false,
    bgAnimation: false,
    resizeAnimation: false,
    footerActions: [closeItem],
    html: "<div>Footer mutation check</div>",
  };
  api.open(callerOptions);
  const $action = window
    .jQuery(window.document.querySelector(".b-xpopup__footer-action"));
  assert.equal($action.attr("href"), "javascript:void(0);");
  assert.equal($action.text(), "Закрыть");
  assert.ok($action.hasClass("btn"));
  assert.ok($action.hasClass("b-xpopup-action_type_close"));
  assert.deepEqual(closeItem, { xtype: "close" });
  assert.deepEqual(callerOptions.footerActions, [{ xtype: "close" }]);
  api.close();
});

test("boxId 0, window id 0 and parentId 0 work through public API", () => {
  const { window } = createEnv();
  const api = window.XPopup;
  const st = api.getStorage();
  const base = {
    type: "inline",
    boxAnimation: false,
    bgAnimation: false,
    resizeAnimation: false,
  };

  const rootId = api.open({
    ...base,
    id: 0,
    boxId: 0,
    headerCaption: "Root zero",
    html: "<div>Root zero</div>",
  });
  assert.equal(rootId, 0);
  assert.equal(st.activeBoxId, 0);
  assert.equal(st.findBoxById(0).id, 0);
  assert.equal(api.getCurrentWindow().id, 0);
  assert.equal(api.getCurrentWindow().boxId, 0);
  assert.equal(api.getCurrentWindow().opts.boxId, 0);
  assert.equal(api.getWindow(0), api.getCurrentWindow());
  assert.ok(window.document.querySelector(".b-xpopup__box_box-id_0"));

  api.update({ headerCaption: "Root updated" }, 0);
  assert.equal(api.getWindow(0).opts.headerCaption, "Root updated");

  api.open({
    ...base,
    id: "zero-child",
    html: "<div>Child</div>",
  });
  const child = api.getWindow("zero-child");
  assert.equal(child.parentId, 0);
  assert.equal(child.boxId, 0);

  assert.equal(api.back(), true);
  assert.equal(api.getCurrentWindow().id, 0);
  assert.equal(
    window.document
      .querySelector(".b-xpopup__box_box-id_0 .b-xpopup__header-caption")
      .textContent.trim(),
    "Root updated",
  );

  api.close();
  assert.equal(api.isOpen(), false);
  assert.equal(st.findBoxById(0), null);
  assert.equal(st.activeBoxId, undefined);
});

test("storage handles zero filters, explicit box windows and deleteBox edge cases", () => {
  const { window } = createEnv({ scripts: CORE_SCRIPTS });
  const Storage = window.XPopup._XpopupStorage;
  const st = new Storage();

  st.activateBox(0);
  assert.equal(st.findBoxById(0).id, 0);
  const first = { id: 0, opts: { canBeParent: true }, autoDetectedOptions: {} };
  st.addWindowToBox(first, 0);
  assert.equal(first.boxId, 0);
  st.setCurWindow(0, 0);
  const second = {
    id: 1,
    opts: { canBeParent: false },
    autoDetectedOptions: {},
  };
  st.addWindowToBox(second, 0);
  assert.equal(second.parentId, 0);
  st.setCurWindow(1, 0);

  assert.equal(st.getBoxWindow(0, 0).id, 0);
  assert.equal(st.getBoxWindow(0).id, 0);
  assert.equal(st.findWindows({ id: 0 }, 0).length, 1);
  assert.equal(st.findWindows({ id: 0, parentId: 0 }, 0).length, 0);
  assert.equal(st.findWindows({ parentId: 0 }, 0).length, 1);
  const filters = { parentId: 0 };
  assert.equal(st.findBoxWindows(filters, 0).length, 1);
  assert.deepEqual(filters, { parentId: 0 });

  // Чтение несуществующего бокса не должно сохранять dummy-бокс.
  const dummy = st.getBox(999);
  dummy.status = "opened";
  dummy.windows.push({ id: "ghost" });
  assert.equal(st.findBoxById(999), null);
  assert.equal(st._boxes.length, 1);
  assert.equal(st.getWindows(999).length, 0);

  // addWindowToBox с boxId только в winData создаёт реальный бокс, а не dummy.
  const st2 = new Storage();
  const nested = {
    id: "nested",
    boxId: 0,
    opts: {},
    autoDetectedOptions: {},
  };
  st2.addWindowToBox(nested);
  assert.equal(nested.boxId, 0);
  assert.equal(st2.findBoxById(0).id, 0);
  assert.equal(st2.getWindows(0).length, 1);

  // deleteBox для несуществующего/пустого/явного бокса, включая 0.
  st2.deleteBox(123);
  assert.equal(st2.findBoxById(0).id, 0);
  st2.deleteBox(0);
  assert.equal(st2.findBoxById(0), null);
  assert.equal(st2._boxes.length, 0);
  assert.equal(st2.activeBoxId, undefined);

  st.deleteBox(0);
  assert.equal(st.findBoxById(0), null);
  assert.equal(st.activeBoxId, undefined);

  const st3 = new Storage();
  st3.activateBox(5);
  st3.addWindowToBox(
    { id: "only", opts: {}, autoDetectedOptions: {} },
    5,
  );
  st3.removeWindowFromBox("only", 5);
  assert.equal(st3.findBoxById(5), null);
  assert.equal(st3._boxes.length, 0);
  assert.equal(st3.activeBoxId, undefined);
});

test("back() resolves box context from options and trigger element", () => {
  const { window } = createEnv();
  const api = window.XPopup;
  const st = api.getStorage();
  const base = {
    type: "inline",
    boxAnimation: false,
    bgAnimation: false,
    resizeAnimation: false,
  };

  api.open({
    ...base,
    id: "root-a",
    boxId: "A",
    html: "<div>Root A</div>",
  });
  api.open({
    ...base,
    id: "child-a",
    boxId: "A",
    html: "<div>Child A</div>",
  });
  api.open({
    ...base,
    id: "root-b",
    boxId: "B",
    html: "<div>Root B</div>",
  });
  assert.equal(st.activeBoxId, "B");

  assert.equal(api.back({ boxId: "A" }), true);
  assert.equal(st.activeBoxId, "A");
  assert.equal(api.getCurrentWindow("A").id, "root-a");
  assert.equal(api.getCurrentWindow("B").id, "root-b");

  api.open({
    ...base,
    id: "child-a2",
    boxId: "A",
    html: "<div>Child A2</div>",
  });
  api.open({
    ...base,
    id: "root-b2",
    boxId: "B",
    html: "<div>Root B2</div>",
  });
  assert.equal(st.activeBoxId, "B");

  const trigger = window.document.querySelector(
    ".b-xpopup__box_box-id_A",
  );
  assert.ok(trigger);
  assert.equal(api.back(undefined, trigger), true);
  assert.equal(st.activeBoxId, "A");
  assert.equal(api.getCurrentWindow("A").id, "root-a");
  assert.equal(api.getCurrentWindow("B").id, "root-b2");

  // У корневого окна нет родителя: другой бокс остаётся активным.
  st.activateBox("B");
  assert.equal(api.back({ boxId: "A" }), false);
  assert.equal(st.activeBoxId, "B");
  assert.equal(api.getCurrentWindow("B").id, "root-b2");

  api.close();
});

test("eventsCommands are isolated between boxes and cleared after close", () => {
  const { window } = createEnv();
  const api = window.XPopup;
  const st = api.getStorage();
  const executed = [];
  window.XSyst = {
    execCommands(commands) {
      executed.push(commands);
    },
  };
  const base = {
    type: "inline",
    boxAnimation: false,
    bgAnimation: false,
    resizeAnimation: false,
  };

  api.open({
    ...base,
    id: "cmds-1",
    boxId: 1,
    eventsCommands: '{"box_closed":"close1"}',
    html: "<div>Box 1</div>",
  });
  api.open({
    ...base,
    id: "cmds-2",
    boxId: 2,
    eventsCommands: '{"box_closed":"close2"}',
    html: "<div>Box 2</div>",
  });

  const executedCommands = () =>
    JSON.stringify(
      executed.map((list) => list.map((item) => item.command)),
    );

  st.activateBox(1);
  api.close("box");
  assert.equal(executedCommands(), JSON.stringify([["close1"]]));
  assert.equal(api.isOpen(), true);

  st.activateBox(2);
  api.close("box");
  assert.equal(
    executedCommands(),
    JSON.stringify([["close1"], ["close2"]]),
  );
  assert.equal(api.isOpen(), false);

  // Старые обработчики закрытого окна не должны срабатывать снова.
  api.open({
    ...base,
    id: "cmds-3",
    boxId: 1,
    html: "<div>Box 1 again</div>",
  });
  api.close("box");
  assert.equal(executed.length, 2);
});

test("update() replaces eventsCommands without duplicate handlers", () => {
  const { window } = createEnv();
  const api = window.XPopup;
  const executed = [];
  window.XSyst = {
    execCommands(commands) {
      executed.push(commands);
    },
  };
  const base = {
    type: "inline",
    boxAnimation: false,
    bgAnimation: false,
    resizeAnimation: false,
  };

  api.open({
    ...base,
    id: "cmds-update",
    eventsCommands: '{"box_closed":"old"}',
    html: "<div>Commands</div>",
  });
  api.update({ headerCaption: "Changed" });
  api.update({ eventsCommands: '{"box_closed":"new"}' });
  api.close("box");

  assert.equal(
    JSON.stringify(
      executed.map((list) => list.map((item) => item.command)),
    ),
    JSON.stringify([["new"]]),
  );
});

test("public addEventCommands keeps every registered listener", () => {
  const { window } = createEnv({ scripts: CORE_SCRIPTS });
  const api = window.XPopup;
  const executed = [];
  window.XSyst = {
    execCommands(commands) {
      executed.push(commands);
    },
  };

  api.addEventCommands("xpopup_custom_event", [{ command: "first" }]);
  api.addEventCommands("xpopup_custom_event", [{ command: "second" }]);
  api.emit("xpopup_custom_event");

  assert.equal(
    JSON.stringify(
      executed.map((list) => list.map((item) => item.command)),
    ),
    JSON.stringify([["first"], ["second"]]),
  );
});

test("class prefix utilities match from the start and isEmpty keeps zero", () => {
  const { window } = createEnv({ scripts: CORE_SCRIPTS });
  const utils = window.XPopup.getUtils();

  const el = window.document.createElement("div");
  el.className = "keep xp-one xp-two other-xp-one";

  assert.equal(
    Array.from(
      utils.filterClassesByPrefixes(el, ["xp-", "xp-one"]),
    ).join(" "),
    "xp-one xp-two",
  );

  utils.replaceClassesByPrefixes(el, "xp-", "xp-new");
  assert.equal(el.className, "keep other-xp-one xp-new");

  const source = window.document.createElement("div");
  source.className = "base xp-one keep";
  const target = window.document.createElement("div");
  target.className = "existing";
  utils.replaceClassesByPrefixes(source, ["xp-"], "xp-new", target);
  assert.equal(source.className, "base xp-one keep");
  assert.equal(target.className, "existing xp-new");

  assert.equal(utils.isEmpty(0), false);
  assert.equal(utils.isEmpty("0"), false);
  assert.equal(utils.isEmpty(NaN), false);
  assert.equal(utils.isEmpty(""), true);
  assert.equal(utils.isEmpty(null), true);
  assert.equal(utils.isEmpty(undefined), true);
  assert.equal(utils.isEmpty(false), true);
  assert.equal(utils.isEmpty([]), true);
  assert.equal(utils.isEmpty({}), true);
  assert.equal(utils.isEmpty({ a: 1 }), false);
  assert.equal(utils.isEmpty([0]), false);
});

test("window-level eventsCommands are scoped to their window and cleaned up", async () => {
  const { window } = createEnv();
  const api = window.XPopup;
  const executed = [];
  window.XSyst = {
    execCommands(commands) {
      executed.push(commands.map((item) => item.command).join(","));
    },
  };
  const base = {
    type: "inline",
    boxAnimation: false,
    bgAnimation: false,
    resizeAnimation: false,
  };

  api.open({
    ...base,
    id: "event-parent",
    eventsCommands: '{"window_dispose_after":"parentDispose"}',
    html: "<div>Parent</div>",
  });
  api.open({
    ...base,
    id: "event-child",
    eventsCommands: '{"window_dispose_after":"childDispose"}',
    html: "<div>Child</div>",
  });

  api.close("win");
  assert.equal(JSON.stringify(executed), JSON.stringify(["childDispose"]));

  api.close("win");
  await wait(10);
  assert.equal(
    JSON.stringify(executed),
    JSON.stringify(["childDispose", "parentDispose"]),
  );
});

test("t() does not interpret $ replacement patterns in values", () => {
  const { window } = createEnv({ scripts: CORE_SCRIPTS });
  const api = window.XPopup;

  // $1 — без HTML-спецсимволов: проверяем именно подстановку replace.
  const withGroup = api.t("Msg__Failed_to_load_Xurl", { "%url": "a$1b" });
  assert.equal(withGroup, "Не удалось загрузить: <em>a$1b</em>");

  // $& — символ & экранируется в &amp;, но $ должен остаться литеральным.
  const withMatch = api.t("Msg__Failed_to_load_Xurl", {
    "%url": "http://x/$&.jpg",
  });
  assert.equal(withMatch, "Не удалось загрузить: <em>http://x/$&amp;.jpg</em>");
});

test("emit() passes falsy data (0, false, empty string) to DOM handlers", () => {
  const { window, $ } = createEnv({ scripts: CORE_SCRIPTS });
  const api = window.XPopup;
  const received = [];

  $(window.document).on("xpopup_test_falsy", function (e, apiArg, data) {
    received.push(data);
  });

  api.emit("xpopup_test_falsy", 0);
  api.emit("xpopup_test_falsy", false);
  api.emit("xpopup_test_falsy", "");

  assert.deepEqual(received, [0, false, ""]);
});

test("opening and closing a popup toggles b-body-xpopup on the body", () => {
  const { window, $ } = createEnv();

  window.XPopup.open({
    type: "inline",
    content: "<div>Body class</div>",
    boxAnimation: false,
    bgAnimation: false,
  });
  assert.ok($("body").hasClass("b-body-xpopup"), "body gets b-body-xpopup on open");

  window.XPopup.close();
  assert.ok(
    !$("body").hasClass("b-body-xpopup"),
    "body loses b-body-xpopup on close",
  );
});

test("footerActionsHide hides the footer like footerHide", () => {
  const { window, $ } = createEnv();
  const base = {
    type: "inline",
    content: "<div>Footer</div>",
    footerActions: [{ text: "OK", href: "#" }],
    boxAnimation: false,
    bgAnimation: false,
  };

  window.XPopup.open({ ...base, footerActionsHide: true });
  assert.equal($(".b-xpopup__footer").length, 0, "footerActionsHide hides footer");
  window.XPopup.close();

  window.XPopup.open({ ...base, footerHide: true });
  assert.equal($(".b-xpopup__footer").length, 0, "footerHide hides footer");
  window.XPopup.close();

  window.XPopup.open({ ...base });
  assert.equal($(".b-xpopup__footer").length, 1, "footer renders by default");
  window.XPopup.close();
});

test("headerCaptionIsSelector resolves #id selectors inside content", () => {
  const { window, $ } = createEnv();

  window.XPopup.open({
    type: "inline",
    content: '<div><div id="cap"><b>Заголовок</b></div><p>Текст</p></div>',
    headerCaptionIsSelector: true,
    headerCaption: "#cap",
    boxAnimation: false,
    bgAnimation: false,
  });

  assert.equal($(".b-xpopup__header-caption").text(), "Заголовок");
  window.XPopup.close();
});

test("active box z-index stays on top when opening an image from a higher-id box", () => {
  const { window } = createEnv();
  const api = window.XPopup;
  const base = {
    boxAnimation: false,
    bgAnimation: false,
    resizeAnimation: false,
  };

  api.open({
    ...base,
    id: "high-box-win",
    type: "inline",
    boxId: 30,
    html: "<div>Box 30</div>",
  });
  const box30 = window.document.querySelector(".b-xpopup__box_box-id_30");
  assert.ok(box30);
  assert.equal(Number(box30.style.zIndex), 1000 + 10 * 30 + 1000);

  // Автоопределяемое изображение открывается в зарезервированном боксе 20,
  // который меньше boxId 30, но должен оказаться поверх него.
  api.open({
    ...base,
    content: "photo.jpg",
  });
  const box20 = window.document.querySelector(".b-xpopup__box_box-id_20");
  assert.ok(box20, "image box should be created");
  assert.equal(api.getCurrentWindow().boxId, 20);
  assert.equal(
    Number(box30.style.zIndex),
    1000 + 10 * 30,
    "previous active box loses its +1000 active bonus",
  );
  assert.equal(Number(box20.style.zIndex), 1000 + 10 * 20 + 1000);
  assert.ok(Number(box20.style.zIndex) > Number(box30.style.zIndex));

  // Закрытие галереи возвращает активность и верхний z-index боксу 30.
  api.close("box");
  assert.equal(api.getCurrentWindow().boxId, 30);
  assert.equal(Number(box30.style.zIndex), 1000 + 10 * 30 + 1000);
  assert.equal(
    window.document.querySelector(".b-xpopup__box_box-id_20"),
    null,
    "closed image box is removed",
  );
  api.close("box");
});

test("inside close button over content gets contrast class when there is no header", () => {
  const { window } = createEnv();
  const base = {
    type: "inline",
    closeBtnType: "inside",
    boxAnimation: false,
    bgAnimation: false,
    resizeAnimation: false,
  };

  window.XPopup.open({ ...base, content: "<div>No header</div>" });
  let close = window.document.querySelector(".b-xpopup__close");
  assert.ok(close.classList.contains("b-xpopup__close_type_inside"));
  assert.ok(close.classList.contains("b-xpopup__close_on-content"));
  window.XPopup.close();

  window.XPopup.open({
    ...base,
    content: "<div>With header</div>",
    headerCaption: "Header",
  });
  close = window.document.querySelector(".b-xpopup__close");
  assert.ok(close.classList.contains("b-xpopup__close_type_inside"));
  assert.equal(close.classList.contains("b-xpopup__close_on-content"), false);
  window.XPopup.close();

  const css = fs.readFileSync(
    path.join(ROOT, "src", "css", "xpopup.css"),
    "utf8",
  );
  assert.match(css, /b-xpopup__close_on-content/);
});

test("iframe size-holder uses content area inner size", () => {
  const { window, $ } = createEnv();
  const originalCss = $.fn.css;
  const originalHeight = $.fn.height;
  const originalWidth = $.fn.width;
  const originalOuterHeight = $.fn.outerHeight;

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
  $.fn.height = function (...args) {
    if (args.length === 0 && this[0] && this[0].classList) {
      if (this[0].classList.contains("b-xpopup__content")) return 300;
      if (this[0].classList.contains("b-xpopup__content-container")) return 340;
    }
    return originalHeight.apply(this, args);
  };
  $.fn.width = function (...args) {
    if (args.length === 0 && this[0] && this[0].classList) {
      if (this[0].classList.contains("b-xpopup__content")) return 400;
      if (this[0].classList.contains("b-xpopup__content-container")) return 440;
    }
    return originalWidth.apply(this, args);
  };
  $.fn.outerHeight = function (...args) {
    if (
      args.length === 0 &&
      this[0] &&
      this[0].classList &&
      this[0].classList.contains("b-xpopup__content-container")
    ) {
      return 340;
    }
    return originalOuterHeight.apply(this, args);
  };

  try {
    window.XPopup.open({
      type: "iframe",
      content: "https://example.com/embed",
      boxAnimation: false,
      bgAnimation: false,
      resizeAnimation: false,
    });
    const iframe = window.document.querySelector(
      ".b-xpopup__content iframe.b-xpopup__size-holder",
    );
    assert.ok(iframe);
    assert.equal(
      iframe.style.width,
      "400px",
      "holder uses content area width, not outer container",
    );
    assert.equal(
      iframe.style.height,
      "300px",
      "holder uses content area height (excluding content padding)",
    );
  } finally {
    $.fn.css = originalCss;
    $.fn.height = originalHeight;
    $.fn.width = originalWidth;
    $.fn.outerHeight = originalOuterHeight;
    if (window.XPopup.isOpen()) {
      window.XPopup.close();
    }
  }
});

test("focus trap keeps Tab and Shift+Tab inside the active dialog", () => {
  const { window } = createEnv({
    body: '<button id="outside">Outside</button>',
  });
  const doc = window.document;
  window.XPopup.open({
    type: "inline",
    html: '<button id="first">First</button><button id="second">Second</button>',
    boxAnimation: false,
    bgAnimation: false,
  });
  const box = doc.querySelector(".b-xpopup__box");
  assert.equal(doc.activeElement, box);

  const tab = (shiftKey) => {
    const event = new window.KeyboardEvent("keydown", {
      key: "Tab",
      code: "Tab",
      shiftKey: !!shiftKey,
      bubbles: true,
      cancelable: true,
    });
    doc.dispatchEvent(event);
    return event;
  };

  let event = tab(false);
  assert.equal(event.defaultPrevented, true);
  assert.equal(doc.activeElement.id, "first");

  const focusables = Array.from(
    box.querySelectorAll("button:not([disabled]), a[href], [tabindex]:not([tabindex='-1'])"),
  ).filter((el) => !el.hasAttribute("inert"));
  const lastFocusable = focusables[focusables.length - 1];
  lastFocusable.focus();
  event = tab(false);
  assert.equal(event.defaultPrevented, true);
  assert.equal(doc.activeElement.id, "first");

  doc.getElementById("first").focus();
  event = tab(true);
  assert.equal(event.defaultPrevented, true);
  assert.equal(doc.activeElement, lastFocusable);

  window.XPopup.close();
  window.close();
});

test("initialFocus, restoreFocus and focusTrap:false options work", () => {
  const { window } = createEnv({
    body: '<button id="trigger">Open</button>',
  });
  const doc = window.document;
  const trigger = doc.getElementById("trigger");
  trigger.focus();

  window.XPopup.open({
    type: "inline",
    html: '<button id="a">A</button><button id="b">B</button>',
    initialFocus: "#b",
    boxAnimation: false,
    bgAnimation: false,
  });
  assert.equal(doc.activeElement.id, "b");
  window.XPopup.close();
  assert.equal(doc.activeElement, trigger);

  trigger.focus();
  window.XPopup.open({
    type: "inline",
    html: '<button id="c">C</button>',
    restoreFocus: false,
    focusTrap: false,
    boxAnimation: false,
    bgAnimation: false,
  });
  const box = doc.querySelector(".b-xpopup__box");
  assert.equal(box.getAttribute("aria-modal"), "false");
  window.XPopup.close();
  assert.notEqual(doc.activeElement, trigger);
  window.close();
});

test("background content is inert while popup is open and restored after close", () => {
  const { window } = createEnv({
    body: '<main id="page"><button id="page-btn">Page</button></main>',
  });
  const doc = window.document;
  const page = doc.getElementById("page");
  page.setAttribute("aria-hidden", "false");

  window.XPopup.open({
    type: "inline",
    html: '<button id="inside">Inside</button>',
    boxAnimation: false,
    bgAnimation: false,
  });
  assert.equal(page.hasAttribute("inert"), true);
  assert.equal(page.getAttribute("aria-hidden"), "true");
  const box = doc.querySelector(".b-xpopup__box");
  assert.equal(box.hasAttribute("inert"), false);

  window.XPopup.close();
  assert.equal(page.hasAttribute("inert"), false);
  assert.equal(page.getAttribute("aria-hidden"), "false");
  window.close();
});

test("multiple boxes: only active box stays interactive", () => {
  const { window } = createEnv({
    body: '<div id="page"></div>',
  });
  const doc = window.document;
  window.XPopup.open({
    type: "inline",
    html: "<p>Box 1</p>",
    boxId: 1,
    boxAnimation: false,
    bgAnimation: false,
  });
  window.XPopup.open({
    type: "inline",
    html: "<p>Box 2</p>",
    boxId: 2,
    boxAnimation: false,
    bgAnimation: false,
  });
  const box1 = doc.querySelector(".b-xpopup__box_box-id_1");
  const box2 = doc.querySelector(".b-xpopup__box_box-id_2");
  assert.equal(box1.hasAttribute("inert"), true);
  assert.equal(box2.hasAttribute("inert"), false);

  window.XPopup.close({ objType: "box" });
  assert.equal(box1.hasAttribute("inert"), false);
  window.XPopup.close();
  window.close();
});

test("mobile body scroll lock uses fixed positioning and restores on close", () => {
  const { window } = createEnv();
  Object.defineProperty(window.navigator, "userAgent", {
    value:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148",
    configurable: true,
  });
  Object.defineProperty(window, "innerWidth", {
    value: 390,
    configurable: true,
  });

  window.XPopup.open({
    type: "inline",
    html: "<p>Mobile</p>",
    boxAnimation: false,
    bgAnimation: false,
  });
  assert.equal(window.document.body.style.position, "fixed");
  assert.equal(window.document.documentElement.style.overflow, "hidden");

  window.XPopup.close();
  assert.equal(window.document.body.style.position, "");
  assert.equal(window.document.documentElement.style.overflow, "");
  window.close();
});

test("openHandle/openAsync resolve ready, closed and support update/close", async () => {
  const { window } = createEnv();
  const handle = window.XPopup.openHandle({
    type: "inline",
    html: "<p>Handle content</p>",
    boxAnimation: false,
    bgAnimation: false,
  });
  assert.ok(handle);
  assert.ok(handle.id);
  const ready = await handle.ready;
  assert.equal(ready, handle);
  assert.equal(handle.isOpen(), true);

  const closedPromise = handle.closed;
  handle.update({ headerCaption: "Updated title" });
  assert.equal(
    handle.elements().$box.find(".b-xpopup__header-caption").text(),
    "Updated title",
  );
  assert.equal(handle.close(), true);
  const closed = await closedPromise;
  assert.equal(closed.id, handle.id);
  assert.equal(handle.isOpen(), false);

  const handle2 = await window.XPopup.openAsync({
    type: "inline",
    html: "<p>Async</p>",
    boxAnimation: false,
    bgAnimation: false,
  });
  assert.ok(handle2.id);
  handle2.close();
  window.close();
});

test("handle ready rejects and closed resolves if window closes before ready", async () => {
  const { window } = createEnv({
    body: '<div id="delayed-content" style="display:none">Delayed</div>',
  });
  const handle = window.XPopup.openHandle({
    type: "inline",
    content: "#delayed-content",
    minLoadingTimeout: 80,
    boxAnimation: false,
    bgAnimation: false,
  });
  const readyPromise = handle.ready;
  const closedPromise = handle.closed;
  assert.equal(handle.close(), true);
  await assert.rejects(readyPromise, /closed before ready/);
  const info = await closedPromise;
  assert.ok(info.id);
  window.close();
});

test("XPopup.confirm resolves true/false and alert resolves true", async () => {
  const { window } = createEnv();
  const doc = window.document;

  const confirmPromise = window.XPopup.confirm({
    title: "Confirm",
    message: "<b>Delete?</b>",
    confirmText: "Yes",
    cancelText: "No",
    boxAnimation: false,
    bgAnimation: false,
  });
  await wait(0);
  assert.equal(doc.querySelector(".b-xpopup-confirm__message").textContent, "<b>Delete?</b>");
  assert.equal(
    doc.activeElement.classList.contains("b-xpopup-confirm__cancel"),
    true,
  );
  doc.querySelector(".b-xpopup-confirm__ok").click();
  assert.equal(await confirmPromise, true);
  await wait(0);

  const cancelPromise = window.XPopup.confirm({
    message: "Cancel me",
    boxAnimation: false,
    bgAnimation: false,
  });
  await wait(0);
  doc.querySelector(".b-xpopup-confirm__cancel").click();
  assert.equal(await cancelPromise, false);
  await wait(0);

  const escPromise = window.XPopup.confirm({
    message: "Esc me",
    boxAnimation: false,
    bgAnimation: false,
  });
  await wait(0);
  const esc = new window.KeyboardEvent("keyup", {
    key: "Escape",
    keyCode: 27,
    bubbles: true,
    cancelable: true,
  });
  doc.dispatchEvent(esc);
  assert.equal(await escPromise, false);

  const alertPromise = window.XPopup.alert({
    title: "Alert",
    message: "Notice",
    lang: "en",
    boxAnimation: false,
    bgAnimation: false,
  });
  await wait(0);
  assert.equal(
    doc.querySelector(".b-xpopup-confirm__ok").textContent,
    "OK",
  );
  assert.equal(
    doc.activeElement.classList.contains("b-xpopup-confirm__ok"),
    true,
  );
  doc.querySelector(".b-xpopup-confirm__ok").click();
  assert.equal(await alertPromise, true);
  window.close();
});

test("lang:auto resolves html lang and addLocale supports fallback", () => {
  const { window } = createEnv({ scripts: CORE_SCRIPTS });
  const api = window.XPopup;
  assert.equal(api.resolveLang("ru"), "ru");
  window.document.documentElement.lang = "en-US";
  assert.equal(api.resolveLang("auto"), "en");
  assert.equal(
    api.t("Label__Close", null, { opts: { lang: "auto" } }),
    "Close",
  );

  api.addLocale("de", { Label__Close: "Schließen" });
  api.addLocale("de-AT", { Label__Ok: "Passt" });
  window.document.documentElement.lang = "de-AT";
  assert.equal(api.resolveLang("auto"), "de-at");
  assert.equal(
    api.t("Label__Close", null, { opts: { lang: "auto" } }),
    "Schließen",
  );
  assert.equal(
    api.t("Label__Ok", null, { opts: { lang: "auto" } }),
    "Passt",
  );
  assert.ok(api.getLocales().includes("de"));
  window.close();
});

test("RTL direction adds dir attribute and class, explicit dir wins", () => {
  const { window } = createEnv();
  const doc = window.document;
  doc.documentElement.setAttribute("dir", "rtl");
  window.XPopup.open({
    type: "inline",
    html: "<p>RTL</p>",
    boxAnimation: false,
    bgAnimation: false,
  });
  let box = doc.querySelector(".b-xpopup__box");
  assert.equal(box.getAttribute("dir"), "rtl");
  assert.equal(box.classList.contains("b-xpopup_dir_rtl"), true);
  window.XPopup.close();

  window.XPopup.open({
    type: "inline",
    html: "<p>LTR</p>",
    dir: "ltr",
    boxAnimation: false,
    bgAnimation: false,
  });
  box = doc.querySelector(".b-xpopup__box");
  assert.equal(box.getAttribute("dir"), "ltr");
  assert.equal(box.classList.contains("b-xpopup_dir_ltr"), true);
  window.XPopup.close();
  window.close();
});

test("position drawer applies classes, sizes, close button and slide animation", async () => {
  const { window } = createEnv();
  const doc = window.document;

  const calls = stubAnimations(window);
  window.XPopup.open({
    type: "inline",
    html: "<p>Drawer</p>",
    position: "left",
    boxId: 1,
    boxAnimationOpen: "fade-in",
    bgAnimation: false,
    resizeAnimation: false,
  });
  const box = doc.querySelector(".b-xpopup__box_box-id_1");
  const container = box.querySelector(".b-xpopup__content-container");
  assert.equal(box.classList.contains("b-xpopup_position_left"), true);
  assert.equal(container.style.width, "360px");
  assert.equal(container.style.height, window.innerHeight + "px");
  const close = box.querySelector(".b-xpopup__close");
  assert.ok(close.classList.contains("b-xpopup__close_type_inside"));
  assert.ok(
    calls.some(
      (c) =>
        c.keyframes &&
        c.keyframes[0] &&
        c.keyframes[0].transform === "translateX(-100%)",
    ),
    "left drawer uses slide-in-left by default",
  );
  window.XPopup.close({ objType: "box" });
  await wait(0);

  for (const position of ["right", "top", "bottom"]) {
    window.XPopup.open({
      type: "inline",
      html: "<p>" + position + "</p>",
      position: position,
      width: position === "bottom" ? undefined : 300,
      height: position === "top" ? 240 : undefined,
      boxAnimation: false,
      bgAnimation: false,
      resizeAnimation: false,
    });
    const b = doc.querySelector(".b-xpopup__box");
    const c = b.querySelector(".b-xpopup__content-container");
    assert.equal(b.classList.contains("b-xpopup_position_" + position), true);
    if (position === "right") assert.equal(c.style.width, "300px");
    if (position === "top") assert.equal(c.style.height, "240px");
    if (position === "bottom") {
      assert.equal(c.style.maxHeight, Math.round(window.innerHeight * 0.85) + "px");
    }
    window.XPopup.close();
  }
  window.close();
});

test("constructor CSS defines contrast, forced-colors, drawer and RTL rules", () => {
  const css = fs.readFileSync(path.join(ROOT, "src", "css", "xpopup.css"), "utf8");
  assert.match(css, /@media \(prefers-contrast: more\)/);
  assert.match(css, /@media \(forced-colors: active\)/);
  assert.match(css, /\.b-xpopup_position_left,/);
  assert.match(css, /\[dir="rtl"\]/);
  assert.match(css, /overscroll-behavior: contain/);
});

test("imageThumbnails renders preview strip, resolves sources and navigates by click", async () => {
  const { window, $ } = createEnv({
    body: `
      <div id="gallery">
        <a href="/full1.jpg" rel="xbox[t]" class="b-xpopup-gallery" title="Image 1"><img src="/thumb1.jpg"></a>
        <a href="/full2.jpg" rel="xbox[t]" class="b-xpopup-gallery" title="Image 2" data-xpopup-thumb="/thumb2-custom.jpg">2</a>
        <a href="/full3.jpg" rel="xbox[t]" class="b-xpopup-gallery" title="Image 3">3</a>
      </div>
    `,
  });
  stubAnimations(window);
  const { winData } = openGallery($, window, { imageThumbnails: true });
  const doc = window.document;
  const strip = doc.querySelector(".b-xpopup-image__thumbs");
  assert.ok(strip, "thumbnails strip should be rendered");
  const buttons = strip.querySelectorAll(".b-xpopup-image__thumb");
  assert.equal(buttons.length, 3);
  const imgs = strip.querySelectorAll(".b-xpopup-image__thumb img");
  assert.ok(imgs[0].getAttribute("src").endsWith("/thumb1.jpg"));
  assert.ok(imgs[1].getAttribute("src").endsWith("/thumb2-custom.jpg"));
  assert.ok(imgs[2].getAttribute("src").endsWith("/full3.jpg"));
  assert.equal(imgs[0].getAttribute("loading"), "lazy");
  assert.equal(buttons[0].getAttribute("aria-current"), "true");
  assert.equal(buttons[0].getAttribute("aria-label"), "Кадр 1: Image 1");
  assert.ok(doc.querySelector(".b-xpopup__box").classList.contains("b-xpopup_has-thumbs_true"));

  loadPreloaded(winData);
  $(buttons[2]).trigger("click");
  await wait(20);
  assert.equal(winData._gallery.index, 2);
  assert.equal(doc.querySelector(".b-xpopup__image-title").textContent, "Image 3");
  assert.equal(doc.querySelector(".b-xpopup__gallery-counter").textContent, "3 / 3");
  assert.equal(buttons[0].hasAttribute("aria-current"), false);
  assert.equal(buttons[2].getAttribute("aria-current"), "true");
  assert.ok(buttons[2].classList.contains("b-xpopup-image__thumb_active"));

  const wheel = wheelEvent(window, 120, 0);
  buttons[2].dispatchEvent(wheel);
  await wait(10);
  assert.equal(winData._gallery.index, 2, "wheel over thumbs must not navigate");

  window.XPopup.close();
  assert.equal(doc.querySelector(".b-xpopup-image__thumbs"), null);
  assert.equal(doc.querySelector(".b-xpopup_has-thumbs_true"), null);
});

test("imageThumbnails is disabled by default and hidden for a single image", () => {
  const first = createEnv({ body: galleryMarkup(3) });
  openGallery(first.$, first.window);
  assert.equal(
    first.window.document.querySelector(".b-xpopup-image__thumbs"),
    null,
  );
  first.window.XPopup.close();

  const second = createEnv({ body: galleryMarkup(1) });
  openGallery(second.$, second.window, { imageThumbnails: true });
  assert.equal(
    second.window.document.querySelector(".b-xpopup-image__thumbs"),
    null,
  );
  assert.equal(
    second.window.document.querySelector(".b-xpopup_has-thumbs_true"),
    null,
  );
});

test("drawer close animation slides out to the anchored edge", async () => {
  const expected = {
    left: ["translateX(0)", "translateX(-100%)"],
    right: ["translateX(0)", "translateX(100%)"],
    top: ["translateY(0)", "translateY(-100%)"],
    bottom: ["translateY(0)", "translateY(100%)"],
  };
  for (const position of Object.keys(expected)) {
    const { window } = createEnv();
    const calls = stubAnimations(window);
    window.XPopup.open({
      type: "inline",
      html: "<p>" + position + "</p>",
      position: position,
      width: 300,
      boxAnimationOpen: "fade-in",
      boxAnimationClose: "fade-out",
      bgAnimation: false,
      resizeAnimation: false,
    });
    calls.length = 0;
    window.XPopup.close();
    await wait(20);
    assert.ok(
      calls.some(
        (c) =>
          c.keyframes &&
          c.keyframes[1] &&
          c.keyframes[1].transform === expected[position][1],
      ),
      position + " close should slide out to its edge",
    );
    window.close();
  }
});

test("drawer CSS removes radius on the anchored edge and keeps counter anchored", () => {
  const css = fs.readFileSync(path.join(ROOT, "src", "css", "xpopup.css"), "utf8");
  assert.match(css, /b-xpopup_position_left[\s\S]*border-top-left-radius: 0 !important/);
  assert.match(css, /b-xpopup_position_right[\s\S]*border-top-right-radius: 0 !important/);
  assert.match(css, /b-xpopup_position_top[\s\S]*border-top-left-radius: 0 !important/);
  assert.match(css, /b-xpopup_position_bottom[\s\S]*border-bottom-left-radius: 0 !important/);
  assert.doesNotMatch(css, /\.b-xpopup_has-thumbs_true \.b-xpopup__gallery-counter\s*\{/);
});

test("drawer animation can be explicitly disabled via drawerAnimation: false", () => {
  const { window } = createEnv();
  const calls = stubAnimations(window);
  window.XPopup.open({
    type: "inline",
    html: "<p>Drawer</p>",
    position: "left",
    width: 300,
    drawerAnimation: false,
    boxAnimationOpen: "fade-in",
    boxAnimationClose: "none",
    bgAnimation: false,
    resizeAnimation: false,
  });
  assert.ok(
    calls.some(
      (c) =>
        c.keyframes &&
        c.keyframes[0] &&
        c.keyframes[0].opacity === 0 &&
        !c.keyframes[0].transform,
    ),
    "drawerAnimation:false should keep the configured fade-in",
  );
  window.XPopup.close();
  window.close();
});

test("confirm/alert escape title by default and support titleHtml", async () => {
  const { window } = createEnv();
  const doc = window.document;
  const p = window.XPopup.confirm({
    title: "<b>Delete</b>",
    message: "Sure?",
    boxAnimation: false,
    bgAnimation: false,
  });
  await wait(0);
  const caption = doc.querySelector(".b-xpopup__header-caption");
  assert.equal(caption.textContent, "<b>Delete</b>");
  assert.equal(caption.querySelector("b"), null);
  doc.querySelector(".b-xpopup-confirm__cancel").click();
  assert.equal(await p, false);
  await wait(0);

  const p2 = window.XPopup.alert({
    titleHtml: "<b>Notice</b>",
    message: "Raw title allowed explicitly",
    boxAnimation: false,
    bgAnimation: false,
  });
  await wait(0);
  assert.equal(
    doc.querySelector(".b-xpopup__header-caption b").textContent,
    "Notice",
  );
  doc.querySelector(".b-xpopup-confirm__ok").click();
  assert.equal(await p2, true);
  window.close();
});

test("lang:auto tries all candidates before falling back to ru", () => {
  const { window } = createEnv({ scripts: CORE_SCRIPTS });
  const api = window.XPopup;
  window.document.documentElement.lang = "xx-YY";
  Object.defineProperty(window.navigator, "language", {
    value: "en-US",
    configurable: true,
  });
  assert.equal(api.resolveLang("auto"), "en");
  window.close();
});

test("background inert is applied after load and not during delayed loading", async () => {
  const { window } = createEnv({
    body: '<main id="page-bg">Background</main><div id="delayed-bg" style="display:none"><p>Delayed</p></div>',
  });
  const doc = window.document;
  const page = doc.getElementById("page-bg");
  window.XPopup.open({
    type: "inline",
    content: "#delayed-bg",
    minLoadingTimeout: 60,
    boxAnimation: false,
    bgAnimation: false,
  });
  assert.equal(page.hasAttribute("inert"), false);
  await wait(90);
  assert.equal(page.hasAttribute("inert"), true);
  window.XPopup.close();
  assert.equal(page.hasAttribute("inert"), false);
  window.close();
});

test("imageThumbnails can be toggled with update() and prefers data-src preview", async () => {
  const { window, $ } = createEnv({
    body: `
      <div id="gallery">
        <a href="/full1.jpg" rel="xbox[t2]" class="b-xpopup-gallery" title="One"><img src="placeholder.gif" data-src="/lazy-thumb1.jpg"></a>
        <a href="/full2.jpg" rel="xbox[t2]" class="b-xpopup-gallery" title="Two">2</a>
      </div>
    `,
  });
  const { winData } = openGallery($, window, { imageThumbnails: true });
  const doc = window.document;
  const strip = doc.querySelector(".b-xpopup-image__thumbs");
  assert.ok(strip);
  assert.ok(
    strip
      .querySelector(".b-xpopup-image__thumb img")
      .getAttribute("src")
      .endsWith("/lazy-thumb1.jpg"),
  );

  window.XPopup.update({ imageThumbnails: false }, winData.id);
  assert.equal(doc.querySelector(".b-xpopup-image__thumbs"), null);
  assert.equal(doc.querySelector(".b-xpopup_has-thumbs_true"), null);

  window.XPopup.update({ imageThumbnails: true }, winData.id);
  assert.ok(doc.querySelector(".b-xpopup-image__thumbs"));
  window.XPopup.close();
  window.close();
});

test("RTL CSS aligns content to the right despite skin defaults", () => {
  const css = fs.readFileSync(path.join(ROOT, "src", "css", "xpopup.css"), "utf8");
  assert.match(
    css,
    /\.b-xpopup\[dir="rtl"\] \.b-xpopup__content-container[\s\S]*text-align: right/,
  );
});

test("position drawer works with image content too", () => {
  const { window } = createEnv({
    body: '<a id="drawer-image-trigger" href="/photo.jpg">Open</a>',
  });
  const trigger = window.document.getElementById("drawer-image-trigger");
  window.XPopup.open(
    {
      type: "image",
      content: "/photo.jpg",
      position: "left",
      width: 320,
      boxAnimation: false,
      bgAnimation: false,
      resizeAnimation: false,
    },
    trigger,
  );
  const winData = window.XPopup.getStorage().getCurrentWindow();
  if (winData && winData.$img) finishImageLoad(window, winData);
  const box = window.document.querySelector(".b-xpopup__box");
  const container = box.querySelector(".b-xpopup__content-container");
  assert.ok(box.classList.contains("b-xpopup_position_left"));
  assert.equal(container.style.width, "320px");
  window.XPopup.close();
  window.close();
});

test("resizeAnimation uses softer ease-in-out when shrinking height", () => {
  const { window, $ } = createEnv({
    body: `<div id="pop-resize-shrink" style="display:none">Old</div>`,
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
    !!window.document.querySelector(".b-xpopup__content .shrink-new");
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
      return hasNewContent() ? 140 : 180;
    }
    return originalOuterHeight.apply(this, args);
  };

  try {
    window.XPopup.open({
      type: "inline",
      content: "#pop-resize-shrink",
      headerCaption: "Old",
      boxAnimation: false,
      bgAnimation: false,
    });
    const container = window.document.querySelector(
      ".b-xpopup__content-container",
    );
    const rectFor = (isNew) => ({
      width: 320,
      height: isNew ? 140 : 180,
      top: isNew ? (window.innerHeight - 140) / 2 : (window.innerHeight - 180) / 2,
      left: 0,
      right: 320,
      bottom: 0,
    });
    container.getBoundingClientRect = () => rectFor(hasNewContent());
    window.XPopup.update({ html: '<div class="shrink-new">New</div>' });

    assert.equal(containerCalls().length, 1);
    const animation = containerCalls()[0];
    assert.equal(animation.timing.easing, "cubic-bezier(0.4, 0, 0.2, 1)");
    assert.equal(animation.keyframes[0].height, "180px");
    assert.equal(animation.keyframes[1].height, "140px");
    window.XPopup.close();
  } finally {
    $.fn.css = originalCss;
    $.fn.outerHeight = originalOuterHeight;
    if (window.XPopup.isOpen()) {
      window.XPopup.close();
    }
  }
});

test("resizeAnimation skips large height jumps and out-of-viewport windows", () => {
  function countContainerAnimations({ oldH, newH, oldTop, newTop }) {
    const { window, $ } = createEnv({
      body: `<div id="pop-resize-skip" style="display:none">Old</div>`,
    });
    const calls = stubAnimations(window, {
      finish: () => new Promise(() => {}),
    });
    const originalCss = $.fn.css;
    const originalOuterHeight = $.fn.outerHeight;
    const hasNewContent = () =>
      !!window.document.querySelector(".b-xpopup__content .resize-skip-new");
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
        return hasNewContent() ? newH : oldH;
      }
      return originalOuterHeight.apply(this, args);
    };

    try {
      window.XPopup.open({
        type: "inline",
        content: "#pop-resize-skip",
        headerCaption: "Old",
        boxAnimation: false,
        bgAnimation: false,
      });
      const container = window.document.querySelector(
        ".b-xpopup__content-container",
      );
      container.getBoundingClientRect = () => {
        const isNew = hasNewContent();
        const h = isNew ? newH : oldH;
        const top = isNew ? newTop : oldTop;
        return {
          width: 320,
          height: h,
          top,
          left: 0,
          right: 320,
          bottom: top + h,
        };
      };
      window.XPopup.update({
        html: '<div class="resize-skip-new">New</div>',
      });
      return calls.filter((c) =>
        c.target.classList.contains("b-xpopup__content-container"),
      ).length;
    } finally {
      $.fn.css = originalCss;
      $.fn.outerHeight = originalOuterHeight;
      if (window.XPopup.isOpen()) {
        window.XPopup.close();
      }
      window.close();
    }
  }

  // Разница высот 280px > 10% viewport (76.8px) — без анимации
  assert.equal(
    countContainerAnimations({
      oldH: 120,
      newH: 400,
      oldTop: 324,
      newTop: 184,
    }),
    0,
  );
  // Старое окно выходит за пределы viewport (bottom 900 > 768)
  assert.equal(
    countContainerAnimations({
      oldH: 900,
      newH: 120,
      oldTop: 0,
      newTop: 324,
    }),
    0,
  );
  // Новое окно выходит за пределы viewport
  assert.equal(
    countContainerAnimations({
      oldH: 120,
      newH: 900,
      oldTop: 324,
      newTop: 0,
    }),
    0,
  );
  // Небольшое изменение в пределах viewport — анимируется
  assert.equal(
    countContainerAnimations({
      oldH: 120,
      newH: 170,
      oldTop: 324,
      newTop: 299,
    }),
    1,
  );
});
