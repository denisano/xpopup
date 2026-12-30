(function ($) {
  let _handleSeq = 0;

  /** Возвращает true, если значение id/boxId задано (включая 0). */
  function _hasValue(value) {
    return value !== undefined && value !== null && value !== "";
  }

  /** Сравнивает id, допуская числовое и строковое представление одного значения. */
  function _isSameId(a, b) {
    if (a === b) return true;
    if (a === null || a === undefined || b === null || b === undefined) {
      return false;
    }
    return String(a) === String(b);
  }

  /**
   * Public static functions
   */
  const xpopupApi = new (class XpopupApi {
    /**
     * Public constants
     */
    constructor() {
      this.EVENT_NS = ".xpopup";
      this.EVENT_BOX_NEW_STATUS = "xpopup_box_new_status"; //Смена статуса бокса (opening/opened/closing/closed)
      this.EVENT_BOX_OPEN_BEFORE = "xpopup_box_open_before"; //Перед открытием бокса
      this.EVENT_BOX_OPEN_AFTER = "xpopup_box_open_after"; //После открытия бокса
      this.EVENT_BOX_CLOSE_BEFORE = "xpopup_box_close_before"; //Перед закрытием бокса
      this.EVENT_BOX_CLOSING = "xpopup_box_closing"; //Бокс начал закрываться
      this.EVENT_BOX_CLOSE_AFTER = "xpopup_box_close_after"; //После закрытия бокса (DOM ещё на месте)
      this.EVENT_BOX_CLOSED = "xpopup_box_closed"; //Бокс закрыт и удалён из DOM
      this.EVENT_POPUP_CLOSED = "xpopup_popup_closed"; //Все боксы закрыты
      this.EVENT_WINDOW_SETTINGS_ALTER = "xpopup_window_settings_alter"; //Плагины изменяют опции окна
      this.EVENT_WINDOW_CHANGE_BEFORE = "xpopup_window_change_before"; //Перед изменением контента/опций окна
      this.EVENT_WINDOW_NEW_STATUS = "xpopup_window_new_status"; //Смена статуса окна (loading/ready/error/closing)
      this.EVENT_WINDOW_RENDER_CONTENT_BEFORE =
        "xpopup_window_render_content_before"; //Перед вставкой контента в DOM
      this.EVENT_WINDOW_DISPOSE_BEFORE = "xpopup_window_dispose_before"; //Перед освобождением ресурсов окна
      this.EVENT_WINDOW_DISPOSE_AFTER = "xpopup_window_dispose_after"; //После освобождения ресурсов окна
      this.EVENT_WINDOW_CHANGE_AFTER = "xpopup_window_change_after"; //После изменения контента/опций окна
      this.EVENT_WINDOW_LOADING = "xpopup_window_loading"; //Окно перешло в состояние загрузки
      this.EVENT_WINDOW_READY = "xpopup_window_ready"; //Окно готово (контент отображён)
      this.EVENT_WINDOW_AJAX_SUCCESS = "xpopup_window_ajax_success"; //AJAX-контент успешно загружен
      this.EVENT_WINDOW_AJAX_REQUEST_BEFORE =
        "xpopup_window_ajax_request_before"; //Перед отправкой AJAX-запроса

      // Стек активных контекстов хуков (для getWindowData(true) и
      // безопасных вложенных вызовов pluginInvokeAll).
      this._hookContextStack = [];

      this.CLASS_BOX = "b-xpopup";
      this.CLASS_LOADING = "b-xpopup_status_loading";
      this.CLASS_READY = "b-xpopup_status_ready";

      this.defaults = {
        debug: false, // установить true для отладки
        lang: "ru", // Язык интерфейса: 'ru', 'en', или 'auto' (по <html lang>/navigator.language)
        // Направление интерфейса: 'auto' (по document.dir), 'ltr' или 'rtl'
        dir: "auto",
        // Позиция окна: 'center' (по умолчанию) или drawer-панель у края:
        // 'left' | 'right' | 'top' | 'bottom'
        position: "center",
        // Для drawer-позиций автоматически выбирать выезд с края;
        // false — использовать boxAnimationOpen/boxAnimationClose как есть
        drawerAnimation: true,
        // Имя скина, несколько скинов через точку/массив или 'auto' —
        // автоматический выбор скина под платформу (ios, android -> material3,
        // windows, linux -> linux-gnome, macos, иначе default)
        skin: "default",
        skinMod: "",
        // 'light' — светлая версия скина; 'dark' — тёмная версия скина;
        // 'auto' — по системной теме (prefers-color-scheme: dark),
        // в том числе с живым переключением
        darkMode: "light",
        // Доп. классы через пробел: попадают на корневой бокс окна
        // (используйте в CSS как .b-xpopup.мой-класс)
        extraClass: "",
        // Имя окна: добавляет класс b-xpopup_name_<name>
        // (селектор .b-xpopup.b-xpopup_name_<name>)
        name: "",
        preloader: true,

        // Настройки загрузки
        // loader — тип внешнего лоадера (при первом открытии попапа):
        //   'default'  — стандартный спиннер (через background-image)
        //   'circle'   — вращающийся круг
        //   'line'     — бегущая полоса
        //   'pulse'    — пульсирующая точка
        //   'none'     — без индикации
        //   'my-class' — произвольный CSS-класс для кастомного лоадера
        //   null       — используется 'default'
        loader: null,

        // loaderIn — тип внутреннего лоадера (при загрузке внутри уже открытого окна).
        //   Формат такой же как у loader.
        //   Если null — используется то же значение, что и loader.
        //   Если 'none' — без индикации при обновлении контента.
        loaderIn: null,

        // loaderPlaceholder — CSS-селектор элемента-заглушки.
        //   Если указан, вместо лоадера показывается содержимое этого элемента.
        //   После загрузки контента заглушка заменяется реальным контентом.
        //   Полезно для создания иллюзии мгновенного открытия (skeleton screen).
        loaderPlaceholder: null,

        // Минимальное время (мс), которое попап проведёт в состоянии loading.
        // Если контент загрузился быстрее, статус ready будет отложен до истечения этого времени.
        // Используется для демонстрации лоадеров и skeleton screens.
        minLoadingTimeout: 0, // null — без задержки, число — задержка в мс

        // Если true, галерея работает как карусель (последнее → первое, первое → последнее)
        galleryLoop: true,

        // 'auto' - показывать если share=true, 'always' - всегда, 'none' - никогда
        imageShareAction: "auto",

        // 'auto' - показывать если downloadUrl задан, 'always' - всегда (фолбэк на content), 'none' - никогда
        imageDownloadAction: "auto",

        // Зум изображения: кратность увеличения относительно вписанного размера (2 = 200%, 3 = 300%)
        // false или значение <= 1 — зум отключён
        imageZoomScale: 2,

        // Режим запуска зума:
        // 'click'    — одиночный клик/тап (по умолчанию)
        // 'dblclick' — двойной клик/тап
        // 'none'     — зум полностью отключён, кнопка-лупа не показывается
        imageZoomTrigger: "click",

        // Кнопка-лупа в панели действий изображения: 'auto' - показывать, 'none' - скрыть
        imageZoomAction: "auto",

        // Полоса миниатюр в галерее изображений (опционально, по умолчанию выключена).
        // Источник превью: data-xpopup-thumb -> <img> внутри триггера -> полный src.
        imageThumbnails: false,

        // Анимация бокса (контент + обёртка)
        boxAnimation: true,
        boxAnimationOpen: "fade-in",
        boxAnimationClose: "fade-out",

        // Плавная анимация изменения размеров уже открытого окна
        // (update(), смена опций, переходы по цепочке/«Назад»)
        resizeAnimation: true,

        // Анимация фона (подложка)
        // true — плавный fade, false — мгновенно
        bgAnimation: true,
        bgBlur: false, // Размывать фон при открытии 

        closeOnContentClick: false,
        closeOnBgClick: true,
        closeBtnType: "auto", //'auto','outside','inside','screen','none'
        closeOnEsc: true,
        modal: false,

        // Доступность: удерживать фокус внутри активного диалога (Tab/Shift+Tab),
        // изолировать фон через inert и возвращать фокус на триггер при закрытии.
        focusTrap: true,
        // Куда поставить фокус после открытия: null — на окно (как раньше),
        // CSS-селектор внутри окна, DOM-элемент или false — не перехватывать.
        initialFocus: null,
        restoreFocus: true,

        headerCaption: null,
        headerCaptionIsSelector: false, //Если true, то headerCaption сначала будет рассматриваться как css-селектор элемента, из которого будет взято содержимое для заголовка окна
        headerSubcaption: null,
        headerSticked: false, //Если true, то header окна будет залипать при соприкосновении с верхней границей окна
        headerIconClass: null,
        headerIconUrl: null,
        headerIconLink: null,
        headerHide: false, //true (скрыть шапку), false (не скрывать шапку)
        headerActionsSelector: null,
        headerActions: null,
        headerActionsHide: false, //true (скрыть действия в шапке), false (не скрывать действия в шапке)

        canBeParent: true, //если false, то окно не может быть родителем для других окон (и все окна, открытые из этого окна никак не будут с ним сяязаны и не будут иметь parentId)
        backBtn: false,

        footerActions: null,
        footerActionsHide: null,

        sizeMode: "auto", //'auto', 'strict', 'screen' ('screen' — окно на весь экран без отступов и скруглений)
        responsive: true, //Адаптивный режим (по умолчанию включён). Применяется только на смартфоне (ширина экрана < 480px + mobile UA / touch / coarse pointer), когда sizeMode=='auto' или 'screen'. Действие: окно занимает всю высоту и ширину экрана без отступов и скруглений, контент получает min-height за вычетом шапки и футера. Компактные окна не на всю высоту экрана, которые упираются в боковые края viewport, получают боковые отступы --xpopup__box_side_padding (по умолчанию 8px).
        height: null,
        minHeight: null,
        maxHeight: null,
        width: null,
        minWidth: null,
        maxWidth: null,

        bodyScrollable: false, //разрешить ли прокрутку контента страницы (содержимое body) при открытом popop-окне

        changeUrl: false, //Если true, то при открытии xpopup-окна будет изменяться URL в адресной строке браузера
        changeUrlHistory: false, //Eсли true, то изменения URL будут сохраняться и отслежаваться через history api.

        //Команды, которые будут выполнятся при закрытии окна.
        //Команды можно передавать 3-мя разными вариантами:
        //Вариант 1 - передаем в виде только название комманды
        //  data-xpopup-events-commands = '{box_closed:"reload"}' // При наступлении события 'box_closed' выполнится команда 'reload'
        //Вариант 2 - передаём объект команды
        //  data-xpopup-events-commands = '{box_closed:{command:"FlashMessage", text: "Goodbye!"}}'
        //Вариант 3 - передаём массив объектов команд
        //  data-xpopup-events-commands = "{box_closed: [{'command':'FlashMessage', 'text':'Перезагрузка...'}, {'command':'reload'}] }"
        eventsCommands: null,

        i18n: {
          ru: {
            Label__Close: "Закрыть",
            Label__Actions: "Действия",
            Label__Back: "Назад",
            Label__Download: "Скачать",
            Label__Share: "Поделиться",
            Label__ZoomIn: "Увеличить",
            Label__ZoomOut: "Уменьшить",
            Label__Previous: "Предыдущий",
            Label__Next: "Следующий",
            Label__Window: "Окно",
            Label__Ok: "ОК",
            Label__Cancel: "Отмена",
            Label__Thumbnails: "Миниатюры галереи",
            Label__Slide: "Кадр @number",
            Msg__Failed_to_load_Xurl: "Не удалось загрузить: %url",
            Msg__Content_not_found: "Контент не найден",
            Msg__The_image_Xurl_is_not_available:
              "Изображение %url не доступно",
            Msg__The_content_could_not_be_loaded:
              "Контент не может быть загружен",
            Msg__Error: "Ошибка",
            Msg__Incorrect_data_to_open_the_window:
              "Некорректные данные для открытия окна",
          },
          en: {
            Label__Close: "Close",
            Label__Actions: "Actions",
            Label__Back: "Back",
            Label__Download: "Download",
            Label__Share: "Share",
            Label__ZoomIn: "Zoom in",
            Label__ZoomOut: "Zoom out",
            Label__Previous: "Prev",
            Label__Next: "Next",
            Label__Window: "Window",
            Label__Ok: "OK",
            Label__Cancel: "Cancel",
            Label__Thumbnails: "Gallery thumbnails",
            Label__Slide: "Slide @number",
            Msg__Failed_to_load_Xurl: "Failed to load: %url",
            Msg__Content_not_found: "Content not found",
            Msg__The_image_Xurl_is_not_available:
              "The image %url is not available",
            Msg__The_content_could_not_be_loaded:
              "The content could not be loaded",
            Msg__Error: "Error",
            Msg__Incorrect_data_to_open_the_window:
              "Incorrect data to open the window",
          },
        },
      };
    }

    /**
     * Translate strings to the current language.
     *
     * Supports three styles of placeholders:
     * - !variable: inserted as-is (raw HTML)
     * - @variable: escaped (safe for HTML)
     * - %variable: escaped and wrapped in <em> for emphasis
     *
     * Примеры:
     *
     * ```javascript
     *  const errMsg = xpopupApi.t(
     *       "Msg__The_image_Xurl_is_not_available",
     *       { url: winData.opts.content },
     *       winData,
     *     );
     *  const labelShare = xpopupApi.t(
     *       "Label__Share",
     *       null,
     *       winData,
     *     );
     *  const labelDownload = xpopupApi.t(
     *       "Label__Download",
     *     );
     * ```
     *
     * @param {key} key
     *   The key of string to translate.
     * @param {object} [args={}]
     *   An associative object of replacements.
     * @param {object} [winData=null]
     *   An associative object with winData.
     * @returns {string}
     *   The translated string.
     */
    _normalizeLang(lang) {
      if (!lang || typeof lang !== "string") return "";
      return lang.trim().toLowerCase().replace(/_/g, "-");
    }

    /**
     * Определяет язык интерфейса с учётом 'auto' (<html lang>, navigator.language)
     * и наличия словаря. Возвращает ключ словаря (ru/en/...).
     */
    resolveLang(lang, dictionary) {
      const i18n = dictionary || this.defaults.i18n || {};
      let requested = lang;
      if (!requested || requested === "auto") {
        const candidates = [];
        if (typeof document !== "undefined" && document.documentElement) {
          candidates.push(document.documentElement.lang);
        }
        if (typeof navigator !== "undefined") {
          candidates.push(navigator.language, navigator.userLanguage);
        }
        requested = candidates.find(function (value) {
          return typeof value === "string" && value.trim() !== "";
        });
        requested = requested || "ru";
      }
      const raw = this._normalizeLang(requested);
      const base = raw.split("-")[0];
      if (raw && i18n[raw]) return raw;
      if (base && i18n[base]) return base;
      return i18n.ru ? "ru" : Object.keys(i18n)[0] || "ru";
    }

    /**
     * Добавляет или дополняет словарь локали. Для региональных кодов
     * (например, 'en-US') недостающие ключи наследуются от базового языка.
     */
    addLocale(lang, dict) {
      if (!lang || typeof lang !== "string" || !dict || typeof dict !== "object") {
        return this;
      }
      if (!this.defaults.i18n) this.defaults.i18n = {};
      const code = this._normalizeLang(lang);
      if (!code) return this;
      const base = code.split("-")[0];
      const inherited =
        code !== base && this.defaults.i18n[base]
          ? this.defaults.i18n[base]
          : {};
      this.defaults.i18n[code] = {
        ...inherited,
        ...(this.defaults.i18n[code] || {}),
        ...dict,
      };
      return this;
    }

    getLocales() {
      return Object.keys(this.defaults.i18n || {});
    }

    t(key, args = null, winData = null) {
      const winDataOpts = (winData && winData.opts) || this.defaults;
      const i18n = winDataOpts.i18n || this.defaults.i18n || {};
      const requestedLang = winDataOpts.lang || this.defaults.lang || "ru";
      const langcode = this.resolveLang(requestedLang, i18n);
      const baseCode = langcode.split("-")[0];
      const dictionaries = [
        i18n[langcode],
        baseCode !== langcode ? i18n[baseCode] : null,
        i18n["ru"],
      ].filter(function (dict) {
        return dict && typeof dict === "object";
      });

      // Translate the key of string if a translation exists
      let translated = key;
      for (let i = 0; i < dictionaries.length; i++) {
        if (
          Object.prototype.hasOwnProperty.call(dictionaries[i], key) &&
          dictionaries[i][key] !== undefined
        ) {
          translated = dictionaries[i][key];
          break;
        }
      }

      // If no args, return as-is
      if (!args || Object.keys(args).length === 0) {
        return translated;
      }

      // Process arguments
      const processedArgs = {};
      Object.keys(args).forEach((key) => {
        const value = args[key];
        switch (key[0]) {
          case "!":
            // Pass-through (raw)
            processedArgs[key] = value;
            break;

          case "@":
            // Escaped only (safe for HTML)
            processedArgs[key] = this.escapeHtml(String(value));
            break;

          case "%":
          default:
            if (key[0] !== "%") key = "%" + key;
            // Escaped and wrapped in <em> for emphasis
            processedArgs[key] =
              "<em>" + this.escapeHtml(String(value)) + "</em>";
            break;
        }
      });

      // Replace placeholders
      let result = translated;
      Object.keys(processedArgs).forEach((key) => {
        // Escape special regex characters in the key.
        const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        // Значение подставляем через колбэк, чтобы спецсимволы replace
        // ($&, $1, $`, $' и т.п.) в самом значении не интерпретировались.
        result = result.replace(
          new RegExp(escapedKey, "g"),
          () => processedArgs[key],
        );
      });

      return result;
    }

    isDebug() {
      return this.defaults.debug === true;
    }

    /**
     * Escape HTML special characters.
     *
     * @param {string} text
     * @returns {string}
     */
    escapeHtml(text) {
      if (text === null || text === undefined) return "";

      const map = {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;",
      };
      return String(text).replace(/[&<>"']/g, (m) => map[m]);
    }

    /// PLugin system ///

    /**
     * xpopupApi.setGlobalSettings({
     *  'common': {skin: 'lite'}
     * });
     * xpopupApi.setGlobalSettings({
     *  'content_type.image': {skin: 'default'}
     *  'content_type.ajax': {skin: 'vk'}
     * });
     */
    setGlobalSettings(settings) {
      Object.keys(settings).forEach((pluginName) => {
        const pluginSettings = settings[pluginName];
        if (pluginName === "common") {
          this.defaults = {
            ...this.defaults,
            ...pluginSettings,
          };
        } else {
          const plugin = this.pluginGet(pluginName);
          if (!plugin) {
            if (this.isDebug()) {
              console.warn(
                "XPopup.setGlobalSettings: unknown plugin:",
                pluginName,
              );
            }
            return;
          }
          plugin.defaults = {
            ...plugin.defaults,
            ...pluginSettings,
          };
        }
      });
    }

    registerPlugin(name, plugin) {
      const nameParts = name.split(".");
      if (nameParts.length === 2) {
        plugin.pluginType = nameParts[0];
      } else {
        plugin.pluginType = "custom";
      }
      plugin.pluginName = name;

      // Базовые методы контроллеров/хранилища доступны любому плагину.
      if (!plugin.getBoxCtrl) {
        plugin.getBoxCtrl = function () {
          return xpopupApi;
        };
      }
      if (!plugin.getWindowCtrl) {
        plugin.getWindowCtrl = function () {
          return xpopupApi.getWindowCtrl();
        };
      }
      plugin.getStorage = function () {
        return xpopupApi.getStorage();
      };

      // Возвращает опции переданного окна, опции собираемого окна при
      // вызове getWindowData(true) внутри хука, либо опции текущего окна.
      plugin.getWindowData = function (checkNewData) {
        if (checkNewData && typeof checkNewData === "object") {
          return checkNewData.opts || checkNewData;
        }
        if (checkNewData === true) {
          const ctx = xpopupApi._getActiveHookContext();
          if (ctx && ctx.options) return ctx.options;
        }
        const st = this.getStorage();
        const current = st.getCurrentWindow() || st.getBoxWindow();
        return (current && current.opts) || {};
      };

      this.plugins = this.plugins || {};
      this.plugins[name] = plugin;
    }

    pluginGet(name) {
      if (
        !name ||
        !this.plugins ||
        !Object.prototype.hasOwnProperty.call(this.plugins, name)
      ) {
        return null;
      }
      return this.plugins[name] || null;
    }

    pluginGetContentTypePlugin(contentType) {
      return this.pluginGet("content_type." + contentType);
    }

    pluginInvoke(pluginName, funcName) {
      const p = this.pluginGet(pluginName);
      const args = Array.prototype.slice.call(arguments, 2);

      if (p && typeof p[funcName] === "function") {
        return p[funcName].apply(p, args);
      }
      return null;
    }

    /**
     * Вызывает хук у текущего типа контента и у остальных плагинов.
     *
     * Обработчик получает явный контекст (не зависит от общего состояния
     * плагина, поэтому вложенные вызовы и исключения безопасны):
     *   {
     *     hook: string,          // имя хука, например "window_ready"
     *     data: any,             // payload события (может быть undefined)
     *     options: object|null,  // собираемые опции для "window_settings_alter"
     *     boxId: any,            // id целевого бокса (или null)
     *     winData: object|null,  // данные целевого/текущего окна
     *     elements: object,      // DOM-элементы целевого/активного бокса
     *   }
     *
     * @param {string} hookName
     * @param {*} data
     * @param {{boxId?: any, winData?: object, type?: string, elements?: object}} [context]
     */
    pluginInvokeAll(hookName, data, context) {
      const st = this.getStorage();
      const utils = this.getUtils();
      const ctxInput = context || {};
      const contextBoxId =
        ctxInput.boxId !== undefined && ctxInput.boxId !== null
          ? ctxInput.boxId
          : ctxInput.winData &&
              ctxInput.winData.boxId !== undefined &&
              ctxInput.winData.boxId !== null
            ? ctxInput.winData.boxId
            : undefined;
      const boxWindow =
        contextBoxId !== undefined
          ? st.getBoxWindow(contextBoxId)
          : st.getBoxWindow();
      const winData =
        ctxInput.winData !== undefined
          ? ctxInput.winData
          : (contextBoxId !== undefined
              ? st.getCurrentWindow(contextBoxId)
              : st.getCurrentWindow()) || boxWindow;
      const boxId =
        contextBoxId !== undefined
          ? contextBoxId
          : winData && winData.boxId !== undefined && winData.boxId !== null
            ? winData.boxId
            : null;

      let type = ctxInput.type;
      if (!type) {
        if (
          hookName === "window_settings_alter" &&
          data &&
          typeof data === "object" &&
          data.type
        ) {
          type = data.type;
        } else if (winData && winData.opts && winData.opts.type) {
          type = winData.opts.type;
        } else if (boxWindow && boxWindow.opts && boxWindow.opts.type) {
          type = boxWindow.opts.type;
        }
      }

      const hookCtx = {
        hook: hookName,
        data: data,
        options:
          hookName === "window_settings_alter" && data && typeof data === "object"
            ? data
            : null,
        boxId: boxId,
        winData: winData || null,
        elements:
          ctxInput.elements ||
          (boxId !== null
            ? st.getElements(boxId)
            : winData && winData.boxId !== undefined && winData.boxId !== null
              ? st.getElements(winData.boxId)
              : st.getElements()),
      };

      const handlerName = utils.camelize("on_" + hookName); //window_settings_alter -> onWindowSettingsAlter

      // Сначала выполняем на плагине текущего типа контента.
      if (type) {
        const plugin = this.pluginGetContentTypePlugin(type);
        this._callPluginHook(plugin, handlerName, hookCtx);
      }

      // Затем по остальным активным плагинам (другие content_type не трогаем:
      // их хук относится к окнам их собственного типа).
      Object.keys(this.plugins || {}).forEach((pluginName) => {
        const plugin = this.plugins[pluginName];
        if (!plugin) return;
        if (plugin.pluginType === "content_type") return;
        this._callPluginHook(plugin, handlerName, hookCtx);
      });
    }

    _getActiveHookContext() {
      const stack = this._hookContextStack;
      return stack && stack.length ? stack[stack.length - 1] : null;
    }

    _callPluginHook(plugin, handlerName, hookCtx) {
      if (!plugin || typeof plugin[handlerName] !== "function") return;
      if (!this._hookContextStack) this._hookContextStack = [];
      this._hookContextStack.push(hookCtx);
      try {
        plugin[handlerName].call(plugin, hookCtx);
      } catch (err) {
        // Ошибка одного плагина не должна ломать жизненный цикл окна
        // и обработчики остальных плагинов.
        console.warn(
          "XPopup: plugin hook failed:",
          plugin.pluginName,
          handlerName,
          err,
        );
      } finally {
        this._hookContextStack.pop();
      }
    }

    /// plugin system end ///

    getStorage() {
      if (!this._storageIntance) {
        if (!this._XpopupStorage) {
          throw new Error(
            "XPopup: xpopup_storage.js must be loaded after jquery.xpopup.js",
          );
        }
        this._storageIntance = new this._XpopupStorage();
      }
      return this._storageIntance;
    }

    getBoxCtrl() {
      return this;
    }

    getWindowCtrl() {
      return this.pluginGet("window_ctrl");
    }

    getUtils() {
      if (!this._utilsIntance) {
        if (!this._XpopupUtils) {
          throw new Error(
            "XPopup: xpopup_utils.js must be loaded after jquery.xpopup.js",
          );
        }
        this._utilsIntance = new this._XpopupUtils();
      }
      return this._utilsIntance;
    }

    /**
     * Возвращает boxId бокса, внутри DOM которого находится triggerEl.
     */
    _resolveBoxIdByTrigger(triggerEl) {
      if (!triggerEl) return undefined;
      let el = triggerEl;
      if (el instanceof jQuery) {
        el = el.get(0);
      } else if (typeof el === "string") {
        el = document.querySelector(el);
      }
      if (!el || typeof el.contains !== "function") return undefined;

      const st = this.getStorage();
      const boxes = st._boxes || [];
      for (let i = 0; i < boxes.length; i++) {
        const box = boxes[i];
        const elData = (box && box.elements) || {};
        const boxNode = elData.$box && elData.$box[0];
        const bgNode = elData.$bg && elData.$bg[0];
        if (
          (boxNode && (boxNode === el || boxNode.contains(el))) ||
          (bgNode && (bgNode === el || bgNode.contains(el)))
        ) {
          return box.id;
        }
      }
      return undefined;
    }

    /**
     * Public static methods
     */
    back(options, triggerEl) {
      const st = this.getStorage();
      if (!options || typeof options !== "object") {
        options = {};
      }

      let boxId;
      if (_hasValue(options.boxId) && options.boxId !== "next") {
        boxId = options.boxId;
      } else {
        boxId = this._resolveBoxIdByTrigger(triggerEl);
      }
      if (!_hasValue(boxId)) {
        boxId = st.activeBoxId;
      }

      const winData = st.getCurrentWindow(boxId);
      const parentId = winData ? winData.parentId : undefined;
      if (
        !winData ||
        !_hasValue(parentId) ||
        st.getWindowIndex(parentId, winData.boxId) === -1
      ) {
        if (this.isDebug()) {
          console.warn("XPopup.back(): Parent window id is empty");
        }
        return false;
      }

      // Открываем родительское окно в том же боксе (оно уже есть в стеке).
      this.open({ id: parentId, boxId: winData.boxId });
      return true;
    }

    open(options, triggerEl) {
      const st = this.getStorage();
      const winCtrl = this.getWindowCtrl();

      if (!winCtrl) {
        if (this.isDebug()) {
          console.warn("XPopup.open(): window_ctrl plugin is not registered");
        }
        return null;
      }

      // Новое открытие отменяет отложенное «закрыть всё»
      this._closeAllRequested = false;

      if (this.defaults.debug)
        console.debug(
          "open called, options:",
          options,
          "triggerEl:",
          triggerEl,
        );

      let winData;

      options = options || {};
      const hasNewWindowSource =
        Object.prototype.hasOwnProperty.call(options, "content") ||
        Object.prototype.hasOwnProperty.call(options, "html") ||
        Object.prototype.hasOwnProperty.call(options, "type");
      const hasOptionsId = _hasValue(options.id);

      if (hasOptionsId) {
        // Откроем окно, которое уже есть в кэше (например, для работы кнопки
        // Back). Если явно указан boxId — ищем именно в этом боксе.
        if (
          options.boxId !== undefined &&
          options.boxId !== null &&
          options.boxId !== "" &&
          options.boxId !== "next"
        ) {
          const found = st.findWindow(options.id, options.boxId);
          winData = found ? found.winData : null;
          if (winData) {
            st.activateBox(options.boxId);
          }
        } else if (options.boxId === "next") {
          winData = null;
        } else {
          winData = st.getBoxWindow(options.id);
        }
        if (winData) {
          // Если контент был обновлён программно через update({ html }),
          // сохраняем его. Иначе удаляем результат предыдущего рендера,
          // чтобы сформировать окно заново из источника.
          const overrideOptions = winData.overrideOptions;
          const hasOwn = (obj, key) =>
            !!obj && Object.prototype.hasOwnProperty.call(obj, key);
          const hasOverrideHtml =
            hasOwn(overrideOptions, "html") &&
            overrideOptions.html !== null &&
            overrideOptions.html !== undefined;
          if (hasOverrideHtml) {
            winData.opts.html = overrideOptions.html;
          } else if (
            hasOwn(winData.passedOptions, "html") &&
            winData.passedOptions.html !== null &&
            winData.passedOptions.html !== undefined
          ) {
            // Родительское окно могло быть открыто сразу готовым html.
            // При возврате по «Назад» восстанавливаем его из исходных опций.
            winData.opts.html = winData.passedOptions.html;
          } else if (
            hasOwn(winData.triggerOptions, "html") &&
            winData.triggerOptions.html !== null &&
            winData.triggerOptions.html !== undefined
          ) {
            winData.opts.html = winData.triggerOptions.html;
          } else {
            delete winData.opts.html;
          }
        }
        // Если окна с таким id ещё нет, но переданы content/html/type —
        // создадим новое окно с указанным id (см. ниже). Вызов только с
        // { id } для несуществующего окна по-прежнему считается ошибкой.
      }

      if (!winData && (!hasOptionsId || hasNewWindowSource)) {
        //Добавим данные окна в стэк
        if (triggerEl) {
          //triggerEl должен быть объектом HTMLElement.
          //Проверим, так ли это. При необходимости сделаем преобразование
          if (triggerEl instanceof jQuery) {
            triggerEl = triggerEl.get(0);
          } else if (typeof triggerEl === "string") {
            triggerEl = document.querySelector(triggerEl);
          }
        }
        winData = winCtrl._buildWindowData(options, triggerEl);

        if (!_hasValue(winData.opts.boxId)) {
          st.activateBox();
        } else {
          st.activateBox(winData.opts.boxId);
        }

        st.addWindowToBox(winData);
        if (typeof winCtrl._syncWindowEventCommands === "function") {
          winCtrl._syncWindowEventCommands(winData);
        }
      }

      if (winData) {
        const targetBoxId = winData.boxId;
        //Загрузим и установим активное окно
        //Установим id нового окна.
        //Оно будет использоваться для фоновой загрузки и последующей обработки данных окна.
        st.setBoxNewWindow(winData.id, targetBoxId);
        //Если текущего окна нет, то установим в качестве id текущего окна - id нового.
        //Это означает, что бокс только открывается.
        if (!st.getCurrentWindow(targetBoxId)) {
          st.setCurWindow(winData.id, targetBoxId);
        }

        //Запускаем процесс загрузки данных нового окна
        winCtrl.fetchContent(targetBoxId);

        //разбираемся со старым окном (перенести в колбэк или ивент)
        if (!this.isOpen()) {
          xpopupApi.emit(
            xpopupApi.EVENT_BOX_OPEN_BEFORE,
            undefined,
            { winData: winData, elements: st.getElements(targetBoxId) },
          );
        }
        return winData.id;
      } else {
        const msg = xpopupApi.t(
          "Msg__Incorrect_data_to_open_the_window",
          null,
          winData,
        );
        throw new SyntaxError(msg);
      }
    }

    /**
     * Обновляет опции и/или контент текущего окна либо окна по его id.
     *
     * @param {object} options Новые опции/контент окна:
     *   - content — новый источник контента (селектор inline, URL для ajax/image/iframe)
     *   - html — готовый HTML/DOM/jQuery для немедленного отображения
     *   - любые другие опции окна (headerCaption, skin, width, ...)
     * @param {string|number} [windowId] id окна; если не указан — текущее окно
     * @returns {object|null} обновлённые данные окна (winData) или null
     */
    update(options, windowId, boxId) {
      // Поддерживаем также вызов update(windowId, options)
      if (
        (typeof options === "string" || typeof options === "number") &&
        windowId &&
        typeof windowId === "object"
      ) {
        const tmp = options;
        options = windowId;
        windowId = tmp;
      }

      if (!options || typeof options !== "object") {
        if (this.isDebug()) {
          console.warn("XPopup.update(): options must be an object");
        }
        return null;
      }

      // id и boxId окна не меняются через update(): копируем опции,
      // чтобы не мутировать объект вызывающего кода.
      options = { ...options };
      delete options.id;
      delete options.boxId;
      if (
        Object.prototype.hasOwnProperty.call(options, "html") &&
        (options.html === null || options.html === undefined)
      ) {
        delete options.html;
      }
      if (Object.keys(options).length === 0) {
        return null;
      }

      const st = this.getStorage();
      const winCtrl = this.getWindowCtrl();
      if (!winCtrl || typeof winCtrl.updateWindow !== "function") {
        if (this.isDebug()) {
          console.warn("XPopup.update(): window_ctrl plugin is not registered");
        }
        return null;
      }

      let winData = null;
      if (windowId !== null && windowId !== undefined && windowId !== "") {
        const found = st.findWindow(windowId, boxId);
        winData = found ? found.winData : null;
        if (!winData) {
          if (this.isDebug()) {
            console.warn("XPopup.update(): window not found:", windowId);
          }
          return null;
        }
      } else {
        winData = st.getCurrentWindow();
        if (!winData) {
          if (this.isDebug()) {
            console.warn("XPopup.update(): there is no open window");
          }
          return null;
        }
      }

      return winCtrl.updateWindow(winData, options);
    }

    /**
     * Заменяет массив действий в шапке текущего окна или окна по id.
     * Обёртка над update({ headerActions }); если меню действий было открыто,
     * оно остаётся открытым, а фокус сохраняется на пункте.
     *
     * @param {Array|null} actions новый массив действий (или null/[] чтобы убрать меню)
     * @param {string|number} [windowId] id окна; по умолчанию текущее окно
     * @param {string|number} [boxId] необязательный boxId
     * @returns {object|null} обновлённые данные окна или null
     */
    updateHeaderActions(actions, windowId, boxId) {
      if (!Array.isArray(actions) && actions !== null) {
        if (this.isDebug()) {
          console.warn(
            "XPopup.updateHeaderActions(): actions must be an array or null",
          );
        }
        return null;
      }
      return this.update({ headerActions: actions }, windowId, boxId);
    }

    /**
     * Обновляет один пункт меню действий в шапке (по id пункта или индексу).
     * Патч — объект с новыми полями или функция (item, index) => изменения.
     * Функция может вернуть null, чтобы удалить пункт из меню.
     *
     * @param {string|number} idOrIndex id пункта (поле id) или его индекс в массиве
     * @param {object|function} patch новые поля пункта или функция-патч
     * @param {string|number} [windowId] id окна; по умолчанию текущее окно
     * @param {string|number} [boxId] необязательный boxId
     * @returns {object|null} обновлённые данные окна или null
     */
    updateHeaderAction(idOrIndex, patch, windowId, boxId) {
      if (
        !patch ||
        (typeof patch !== "object" && typeof patch !== "function")
      ) {
        if (this.isDebug()) {
          console.warn(
            "XPopup.updateHeaderAction(): patch must be an object or function",
          );
        }
        return null;
      }

      const st = this.getStorage();
      let winData = null;
      if (windowId !== null && windowId !== undefined && windowId !== "") {
        const found = st.findWindow(windowId, boxId);
        winData = found ? found.winData : null;
      } else {
        winData = st.getCurrentWindow();
      }
      if (!winData || !winData.opts) {
        if (this.isDebug()) {
          console.warn("XPopup.updateHeaderAction(): window not found");
        }
        return null;
      }

      const actions = Array.isArray(winData.opts.headerActions)
        ? winData.opts.headerActions.slice()
        : [];
      let index = -1;

      if (idOrIndex !== undefined && idOrIndex !== null && idOrIndex !== "") {
        index = actions.findIndex(function (item) {
          return (
            item &&
            item.id !== undefined &&
            item.id !== null &&
            String(item.id) === String(idOrIndex)
          );
        });
        if (index === -1) {
          const numericIndex =
            typeof idOrIndex === "number"
              ? idOrIndex
              : /^\d+$/.test(String(idOrIndex).trim())
                ? Number(idOrIndex)
                : NaN;
          if (
            Number.isInteger(numericIndex) &&
            numericIndex >= 0 &&
            numericIndex < actions.length
          ) {
            index = numericIndex;
          }
        }
      }

      if (index === -1) {
        if (this.isDebug()) {
          console.warn(
            "XPopup.updateHeaderAction(): action not found:",
            idOrIndex,
          );
        }
        return null;
      }

      const current = actions[index] || {};
      let changes = null;
      if (typeof patch === "function") {
        changes = patch({ ...current }, index);
      } else {
        changes = patch;
      }

      if (changes === null) {
        actions.splice(index, 1);
      } else if (changes && typeof changes === "object") {
        actions[index] = { ...current, ...changes };
      }

      return this.update({ headerActions: actions }, windowId, boxId);
    }

    /**
     * Возвращает данные текущего активного окна или null.
     */
    getCurrentWindow(boxId) {
      return this.getStorage().getCurrentWindow(boxId);
    }

    /**
     * Возвращает данные окна по id (ищет в активном, а затем в остальных боксах).
     * Необязательный boxId ограничивает поиск указанным боксом.
     */
    getWindow(id, boxId) {
      const found = this.getStorage().findWindow(id, boxId);
      return found ? found.winData : null;
    }

    /**
     * Возвращает массив окон активного бокса (или бокса boxId).
     */
    getWindows(boxId) {
      return this.getStorage().getWindows(boxId);
    }

    closeWindow() {
      this.close("win");
    }

    closeBox() {
      this.close("box");
    }

    /**
     * Без параметров полностью закрывает все открытые боксы.
     * Если options.objType === 'win', то закрывает только текущее окно в текущем боксе.
     * Если options.objType === 'box', то закрывает текущий бокс.
     *
     * Если передан options.objCount,  то будет закрыто не менее options.objCount окон/боксов.
     *
     * Если переадан options.objCount или options.objType, то анимация при закрытии отключается (это временная мера)
     *
     * Примеры:
     *  xpopupApi.close(); закрыть всё
     *  xpopupApi.close({objType:'win'}); //закрыть тек. окно
     *  xpopupApi.close('win'); //закрыть тек. окно
     *  xpopupApi.close({objType:'box'}); //закрыть тек. бокс
     *  xpopupApi.close('box'); //закрыть тек. бокс
     *  xpopupApi.close({objType:'win',objCount:2}); //последовательно закрыть 2 окна
     *  xpopupApi.close({objType:'box',objCount:2}); //последовательно закрыть 2 бокса
     *
     * @param object options
     *   Определяет, что необходимо закрыть
     */
    close(options) {
      if (typeof options === "string") {
        options = { objType: options };
      }

      if (!options) {
        options = {};
      }

      const winCtrl = this.getWindowCtrl();
      if (!winCtrl) {
        if (this.isDebug()) {
          console.warn("XPopup.close(): window_ctrl plugin is not registered");
        }
        return;
      }

      switch (options.objType) {
        case "win":
          // Закрываем только текущее окно с возвратом к родительскому
          // (бокс остаётся открытым). Если окно корневое — закроется бокс.
          winCtrl.closeWindow(options.objCount > 1 ? options.objCount : 1);
          break;
        case "box": {
          // Закрытие выполняется асинхронно (с учётом анимаций),
          // поэтому останавливаемся, когда закрывать уже нечего:
          // close() вернёт false, если бокс уже закрывается.
          const objCount = options.objCount > 1 ? options.objCount : 1;
          for (let i = 0; i < objCount; i++) {
            if (!winCtrl.close()) break;
          }
          break;
        }
        default:
          // Без параметров — закрыть все открытые боксы.
          // Текущий бокс закрывается сразу, а после завершения его закрытия
          // цепочка продолжится (см. _finishClosingCallback в window_ctrl).
          this.requestCloseAll();
          if (!winCtrl.close()) {
            this._closeAllRequested = false;
          }
          break;
      }
    }

    /**
     * Запрашивает закрытие всех открытых боксов (используется close() без параметров).
     */
    requestCloseAll() {
      this._closeAllRequested = true;
    }

    /**
     * Возвращает true, если запрошено закрытие всех боксов,
     * и сбрасывает флаг, когда открытых боксов больше нет.
     *
     * @return {boolean}
     */
    isCloseAllRequested() {
      if (!this._closeAllRequested) return false;
      if (!this.isOpen()) {
        this._closeAllRequested = false;
        return false;
      }
      return true;
    }

    isOpen() {
      return this.getStorage().hasOpenBoxes();
    }

    /**
     * Позволяет добавить команды, которые будут выполняться при наступлении события eventName.
     * Каждый вызов создаёт отдельный обработчик и не затирает предыдущие.
     *
     * @param String eventName
     * @param Array commandsData
     * @param String [owner] внутренний владелец подписки (для очистки через removeEventCommands)
     * @param String|Number [scopeBoxId] выполнять только для событий этого бокса
     * @param String|Number [scopeWindowId] выполнять window-события только для этого окна
     * @return Function функция отписки
     */
    addEventCommands(
      eventName,
      commandsData,
      owner,
      scopeBoxId,
      scopeWindowId,
    ) {
      this._eventCommandsSeq = this._eventCommandsSeq || 0;
      this._eventCommandsOwners = this._eventCommandsOwners || {};

      const hasOwner = _hasValue(owner);
      const ownerKey = hasOwner ? String(owner) : "";
      let ns;
      if (hasOwner && this._eventCommandsOwners[ownerKey]) {
        ns = this._eventCommandsOwners[ownerKey];
      } else {
        ns = "xpopup_cmds_" + ++this._eventCommandsSeq;
        if (hasOwner) {
          this._eventCommandsOwners[ownerKey] = ns;
        }
      }

      const isWindowEvent = /^xpopup_window_/.test(eventName);
      const handler = function (e, api, data, context) {
        if (context && typeof context === "object") {
          const ctxWin = context.winData;
          const ctxBoxId =
            ctxWin && _hasValue(ctxWin.boxId) ? ctxWin.boxId : context.boxId;
          const ctxWindowId = ctxWin ? ctxWin.id : context.windowId;
          if (
            isWindowEvent &&
            _hasValue(scopeWindowId) &&
            _hasValue(ctxWindowId) &&
            String(ctxWindowId) !== String(scopeWindowId)
          ) {
            return;
          }
          if (
            _hasValue(scopeBoxId) &&
            _hasValue(ctxBoxId) &&
            String(ctxBoxId) !== String(scopeBoxId)
          ) {
            return;
          }
        }
        if (typeof XSyst !== "undefined") {
          XSyst.execCommands(commandsData);
        }
      };

      const eventNs = "." + ns;
      $(document).on(eventName + eventNs, handler);
      return function () {
        $(document).off(eventNs, handler);
      };
    }

    /**
     * Удаляет все подписки, зарегистрированные для указанного владельца.
     */
    removeEventCommands(owner) {
      if (!_hasValue(owner) || !this._eventCommandsOwners) return false;
      const ownerKey = String(owner);
      const ns = this._eventCommandsOwners[ownerKey];
      if (!ns) return false;
      $(document).off("." + ns);
      delete this._eventCommandsOwners[ownerKey];
      return true;
    }

    setBoxStatus(newStatus, boxId) {
      const st = this.getStorage();
      const boxData = st.getBox(boxId);
      const el = st.getElements(boxId);

      if (!newStatus || newStatus === boxData.status) {
        return false;
      }

      const oldStatus = boxData.status;
      boxData.status = newStatus;

      if (el.$bg && el.$box) {
        xpopupApi
          .getUtils()
          .replaceClassesByPrefixes(
            el.$box,
            ["b-xpopup_box-status"],
            " b-xpopup_box-status_" + boxData.status,
            el.$boxAndBg,
          );
      }

      this.emit(
        xpopupApi.EVENT_BOX_NEW_STATUS,
        {
          newStatus: boxData.status,
          oldStatus: oldStatus,
        },
        {
          winData: st.getCurrentWindow(boxId !== undefined ? boxId : boxData.id),
          elements: el,
        },
      );

      return true;
    }

    //Events
    callDelayed(actionName, callback, delay) {
      xpopupApi._timers = xpopupApi._timers || {};

      if (xpopupApi._timers[actionName]) {
        clearTimeout(xpopupApi._timers[actionName]);
        delete xpopupApi._timers[actionName];
      }
      xpopupApi._timers[actionName] = setTimeout(function () {
        delete xpopupApi._timers[actionName];
        if (callback) {
          callback();
        }
      }, delay);
    }

    cancelDelayed(actionName) {
      if (!xpopupApi._timers || !xpopupApi._timers[actionName]) return false;
      clearTimeout(xpopupApi._timers[actionName]);
      delete xpopupApi._timers[actionName];
      return true;
    }

    /**
     * Создаёт handle для окна: id/boxId, ready/closed Promise, методы
     * update/close/back/on и доступ к DOM-элементам бокса.
     */
    _createWindowHandle(id, boxId) {
      const api = this;
      const st = this.getStorage();
      const initialBoxId = boxId;
      const ns = ".xpopupHandle" + ++_handleSeq;
      let readySettled = false;
      let closedSettled = false;
      let readyResolve;
      let readyReject;
      let closedResolve;
      let handle = null;

      const ready = new Promise(function (resolve, reject) {
        readyResolve = resolve;
        readyReject = reject;
      });
      // Не даём закрытию до готовности порождать unhandledrejection,
      // если пользователь ждёт только closed.
      ready.catch(function () {});

      const closed = new Promise(function (resolve) {
        closedResolve = resolve;
      });

      const findCurrent = function () {
        return st.findWindow(id, initialBoxId);
      };

      const currentBoxId = function () {
        const found = findCurrent();
        return found ? found.winData.boxId : initialBoxId;
      };

      const matchesContext = function (ctx) {
        if (!ctx || !ctx.winData) return false;
        if (!_isSameId(ctx.winData.id, id)) return false;
        if (
          _hasValue(initialBoxId) &&
          _hasValue(ctx.winData.boxId) &&
          !_isSameId(ctx.winData.boxId, initialBoxId)
        ) {
          return false;
        }
        return true;
      };

      const cleanup = function () {
        $(document).off(ns);
      };

      const markReady = function () {
        if (closedSettled || readySettled) return;
        readySettled = true;
        readyResolve(handle);
      };

      const markClosed = function (reason) {
        if (closedSettled) return;
        closedSettled = true;
        if (!readySettled) {
          readySettled = true;
          readyReject(new Error("XPopup window closed before ready"));
        }
        closedResolve({
          id: id,
          boxId: currentBoxId(),
          reason: reason || "closed",
        });
        cleanup();
      };

      handle = {
        id: id,
        get boxId() {
          return currentBoxId();
        },
        ready: ready,
        closed: closed,
        isOpen: function () {
          return !!findCurrent();
        },
        elements: function () {
          const found = findCurrent();
          return found ? st.getElements(found.winData.boxId) : null;
        },
        update: function (options) {
          if (!findCurrent()) return null;
          return api.update(options, id, currentBoxId());
        },
        close: function () {
          const found = findCurrent();
          if (!found) return false;
          const targetBoxId = found.winData.boxId;
          if (!_isSameId(st.activeBoxId, targetBoxId)) {
            st.activateBox(targetBoxId);
          }
          const current = st.getCurrentWindow(targetBoxId);
          if (current && _isSameId(current.id, id)) {
            api.closeWindow();
            return true;
          }
          return false;
        },
        back: function () {
          const found = findCurrent();
          if (!found) return false;
          const targetBoxId = found.winData.boxId;
          if (!_isSameId(st.activeBoxId, targetBoxId)) {
            st.activateBox(targetBoxId);
          }
          const current = st.getCurrentWindow(targetBoxId);
          if (current && _isSameId(current.id, id)) {
            return api.back({ boxId: targetBoxId });
          }
          return false;
        },
        on: function (eventName, handler) {
          if (typeof handler !== "function" || !eventName) {
            return function () {};
          }
          const map = {
            ready: api.EVENT_WINDOW_READY,
            closed: api.EVENT_WINDOW_DISPOSE_AFTER,
          };
          const actualName = map[eventName] || eventName;
          const listener = function (e, apiArg, data, ctx) {
            if (matchesContext(ctx)) {
              handler.call(handle, data, ctx);
            }
          };
          $(document).on(actualName + ns, listener);
          return function () {
            $(document).off(actualName + ns, listener);
          };
        },
      };

      $(document).on(api.EVENT_WINDOW_READY + ns, function (e, a, data, ctx) {
        if (matchesContext(ctx)) markReady();
      });
      $(document).on(
        api.EVENT_WINDOW_DISPOSE_AFTER + ns,
        function (e, a, data, ctx) {
          if (matchesContext(ctx)) markClosed("closed");
        },
      );
      $(document).on(api.EVENT_BOX_CLOSED + ns, function (e, a, data, ctx) {
        if (ctx && ctx.winData && _isSameId(ctx.winData.id, id)) {
          markClosed("box_closed");
        }
      });

      const initial = findCurrent();
      if (!initial) {
        markClosed("missing");
      } else {
        const box = st.getBox(initial.winData.boxId);
        if (box && box.windowStatus === "ready") {
          markReady();
        }
      }

      return handle;
    }

    /**
     * Открывает окно и возвращает handle с Promise ready/closed.
     * В отличие от open() (возвращает id), удобен для цепочек await.
     */
    openHandle(options, triggerEl) {
      const id = this.open(options, triggerEl);
      if (id === null || id === undefined) return null;
      const found = this.getStorage().findWindow(id);
      if (!found) return null;
      return this._createWindowHandle(id, found.winData.boxId);
    }

    openAsync(options, triggerEl) {
      try {
        const handle = this.openHandle(options, triggerEl);
        if (!handle) {
          return Promise.reject(
            new Error("XPopup.openAsync: failed to open window"),
          );
        }
        return handle.ready;
      } catch (e) {
        return Promise.reject(e);
      }
    }

    /**
     * Модальный confirm на Promise<boolean>.
     * OK -> true, отмена/Esc/клик по фону/крестик -> false.
     */
    confirm(options) {
      options = options || {};
      const api = this;
      return new Promise(function (resolve) {
        let settled = false;
        const finish = function (value) {
          if (settled) return;
          settled = true;
          resolve(value);
        };
        const tOpts = {
          lang: options.lang || api.defaults.lang || "ru",
          i18n: options.i18n,
        };
        const okText =
          options.confirmText || api.t("Label__Ok", null, { opts: tOpts });
        const cancelText =
          options.cancelText || api.t("Label__Cancel", null, { opts: tOpts });
        const messageHtml =
          options.html !== undefined
            ? String(options.html)
            : api.escapeHtml(
                options.message !== undefined ? String(options.message) : "",
              );
        const content =
          '<div class="b-xpopup-confirm' +
          (options.danger ? " b-xpopup-confirm_danger" : "") +
          '">' +
          '<div class="b-xpopup-confirm__message">' +
          messageHtml +
          "</div>" +
          '<div class="b-xpopup-confirm__actions">' +
          '<button type="button" class="b-xpopup-confirm__btn b-xpopup-confirm__cancel">' +
          api.escapeHtml(cancelText) +
          "</button>" +
          '<button type="button" class="b-xpopup-confirm__btn b-xpopup-confirm__btn_primary b-xpopup-confirm__ok">' +
          api.escapeHtml(okText) +
          "</button>" +
          "</div>" +
          "</div>";

        const openOptions = {
          ...options,
          type: "inline",
          html: content,
          headerCaption: options.title || options.headerCaption || undefined,
          width: options.width || 420,
          initialFocus: options.initialFocus || ".b-xpopup-confirm__cancel",
        };
        delete openOptions.title;
        delete openOptions.message;
        delete openOptions.confirmText;
        delete openOptions.cancelText;
        delete openOptions.danger;
        delete openOptions.content;

        const handle = api.openHandle(openOptions);
        if (!handle) {
          finish(false);
          return;
        }
        handle.ready
          .then(function () {
            const el = handle.elements();
            if (!el || !el.$box) return;
            el.$box
              .find(".b-xpopup-confirm__ok")
              .on("click", function () {
                finish(true);
                handle.close();
              });
            el.$box
              .find(".b-xpopup-confirm__cancel")
              .on("click", function () {
                finish(false);
                handle.close();
              });
          })
          .catch(function () {});
        handle.closed.then(function () {
          finish(false);
        });
      });
    }

    /**
     * Модальный alert на Promise<true>: ждёт OK/закрытия окна.
     */
    alert(options) {
      options = options || {};
      const api = this;
      return new Promise(function (resolve) {
        let settled = false;
        const finish = function (value) {
          if (settled) return;
          settled = true;
          resolve(value);
        };
        const tOpts = {
          lang: options.lang || api.defaults.lang || "ru",
          i18n: options.i18n,
        };
        const okText =
          options.confirmText ||
          options.okText ||
          api.t("Label__Ok", null, { opts: tOpts });
        const messageHtml =
          options.html !== undefined
            ? String(options.html)
            : api.escapeHtml(
                options.message !== undefined ? String(options.message) : "",
              );
        const content =
          '<div class="b-xpopup-confirm' +
          (options.danger ? " b-xpopup-confirm_danger" : "") +
          '">' +
          '<div class="b-xpopup-confirm__message">' +
          messageHtml +
          "</div>" +
          '<div class="b-xpopup-confirm__actions">' +
          '<button type="button" class="b-xpopup-confirm__btn b-xpopup-confirm__btn_primary b-xpopup-confirm__ok">' +
          api.escapeHtml(okText) +
          "</button>" +
          "</div>" +
          "</div>";

        const openOptions = {
          ...options,
          type: "inline",
          html: content,
          headerCaption: options.title || options.headerCaption || undefined,
          width: options.width || 420,
          initialFocus: options.initialFocus || ".b-xpopup-confirm__ok",
        };
        delete openOptions.title;
        delete openOptions.message;
        delete openOptions.confirmText;
        delete openOptions.okText;
        delete openOptions.danger;
        delete openOptions.content;

        const handle = api.openHandle(openOptions);
        if (!handle) {
          finish(true);
          return;
        }
        handle.ready
          .then(function () {
            const el = handle.elements();
            if (!el || !el.$box) return;
            el.$box
              .find(".b-xpopup-confirm__ok")
              .on("click", function () {
                finish(true);
                handle.close();
              });
          })
          .catch(function () {});
        handle.closed.then(function () {
          finish(true);
        });
      });
    }

    emit(eventName, data, context) {
      const hook = eventName.replace(/^xpopup_/, "");

      this.pluginInvokeAll(hook, data, context);

      // data проверяем на undefined, а не на истинность: значения 0/false/""
      // — это валидный payload, и DOM-обработчики должны его получать.
      const args = [this];
      if (data !== undefined) {
        args.push(data);
        if (context) args.push(context);
      } else if (context) {
        args.push(undefined, context);
      }
      $(document).trigger(eventName, args);
    }
  })(); ///xpopupApi end

  // Публичный глобальный объект API. В браузере доступен как XPopup и window.XPopup.
  globalThis.XPopup = xpopupApi;

  let legacyAliasWarned = false;
  function warnLegacyAliasOnce() {
    if (legacyAliasWarned) return;
    legacyAliasWarned = true;
    if (typeof console !== "undefined" && typeof console.warn === "function") {
      console.warn(
        "XPopup: $.xpopup is deprecated and will be removed in a future version. Use XPopup instead.",
      );
    }
  }

  /**
   * @deprecated Используйте XPopup (window.XPopup). Оставлено для обратной совместимости.
   */
  Object.defineProperty($, "xpopup", {
    configurable: true,
    enumerable: true,
    get() {
      warnLegacyAliasOnce();
      return globalThis.XPopup;
    },
    set(value) {
      Object.defineProperty($, "xpopup", {
        configurable: true,
        enumerable: true,
        writable: true,
        value,
      });
    },
  });

  /**
   * jQuery plugin
   *
   * Открывает всплывающее окно jquery.xpopup для отображения изображений
   *
   * @param  object options [description]
   * @return {[type]}         [description]
   */
  $.fn.xbox = function () {
    return $(this).xpopup();
  };

  /**
   * jQuery plugin
   *
   * Открывает всплывающее окно jquery.xpopup
   *
   * @param  object options [description]
   * @return {[type]}         [description]
   */
  $.fn.xpopup = function (options) {
    return $(this)
      .filter(":not(.b-xpopup-action_processed)")
      .addClass("b-xpopup-action_processed")
      .each(function () {
        const triggerEl = this;

        const actionClass = xpopupApi
          .getUtils()
          .filterClassesByPrefixes(triggerEl, "b-xpopup-action_type_")[0];

        return $(this).click(function () {
          let action = null;
          switch (actionClass) {
            case "b-xpopup-action_type_back":
              action = "back";
              break;
            case "b-xpopup-action_type_close":
              action = "close";
              break;
            case "b-xpopup-action_type_open":
            default:
              action = "open";
              break;
          }
          xpopupApi[action](options, triggerEl);
          return false;
        });
      });
  };
})(jQuery);
