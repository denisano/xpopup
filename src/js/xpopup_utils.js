/**
 * XpopupUtils — утилиты для xpopup
 *
 * Не зависит от xpopupApi, только от jQuery.
 * Используется через XPopup.getUtils().
 */
(function ($) {
  const xpopupApi = globalThis.XPopup;

  class XpopupUtils {
    /**
     * Parse a JSON response.
     *
     * The result is either the JSON object, or an object with 'status' 0 and 'data' an error message.
     *
     * ОБНОВЛЕНИЕ: убран небезопасный eval, заменён на JSON.parse с try...catch.
     * Параметр useEval сохранён для обратной совместимости, но игнорируется.
     *
     * @param String data
     * @param Bool|null useEval
     * @return Object
     */
    parseJson(data, useEval) {
      if (data === null || data === undefined) {
        return null;
      }

      if (typeof data !== "string") {
        return data;
      }

      const trimmedData = data.trim();

      if (
        trimmedData.substring(0, 1) !== "{" &&
        trimmedData.substring(0, 1) !== "["
      ) {
        return data;
      }

      try {
        return JSON.parse(trimmedData);
      } catch (e) {
        if (xpopupApi && xpopupApi.isDebug()) {
          console.warn(
            "XpopupUtils.parseJson: Failed to parse JSON",
            e.message,
            "Data:",
            trimmedData.substring(0, 100),
          );
        }
        return { status: 0, data: e.message };
      }
    }

    /**
     * Формирует объект с data-параметрами ajax-запроса,
     * переданных для текущего окна в виде data-post="param1=value1&param2=value2.."
     *
     * @param  object el
     * @return object
     */
    extractDataPostParams(el) {
      const fromDataPost = {};

      if (el) {
        const dataPost = $(el).data("post");
        if (typeof dataPost === "string" && dataPost) {
          const safeDecode = function (value) {
            try {
              return decodeURIComponent(value);
            } catch (e) {
              return value;
            }
          };
          dataPost.replace(/([^=&]+)=([^&]*)/g, function (m, key, value) {
            fromDataPost[safeDecode($.trim(key))] = safeDecode(
              $.trim(value),
            );
          });
        }
      }
      return fromDataPost;
    }

    /**
     * Возвращает ссылку на history api.
     */
    getHistoryApi() {
      return window.history;
    }

    /**
     * Определяет платформу по данным браузера.
     * Возвращает: ios, android, windows, linux, macos или other.
     *
     * iPadOS 13+ может представляться как Macintosh/MacIntel, поэтому
     * учитываем наличие нескольких touch-точек. Android проверяем раньше
     * Linux, так как в его User Agent обычно есть слово Linux.
     */
    getPlatform() {
      const nav = typeof navigator !== "undefined" ? navigator : {};
      const ua = String(nav.userAgent || "").toLowerCase();
      const platform = String(nav.platform || "").toLowerCase();
      const uaDataPlatform = String(
        (nav.userAgentData && nav.userAgentData.platform) || "",
      ).toLowerCase();
      const maxTouchPoints = Number(nav.maxTouchPoints) || 0;

      if (
        /iphone|ipad|ipod/.test(ua) ||
        ((platform === "macintel" || /macintosh/.test(ua)) &&
          maxTouchPoints > 1)
      ) {
        return "ios";
      }
      if (/android/.test(ua) || /android/.test(uaDataPlatform)) {
        return "android";
      }
      if (
        /^win/.test(platform) ||
        /windows/.test(ua) ||
        /windows/.test(uaDataPlatform)
      ) {
        return "windows";
      }
      if (
        /mac/.test(platform) ||
        /macintosh|mac os x/.test(ua) ||
        /macos/.test(uaDataPlatform)
      ) {
        return "macos";
      }
      if (
        /linux|x11/.test(platform) ||
        /linux|x11/.test(ua) ||
        /linux/.test(uaDataPlatform)
      ) {
        return "linux";
      }
      return "other";
    }

    /**
     * Возвращает системный скин для текущей платформы (для skin: 'auto').
     */
    getSystemSkin() {
      const map = {
        ios: "ios",
        android: "material3",
        windows: "windows",
        linux: "linux-gnome",
        macos: "macos",
      };
      return map[this.getPlatform()] || "default";
    }

    /**
     * Возвращает true, если системная тема тёмная.
     * Если matchMedia недоступен, считаем тему светлой.
     */
    prefersDarkMode() {
      if (typeof window === "undefined" || !window.matchMedia) {
        return false;
      }
      const mq = window.matchMedia("(prefers-color-scheme: dark)");
      return !!(mq && mq.matches);
    }

    /**
     * Разрешает значение опции darkMode в boolean:
     * 'dark' — тёмный режим, 'auto' — по системной теме,
     * 'light' (и любое другое значение) — светлый.
     */
    resolveDarkMode(darkMode) {
      if (darkMode === "dark") {
        return true;
      }
      if (darkMode === "auto") {
        return this.prefersDarkMode();
      }
      return false;
    }

    /**
     * Разрешает опцию skin в массив имён скинов:
     * заменяет токен 'auto' на системный скин и при тёмном режиме
     * добавляет суффикс '-dark' к основному (первому) скину, если он ещё не тёмный.
     * Возвращает новый массив и не изменяет исходное значение опции.
     */
    resolveSkin(skin, darkMode) {
      const rawSkins = Array.isArray(skin)
        ? skin
        : String(skin === null || skin === undefined ? "" : skin).split(".");
      const skins = rawSkins
        .map((item) => String(item).trim())
        .filter(Boolean)
        .map((item) => (item === "auto" ? this.getSystemSkin() : item));

      if (skins.length === 0) {
        skins.push("default");
      }

      if (this.resolveDarkMode(darkMode)) {
        const hasDarkSkin = skins.some((item) => item.endsWith("-dark"));
        if (!hasDarkSkin) {
          skins[0] = skins[0] + "-dark";
        }
      }

      return skins;
    }

    /**
     * Разрешает направление интерфейса: 'auto' берёт dir у <html>/<body>,
     * иначе 'ltr'/'rtl'.
     */
    resolveDir(dir) {
      if (dir === "ltr" || dir === "rtl") return dir;
      if (typeof document !== "undefined") {
        const html = document.documentElement;
        const body = document.body;
        const raw = String(
          (html && html.getAttribute("dir")) ||
            (body && body.getAttribute("dir")) ||
            "",
        )
          .trim()
          .toLowerCase();
        if (raw === "rtl") return "rtl";
      }
      return "ltr";
    }

    /**
     * Нормализует позицию окна: center | left | right | top | bottom.
     */
    resolvePosition(position) {
      const allowed = ["center", "left", "right", "top", "bottom"];
      const value = String(position || "")
        .trim()
        .toLowerCase();
      return allowed.includes(value) ? value : "center";
    }

    /**
     * Возвращает true, если используется смартфон.
     * Использует комбинацию: User Agent, pointer, touch, ширина экрана.
     *
     * Результат не кэшируем: ширина окна, ориентация и режим эмуляции
     * устройства могут меняться на лету (resize, поворот экрана, DevTools),
     * поэтому при повторном вызове нужно пересчитывать состояние.
     */
    isPhone() {
      const ua = navigator.userAgent || "";
      const isMobileUA = /Mobi|Android|iPhone|iPod/i.test(ua);
      const hasCoarsePointer = !!(
        window.matchMedia && window.matchMedia("(pointer: coarse)").matches
      );
      const hasTouch = "ontouchstart" in window || navigator.maxTouchPoints > 0;
      const smallScreen = window.innerWidth < 480;

      return smallScreen && (hasTouch || hasCoarsePointer || isMobileUA);
    }

    /**
     * Возвращает true, если используется планшет.
     */
    isTablet() {
      const ua = navigator.userAgent || "";
      const isTabletUA =
        /iPad|Tablet|PlayBook/i.test(ua) ||
        (/Android/i.test(ua) && !/Mobi/i.test(ua));
      const hasCoarsePointer = !!(
        window.matchMedia && window.matchMedia("(pointer: coarse)").matches
      );
      const hasTouch = "ontouchstart" in window || navigator.maxTouchPoints > 0;
      const mediumScreen = window.innerWidth >= 480 && window.innerWidth < 1024;

      return mediumScreen && (hasTouch || hasCoarsePointer || isTabletUA);
    }

    /**
     * Возвращает true, если используется десктоп.
     */
    isDesktop() {
      return !this.isPhone() && !this.isTablet();
    }

    /**
     * Возвращает true, если скроллбар накладывается поверх контента
     * (iOS Safari, мобильные браузеры, macOS с трекпадом).
     *
     * Возвращает false, если скроллбар занимает место в ширине
     * (классические десктопные браузеры: Windows Chrome, Firefox).
     */
    isScrollbarOverlay() {
      // Определяем по платформе без создания DOM-узлов и принудительного
      // layout: на iOS, Android и macOS скроллбар накладывается поверх
      // контента, на Windows и Linux занимает место в ширине.
      const platform = this.getPlatform();
      return platform !== "windows" && platform !== "linux";
    }

    /**
     * Возвращает true, если url локальный (относится к текущему сайту).
     *
     * В контексте XSyst используется его собственная реализация
     * (обратная совместимость). Вне XSyst — стандартный URL API.
     *
     * @param url
     *   The URL string to be tested.
     *
     * @return
     *   Boolean true if local, or false if the url may be external or have a scheme.
     *
     * @see https://github.com/jquery/jquery-ui/blob/1.11.4/ui/tabs.js#L58
     */
    urlIsLocal(url) {
      // Режим XSyst: используем его утилиты, если они доступны
      if (
        typeof XSyst !== "undefined" &&
        typeof XSyst.absoluteUrl === "function"
      ) {
        // Always use browser-derived absolute URLs in the comparison, to avoid
        // attempts to break out of the base path using directory traversal.
        var absoluteUrl = XSyst.absoluteUrl(url);

        var protocol = location.protocol;

        // Consider URLs that match this site's base URL but use HTTPS instead of HTTP
        // as local as well.
        if (protocol === "http:" && absoluteUrl.indexOf("https:") === 0) {
          protocol = "https:";
        }
        var baseUrl =
          protocol +
          "//" +
          location.host +
          XSyst.settings.basePath.slice(0, -1);

        // Decoding non-UTF-8 strings may throw an exception.
        try {
          absoluteUrl = decodeURIComponent(absoluteUrl);
        } catch (e) {
          /* оставляем исходное значение */
        }
        try {
          baseUrl = decodeURIComponent(baseUrl);
        } catch (e) {
          /* оставляем исходное значение */
        }

        // The given URL matches the site's base URL, or has a path under the site's
        // base URL.
        return (
          absoluteUrl === baseUrl || absoluteUrl.indexOf(baseUrl + "/") === 0
        );
      }

      // Автономный режим: считаем локальными URL с тем же origin,
      // что и текущая страница (включая относительные пути).
      try {
        const absoluteUrl = new URL(url, document.baseURI);
        return absoluteUrl.origin === location.origin;
      } catch (e) {
        return false;
      }
    }

    /**
     * Преобразует camelCase в dashed-case
     *
     * Пример:
     *  camelToDash('xpopupBoxId') -> xpopup-box-id
     */
    camelToDash(key) {
      return key.replace(/([A-Z])/g, "-$1").toLowerCase();
    }

    /**
     * Преобразует строку в camelCase
     *
     * Пример:
     *   camelize('xpopup-box-id') -> xpopupBoxId
     *   camelize('window_settings_alter', true) -> WindowSettingsAlter
     *   camelize('on_window_settings_alter') -> onWindowSettingsAlter
     */
    camelize(str, uppercaseFirstCharacter = false) {
      if (uppercaseFirstCharacter) {
        str = " " + str;
      }
      return str.replace(/[^a-zA-Z0-9]+(.)/g, (match, chr) => {
        return chr.toUpperCase();
      });
    }

    /**
     * Наипростейший шаблонизатор.
     * Заменяет все переменные вида {varname} значениями из объекта values.
     */
    renderTemplate(template, values) {
      let res = template;
      values = values || {};
      Object.keys(values).forEach((key) => {
        // Экранируем спецсимволы регулярного выражения в имени переменной,
        // а значение подставляем через колбэк, чтобы не интерпретировать
        // спецсимволы replace ($&, $1 и т.п.) в самом значении.
        const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const value = values[key];
        res = res.replace(
          new RegExp("{" + escapedKey + "}", "g"),
          () => (value === undefined || value === null ? "" : String(value)),
        );
      });
      return res;
    }

    /**
     * Выбирает среди всех классов элемента $sourceEl, только те css-классы,
     * которые имеют один из префиксов, перечисленных в массиве classesPrefixes.
     * Если такие найдены, то удаляет эти классы из $targetEl.
     * Если переданы addClasses, то эти классы добавляются в $targetEl.
     * Если $targetEl не передан, то классы удаляются из $sourceEl.
     */
    replaceClassesByPrefixes(
      $sourceEl,
      removeClassesPrefixes,
      addClasses,
      $targetEl,
    ) {
      const removeClasses = this.filterClassesByPrefixes(
        $sourceEl,
        removeClassesPrefixes,
      ).join(" ");
      const $target = $targetEl ? $($targetEl) : $($sourceEl);
      if (removeClasses) {
        $target.removeClass(removeClasses);
      }
      if (addClasses) {
        $target.addClass(addClasses);
      }
    }

    /**
     * Выбирает среди всех классов элемента el, только те, которые имеют один из префиксов,
     * перечисленных в массиве classesPrefixes.
     */
    filterClassesByPrefixes(el, classesPrefixes) {
      if (!el || !classesPrefixes) {
        return [];
      }

      if (typeof classesPrefixes === "string") {
        classesPrefixes = [classesPrefixes];
      }

      // У элемента может не быть атрибута class — тогда .attr() вернёт undefined
      const className = $(el).attr("class") || "";
      const classes = className.split(/\s+/).filter(Boolean);

      const matchedClasses = [];
      for (let i = 0; i < classes.length; i++) {
        const cl = classes[i];
        for (let j = 0; j < classesPrefixes.length; j++) {
          const prefix = classesPrefixes[j];
          if (
            typeof prefix === "string" &&
            prefix &&
            cl.indexOf(prefix) === 0
          ) {
            matchedClasses.push(cl);
            break;
          }
        }
      }

      return matchedClasses;
    }

    /**
     * Формирует объект настроек из data-атрибутов элемента (data-xpopup-*).
     * Используется для триггеров, контента и декларативных опций окна.
     *
     * @param {object} winData данные окна, чей html нужно проанализировать
     * @return {object|null}
     */
    extractContentOptions(winData) {
      let contentOptions = null;

      const content = winData.opts.html;

      if (content) {
        // Контент может прийти в разном виде. Ищем элемент .b-xpopup-data-container
        // (корневой или дочерний), в data-атрибутах которого могут быть настройки окна.
        const $content = $(content);
        let $dataContainer = $content.filter(".b-xpopup-data-container").first();
        if ($dataContainer.length === 0) {
          $dataContainer = $content.find(".b-xpopup-data-container").first();
        }
        if ($dataContainer.length > 0) {
          contentOptions = this.extractDataOptions($dataContainer);
        }

        const headerActionsSelector =
          winData.opts.headerActionsSelector ||
          (contentOptions && contentOptions.headerActionsSelector);
        // Если передан селектор для поиска действий в шапке, найдём такие ссылки.
        if (headerActionsSelector) {
          const $actionsLinks = $content.find(headerActionsSelector);
          const actions = [];
          $actionsLinks.each(function () {
            const $actionLink = $(this);
            const href = $actionLink.attr("href");
            if (!href) {
              return;
            }
            const title = $actionLink.attr("title") || $actionLink.html();
            const action = {
              url: href,
              title: title,
              data: $actionLink.data(),
              classes: $actionLink.attr("class"),
            };
            actions.push(action);
          });
          if (actions.length > 0) {
            contentOptions = contentOptions || {};
            contentOptions.headerActions = actions;
          }
        }
      }

      return contentOptions;
    }

    /**
     * Формирует объект настроек из дата-атрибутов элемента el.
     *
     * @param {object} el элемент, в котором нужно поискать data-xpopup-*
     * @return {object|null}
     */
    extractDataOptions(el, elType) {
      if (typeof el !== "object" || el === null) {
        return null;
      }
      const data = $(el).data();
      if (Object.keys(data).length === 0) {
        return null;
      }

      return this.extractPluginDataOptions(data, "xpopup");
    }

    /**
     * Формирует объект настроек из дата-атрибутов с префиксом prefixToDelete
     * (например, data-xpopup-width). Префикс удаляется из имён свойств;
     * строковые 'true'/'false' преобразуются в Boolean.
     *
     * @param {object} dataObject
     * @param {string} prefixToDelete
     * @return {object}
     */
    extractPluginDataOptions(dataObject, prefixToDelete) {
      if (Object.keys(dataObject).length === 0) {
        return {};
      }

      const o = {};
      const prefixLength = prefixToDelete.length;

      Object.keys(dataObject).forEach((key) => {
        const value = dataObject[key];

        const prefix = key.slice(0, prefixLength);
        if (prefix !== prefixToDelete) {
          return;
        }

        let propName = key.slice(prefixLength);
        propName = propName.charAt(0).toLowerCase() + propName.slice(1);

        if (value === "true" || value === "false") {
          o[propName] = value === "true";
        } else {
          o[propName] = value;
        }
      });

      return o;
    }

    isEmpty(mixedVar) {
      if (
        typeof mixedVar === "undefined" ||
        mixedVar === "" ||
        mixedVar === null ||
        mixedVar === false
      ) {
        return true;
      }
      if (Array.isArray(mixedVar)) {
        return mixedVar.length === 0;
      }
      if (typeof mixedVar === "object") {
        return Object.keys(mixedVar).length === 0;
      }
      return false;
    }
  }

  // Сохраняем класс во внутреннем реестре xpopup (без глобальной переменной).
  xpopupApi._XpopupUtils = XpopupUtils;
})(jQuery);
