(function ($) {
  /**
   * Private module vars
   */
  const xpopupApi = globalThis.XPopup;
  const xpopupUtils = xpopupApi.getUtils();
  const $window = $(window);
  const $document = $(document);
  let _windowSeq = 0; //порядковый номер для генерации уникальных id окон
  let _eventSeq = 0; //уникальный namespace глобальных обработчиков каждого бокса
  let _eventCommandsSeq = 0; //владелец подписок eventsCommands конкретного окна
  let _fetchSeq = 0; //поколение загрузки контента для отсечения устаревших колбэков
  let _dialogTitleSeq = 0; //уникальные id заголовков для aria-labelledby

  // Автоопределяемые изображения открываются в зарезервированном боксе с высоким
  // z-index (см. _buildBoxElements: 1000 + 10 * boxId), чтобы полноэкранная
  // галерея всегда оказывалась поверх остальных попапов. Номер зарезервирован
  // «сверху»: пользовательские боксы (boxId: 1..N или 'next') обычно занимают
  // меньшие номера, поэтому в обычном сценарии коллизий не возникает.
  const IMAGE_BOX_ID = 20;

  // Хелпер отмены WAAPI-анимации определён в xpopup_window_size.js.
  // Нужен при удалении бокса, когда его анимации уже не имеют смысла.
  const { cancelWaapi: _cancelWaapi } = xpopupApi._windowCtrlAnim;

  /** Сравнивает id, допуская числовое и строковое представление одного значения. */
  function _isSameId(a, b) {
    if (a === b) return true;
    if (a === null || a === undefined || b === null || b === undefined) {
      return false;
    }
    return String(a) === String(b);
  }

  function _hasOwn(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  /** Возвращает true, если значение id/boxId задано (включая 0). */
  function _hasValue(value) {
    return value !== undefined && value !== null && value !== "";
  }

  /** Фокусирует элемент, не вызывая прокрутку к нему. */
  function _focusWithoutScroll(el) {
    if (!el || typeof el.focus !== "function" || !el.isConnected) return false;
    try {
      el.focus({ preventScroll: true });
    } catch (e) {
      try {
        el.focus();
      } catch (e2) {
        return false;
      }
    }
    return true;
  }

  const FOCUSABLE_SELECTOR = [
    "a[href]",
    "area[href]",
    "button:not([disabled])",
    "input:not([disabled]):not([type='hidden'])",
    "select:not([disabled])",
    "textarea:not([disabled])",
    "iframe",
    "object",
    "embed",
    "summary",
    "[tabindex]:not([tabindex='-1'])",
    "[contenteditable='true']",
  ].join(",");

  // Запоминаем исходные inert/aria-hidden у элементов фона, чтобы точно
  // восстановить их после закрытия последнего бокса.
  const _inertRecords = new Map();
  let _inertStateSignature = null;

  function _isElementHidden(el) {
    if (!el || !el.isConnected) return true;
    let node = el;
    while (node && node.nodeType === 1) {
      if (node.hidden) return true;
      if (node.getAttribute && node.getAttribute("aria-hidden") === "true") {
        return true;
      }
      if (node.hasAttribute && node.hasAttribute("inert")) return true;
      if (typeof window !== "undefined" && window.getComputedStyle) {
        const style = window.getComputedStyle(node);
        if (
          style &&
          (style.display === "none" || style.visibility === "hidden")
        ) {
          return true;
        }
      }
      node = node.parentElement;
    }
    return false;
  }

  function _getFocusableElements(root) {
    if (!root || typeof root.querySelectorAll !== "function") return [];
    return Array.from(root.querySelectorAll(FOCUSABLE_SELECTOR)).filter(
      function (el) {
        if (!el || el.disabled) return false;
        if (el.tabIndex < 0) return false;
        return !_isElementHidden(el);
      },
    );
  }

  function _setElementInert(el, inert, ariaHidden, records) {
    if (!el || el.nodeType !== 1) return;
    if (!records.has(el)) {
      records.set(el, {
        inert: el.getAttribute("inert"),
        ariaHidden: el.getAttribute("aria-hidden"),
      });
    }
    if (inert) {
      el.setAttribute("inert", "");
    } else if (records.get(el).inert === null) {
      el.removeAttribute("inert");
    } else {
      el.setAttribute("inert", records.get(el).inert);
    }

    if (ariaHidden) {
      el.setAttribute("aria-hidden", "true");
    } else {
      const original = records.get(el).ariaHidden;
      if (original === null) {
        el.removeAttribute("aria-hidden");
      } else {
        el.setAttribute("aria-hidden", original);
      }
    }
  }

  function _restoreInertRecords() {
    _inertRecords.forEach(function (original, el) {
      if (!el) return;
      if (original.inert === null) el.removeAttribute("inert");
      else el.setAttribute("inert", original.inert);

      if (original.ariaHidden === null) el.removeAttribute("aria-hidden");
      else el.setAttribute("aria-hidden", original.ariaHidden);
    });
    _inertRecords.clear();
  }

  // Блокировка прокрутки фона на мобильных (iOS Safari не всегда держит
  // overflow: hidden на body): фиксируем body на текущей позиции скролла.
  let _fixedBodyLock = null;

  function _isTouchBodyLockPlatform() {
    try {
      return xpopupUtils.isPhone() || xpopupUtils.isTablet();
    } catch (e) {
      return false;
    }
  }

  function _syncFixedBodyScrollLock() {
    if (typeof document === "undefined" || !document.documentElement) return;
    const html = document.documentElement;
    const shouldLock =
      html.classList.contains("b-html-xpopup") &&
      !html.classList.contains("b-html-xpopup_scrollable") &&
      _isTouchBodyLockPlatform();

    if (shouldLock && !_fixedBodyLock) {
      const body = document.body;
      const scrollY =
        window.pageYOffset ||
        (html && html.scrollTop) ||
        (body && body.scrollTop) ||
        0;
      _fixedBodyLock = {
        scrollY: scrollY,
        bodyStyle: {
          position: body.style.position,
          top: body.style.top,
          left: body.style.left,
          right: body.style.right,
          width: body.style.width,
          overflow: body.style.overflow,
        },
        htmlOverflow: html.style.overflow,
      };
      body.style.position = "fixed";
      body.style.top = -scrollY + "px";
      body.style.left = "0";
      body.style.right = "0";
      body.style.width = "100%";
      body.style.overflow = "hidden";
      html.style.overflow = "hidden";
    } else if (!shouldLock && _fixedBodyLock) {
      const lock = _fixedBodyLock;
      _fixedBodyLock = null;
      const body = document.body;
      Object.keys(lock.bodyStyle).forEach(function (prop) {
        body.style[prop] = lock.bodyStyle[prop];
      });
      html.style.overflow = lock.htmlOverflow;
      if (lock.scrollY > 0 && typeof window.scrollTo === "function") {
        try {
          window.scrollTo(0, lock.scrollY);
        } catch (e) {
          // ignore
        }
      }
    }
  }

  /**
   * Public functions
   */
  class XpopupWindowCtrl {
    /**
     * Синхронизирует доступное имя диалога (role="dialog") с текущей
     * шапкой/заголовком. Если видимого заголовка нет — использует
     * заголовок изображения/триггера или запасную подпись "Окно".
     */
    _syncDialogAria(winData, el) {
      if (!el || !el.$box || !el.$box.length) return;
      const $box = el.$box;
      const focusTrap =
        !winData || !winData.opts || winData.opts.focusTrap !== false;
      $box.attr("aria-modal", focusTrap ? "true" : "false");
      const $caption = $box.find(".b-xpopup__header-caption").first();
      const captionText = $caption.length
        ? String($caption.text() || "").trim()
        : "";

      if ($caption.length && captionText) {
        let titleId = $caption.attr("id");
        if (!titleId) {
          titleId = "b-xpopup-dialog-title-" + ++_dialogTitleSeq;
          $caption.attr("id", titleId);
        }
        $box.attr("aria-labelledby", titleId);
        $box.removeAttr("aria-label");
        return;
      }

      let label = "";
      const $imageTitle = $box.find(".b-xpopup__image-title").first();
      if ($imageTitle.length) {
        label = String($imageTitle.text() || "").trim();
      }
      if (!label && winData && winData.opts) {
        const caption = winData.opts.headerCaption;
        if (
          typeof caption === "string" &&
          !winData.opts.headerCaptionIsSelector
        ) {
          // headerCaption может содержать HTML — извлекаем только текст.
          const div = document.createElement("div");
          div.innerHTML = caption;
          label = String(div.textContent || "").trim();
        }
      }
      if (!label && winData && winData.triggerEl) {
        const trigger = winData.triggerEl;
        label = String(
          (trigger.getAttribute &&
            (trigger.getAttribute("aria-label") ||
              trigger.getAttribute("title"))) ||
            "",
        ).trim();
      }
      if (!label && winData && winData.opts) {
        label = xpopupApi.t("Label__Window", null, winData);
      }
      $box.removeAttr("aria-labelledby");
      if (label) {
        $box.attr("aria-label", label);
      } else {
        $box.removeAttr("aria-label");
      }
    }

    /**
     * Изолирует фоновое содержимое страницы и неактивные боксы через inert,
     * пока открыт хотя бы один попап. Активный бокс остаётся доступным.
     */
    _syncBackgroundInert() {
      if (typeof document === "undefined" || !document.body) return;

      const st = this.getStorage();
      const boxes = (st.getBoxes ? st.getBoxes() : st._boxes || []).filter(
        function (box) {
          return (
            box &&
            box.elements &&
            box.elements.$box &&
            box.elements.$box.length &&
            box.elements.$box[0] &&
            box.elements.$box[0].isConnected
          );
        },
      );

      if (!boxes.length) {
        if (_inertRecords.size) _restoreInertRecords();
        _inertStateSignature = null;
        return;
      }

      const activeId = st.activeBoxId;
      const signature =
        String(activeId) +
        "|" +
        boxes
          .map(function (box) {
            return String(box.id);
          })
          .sort()
          .join(",");
      if (signature === _inertStateSignature && _inertRecords.size) {
        return;
      }
      _restoreInertRecords();
      _inertStateSignature = signature;
      const popupNodes = new Set();
      const containers = new Set();
      const boxNodes = [];

      boxes.forEach(function (box) {
        const boxEl = box.elements.$box && box.elements.$box[0];
        const bgEl = box.elements.$bg && box.elements.$bg[0];
        if (boxEl) {
          boxNodes.push({ box: box, el: boxEl });
          popupNodes.add(boxEl);
        }
        if (bgEl) popupNodes.add(bgEl);
      });

      // Все предки попапов (до body) — контейнеры, которые нельзя делать inert.
      boxNodes.forEach(function (item) {
        let node = item.el.parentNode;
        while (
          node &&
          node !== document.body &&
          node !== document.documentElement
        ) {
          containers.add(node);
          node = node.parentNode;
        }
      });

      const skipTags = new Set([
        "SCRIPT",
        "STYLE",
        "LINK",
        "TEMPLATE",
        "NOSCRIPT",
        "META",
      ]);

      boxNodes.forEach(function (item) {
        let child = item.el;
        while (child && child !== document.body && child.parentNode) {
          const parent = child.parentNode;
          const siblings = parent.children || [];
          for (let i = 0; i < siblings.length; i++) {
            const sibling = siblings[i];
            if (
              sibling === child ||
              popupNodes.has(sibling) ||
              containers.has(sibling) ||
              skipTags.has(sibling.tagName)
            ) {
              continue;
            }
            const active = document.activeElement;
            const containsActive = !!(
              active &&
              (sibling === active ||
                (sibling.contains && sibling.contains(active)))
            );
            _setElementInert(
              sibling,
              true,
              !containsActive,
              _inertRecords,
            );
          }
          if (parent === document.body) break;
          child = parent;
        }
      });

      // Неактивные независимые боксы также недоступны, пока активен другой.
      boxNodes.forEach(function (item) {
        if (!_isSameId(item.box.id, activeId)) {
          _setElementInert(item.el, true, true, _inertRecords);
        } else {
          _setElementInert(item.el, false, false, _inertRecords);
        }
      });
    }

    _buildBoxElements(winData) {
      const win = this;
      const st = this.getStorage();
      const boxId = winData.boxId;
      const el = st.getElements(boxId);
      el._boxId = boxId;
      let preservedContent = null;

      // Запоминаем элемент, которому вернём фокус после закрытия бокса.
      // Если бокс пересобирается с фокусом внутри, сохраняем прежнюю цель.
      if (!el._returnFocus) {
        const active = document.activeElement;
        if (
          active &&
          active !== document.body &&
          active !== document.documentElement
        ) {
          el._returnFocus = active;
        }
      }

      if (el.$box) {
        // Пересборка уже смонтированного бокса не должна терять его контент
        // и удалять сам бокс из хранилища.
        preservedContent = {
          $content:
            el.$content && el.$content.length ? el.$content.detach() : null,
          $header:
            el.$header && el.$header.length ? el.$header.detach() : null,
          $footer:
            el.$footer && el.$footer.length ? el.$footer.detach() : null,
        };
        this._removeBoxElements(winData, {
          keepBox: true,
          preserveContent: true,
        });
      }

      // Каждый бокс владеет только своими глобальными обработчиками:
      // закрытие одного бокса не должно снимать подписки остальных.
      el._eventNs = ".xpopup_box_" + ++_eventSeq;

      el.$bg = win
        ._getEl("b-xpopup b-xpopup__bg b-xpopup__bg_box-id_" + winData.boxId)
        .attr("aria-hidden", "true");

      el.$box = win
        ._getEl("b-xpopup b-xpopup__box b-xpopup__box_box-id_" + winData.boxId)
        .attr({
          tabindex: -1,
          role: "dialog",
          "aria-modal": "true",
        });

      el.$boxAndBg = el.$box.add(el.$bg);
      el.$container = win._getEl("b-xpopup__content-container", el.$box);
      el.$headerContainer = win._getEl(
        "b-xpopup__header-container",
        el.$container,
      );
      el.$contentContainer = win._getEl("b-xpopup__content", el.$container);
      el.$footerContainer = win._getEl(
        "b-xpopup__footer-container",
        el.$container,
      );

      // ===================================================================
      // СОЗДАНИЕ ЛОАДЕРОВ
      // ===================================================================

      // Определяем тип лоадера
      const loaderType = winData.opts.loader || "pulse";
      const loaderInType = winData.opts.loaderIn || loaderType;

      // Функция для создания элемента спиннера с нужным CSS-классом.
      // Если тип совпадает с одним из встроенных — добавляем префикс 'b-xpopup-loader-spinner_'.
      // Если нет — считаем пользовательским классом и добавляем как есть.
      const makeSpinner = function (type) {
        if (!type || type === "none") return "";
        const builtinTypes = ["default", "circle", "line", "pulse"];
        const cssClass = builtinTypes.includes(type)
          ? "b-xpopup-loader-spinner_" + type
          : type;
        return (
          '<span class="b-xpopup-loader__spinner ' + cssClass + '"></span>'
        );
      };

      // ---- Внешний лоадер (при первом открытии) ----

      if (loaderType !== "none") {
        let loaderHTML = "";

        if (winData.opts.loaderPlaceholder) {
          const $placeholderSource = $(winData.opts.loaderPlaceholder);
          if ($placeholderSource.length) {
            // Безопасно: клонируем DOM-элементы вместо вставки HTML-строки.
            // Клон не наследует обработчики и не дублирует id исходной
            // заглушки (дубли id ломают document.getElementById и aria).
            const $loaderPlaceholder = $(
              '<div class="b-xpopup-loader-placeholder"></div>',
            );
            const $clonedChildren = $placeholderSource.children().clone(false);
            $clonedChildren.find("[id]").removeAttr("id");
            $clonedChildren.filter("[id]").removeAttr("id");
            $loaderPlaceholder.append($clonedChildren);
            loaderHTML = $loaderPlaceholder[0].outerHTML;

            const placeholderSources = [];
            $placeholderSource.each(function () {
              placeholderSources.push({
                el: this,
                display: this.style ? this.style.display : "",
              });
              $(this).hide();
            });
            winData._placeholderSources = placeholderSources;
            winData._placeholderUsed = true;
          } else {
            loaderHTML = makeSpinner(loaderType);
          }
        } else {
          // Обычный спиннер
          loaderHTML = makeSpinner(loaderType);
        }

        el.$loaderOut = $(
          "<div class='b-xpopup-loader b-xpopup-loader_type_out b-xpopup-option_close_on'>" +
            loaderHTML +
            "</div>",
        ).appendTo(el.$bg);
      }

      // ---- Внутренний лоадер (при обновлении контента) ----
      // Не создаём внутренний лоадер, если используется placeholder —
      // placeholder работает только для первого открытия.
      if (loaderInType !== "none" && !winData.opts.loaderPlaceholder) {
        const spinnerHTML = makeSpinner(loaderInType);
        el.$loaderIn = $(
          "<div class='b-xpopup-loader b-xpopup-loader_type_in'>" +
            spinnerHTML +
            "</div>",
        ).appendTo(el.$container);
      }

      // ===================================================================
      // АНИМАЦИЯ
      // ===================================================================

      // Анимация окна
      const $animationTarget =
        winData.opts.type === "image"
          ? null // ещё нет img, добавим в _setContent
          : el.$container;

      if ($animationTarget) {
        $animationTarget.addClass(
          winData.opts.boxAnimation === false
            ? "b-xpopup__box--animation_false"
            : "b-xpopup__box--animation_true",
        );
      }

      // Анимация фона
      el.$bg.addClass(
        winData.opts.bgAnimation === false
          ? "b-xpopup__bg--animation_false"
          : "b-xpopup__bg--animation_true",
      );
      // Размытие фона
      el.$bg.addClass(
        winData.opts.bgBlur === true
          ? "b-xpopup__bg--blur_true"
          : "b-xpopup__bg--blur_false",
      );

      // ===================================================================
      // ГАЛЕРЕЯ (статичные элементы для типа image)
      // ===================================================================
      if (winData.opts.type === "image") {
        // Счётчик изображений (внизу слева, поверх картинки)
        el.$galleryCounter = win._getEl("b-xpopup__gallery-counter", el.$box);
        el.$galleryCounter.hide(); // скрыт по умолчанию, показывается при наличии > 1 изображения в галерее

        // Действия галереи (вверху справа: скачать, zoom)
        el.$imageActions = win._getEl("b-xpopup__image-actions", el.$box);
      }

      // ===================================================================
      // ВСТАВКА В DOM
      // ===================================================================
      el.$boxContainer = $(winData.opts.prependTo || "body");
      el.$boxHtmlContainer = $("html");
      el.$boxAndBg.prependTo(el.$boxContainer);

      // Возвращаем сохранённые шапку/подвал/контент при пересборке бокса.
      if (preservedContent) {
        if (preservedContent.$header) {
          preservedContent.$header.prependTo(el.$headerContainer);
          el.$header = preservedContent.$header;
        }
        if (preservedContent.$footer) {
          preservedContent.$footer.appendTo(el.$footerContainer);
          el.$footer = preservedContent.$footer;
        }
        if (preservedContent.$content) {
          preservedContent.$content.appendTo(el.$contentContainer);
          el.$content = preservedContent.$content;
        }
      }

      // Компенсация ширины скроллбара при блокировке body
      win._applyScrollbarCompensation(el);

      el.$boxContainer.css({
        overflow: "hidden",
      });
      // Класс b-body-xpopup (см. xpopup.css) добавляет контейнеру
      // position: relative и z-index: 1 — создаёт stacking-context, чтобы
      // fixed-бокс гарантированно рисовался поверх контента страницы. Снимается
      // при закрытии последнего бокса в _finishClosingCallback.
      el.$boxContainer.addClass("b-body-xpopup");

      // ===================================================================
      // Z-INDEX
      // Синхронизируем z-index всех боксов в хранилище: активный бокс всегда
      // поверх остальных, независимо от их boxId (см. XpopupStorage.syncBoxZIndexes).
      // ===================================================================
      st.syncBoxZIndexes();

      // ===================================================================
      // ОБРАБОТЧИКИ СОБЫТИЙ
      // ===================================================================
      win._bindEventListeners(winData);
      win._bindThemeChangeListener(winData);

      if (
        typeof window !== "undefined" &&
        window.visualViewport &&
        typeof window.visualViewport.addEventListener === "function"
      ) {
        const vv = window.visualViewport;
        const vvHandler = function () {
          win._scheduleSizeUpdate(el, true);
        };
        vv.addEventListener("resize", vvHandler);
        el._visualViewportHandler = { target: vv, handler: vvHandler };
      }

      win._syncDialogAria(winData, el);

      if (xpopupApi.isDebug())
        console.debug("_buildBoxElements:" + winData.boxId + "/ " + winData.id);
    } //_buildBoxElements

    /**
     * Подписывается на изменение системной темы для текущего бокса.
     * При смене prefers-color-scheme обновляет классы только у окон
     * с darkMode: 'auto', без перезагрузки контента.
     */
    _bindThemeChangeListener(winData) {
      const el = this.getStorage().getElements(winData.boxId);
      if (!el || typeof window === "undefined" || !window.matchMedia) return;

      this._unbindThemeChangeListener(el);

      const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
      if (!mediaQuery) return;

      const boxId = winData.boxId;
      const win = this;
      const handler = function () {
        const st = win.getStorage();
        const currentWin = st.getCurrentWindow(boxId);
        const currentEl = st.getElements(boxId);
        if (
          !currentWin ||
          !currentWin.opts ||
          currentWin.opts.darkMode !== "auto" ||
          !currentEl ||
          !currentEl.$box
        ) {
          return;
        }
        win._applyResolvedSkinOptions(currentWin.opts);
        win._applyBoxOptionClasses(currentWin, currentEl);
      };

      if (typeof mediaQuery.addEventListener === "function") {
        mediaQuery.addEventListener("change", handler);
      } else if (typeof mediaQuery.addListener === "function") {
        mediaQuery.addListener(handler);
      }

      el._themeMediaQuery = mediaQuery;
      el._themeChangeHandler = handler;
    }

    /**
     * Отписывается от изменения системной темы (при удалении бокса).
     */
    _unbindThemeChangeListener(el) {
      if (!el || !el._themeMediaQuery || !el._themeChangeHandler) return;
      const mediaQuery = el._themeMediaQuery;
      const handler = el._themeChangeHandler;
      if (typeof mediaQuery.removeEventListener === "function") {
        mediaQuery.removeEventListener("change", handler);
      } else if (typeof mediaQuery.removeListener === "function") {
        mediaQuery.removeListener(handler);
      }
      el._themeMediaQuery = null;
      el._themeChangeHandler = null;
    }

    _restoreLoaderPlaceholder(winData) {
      if (!winData) return;
      const sources = winData._placeholderSources;
      if (Array.isArray(sources)) {
        sources.forEach(function (item) {
          if (item && item.el && item.el.style) {
            item.el.style.display = item.display || "";
          }
        });
      }
      delete winData._placeholderSources;
      delete winData._placeholderUsed;
    }

    _cleanupBoxElements(winData, el, options) {
      options = options || {};
      if (!el) return;

      if (xpopupApi.isDebug())
        console.debug(
          "_removeBoxElements:" + winData.boxId + "/ " + winData.id,
        );

      this._invalidateFetch(winData);

      // Возвращаем исходную заглушку лоадера на место
      this._restoreLoaderPlaceholder(winData);

      // Отписываемся от системной темы
      this._unbindThemeChangeListener(el);

      // Останавливаем незавершённые анимации этого бокса
      this._cancelResizeAnimation(el);
      _cancelWaapi(el._boxAnim);
      _cancelWaapi(el._bgAnim);
      el._boxAnim = null;
      el._bgAnim = null;

      // Отменяем отложенные кадры, привязанные к этому боксу
      if (el._sizeRaf) {
        cancelAnimationFrame(el._sizeRaf);
        el._sizeRaf = null;
      }
      if (el._scrollRaf) {
        cancelAnimationFrame(el._scrollRaf);
        el._scrollRaf = null;
      }
      el._resizeWindowPending = false;

      // Отписываемся от visualViewport (появление экранной клавиатуры на iOS)
      if (el._visualViewportHandler) {
        const item = el._visualViewportHandler;
        if (item.target && item.target.removeEventListener) {
          item.target.removeEventListener("resize", item.handler);
        }
        el._visualViewportHandler = null;
      }

      // Очищаем нативные touchmove-обработчики (блокировка pull-to-refresh)
      if (el._touchMoveHandlers) {
        Object.keys(el._touchMoveHandlers).forEach(function (key) {
          var item = el._touchMoveHandlers[key];
          if (item && item.element) {
            item.element.removeEventListener("touchmove", item.handler);
          }
        });
        delete el._touchMoveHandlers;
      }

      // Снимаем нативные обработчики зума изображения
      this._destroyImageZoom(el);

      // Вызываем disposeContent для плагина контента (если контент не
      // сохраняется для пересборки бокса)
      if (!options.preserveContent) {
        var plugin = xpopupApi.pluginGetContentTypePlugin(
          winData && winData.opts ? winData.opts.type : undefined,
        );
        if (plugin && typeof plugin.disposeContent === "function") {
          plugin.disposeContent(winData, el);
        }
      }

      // Очищаем ResizeObserver
      if (el._resizeObserver) {
        el._resizeObserver.disconnect();
        el._resizeObserver = null;
      }

      // Снимаем только собственные глобальные обработчики этого бокса.
      if (el._eventNs) {
        $document.add($window).off(el._eventNs);
        el._eventNs = null;
      }
    }

    _removeBoxElements(winData, options) {
      options = options || {};
      const st = xpopupApi.getStorage();
      const el = st.getElements(winData.boxId);

      if (!options.skipCleanup) {
        this._cleanupBoxElements(winData, el, options);
      }

      if (options.keepBox) {
        if (el.$boxAndBg) {
          el.$boxAndBg.remove();
        }
        [
          "$bg",
          "$box",
          "$boxAndBg",
          "$container",
          "$headerContainer",
          "$contentContainer",
          "$footerContainer",
          "$loaderOut",
          "$loaderIn",
          "$closeBtn",
          "$galleryCounter",
          "$imageActions",
          "$header",
          "$footer",
          "$content",
          "$boxContainer",
          "$boxHtmlContainer",
        ].forEach(function (key) {
          el[key] = null;
        });
      } else {
        // Снимаем привязанные к окнам команды после событий закрытия,
        // но до удаления бокса из хранилища.
        this._clearBoxEventCommands(winData.boxId);
        // Удаляем именно этот бокс из хранилища (не обязательно активный)
        st.deleteBox(winData.boxId);
      }
    }

    _bindEventListeners(winData) {
      const st = xpopupApi.getStorage();
      const boxId = winData.boxId;
      const el = st.getElements(boxId);
      const win = xpopupApi.getWindowCtrl();
      const eventNs = (el._eventNs || "") + xpopupApi.EVENT_NS;

      // ===================================================================
      // 1. РЕСАЙЗ ОКНА
      //    Используем requestAnimationFrame для плавности
      // ===================================================================
      $window.on("resize" + eventNs, function () {
        const st = xpopupApi.getStorage();
        const winData = st.getCurrentWindow(boxId);
        if (winData) {
          delete winData._cachedContentSize;
        }

        win._scheduleSizeUpdate(el, true);
      });

      // ===================================================================
      // 2. КЛАВИАТУРА (document)
      //    Esc — закрыть, стрелки — навигация по галерее, Tab — focus-trap
      // ===================================================================
      $document.on("keydown" + eventNs, function (e) {
        const isTab = e.key === "Tab" || e.keyCode === 9;
        if (!isTab) return;

        const st = xpopupApi.getStorage();
        const activeBoxId = st.activeBoxId;
        if (!_isSameId(activeBoxId, boxId)) return;

        const curWinData = st.getCurrentWindow(boxId);
        if (!curWinData || curWinData.opts.focusTrap === false) return;
        const boxEl = el.$box && el.$box[0];
        if (!boxEl) return;

        const focusable = _getFocusableElements(boxEl);
        if (!focusable.length) {
          e.preventDefault();
          _focusWithoutScroll(boxEl);
          return;
        }

        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement;

        if (!active || active === boxEl || !boxEl.contains(active)) {
          e.preventDefault();
          _focusWithoutScroll(e.shiftKey ? last : first);
          return;
        }
        if (e.shiftKey) {
          if (active === first) {
            e.preventDefault();
            _focusWithoutScroll(last);
          }
        } else if (active === last) {
          e.preventDefault();
          _focusWithoutScroll(first);
        }
      });

      $document.on("keyup" + eventNs, function (e) {
        const st = xpopupApi.getStorage();
        if (st.getElements() !== el) return;
        const curWinData = st.getCurrentWindow(boxId);
        const curEl = el;

        // Esc: если изображение увеличено — сначала снимаем зум, иначе закрываем окно
        if (e.keyCode === 27 && curWinData) {
          if (win._isImageZoomed(curEl)) {
            win._resetImageZoom(curEl);
            e.stopImmediatePropagation();
            return false;
          }
          if (curWinData.opts.closeOnEsc) {
            win._closeOnEsc(e, boxId);
            e.stopImmediatePropagation();
            return false;
          }
        }

        // Навигация стрелками нужна только для галереи и без фокуса в поле ввода
        if (e.keyCode !== 37 && e.keyCode !== 39) return;
        const gallery = xpopupApi.pluginGet("gallery");
        if (
          gallery &&
          typeof gallery.handleArrowKey === "function" &&
          gallery.handleArrowKey(e, curEl)
        ) {
          e.stopImmediatePropagation();
          return false;
        }
      });

      // Клавиатурная активация кастомных кнопок (span/div с role="button")
      el.$box.on("keydown" + xpopupApi.EVENT_NS, function (e) {
        if (e.keyCode !== 13 && e.keyCode !== 32) return;
        const target = e.target;
        if (!target || target.isContentEditable) return;
        const tag = target.tagName;
        if (
          tag === "BUTTON" ||
          tag === "INPUT" ||
          tag === "TEXTAREA" ||
          tag === "SELECT"
        ) {
          return;
        }
        if (tag === "A") {
          // Enter на ссылке обрабатывается нативно; Space нужен только
          // для элементов с role="button".
          if (e.keyCode !== 32 || target.getAttribute("role") !== "button") {
            return;
          }
        }
        const $btn = $(target).closest(
          ".b-xpopup__close, .b-xpopup__arrow, .b-xpopup__header-actions-toggler, .b-xpopup-action, [role='button']",
        );
        if (!$btn.length || !el.$box[0].contains($btn[0])) return;
        e.preventDefault();
        if ($btn.hasClass("b-xpopup__close")) {
          win.close();
          return;
        }
        $btn.trigger("click");
      });

      // ===================================================================
      // 3. МЫШЬ: КЛИК ПО БОКСУ / ФОНУ
      //    Определяем, нужно ли закрыть окно при клике
      // ===================================================================
      el.$boxAndBg.on("mousedown" + xpopupApi.EVENT_NS, function (e) {
        // Сохраняем элемент, по которому был mousedown
        // (используется в click для корректного определения цели)
        if (e.which === 1) {
          win._lastMousedownTarget = e.target;
        }
      });

      el.$boxAndBg.on("click" + xpopupApi.EVENT_NS, function (e) {
        // Закрываем меню действий в шапке при клике вне его.
        // Клики внутри меню не закрывают его: пункт может обновить
        // свой текст/состояние после AJAX-запроса.
        if (!$(e.target).closest(".b-xpopup__header-actions").length) {
          const $openTogglers = el.$box.find(
            ".b-xpopup__header-actions-toggler[aria-expanded='true']",
          );
          if ($openTogglers.length) {
            $openTogglers
              .attr("aria-expanded", "false")
              .next(".b-xpopup__header-actions-items")
              .hide();
            el.$box.removeClass("b-xpopup_has-header-actions-open");
          }
        }

        // Проверяем, можно ли закрыть окно
        var clickedElement = win._lastMousedownTarget;
        if (win._checkIfClose(clickedElement)) {
          win.close();
        }
        delete win._lastMousedownTarget;
      });

      // ===================================================================
      // 4. СКРОЛЛ БОКСА — STICKY HEADER
      //    Отслеживаем залипание шапки при прокрутке
      // ===================================================================
      el.$box.on("scroll" + xpopupApi.EVENT_NS, function () {
        // Несколько scroll-событий в одном кадре объединяем в один пересчёт:
        // чтение padding-top и геометрии не должно повторяться на каждый тик.
        if (el._scrollRaf) return;
        el._scrollRaf = requestAnimationFrame(function () {
          el._scrollRaf = null;
          const st = xpopupApi.getStorage();
          if (
            !el.$box ||
            !el.$box[0] ||
            !el.$box[0].isConnected ||
            st.getElements(boxId) !== el
          ) {
            return;
          }

          const boxData = st.getBox(boxId);
          const winData = st.getCurrentWindow(boxId);

          // Открытое меню действий пересчитываем и при прокрутке, в том
          // числе без sticky-шапки (иначе оно может выйти за viewport).
          win._positionHeaderActions(el);

          // Sticky header работает только когда окно готово и опция включена
          if (
            !winData ||
            boxData.windowStatus !== "ready" ||
            !winData.opts.headerSticked
          ) {
            return;
          }

          // Отступ контейнера от верха бокса. Читаем каждый раз, а не кэшируем:
          // скин или sizeMode могли измениться (например, у screen padding равен 0).
          const containerMarginTop =
            parseInt(el.$box.css("padding-top")) || 0;

          var hasStickedClass = el.$headerContainer.hasClass("_sticked");
          var scrollTop = el.$box.scrollTop();

          // Шапка прилипла, когда контейнер прокручен до её обычной позиции
          // (на уровень верхнего отступа бокса). Проверка scrollTop > 0 важна
          // для скинов/режимов без отступа: в самом верху шапка ещё не
          // прилипла, и её скругления должны сохраняться.
          var isSticked = scrollTop > 0 && scrollTop >= containerMarginTop;

          if (hasStickedClass && !isSticked) {
            el.$box.removeClass("b-xpopup_has-sticked");
            el.$headerContainer.removeClass("_sticked");
            el.$container.removeClass("_header-sticked");
          }
          if (!hasStickedClass && isSticked) {
            el.$box.addClass("b-xpopup_has-sticked");
            el.$headerContainer.addClass("_sticked");
            el.$container.addClass("_header-sticked");
          }
        });
      });

      // ===================================================================
      // 5. HOVER ПО КОНТЕЙНЕРУ
      //    Добавляем класс при наведении на содержимое
      // ===================================================================
      el.$container.hover(
        function () {
          el.$box.addClass("b-xpopup_hover_content");
        },
        function () {
          el.$box.removeClass("b-xpopup_hover_content");
        },
      );

      // ===================================================================
      // 7. ZOOM ИЗОБРАЖЕНИЯ
      //    Двойной клик/тап, кнопка-лупа, колесо/pinch, панорамирование
      // ===================================================================
      if (winData.opts.type === "image") {
        win._initImageZoom(el, winData);
      }

      // ===================================================================
      // 8. RESIZE OBSERVER — ОТСЛЕЖИВАНИЕ ИЗМЕНЕНИЯ РАЗМЕРА КОНТЕНТА
      //    Автоматически пересчитывает размеры бокса при изменении контента
      // ===================================================================
      var divElem = el.$contentContainer.get(0);

      if (el._resizeObserver) {
        el._resizeObserver.disconnect();
      }

      el._resizeObserver = new ResizeObserver(function (entries) {
        // Пока для текущего окна грузится новый контент, контейнер держит
        // прежнюю высоту, чтобы окно не схлопывалось. Не пересчитываем
        // размеры по промежуточному пустому состоянию.
        const currentWinData = xpopupApi.getStorage().getCurrentWindow(boxId);
        if (currentWinData && currentWinData._updatingContent) {
          return;
        }

        // Пока окно плавно меняет размер, ширина контента меняется каждый
        // кадр. Не пересчитываем окно по промежуточным размерам — после
        // завершения анимации размеры один раз синхронизируются.
        if (el._resizeAnim) {
          return;
        }

        var newWidth = el.$contentContainer.outerWidth();
        var newHeight = el.$contentContainer.outerHeight();

        // Размер не изменился — пропускаем
        if (
          el._lastContentWidth === newWidth &&
          el._lastContentHeight === newHeight
        ) {
          return;
        }

        el._lastContentWidth = newWidth;
        el._lastContentHeight = newHeight;

        // Пересчёт выполнится в общем кадре с resize окна, без дублирования.
        win._scheduleSizeUpdate(el, false);
      });
      el._resizeObserver.observe(divElem);
    }

    /**
     * Добавляем данные окна в стек открытых окон
     *
     * @param {[type]} options
     *   Содержит исходный объект настроек окна. Передаётся при вызове метода xpopup.open()
     * @param {[type]}
     *   Содержит элемент, являющийся триггером открытия окна. Если в данном элементе
     *   переданы данные через data-xpopup-* отрибуты, то они будут добавлены в результирующий объект настроек
     *   окна
     */
    _buildWindowData(options, triggerEl) {
      const data = {
        triggerEl: triggerEl,
        passedOptions: options || {},
        triggerOptions: xpopupApi.getUtils().extractDataOptions(triggerEl, "trigger"),
      };

      data.autoDetectedOptions = this._autodetectOptions(data);

      const typePlugin = xpopupApi.pluginGet(
        "content_type." + data.autoDetectedOptions.type,
      );
      data.pluginDefaults = (typePlugin && typePlugin.defaults) || {};

      data.opts = {
        ...xpopupApi.defaults,
        ...data.pluginDefaults,
        // ,parentWinOptions
        ...data.autoDetectedOptions,
        ...data.passedOptions,
        // ,data.ajaxResponseOptions
        ...data.triggerOptions,
      };

      data.contentOptions = xpopupApi.getUtils().extractContentOptions(data);

      //Получим результирующие опции для отображения окна
      data.opts = this._buildWindowResultOptions(data);

      //Получим исходные входные данные (для генерации id окна)
      data.initial = {
        ...data.passedOptions,
        ...data.triggerOptions,
      };
      // замена $.type на typeof
      if (!data.initial.content && typeof data.opts.content === "string") {
        data.initial.content = data.opts.content;
      }

      //Сформируем id окна
      if (_hasValue(data.opts.id)) {
        //Было передано, то используем
        data.id = data.opts.id;
      } else {
        //Если не передано, то генерируем сами путём
        let nArgs = 0;
        let nValuesChars = 0;
        let nKeysChars = 0;
        Object.keys(data.initial).forEach(function (key) {
          nArgs++;
          nKeysChars += key.toString().length;
          nValuesChars += data.initial[key]
            ? data.initial[key].toString().length
            : 0;
        });
        data.id =
          "" +
          data.opts.type +
          "-" +
          data.opts.skin +
          "-n" +
          nArgs +
          "-ck" +
          nKeysChars +
          "-cv" +
          nValuesChars +
          // Порядковый номер обязателен: без него два окна с опциями
          // одинаковой длины получают одинаковый id, и второе окно
          // заместит первое в стеке ( parentId становится равным своему id,
          // ломается кнопка «Назад» и цепочки окон).
          "-s" +
          ++_windowSeq;
      }

      return data;
    }

    /**
     * Перестроим результирующий массив исходных данных окна.
     * Это действие необходимо выполнить при получении контента окна,
     * поскольку именно в этот момент производится извлечение настроек окна из его контента.
     *
     * @param  {[type]} winData [description]
     * @return {[type]}         [description]
     */
    _rebuildWindowData(winData) {
      //Получим предварительные опции для отображения окна
      //Это необходимо, чтобы далее проверить winData.opts.html
      winData.opts = this._buildWindowResultOptions(winData);

      winData.contentOptions = xpopupApi.getUtils().extractContentOptions(winData);
      //Получим результирующие опции для отображения окна
      winData.opts = this._buildWindowResultOptions(winData);

      this._syncWindowEventCommands(winData);

      return winData;
    }

    _clearWindowEventCommands(winData) {
      if (!winData || !winData._eventCommandsOwner) return;
      if (typeof xpopupApi.removeEventCommands === "function") {
        xpopupApi.removeEventCommands(winData._eventCommandsOwner);
      }
      winData._eventCommandsOwner = null;
    }

    _clearBoxEventCommands(boxId) {
      const box = this.getStorage().findBoxById(boxId);
      if (!box) return;
      (box.windows || []).forEach((item) => {
        this._clearWindowEventCommands(item);
      });
    }

    /**
     * Синхронизирует обработчики eventsCommands с текущими опциями окна.
     * Подписки принадлежат конкретному окну и привязаны к его боксу/окну,
     * поэтому закрытие другого бокса или обновление опций не затирает и
     * не дублирует команды.
     */
    _syncWindowEventCommands(winData) {
      this._clearWindowEventCommands(winData);
      if (!winData || !winData.opts || !winData.opts.eventsCommands) return;

      const eventsCommands = xpopupUtils.parseJson(
        winData.opts.eventsCommands,
        true,
      );
      // parseJson возвращает {status: 0, data: ...} при ошибке разбора.
      // Такой результат (как и массивы/примитивы) не является картой событий.
      if (
        !eventsCommands ||
        typeof eventsCommands !== "object" ||
        Array.isArray(eventsCommands) ||
        eventsCommands.status === 0
      ) {
        return;
      }

      Object.keys(eventsCommands).forEach((eventName) => {
        let commands = eventsCommands[eventName];
        if (commands === null || commands === undefined) {
          return;
        }
        if (typeof commands === "string") {
          //Пришло что-то типа {box_closed:'reload'}, т.е. commands = просто название комманды.
          //В этом случае нам нужно 'завернуть' её в массив комманд:
          commands = [
            {
              command: commands,
            },
          ];
        } else if (typeof commands === "object") {
          if (Array.isArray(commands)) {
            //Здесь ничего не нужно делать. commands = массив комманд.
          } else {
            //Пришло что-то типа {box_closed:{command:'FlashMessage', text: 'GoodBye!'} }, т.е. commands = просто объект одной комманды.
            //В этом случае нам нужно 'завернуть' её в массив комманд:
            commands = [commands];
          }
        } else {
          return;
        }

        if (!winData._eventCommandsOwner) {
          winData._eventCommandsOwner =
            "window_events_" + ++_eventCommandsSeq;
        }
        xpopupApi.addEventCommands(
          "xpopup_" + eventName,
          commands,
          winData._eventCommandsOwner,
          winData.boxId,
          winData.id,
        );
      });
    }

    /**
     * Вычисляет производные классы скина, skinMod и тёмного режима
     * по исходным опциям o.skin / o.darkMode. Исходные значения не меняются,
     * поэтому разрешение можно безопасно повторять (update, смена темы).
     */
    _applyResolvedSkinOptions(o) {
      const resolvedDarkMode = xpopupUtils.resolveDarkMode(o.darkMode);
      const resolvedSkins = xpopupUtils.resolveSkin(o.skin, o.darkMode);
      const resolvedDir = xpopupUtils.resolveDir(o.dir);
      const resolvedPosition = xpopupUtils.resolvePosition(o.position);

      o.resolvedDarkMode = resolvedDarkMode;
      o.resolvedSkin = resolvedSkins;
      o.resolvedDir = resolvedDir;
      o.resolvedPosition = resolvedPosition;
      o.mainClass =
        " b-xpopup_type_" +
        o.type +
        " b-xpopup_dark-mode_" +
        (resolvedDarkMode ? "true" : "false") +
        " b-xpopup_dir_" +
        resolvedDir +
        " b-xpopup_position_" +
        resolvedPosition;

      o.skinClasses = "";
      resolvedSkins.forEach(function (skin) {
        o.skinClasses += " b-xpopup_skin_" + skin + " ";
      });
      o.mainClass += o.skinClasses;

      // skinMod — модификаторы через точку или массив
      o.skinModClasses = "";
      if (o.skinMod) {
        const skinMods = Array.isArray(o.skinMod)
          ? o.skinMod
          : o.skinMod.split(".");
        skinMods.forEach(function (skinMod) {
          o.skinModClasses += " b-xpopup_skinmod_" + skinMod + " ";
        });
        o.mainClass += " " + o.skinModClasses;
      }

      if (o.name) {
        o.mainClass += " b-xpopup_name_" + o.name;
      }
    }

    /**
     * Формирует результирующий объект настроек для открытия текущего окна.
     * В настоящий момент текущим является окно, данные которого в голове стека.
     *
     * Для формирования результирующего объекта настроек используется следующий алгоритм:
     * - идём от начала стека открытых окон
     * - последовательно склеиваем опции настроек окон, отдавая приоритет последним добавленным окнам
     *
     * @return
     *   Результирующий объект настроек, который можно передавать в XPopupWindow.open()
     */
    _buildWindowResultOptions(windowData) {
      // Всегда создаём новый объект: windowData.opts не должен мутироваться
      // при вычислении производных значений (mainClass, headerActions и т.п.).
      // Слои options собираются в том же порядке приоритета, что и раньше.
      let o = {
        ...(windowData.opts || {}),
        ...(windowData.passedOptions || {}),
        ...(windowData.triggerOptions || {}),
        ...(windowData.ajaxResponseOptions || {}),
        ...(windowData.contentOptions || {}),
        ...(windowData.overrideOptions || {}),
      };

      //modal
      if (o.modal) {
        o.closeOnContentClick = false;
        o.closeOnBgClick = false;
        // o.closeBtnType = 'none';
        o.closeOnEsc = false;
      }

      //Обработаем настройки иконки окна
      const oldHi = o.headerIcon;
      let hi = null;
      if (o["headerIconUrl"]) {
        //Поддержка свойств headerIconUrl и headerIconLink
        hi = "<img src='" + o["headerIconUrl"] + "' />";
      } else if (o["headerIconClass"]) {
        //Поддержка свойств headerIconClass и headerIconLink
        hi = "<i class='" + o["headerIconClass"] + " '></i>";
      }

      if (o["headerIconLink"]) {
        hi =
          "<a href='" +
          o["headerIconLink"] +
          "' target='_blank' >" +
          hi +
          "</a>";
      }
      o.headerIcon = hi || oldHi;

      // замена $.type на typeof
      //Данные для действий в шапке
      if (
        typeof o.headerActions !== "undefined" &&
        typeof o.headerActions === "string"
      ) {
        const trimmedHeaderActions = o.headerActions.trim();
        if (trimmedHeaderActions.length === 0) {
          delete o.headerActions;
        } else {
          const parsedHeaderActions = xpopupUtils.parseJson(
            trimmedHeaderActions,
            true,
          );
          if (Array.isArray(parsedHeaderActions)) {
            o.headerActions = parsedHeaderActions;
          } else {
            delete o.headerActions;
          }
        }
      }
      //Данные для подвала
      if (
        typeof o.footerActions !== "undefined" &&
        typeof o.footerActions === "string"
      ) {
        const trimmedFooterActions = o.footerActions.trim();
        if (trimmedFooterActions.length === 0) {
          delete o.footerActions;
        } else {
          const parsedFooterActions = xpopupUtils.parseJson(
            trimmedFooterActions,
            true,
          );
          if (Array.isArray(parsedFooterActions)) {
            o.footerActions = parsedFooterActions;
          } else {
            delete o.footerActions;
          }
        }
      }

      o.mainClass = " b-xpopup_type_" + o.type;

      // Обработаем настройки скина и установим необходимые классы.
      // Возможна передача нескольких скинов, разделённых '.', либо массивом.
      // Токен 'auto' заменяется на системный скин платформы.
      // Исходные o.skin и o.darkMode не изменяем: 'auto' разрешается при
      // каждой сборке опций (в том числе при смене системной темы и update()).
      this._applyResolvedSkinOptions(o);

      //Дадим возможность плагинам внести свои изменения
      //Например, ajax плагин здесь сможет установить content=$(winData.triggerEl).attr(href);
      xpopupApi.pluginInvokeAll("window_settings_alter", o, {
        winData: windowData,
        type: o.type,
      });

      // Для drawer-позиций автоматическая кнопка закрытия всегда внутри
      // панели, чтобы не оказаться за пределами экрана.
      const resolvedPosition = xpopupUtils.resolvePosition(o.position);
      if (
        resolvedPosition !== "center" &&
        (!o.closeBtnType || o.closeBtnType === "auto")
      ) {
        o.closeBtnType = "inside";
      }

      // Специальный boxId: "next" разрешается один раз при открытии окна.
      // После этого winData.boxId уже хранит конкретный id, поэтому при
      // пересборке опций не даём исходным passedOptions/triggerOptions
      // вернуть маркер и повторно активировать новый бокс.
      if (
        o.boxId === "next" &&
        windowData.boxId !== undefined &&
        windowData.boxId !== null
      ) {
        o.boxId = windowData.boxId;
      }

      return o;
    }

    _autodetectOptions(winData) {
      if (typeof winData.autoDetectedOptions !== "undefined") {
        return winData.autoDetectedOptions;
      }

      const imageRegexp = /\.(gif|png|jp(e|g|eg)|bmp|ico|webp|jxr|svg)(\?.*)?$/i; // name.jpg, name.png?t=34
      const schemaRegexp = /^(\/|http:|https:)/; // http:, https:, /
      const inlineContentRegexp = /^#/; // Селектор inline-контента начинается с #
      const javascriptProtocolRegexp = /^javascript:/; // javascript:void(0) и подобное
      // Относительный путь к файлу: "data/content.php", "./block.html", "../x.html".
      // Не должен совпадать с css-селекторами (".class", "#id") и HTML-строками
      // (в них не бывает "слэша без пробелов и угловых скобок").
      const relativePathRegexp =
        /^(?:\.\.?\/|[^.\s<>"'][^\s<>"']*\/)[^\s<>"']*$/;

      const o = {};

      // Сначала собираем тип и контент из переданных опций
      o.type = winData.triggerOptions ? winData.triggerOptions.type : null;
      o.type =
        o.type || (winData.passedOptions ? winData.passedOptions.type : null);

      o.content = winData.triggerOptions
        ? winData.triggerOptions.content
        : null;
      o.content =
        o.content ||
        (winData.passedOptions ? winData.passedOptions.content : null);

      const triggerBoxId = winData.triggerOptions
        ? winData.triggerOptions.boxId
        : null;
      const passedBoxId = winData.passedOptions
        ? winData.passedOptions.boxId
        : null;
      o.boxId = _hasValue(triggerBoxId)
        ? triggerBoxId
        : _hasValue(passedBoxId)
          ? passedBoxId
          : null;

      // Извлекаем URL из триггера, если контент ещё не задан
      // Это нужно для ВСЕХ типов, включая inline
      if (!o.content && winData.triggerEl) {
        let url = winData.triggerEl.getAttribute("href");

        // Пропускаем javascript: ссылки
        if (url && javascriptProtocolRegexp.test(url)) {
          url = null;
        }

        // Если href не подходит, пробуем src (для изображений)
        if (!url) {
          url = winData.triggerEl.getAttribute("src");
        }

        // Если нашли подходящий URL — используем его
        if (url) {
          o.content = url;
        }
      }

      /// Автоматическое определение типа контента ///

      // Если тип НЕ указан явно — пытаемся определить автоматически
      if (!o.type) {
        if (o.content) {
          // Проверяем, является ли контент изображением
          if (imageRegexp.test(o.content)) {
            o.type = "image";
            o.boxId = IMAGE_BOX_ID; // Зарезервированный бокс поверх остальных
          }
          // Проверяем, является ли это селектором inline-контента
          else if (inlineContentRegexp.test(o.content)) {
            o.type = "inline";
          }
          // Проверяем на schema (http://, https://, /)
          else if (schemaRegexp.test(o.content)) {
            // Локальный URL — загружаем через AJAX
            if (!xpopupUtils.urlIsLocal(o.content)) {
              o.type = "iframe";
            } else {
              o.type = "ajax";
            }
          }
          // Относительный путь к файлу ("data/content.php", "./x.html")
          else if (relativePathRegexp.test(o.content)) {
            o.type = "ajax";
          }
          // Всё остальное считаем inline
          else {
            o.type = "inline";
          }
        } else {
          // Если контент не найден, но есть триггер — пытаемся получить из следующего элемента
          if (winData.triggerEl && winData.triggerEl.nextElementSibling) {
            const nextEl = winData.triggerEl.nextElementSibling;
            if (nextEl.style && nextEl.style.display === "none") {
              // Это скрытый элемент — используем его как inline-контент
              o.type = "inline";
            }
          }
        }
      }

      // Если тип всё ещё не определён — по умолчанию inline
      if (!o.type) {
        o.type = "inline";
      }

      // Для типов, требующих загрузки контента (image, iframe),
      // дополнительно проверяем URL
      if (o.type === "image" || o.type === "iframe") {
        if (!o.content && winData.triggerEl) {
          o.content =
            winData.triggerEl.getAttribute("href") ||
            winData.triggerEl.getAttribute("src");
        }
      }

      return o;
    }

    /**
     * Проверяет, что загрузка всё ещё актуальна: окно не заменено,
     * бокс не закрывается и токен поколения не устарел.
     */
    _isFetchCurrent(winData, token) {
      if (!winData || token === undefined || token === null) return false;
      if (winData._renderToken !== token) return false;

      const st = this.getStorage();
      const box = st.findBoxById(winData.boxId);
      if (!box || box.status === "closing" || box.status === "closed") {
        return false;
      }
      return st.getBoxNewWindow(winData.boxId) === winData;
    }

    /**
     * Отменяет отложенные колбэки загрузки и помечает текущее поколение
     * устаревшим, чтобы запоздалый ответ не отрисовал чужое окно.
     */
    _invalidateFetch(winData) {
      if (!winData) return;
      winData._renderToken = null;
      const id = winData.id;
      if (id !== undefined && id !== null) {
        const boxKey =
          winData.boxId !== undefined && winData.boxId !== null
            ? winData.boxId
            : "active";
        const key = String(boxKey) + ":" + String(id);
        xpopupApi.cancelDelayed("fetchAndBuildContent_" + key);
        xpopupApi.cancelDelayed(
          "XpopupInlineContent._fetchAndBuildContent_" + key,
        );
      }
    }

    /**
     * Начинаем процесс получения данных для отображения в боксе.
     *
     * @param  data [description]
     */
    fetchContent(boxId) {
      const win = this;
      const st = this.getStorage();
      const targetBoxId =
        typeof boxId === "undefined" ? st.activeBoxId : boxId;
      const boxData = st.getBox(targetBoxId);
      const newWinData = st.getBoxNewWindow(targetBoxId);
      const el = st.getElements(targetBoxId);

      if (!newWinData) return;

      const makeContext = function () {
        return { winData: newWinData, elements: el };
      };

      // Отменяем возможные отложенные колбэки прошлой загрузки этого окна
      // и выдаём новому запросу собственный токен актуальности.
      win._invalidateFetch(newWinData);
      const fetchToken = ++_fetchSeq;
      newWinData._renderToken = fetchToken;
      const isFetchCurrent = function () {
        return win._isFetchCurrent(newWinData, fetchToken);
      };
      const successCallback = function (winData, beforeRenderCallback) {
        if (!isFetchCurrent()) return;
        if (beforeRenderCallback) beforeRenderCallback(winData);
        win._renderContent(winData, fetchToken);
      };
      const errorCallback = function (winData, errMsg, beforeRenderCallback) {
        if (!isFetchCurrent()) return;
        if (beforeRenderCallback) beforeRenderCallback(winData);
        win.setWindowStatus("error", errMsg, targetBoxId);
        win._renderContent(winData, fetchToken);
      };

      if (!boxData.status) {
        win._buildBoxElements(newWinData);
        win.getBoxCtrl().setBoxStatus("opening", targetBoxId);
        xpopupApi.emit(
          xpopupApi.EVENT_BOX_OPEN_BEFORE,
          undefined,
          makeContext(),
        );
      }
      win._updateBgAnimation("box-open", el, newWinData);

      // Блокировка прокрутки body
      el.$boxHtmlContainer.addClass("b-html-xpopup");

      if (newWinData.opts.bodyScrollable) {
        el.$boxHtmlContainer.addClass("b-html-xpopup_scrollable");
      } else {
        el.$boxHtmlContainer.removeClass("b-html-xpopup_scrollable");
      }
      _syncFixedBodyScrollLock();

      win.setWindowStatus("loading", null, targetBoxId);
      xpopupApi.emit(
        xpopupApi.EVENT_WINDOW_LOADING,
        undefined,
        makeContext(),
      );

      // Обычное поведение без задержки
      if (newWinData.opts.html) {
        win._renderContent(newWinData, fetchToken);
      } else {
        const plugin = xpopupApi.pluginGetContentTypePlugin(
          newWinData.opts.type,
        );
        if (!plugin || typeof plugin.fetchAndBuildContent !== "function") {
          if (xpopupApi.isDebug()) {
            console.warn(
              "XPopup: unknown content type:",
              newWinData.opts.type,
            );
          }
          win.setWindowStatus(
            "error",
            xpopupApi.t(
              "Msg__Incorrect_data_to_open_the_window",
              null,
              newWinData,
            ),
            targetBoxId,
          );
          win._renderContent(newWinData, fetchToken);
          return;
        }
        plugin.fetchAndBuildContent(
          successCallback,
          errorCallback,
          isFetchCurrent,
          targetBoxId,
        );
      }
    }

    /**
     * Контент окна получен и готов для показа. Произведем обновление окна.
     *
     * @return {[type]}                   [description]
     */
    _renderContent(expectedWinData, expectedToken) {
      const win = this;
      const st = this.getStorage();
      const hintWinData = expectedWinData || st.getBoxNewWindow();
      const boxId = hintWinData ? hintWinData.boxId : st.activeBoxId;
      const oldWinData = st.getCurrentWindow(boxId);
      const newWinData = expectedWinData || st.getBoxNewWindow(boxId);

      if (xpopupApi.isDebug())
        console.debug(
          "_renderContent, boxData.status:",
          st.getBox(boxId).status,
          "newWinData.id:",
          newWinData?.id,
        );

      if (!newWinData) {
        return;
      }

      // Страховка от запоздалых/чужих колбэков загрузки
      if (
        expectedWinData &&
        expectedToken !== undefined &&
        !win._isFetchCurrent(expectedWinData, expectedToken)
      ) {
        return;
      }

      // Обычный рендер
      win._performRender(newWinData, oldWinData);
    }

    /**
     * Выполняет фактический рендер контента (вставка в DOM, обновление шапки, подвала и т.д.).
     * Выделен в отдельный метод для удобства восприятия и отладки
     *
     * @param {object} winData - данные окна для рендера
     */
    _performRender(winData, oldWinData) {
      const win = this;
      const st = this.getStorage();
      let boxId = winData.boxId;
      let el = st.getElements(boxId);
      let boxData = st.getBox(boxId);

      const makeContext = function () {
        return { winData: winData, elements: el };
      };

      xpopupApi.emit(
        xpopupApi.EVENT_WINDOW_RENDER_CONTENT_BEFORE,
        undefined,
        makeContext(),
      );

      // Перестраиваем результирующие опции с учётом контента
      win._rebuildWindowData(winData);

      // Проверка на смену boxId
      if (
        typeof winData.opts.boxId !== "undefined" &&
        !_isSameId(winData.opts.boxId, boxData.id)
      ) {
        const movedFromBoxId = winData.boxId;
        const wasActiveBox = _isSameId(st.activeBoxId, movedFromBoxId);
        const newBoxId =
          winData.opts.boxId === "next"
            ? st.getNextBoxId()
            : winData.opts.boxId;
        st.removeWindowFromBox(winData.id, movedFromBoxId);
        if (wasActiveBox) {
          st.activateBox(newBoxId);
        }
        st.addWindowToBox(winData, newBoxId);
        // Обработчики eventsCommands привязаны к boxId окна, поэтому
        // после переноса в другой бокс их нужно перерегистрировать.
        this._syncWindowEventCommands(winData);

        boxId = winData.boxId;
        boxData = st.getBox(boxId);
        el = st.getElements(boxId);

        if (!boxData.status) {
          win._buildBoxElements(winData);
          win.getBoxCtrl().setBoxStatus("opening", boxId);
          xpopupApi.emit(
            xpopupApi.EVENT_BOX_OPEN_BEFORE,
            undefined,
            makeContext(),
          );
          el = st.getElements(boxId);
        }
      }

      // Переключаем текущее активное окно в целевом боксе
      st.setCurWindow(winData.id, boxId);
      el._boxId = boxId;

      // При смене изображения (или перерисовке окна) сбрасываем зум.
      // Если бокс изначально открывался не с изображением, зум-обработчики
      // могли не создаться — инициализируем их для image-контента.
      if (winData.opts.type === "image") {
        win._resetImageZoom(el);
        if (el.$box && !el._zoom) {
          win._initImageZoom(el, winData);
        }
      }

      // Запоминаем текущий визуальный размер окна до замены контента:
      // от него начнётся плавная анимация в _updateContainerSizes().
      win._captureResizeFrame(winData);

      // Вставка контента
      win._setContent(winData, oldWinData);
      delete winData._updatingContent;
      win._updateBoxSize(el, winData);

      // Показываем бокс — контент готов к отображению
      if (el.$box) {
        el.$box.css("visibility", "visible");
      }

      // контент добавлен в dom-модель, можно запускать анимацию его отображения (если анимация требуется)
      const boxAnimPromise = win._updateBoxAnimation("box-open", el, winData);
      //Если есть анимация открытия бокса, то расчёт позиции outsize closeBtn только после завершения анимации и уточнения размеров окна
      if (boxAnimPromise && winData.opts.closeBtnType === "outside") {
        el.$closeBtn.css({ opacity: "0" }); //необходимо скрыть иконку пока анимация окна не завершится
        boxAnimPromise
          .then(() => {
            if (xpopupApi.getStorage().getElements(boxId) !== el) return;
            win._updateBoxSize(el, winData);
            el.$closeBtn.css({ opacity: "1" }); //анимация окна завершена, размеры определены, теперь иконку можно показывать
          })
          .catch(() => {});
      }

      // Первое открытие бокса
      if (boxData.status !== "opened") {
        if (xpopupApi.isDebug())
          console.debug("_performRender: boxData.status =", boxData.status);

        this.getBoxCtrl().setBoxStatus("opened", boxId);
        xpopupApi.emit(
          xpopupApi.EVENT_BOX_OPEN_AFTER,
          undefined,
          makeContext(),
        );
      }

      // Переводим фокус в окно, чтобы клавиатура/DOM-фокус не оставались
      // на странице под попапом. Если фокус уже внутри (например, в поле
      // формы при обновлении опций) — не перехватываем его.
      if (el.$box && el.$box[0]) {
        const boxEl = el.$box[0];
        const active = document.activeElement;
        if (!active || !boxEl.contains(active)) {
          let target = boxEl;
          const initialFocus = winData.opts.initialFocus;
          if (initialFocus === false) {
            target = null;
          } else if (typeof initialFocus === "string") {
            target =
              (boxEl.querySelector && boxEl.querySelector(initialFocus)) ||
              boxEl;
          } else if (
            initialFocus &&
            typeof initialFocus.focus === "function" &&
            boxEl.contains(initialFocus)
          ) {
            target = initialFocus;
          }
          if (target) _focusWithoutScroll(target);
        }
      }

      win._syncBackgroundInert();

      // Окно полностью готово
      win.setWindowStatus("ready", null, boxId);
      xpopupApi.emit(
        xpopupApi.EVENT_WINDOW_READY,
        undefined,
        makeContext(),
      );
    }

    /**
     * Значение опции текущего кадра галереи с учётом слоёв настроек окна.
     * Приоритет: triggerOptions элемента галереи → overrideOptions → passedOptions.
     */
    _getGalleryItemOption(winData, item, key) {
      const itemOpts = item && item.triggerOptions;
      if (itemOpts && _hasOwn(itemOpts, key)) return itemOpts[key];
      if (winData.overrideOptions && _hasOwn(winData.overrideOptions, key)) {
        return winData.overrideOptions[key];
      }
      if (winData.passedOptions && _hasOwn(winData.passedOptions, key)) {
        return winData.passedOptions[key];
      }
      return undefined;
    }

    /** Обновляет счётчик кадров галереи (скрыт для одиночного изображения). */
    _updateGalleryCounter(winData, el) {
      if (!el || !el.$galleryCounter || !el.$galleryCounter.length) return;
      const gallery = xpopupApi.pluginGet("gallery");
      const counter =
        gallery && typeof gallery.getCounter === "function"
          ? gallery.getCounter(winData)
          : null;
      if (counter && counter.count > 1 && counter.index >= 0) {
        el.$galleryCounter
          .text(counter.index + 1 + " / " + counter.count)
          .show();
      } else {
        el.$galleryCounter.hide();
      }
    }

    /** Перестраивает кнопки действий изображения (zoom, share, download). */
    _updateImageActions(winData, el) {
      if (!el || !el.$imageActions || !el.$imageActions.length) return;
      const win = this;
      let actionsHtml = "";

      const gallery = xpopupApi.pluginGet("gallery");
      const isError = !!(
        gallery &&
        typeof gallery.isError === "function" &&
        gallery.isError(winData)
      );
      const zoomScale = win._getImageZoomScale(winData);
      const showZoom =
        !isError && zoomScale > 1 && winData.opts.imageZoomAction !== "none";

      if (showZoom) {
        const iconTitle = xpopupApi.t("Label__ZoomIn", null, winData);
        actionsHtml +=
          '<a href="javascript:void(0);" role="button" aria-pressed="false" aria-label="' +
          iconTitle +
          '" class="b-xpopup__image-action b-xpopup__image-action_zoom b-xpopup-option_close_off" title="' +
          iconTitle +
          '"><span class="b-xpopup-ico b-xpopup-ico_zoom-in"></span></a>';
      }

      const shareAction = winData.opts.imageShareAction || "auto";
      let showShare = false;

      if (shareAction === "always") {
        showShare = true;
      } else if (shareAction === "auto") {
        showShare = winData.opts.share === true || winData.opts.share === "true";
      }

      if (showShare) {
        const iconTitle = xpopupApi.t("Label__Share", null, winData);
        actionsHtml +=
          '<a href="javascript:void(0);" aria-label="' +
          iconTitle +
          '" class="b-xpopup__image-action b-xpopup__image-action_share b-xpopup-option_close_off" title="' +
          iconTitle +
          '"><span class="b-xpopup-ico b-xpopup-ico_share"></span></a>';
      }

      const downloadAction = winData.opts.imageDownloadAction || "auto";
      let showDownload = false;
      let downloadUrl = winData.opts.downloadUrl;

      if (downloadAction === "always") {
        showDownload = true;
        if (!downloadUrl) {
          downloadUrl = winData.opts.content;
        }
      } else if (downloadAction === "auto") {
        showDownload = !!downloadUrl;
      }

      if (showDownload && downloadUrl) {
        const iconTitle = xpopupApi.t("Label__Download", null, winData);
        actionsHtml +=
          '<a href="' +
          xpopupApi.escapeHtml(downloadUrl) +
          '" target="_blank" download aria-label="' +
          iconTitle +
          '" class="b-xpopup__image-action b-xpopup__image-action_download b-xpopup-option_close_off" title="' +
          iconTitle +
          '"><span class="b-xpopup-ico b-xpopup-ico_download"></span></a>';
      }

      el.$imageActions.html(actionsHtml);

      const $shareBtn = el.$imageActions.find(
        ".b-xpopup__image-action_share",
      );
      if ($shareBtn.length && navigator.share) {
        $shareBtn.on("click", function (e) {
          e.preventDefault();
          e.stopPropagation();
          navigator
            .share({
              url: winData.opts.content,
              title: winData.opts.headerCaption || "",
            })
            .catch(function () {});
        });
      }
    }

    /**
     * Применяет метаданные текущего кадра галереи к открытому окну без
     * пересоздания окна: контент/заголовок/действия/счётчик/стрелки.
     */
    _applyImageGalleryItem(winData, item) {
      if (!winData || !winData.opts || !item) return;
      const el = this.getStorage().getElements(winData.boxId);
      if (!el) return;

      winData.opts.content = item.src || "";
      winData.opts.downloadUrl = this._getGalleryItemOption(
        winData,
        item,
        "downloadUrl",
      );
      winData.opts.share = this._getGalleryItemOption(
        winData,
        item,
        "share",
      );

      const gallery = xpopupApi.pluginGet("gallery");
      const title =
        gallery && typeof gallery.getTitle === "function"
          ? gallery.getTitle(winData)
          : item.title || "";
      winData.opts.headerCaption = title || "";

      if (el.$content) {
        const $title = el.$content.find(".b-xpopup__image-title");
        if ($title.length) {
          $title.text(title).css("display", title ? "block" : "none");
        }
      }

      this._updateGalleryCounter(winData, el);
      this._updateImageActions(winData, el);
      this._syncArrows(winData, el);
      this._syncDialogAria(winData, el);
    }

    /** Делегирует галерее обновление и подсветку стрелок навигации. */
    _syncArrows(winData, el) {
      const gallery = xpopupApi.pluginGet("gallery");
      if (
        gallery &&
        typeof gallery.syncArrows === "function"
      ) {
        gallery.syncArrows(winData, el);
      }
    }

    /**
     * Set HTML content of popup.
     *
     * Этот метод вызывается каждый раз, когда контент попапа обновляется:
     * - при первом открытии окна
     * - при смене кадра в галерее (стрелки влево/вправо)
     * - при программном обновлении контента
     *
     * Он отвечает за:
     * - вставку нового HTML-контента
     * - перестроение шапки (header)
     * - перестроение подвала (footer)
     * - обновление стрелок навигации (для галереи)
     * - обновление классов на $box (скины, опции, флаги header/footer)
     * - активацию xpopup-действий внутри нового контента
     * - обновление счётчика галереи
     * - обновление кнопок действий изображения (share, download)
     * - работу с History API
     *
     * @param {winData}
     * @param {oldWinData}
     */
    _setContent(winData, oldWinData) {
      const win = this;
      const st = win.getStorage();
      const el = st.getElements(winData.boxId);
      const setContentContext = { winData: winData, elements: el };

      const newContent = winData.opts.html;

      if (xpopupApi.isDebug())
        console.debug(
          "_setContent() called, $box in DOM:",
          el.$box && document.body.contains(el.$box[0]),
        );

      // Уведомляем плагины о предстоящей смене контента
      xpopupApi.emit(
        xpopupApi.EVENT_WINDOW_CHANGE_BEFORE,
        undefined,
        setContentContext,
      );

      // ===================================================================
      // Сброс настроек залипания (sticky header)
      // Класс b-xpopup_has-sticked означает, что шапка УЖЕ прилипла
      // (сейчас прокручено ниже её обычной позиции). При открытии окна и
      // смене контента он должен быть снят — иначе у шапки пропадают
      // скругления ещё до начала прокрутки. Заново класс ставит обработчик
      // scroll, когда контейнер действительно доезжает до верха.
      // ===================================================================
      el.$box.removeClass("b-xpopup_has-sticked");
      // b-xpopup-stick-top заново выставит _buildHeader(), если у нового
      // окна тоже включена залипающая шапка. Сначала снимаем всегда, чтобы
      // не остаться с залипшей пустой шапкой от предыдущего окна.
      el.$headerContainer.removeClass("_sticked b-xpopup-stick-top");
      el.$container.removeClass("_header-sticked");
      if (winData.opts.headerSticked) {
        el.$box.find(".b-xpopup-stick-top").each(function () {
          const $this = $(this);
          $this
            .removeData("savedScrollTop")
            .removeData("savedWidth")
            .removeClass("b-xpopup-stick-top-active")
            .css({ top: "auto" })
            .outerWidth("auto");
        });
      }

      // ===================================================================
      // Удаление старого контента перед вставкой нового
      // ===================================================================
      // Сцену галереи нужно отцепить до удаления её DOM из контейнера.
      {
        const gallery = xpopupApi.pluginGet("gallery");
        if (gallery && typeof gallery.detach === "function") {
          gallery.detach(null, el);
        }
      }
      if (el.$content) {
        if (xpopupApi.isDebug())
          console.debug(
            "_setContent before call plugin.disposeContent()",
            oldWinData,
            winData,
          );
        if (oldWinData && !_isSameId(oldWinData.id, winData.id)) {
          const plugin = xpopupApi.pluginGetContentTypePlugin(
            oldWinData.opts.type,
          );
          if (plugin && typeof plugin.disposeContent === "function") {
            plugin.disposeContent(oldWinData, el);
          }
          // Сбрасываем кэш размеров при смене контента
          delete oldWinData._cachedContentSize;
          delete oldWinData._isFixedSize;
        } else {
          // disposeContent() не выполнялся: окно перерисовывается само по себе
          // либо id старого и нового окна совпали. Если старый контент при этом
          // всё ещё лежит в контейнере — убираем его вручную, иначе новый
          // контент добавится поверх старого («двойное» содержимое окна).
          const oldNode = el.$content.get(0);
          const stillInside =
            oldNode &&
            el.$contentContainer &&
            el.$contentContainer[0] &&
            $.contains(el.$contentContainer[0], oldNode);
          if (stillInside) {
            el.$content.remove();
          }
        }
      }

      // Устанавливаем новый контент
      el.$content = $(newContent);

      // ===================================================================
      // Перестроение шапки (header)
      // ===================================================================
      const hasHeader = win._buildHeader(
        el.$headerContainer,
        false,
        winData,
        el,
      );

      if (hasHeader) {
        el.$box.addClass("b-xpopup_has-header_true");
        el.$box.removeClass("b-xpopup_has-header_false");
      } else {
        el.$box.addClass("b-xpopup_has-header_false");
        el.$box.removeClass("b-xpopup_has-header_true");
      }

      // ===================================================================
      // Перестроение подвала (footer)
      // ===================================================================
      const hasFooter = win._buildFooter(
        el.$footerContainer,
        winData,
        el,
      );

      if (hasFooter) {
        el.$box.addClass("b-xpopup_has-footer_true");
        el.$box.removeClass("b-xpopup_has-footer_false");
      } else {
        el.$box.addClass("b-xpopup_has-footer_false");
        el.$box.removeClass("b-xpopup_has-footer_true");
      }

      // ===================================================================
      // Вставка контента в DOM
      // ===================================================================
      el.$content.appendTo(el.$contentContainer);

      // ===================================================================
      // Галерея изображений
      // ===================================================================
      if (winData.opts.type === "image") {
        const gallery = xpopupApi.pluginGet("gallery");
        if (gallery && typeof gallery.attach === "function") {
          gallery.attach(winData, el);
        }
      }

      // Счётчик галереи
      win._updateGalleryCounter(winData, el);

      // Кнопки действий для изображений (zoom, share, download)
      win._updateImageActions(winData, el);

      // ===================================================================
      // Стрелки навигации (логика вынесена в xpopup_gallery.js)
      // ===================================================================
      win._syncArrows(winData, el);
      win._syncDialogAria(winData, el);

      // ===================================================================
      // Активация xpopup-действий
      // ===================================================================
      el.$container.find(".b-xpopup-action").xpopup();

      win._applyBoxOptionClasses(winData, el);

      xpopupApi.emit(
        xpopupApi.EVENT_WINDOW_CHANGE_AFTER,
        undefined,
        setContentContext,
      );

      // ===================================================================
      // HISTORY API
      // ===================================================================
      if (winData.opts.changeUrl) {
        let hash = [];
        Object.keys(winData.initial).forEach(function (key) {
          const value = winData.initial[key];
          const type = typeof value;
          if (type === "object" || type === "array") return;

          hash.push(key + ":" + encodeURIComponent(value));
        });

        if (hash.length > 0) {
          if (!winData._oldDocumentUrl) {
            winData._oldDocumentUrl = location.toString();
            winData._oldDocumentTitle = document.title;
          }

          const hashStr = "#xpopup=" + hash.join(",");

          const histApi = xpopupUtils.getHistoryApi();
          if (histApi) {
            const title = document.title + ":" + winData.opts.headerCaption;
            if (winData.opts.changeUrlHistory && hashStr !== location.hash)
              histApi.pushState("", title, hashStr);
            else histApi.replaceState("", title, hashStr);
            xpopupApi._knownHistoryLength = histApi.length;
          } else {
            location.hash = hashStr;
          }
        }
      }
    }

    /**
     * Применяет произвольные пользовательские классы (extraClass) к корневому
     * боксу окна и снимает ранее применённые, не входящие в новый набор.
     * Применённый набор хранится в data, чтобы корректно обновляться при update().
     */
    _applyExtraClass($box, extraClass) {
      const prev =
        typeof $box.data("xpopupExtraClass") === "string"
          ? $box.data("xpopupExtraClass").split(/\s+/).filter(Boolean)
          : [];
      const raw = Array.isArray(extraClass)
        ? extraClass.join(" ")
        : extraClass || "";
      const next = String(raw).split(/\s+/).filter(Boolean);

      prev.forEach((cls) => {
        if (next.indexOf(cls) === -1) $box.removeClass(cls);
      });
      next.forEach((cls) => {
        $box.addClass(cls);
      });

      $box.data("xpopupExtraClass", next.join(" "));
    }

    /**
     * Обновляет классы скина/опций/анимаций на элементов бокса.
     * Вынесено из _setContent, чтобы обновлять опции без перерисовки контента.
     */
    _applyBoxOptionClasses(winData, el) {
      const win = this;

      // ===================================================================
      // Обновление классов скина и опций
      // ===================================================================
      xpopupUtils.replaceClassesByPrefixes(
        el.$box,
        [
          "b-xpopup_skin",
          "b-xpopup_skinmod",
          "b-xpopup_dark-mode",
          "b-xpopup-option",
          "b-xpopup_type",
          "b-xpopup_name",
          "b-xpopup_dir",
          "b-xpopup_position",
        ],
        winData.opts.mainClass,
        el.$boxAndBg,
      );

      // Актуальные dir/position (могли измениться через update() или плагин).
      const resolvedDir = xpopupUtils.resolveDir(winData.opts.dir);
      const resolvedPosition = xpopupUtils.resolvePosition(
        winData.opts.position,
      );
      winData.opts.resolvedDir = resolvedDir;
      winData.opts.resolvedPosition = resolvedPosition;
      el.$box
        .removeClass(
          "b-xpopup_dir_ltr b-xpopup_dir_rtl b-xpopup_position_center " +
            "b-xpopup_position_left b-xpopup_position_right " +
            "b-xpopup_position_top b-xpopup_position_bottom",
        )
        .addClass("b-xpopup_dir_" + resolvedDir)
        .addClass("b-xpopup_position_" + resolvedPosition)
        .attr("dir", resolvedDir);

      // ===================================================================
      // extraClass: произвольные классы на корневом боксе (переопределение
      // CSS-переменных для конкретного окна). Храним применённые классы в
      // data, чтобы корректно снимать их при update().
      // ===================================================================
      this._applyExtraClass(el.$box, winData.opts.extraClass);

      // ===================================================================
      // sizeMode: 'screen' — окно занимает весь экран
      // Убираем скругления и вертикальные отступы скина через CSS-переменные
      // (см. .b-xpopup_screen_true в xpopup.css). Класс ставится после
      // replaceClassesByPrefixes, иначе его снимет очистка классов опций.
      // ===================================================================
      el.$box.toggleClass(
        "b-xpopup_screen_true",
        winData.opts.sizeMode === "screen",
      );

      // ===================================================================
      // Классы опций закрытия
      // ===================================================================
      const $realContent =
        winData.opts.type === "image"
          ? el.$container.find(".b-xpopup-image__anim-layer") //для изображений
          : el.$container;
      if (winData.opts.closeOnContentClick) {
        $realContent
          .removeClass("b-xpopup-option_close_off")
          .addClass("b-xpopup-option_close_on");
      } else {
        $realContent
          .removeClass("b-xpopup-option_close_on")
          .addClass("b-xpopup-option_close_off");
      }

      if (winData.opts.closeOnBgClick) {
        el.$boxAndBg
          .removeClass("b-xpopup-option_close_off")
          .addClass("b-xpopup-option_close_on");
      } else {
        el.$boxAndBg
          .removeClass("b-xpopup-option_close_on")
          .addClass("b-xpopup-option_close_off");
      }

      // Если зум отключён (trigger: 'none' или scale <= 1), не показываем
      // курсор zoom-in. Класс ставится после replaceClassesByPrefixes,
      // иначе он будет снят вместе с остальными b-xpopup-option_*.
      if (winData.opts.type === "image") {
        el.$box.toggleClass(
          "b-xpopup-option_zoom_disabled",
          win._getImageZoomScale(winData) <= 1,
        );
      } else {
        el.$box.removeClass("b-xpopup-option_zoom_disabled");
      }

      // ===================================================================
      // Кнопка "Назад"
      // ===================================================================
      if (_hasValue(winData.parentId)) {
        el.$boxAndBg.addClass("b-xpopup_has-parent-id");
        if (winData.opts.backBtn) {
          el.$boxAndBg.addClass("b-xpopup_has-back");
        } else {
          el.$boxAndBg.removeClass("b-xpopup_has-back");
        }
      } else {
        el.$boxAndBg.removeClass("b-xpopup_has-parent-id");
        el.$boxAndBg.removeClass("b-xpopup_has-back");
      }

      // ===================================================================
      // Классы анимации
      // ===================================================================
      const $boxAnimTarget =
        winData.opts.type === "image"
          ? el.$container.find(".b-xpopup-image__anim-layer")
          : el.$container;

      if ($boxAnimTarget.length) {
        $boxAnimTarget
          .removeClass(
            "b-xpopup__box--animation_false b-xpopup__box--animation_true",
          )
          .addClass(
            winData.opts.boxAnimation === false
              ? "b-xpopup__box--animation_false"
              : "b-xpopup__box--animation_true",
          );
      }

      el.$bg
        .removeClass(
          "b-xpopup__bg--animation_false b-xpopup__bg--animation_true",
        )
        .addClass(
          winData.opts.bgAnimation === false
            ? "b-xpopup__bg--animation_false"
            : "b-xpopup__bg--animation_true",
        );

      el.$bg
        .removeClass("b-xpopup__bg--blur_false b-xpopup__bg--blur_true")
        .addClass(
          winData.opts.bgBlur === false
            ? "b-xpopup__bg--blur_false"
            : "b-xpopup__bg--blur_true",
        );

    }

    /**
     * Освобождает контент/ресурсы окна перед заменой контента при update().
     */
    _cleanupWindowContent(winData, oldType) {
      const st = this.getStorage();
      const el = st.getElements(winData.boxId);

      // Старая загрузка больше не актуальна: её ответ не должен
      // отрисоваться поверх нового контента.
      this._invalidateFetch(winData);

      // Новый update() во время анимации размера отменяет её: окно
      // фиксирует текущий (итоговый) размер, пока грузится новый контент.
      this._cancelResizeAnimation(el);

      // Запоминаем высоту окна до очистки: пока грузится новый контент,
      // контейнер остаётся карточкой прежнего размера с лоадером по центру,
      // а не схлопывается до тонкой полоски. Размер сбросится при рендере
      // нового контента в _updateContainerSizes().
      const prevHeight =
        el.$container && el.$container.length
          ? el.$container.outerHeight()
          : 0;

      winData._updatingContent = true;

      if (winData._req && typeof winData._req.abort === "function") {
        winData._req.abort();
      }
      delete winData._req;

      if (winData.$img) {
        winData.$img.off(".xpopup_loader");
        if (winData.$img[0]) {
          winData.$img[0].src = "";
        }
        winData.$img.remove();
        winData.$img = null;
      }

      const plugin = xpopupApi.pluginGetContentTypePlugin(oldType);
      if (plugin && typeof plugin.disposeContent === "function") {
        plugin.disposeContent(winData, el);
      }

      if (prevHeight > 0 && el.$container && el.$container.length) {
        el.$container.css("min-height", Math.ceil(prevHeight) + "px");
      }
    }

    /**
     * Применяет изменённые опции к уже открытому текущему окну без
     * перерисовки/потери DOM-состояния контента (форм, видео и т.п.).
     */
    _refreshWindowOptions(winData) {
      const st = this.getStorage();
      const el = st.getElements(winData.boxId);
      const win = this;
      const refreshContext = { winData: winData, elements: el };

      // Запоминаем размер до изменения шапки/подвала/опций
      win._captureResizeFrame(winData);

      xpopupApi.emit(
        xpopupApi.EVENT_WINDOW_CHANGE_BEFORE,
        undefined,
        refreshContext,
      );

      el.$box.removeClass("b-xpopup_has-sticked");
      el.$headerContainer.removeClass("_sticked b-xpopup-stick-top");
      el.$container.removeClass("_header-sticked");

      if (winData.opts.bodyScrollable) {
        el.$boxHtmlContainer.addClass("b-html-xpopup_scrollable");
      } else {
        el.$boxHtmlContainer.removeClass("b-html-xpopup_scrollable");
      }
      _syncFixedBodyScrollLock();

      // Запоминаем состояние меню действий в шапке: если оно было открыто
      // (например, пункт обновляет себя после AJAX), после перестройки шапки
      // оставляем его открытым и возвращаем фокус на тот же пункт.
      const $oldActions = el.$box.find(".b-xpopup__header-actions");
      const oldToggler = $oldActions
        .find(".b-xpopup__header-actions-toggler")
        .get(0);
      const actionsWasOpen =
        !!oldToggler &&
        oldToggler.getAttribute("aria-expanded") === "true";
      let actionsFocus = null;
      const activeEl = document.activeElement;
      if (
        $oldActions.length &&
        activeEl &&
        $oldActions[0].contains(activeEl)
      ) {
        if (activeEl === oldToggler) {
          actionsFocus = { type: "toggler" };
        } else {
          const $activeLink = $(activeEl).closest(
            ".b-xpopup__header-action-link",
          );
          if ($activeLink.length) {
            actionsFocus = {
              type: "action",
              id: $activeLink.attr("data-xpopup-header-action-id"),
              index: $activeLink.attr("data-xpopup-header-action-index"),
            };
          }
        }
      }

      const hasHeader = win._buildHeader(
        el.$headerContainer,
        false,
        winData,
        el,
      );
      if (hasHeader) {
        el.$box.addClass("b-xpopup_has-header_true");
        el.$box.removeClass("b-xpopup_has-header_false");
      } else {
        el.$box.addClass("b-xpopup_has-header_false");
        el.$box.removeClass("b-xpopup_has-header_true");
      }

      const $newActions = el.$box.find(".b-xpopup__header-actions");
      // Пока меню открыто, снимаем overflow:hidden у контейнера окна,
      // иначе скины обрезают выпадающее меню по нижней границе окна.
      el.$box.toggleClass(
        "b-xpopup_has-header-actions-open",
        !!(actionsWasOpen && $newActions.length),
      );
      if ($newActions.length) {
        const $newToggler = $newActions.find(
          ".b-xpopup__header-actions-toggler",
        );
        if (actionsWasOpen) {
          $newToggler.attr("aria-expanded", "true");
          $newActions.find(".b-xpopup__header-actions-items").show();
          // Пересчитываем позицию заново: шапка и размеры окна могли
          // измениться после update(), а меню осталось открытым.
          win._positionHeaderActions(el);
        }
        if (actionsFocus) {
          if (actionsFocus.type === "toggler") {
            _focusWithoutScroll($newToggler.get(0));
          } else if (actionsFocus.type === "action") {
            let $target = null;
            if (
              actionsFocus.id !== undefined &&
              actionsFocus.id !== null
            ) {
              $target = $newActions
                .find(".b-xpopup__header-action-link")
                .filter(function () {
                  return (
                    $(this).attr("data-xpopup-header-action-id") ===
                    actionsFocus.id
                  );
                })
                .first();
            }
            if (
              (!$target || !$target.length) &&
              actionsFocus.index !== undefined &&
              actionsFocus.index !== null
            ) {
              $target = $newActions
                .find(
                  ".b-xpopup__header-action-link[data-xpopup-header-action-index='" +
                    actionsFocus.index +
                    "']",
                )
                .first();
            }
            if ($target && $target.length) {
              _focusWithoutScroll($target.get(0));
            }
          }
        }
      }

      const hasFooter = win._buildFooter(
        el.$footerContainer,
        winData,
        el,
      );
      if (hasFooter) {
        el.$box.addClass("b-xpopup_has-footer_true");
        el.$box.removeClass("b-xpopup_has-footer_false");
      } else {
        el.$box.addClass("b-xpopup_has-footer_false");
        el.$box.removeClass("b-xpopup_has-footer_true");
      }

      win._applyBoxOptionClasses(winData, el);

      if (winData.opts.type === "image") {
        const gallery = xpopupApi.pluginGet("gallery");
        if (gallery && typeof gallery.refreshThumbnails === "function") {
          gallery.refreshThumbnails(winData, el);
        }
      }

      // Активируем действия в перестроенных шапке/подвале
      el.$container.find(".b-xpopup-action").xpopup();

      win._updateBoxSize(el, winData);
      win._syncDialogAria(winData, el);

      xpopupApi.emit(
        xpopupApi.EVENT_WINDOW_CHANGE_AFTER,
        undefined,
        refreshContext,
      );
    }

    /**
     * Обновляет опции и/или контент конкретного окна.
     * Для текущего окна активного бокса изменение применяется сразу.
     * Для фонового (не текущего) окна данные сохраняются и будут
     * использованы при следующем показе окна.
     *
     * @param {object} winData данные целевого окна
     * @param {object} options новые опции/контент
     * @returns {object} обновлённые winData
     */
    updateWindow(winData, options) {
      if (!winData || !winData.opts) return null;
      const st = this.getStorage();
      if (!options || typeof options !== "object") {
        options = {};
      }
      if (Object.keys(options).length === 0) {
        return winData;
      }

      const oldType = winData.opts.type;
      const hasHtml = _hasOwn(options, "html");
      const contentChanged =
        _hasOwn(options, "content") || hasHtml || _hasOwn(options, "type");

      const currentWin = st.getCurrentWindow(winData.boxId);
      // Немедленно применяем изменения только к окну активного бокса.
      // Окно неактивного бокса считается фоновым: его DOM обновится при
      // следующем показе, а активный бокс не должен затрагиваться.
      const isCurrent =
        _isSameId(st.activeBoxId, winData.boxId) &&
        !!currentWin &&
        _isSameId(currentWin.id, winData.id);

      // Сохраняем изменения отдельным слоем с наивысшим приоритетом,
      // чтобы _rebuildWindowData() не затёр их старыми слоями.
      winData.overrideOptions = {
        ...(winData.overrideOptions || {}),
        ...options,
      };

      if (hasHtml) {
        if (!_hasOwn(options, "content")) {
          delete winData.overrideOptions.content;
        }
        winData.opts.html = options.html;
        delete winData.ajaxResponseOptions;
        delete winData.contentOptions;
      } else if (_hasOwn(options, "content")) {
        delete winData.overrideOptions.html;
        delete winData.opts.html;
        delete winData.ajaxResponseOptions;
        delete winData.contentOptions;
        if (winData.passedOptions) delete winData.passedOptions.html;
        if (winData.triggerOptions) delete winData.triggerOptions.html;
      } else if (_hasOwn(options, "type")) {
        delete winData.opts.html;
        delete winData.ajaxResponseOptions;
        delete winData.contentOptions;
        if (winData.passedOptions) delete winData.passedOptions.html;
        if (winData.triggerOptions) delete winData.triggerOptions.html;
      }

      // При смене типа контента применяем defaults плагина нового типа
      // (например, markup для iframe/image) и пересобираем базовые опции,
      // чтобы не унаследовать defaults предыдущего плагина.
      if (
        _hasOwn(options, "type") &&
        !_isSameId(options.type, oldType)
      ) {
        const newTypePlugin = xpopupApi.pluginGetContentTypePlugin(
          options.type,
        );
        winData.pluginDefaults =
          (newTypePlugin && newTypePlugin.defaults) || {};
        winData.opts = {
          ...xpopupApi.defaults,
          ...winData.pluginDefaults,
          ...winData.autoDetectedOptions,
          ...winData.passedOptions,
          ...winData.triggerOptions,
        };
      }

      delete winData._cachedContentSize;
      delete winData._isFixedSize;

      if (contentChanged && isCurrent) {
        this._cleanupWindowContent(winData, oldType);
      }

      this._rebuildWindowData(winData);

      if (isCurrent) {
        if (contentChanged) {
          st.setBoxNewWindow(winData.id, winData.boxId);
          this.fetchContent(winData.boxId);
        } else {
          this._refreshWindowOptions(winData);
        }
      }

      return winData;
    }

    /**
     * добавлен параметр errorMessage для передачи текста ошибки
     */
    setWindowStatus(newStatus, errorMessage, boxId) {
      const st = this.getStorage();
      const boxData = st.getBox(boxId);
      const el = st.getElements(boxId);

      if (xpopupApi.isDebug())
        console.debug(
          "setWindowStatus():",
          "newStatus: " + newStatus,
          "oldStatus: " + boxData.windowStatus,
        );

      if (!newStatus || newStatus === boxData.windowStatus) {
        return false;
      }

      const oldStatus = boxData.windowStatus;
      boxData.windowStatus = newStatus;

      // сохраняем сообщение об ошибке в данных бокса для возможного использования
      if (newStatus === "error" && errorMessage) {
        boxData.errorMessage = errorMessage;
      } else if (newStatus !== "error") {
        boxData.errorMessage = null;
      }

      if (el.$bg && el.$box) {
        xpopupUtils.replaceClassesByPrefixes(
          el.$box,
          "b-xpopup_status",
          " b-xpopup_status_" + boxData.windowStatus,
          el.$boxAndBg,
        );
      }

      xpopupApi.emit(
        xpopupApi.EVENT_WINDOW_NEW_STATUS,
        {
          newStatus: boxData.windowStatus,
          oldStatus: oldStatus,
        },
        { winData: st.getCurrentWindow(boxId), elements: el },
      );
      return true;
    }

    _closeOnEsc(event, boxId) {
      const st = this.getStorage();
      const winData = st.getCurrentWindow(boxId);

      if (winData && winData.isFullScreen) {
        //Если мы фуллскрин режиме (например, при просмотре галереи через плагин fotorama),
        //то по Esc не нужно закрывать окно.
        return false;
      }
      this.close();
    }

    /**
     * Использует событие animationend для точной синхронизации
     * завершения CSS-анимации и удаления бокса из DOM.
     * Если анимация отключена (boxAnimation: false или boxAnimationClose: 'none'),
     * бокс удаляется немедленно.
     */
    close() {
      if (xpopupApi.isDebug()) console.debug("XpopupWidowCtrl.close called");

      const win = this;
      const st = this.getStorage();
      const winData = st.getCurrentWindow();
      const boxCtrl = this.getBoxCtrl();
      const el = st.getElements();
      const closePopup = st.countUsableBoxes() <= 1;

      if (!winData) {
        return false;
      }

      // Не даём незавершённой загрузке отрисоваться после начала закрытия
      win._invalidateFetch(winData);

      // Бокс уже закрывается или закрыт — повторный вызов ничего не делает.
      // Иначе события и анимации продублируются (например, при повторных
      // вызовах close() до завершения анимации).
      const boxData = st.getBox();
      if (boxData.status === "closing" || boxData.status === "closed") {
        return false;
      }

      const closeBoxId = winData.boxId;
      const closeContext = { winData: winData, elements: el };
      xpopupApi.emit(
        xpopupApi.EVENT_BOX_CLOSE_BEFORE,
        undefined,
        closeContext,
      );

      // Прерываем анимацию изменения размеров, если она ещё идёт
      win._cancelResizeAnimation(el);

      const boxAnimPromise = win._updateBoxAnimation("box-close", el, winData);
      const bgAnimPromise = win._updateBgAnimation("box-close", el, winData);

      // Меняем статус только если есть хотя бы одна анимация
      if (boxAnimPromise || bgAnimPromise) {
        win.setWindowStatus("closing", null, closeBoxId);
        boxCtrl.setBoxStatus("closing", closeBoxId);
      }

      // Если box-анимация отключена — мгновенно скрываем контейнер.
      // BG -анимация (если есть) продолжается независимо.
      if (!boxAnimPromise && el.$container) {
        el.$container.css({
          opacity: 0,
          visibility: "hidden",
        });
      }

      xpopupApi.emit(
        xpopupApi.EVENT_BOX_CLOSING,
        undefined,
        closeContext,
      );

      // st.setBoxNewWindow(null);

      // win.setWindowStatus("closed");

      // ===================================================================
      // HISTORY API
      // ===================================================================
      if (winData.opts.changeUrl && winData._oldDocumentUrl) {
        const i = winData._oldDocumentUrl.indexOf("#xpopup=");
        if (i !== -1) {
          winData._oldDocumentUrl = winData._oldDocumentUrl.substr(0, i);
        }

        const histApi = xpopupUtils.getHistoryApi();
        if (histApi) {
          if (winData.opts.changeUrlHistory)
            histApi.pushState(
              "",
              winData._oldDocumentTitle,
              winData._oldDocumentUrl,
            );
          else
            histApi.replaceState(
              "",
              winData._oldDocumentTitle,
              winData._oldDocumentUrl,
            );
          xpopupApi._knownHistoryLength = histApi.length;
        } else {
          window.location = winData._oldDocumentUrl;
          document.title = winData._oldDocumentTitle;
        }
        winData._oldDocumentUrl = null;
        winData._oldDocumentTitle = null;
      }

      // Сохраняем ссылки до удаления DOM
      const $boxContainer = el.$boxContainer;
      const $boxHtmlContainer = el.$boxHtmlContainer;

      // ===================================================================
      // Функция финального закрытия (удаление DOM, очистка событий)
      // ===================================================================
      const _finishClosingCallback = function () {
        const closeContext = { winData: winData, elements: el };

        // dispose_before → очистка/возврат DOM контента → dispose_after
        xpopupApi.emit(
          xpopupApi.EVENT_WINDOW_DISPOSE_BEFORE,
          undefined,
          closeContext,
        );
        win._cleanupBoxElements(winData, el);
        xpopupApi.emit(
          xpopupApi.EVENT_WINDOW_DISPOSE_AFTER,
          undefined,
          closeContext,
        );

        boxCtrl.setBoxStatus("closed", winData.boxId);
        xpopupApi.emit(
          xpopupApi.EVENT_BOX_CLOSE_AFTER,
          undefined,
          closeContext,
        );
        xpopupApi.emit(xpopupApi.EVENT_BOX_CLOSED, undefined, closeContext);

        if (closePopup) {
          $boxContainer
            .removeClass("b-body-xpopup")
            .css({ marginRight: "", overflow: "auto" });
          $boxHtmlContainer
            .removeClass("b-html-xpopup")
            .removeClass("b-html-xpopup_scrollable");
          _syncFixedBodyScrollLock();
          xpopupApi.emit(
            xpopupApi.EVENT_POPUP_CLOSED,
            undefined,
            closeContext,
          );
        }
        // Статус нужно снять ДО удаления бокса: после deleteBox() активным
        // становится другой бокс, и статус "closed" упал бы не на то окно.
        const returnFocus = el._returnFocus;
        const activeBeforeRemove = document.activeElement;
        const closingBox = el.$box && el.$box[0];
        const shouldRestoreFocus = !!(
          winData.opts.restoreFocus !== false &&
          returnFocus &&
          returnFocus.isConnected &&
          (!activeBeforeRemove ||
            activeBeforeRemove === document.body ||
            activeBeforeRemove === document.documentElement ||
            (closingBox && closingBox.contains(activeBeforeRemove)))
        );
        win.setWindowStatus("closed", null, winData.boxId);
        win._removeBoxElements(winData, { skipCleanup: true });
        win._syncBackgroundInert();
        delete el._returnFocus;
        if (shouldRestoreFocus) {
          _focusWithoutScroll(returnFocus);
        }

        // Закрытие всех боксов (close() без параметров) продолжаем
        // после завершения анимации текущего бокса.
        if (xpopupApi.isCloseAllRequested()) {
          win.close();
        }
      };

      // ===================================================================
      // Синхронизация с анимациями
      // ===================================================================
      const promises = [];
      if (boxAnimPromise) promises.push(boxAnimPromise);
      if (bgAnimPromise) promises.push(bgAnimPromise);

      if (promises.length > 0) {
        // Ждём завершения всех анимаций
        Promise.all(promises)
          .then(function () {
            _finishClosingCallback();
          })
          .catch(function () {
            // При ошибке в анимации — закрываем в любом случае
            _finishClosingCallback();
          });
      } else {
        // Нет анимаций — закрываем мгновенно
        _finishClosingCallback();
      }

      // true — закрытие начато (или выполнено), false — закрывать нечего
      return true;
    }

    /**
     * Закрывает текущее окно (или несколько последних окон), НЕ закрывая бокс.
     *
     * Окно удаляется из стека, его контент возвращается на исходное место
     * в документе, а отображение возвращается к родительскому окну
     * (контент родителя загружается заново — так же, как при кнопке «Назад»).
     *
     * Если у окна нет родителя (оно корневое) или оно единственное в боксе —
     * закрывается весь бокс: возвращаться больше некуда.
     *
     * Используется в xpopupApi.close('win') / close({objType:'win'}).
     *
     * @param {number} count - сколько окон закрыть (по умолчанию 1)
     *
     * @return {boolean}
     *   true - если закрытие началось (или выполнено),
     *   false - если закрывать нечего.
     */
    closeWindow(count) {
      const st = this.getStorage();

      count = count > 1 ? count : 1;

      for (let i = 0; i < count; i++) {
        const activeWinData = st.getCurrentWindow();
        if (!activeWinData) {
          return false;
        }

        const boxId = activeWinData.boxId;
        const winData = activeWinData;
        const box = st.getBox(boxId);
        const windows = box.windows || [];
        const index = windows.findIndex((w) =>
          _isSameId(w.id, winData.id),
        );
        const hasParent =
          _hasValue(winData.parentId) &&
          st.getWindowIndex(winData.parentId, boxId) !== -1;

        // Корневое окно (нет родителя и оно первое в стеке) или единственное
        // окно бокса — закрываем бокс целиком.
        if (windows.length <= 1 || (index <= 0 && !hasParent)) {
          return this.close();
        }

        // Окно, которое станет текущим после удаления
        const nextWinId = hasParent
          ? winData.parentId
          : (windows[index - 1] || windows[windows.length - 1]).id;

        const el = st.getElements(boxId);

        // Запоминаем визуальный размер окна до disposeContent(): он убирает
        // контент текущего окна, и без этого следующий рендер родителя
        // замерил бы «схлопнувшийся» контейнер (одна шапка).
        const nextWinData = st.getBoxWindow(nextWinId, boxId);
        if (nextWinData) {
          this._captureResizeFrame(nextWinData);
          el._resizeFramePrepared = true;
        }

        // Освобождаем ресурсы окна (запрос, изображение) и возвращаем
        // detach-элементы контента на исходное место в документе
        this._invalidateFetch(winData);
        const disposeContext = { winData: winData, elements: el };
        xpopupApi.emit(
          xpopupApi.EVENT_WINDOW_DISPOSE_BEFORE,
          undefined,
          disposeContext,
        );
        const plugin = xpopupApi.pluginGetContentTypePlugin(winData.opts.type);
        if (plugin && typeof plugin.disposeContent === "function") {
          plugin.disposeContent(winData, el);
        }
        xpopupApi.emit(
          xpopupApi.EVENT_WINDOW_DISPOSE_AFTER,
          undefined,
          disposeContext,
        );

        this._clearWindowEventCommands(winData);
        st.removeWindowFromBox(winData.id, boxId);
        st.setCurWindow(nextWinId, boxId);

        // Перерисовываем родительское окно в том же боксе
        xpopupApi.open({ id: nextWinId, boxId: boxId });
      }

      return true;
    }

    // Check to close popup or not
    // "target" is an element that was clicked
    //
    // оптимизация - замена $target.parents('body').size() !== 0 на document.body.contains(target)
    _checkIfClose(target) {
      const $target = $(target);

      // Кнопка закрытия — всегда разрешаем закрыть
      if ($target.closest(".b-xpopup__close").length) {
        return true;
      }

      // Кнопка ЗАКРЫТИЯ в футере (b-xpopup-action_type_close) — разрешаем
      if ($target.closest(".b-xpopup-action_type_close").length) {
        return true;
      }

      // Меню действий в шапке (включая кнопку-переключатель и пункты) —
      // клики по нему не должны закрывать окно из-за closeOnBgClick.
      if ($target.closest(".b-xpopup__header-actions").length) {
        return false;
      }

      // Остальные xpopup-действия (открыть, назад) — не закрываем
      if ($target.closest(".b-xpopup-action").length) {
        return false;
      }

      //Check close options
      const onEl = $target.closest(".b-xpopup-option_close_on")[0];
      const offEl = $target.closest(".b-xpopup-option_close_off")[0];

      if (onEl && offEl) {
        if ($.contains(onEl, offEl)) {
          return false;
        }
      } else if (onEl) {
        return true;
      } else if (offEl) {
        return false;
      }

      return false;
    }

    _getEl(className, appendTo, html, raw) {
      if (className === "b-xpopup__content") {
        className += " b-xpopup-clearfix";
      }

      if (raw) {
        const el = document.createElement("div");
        el.className = className;
        if (html) {
          el.innerHTML = html;
        }
        if (appendTo) {
          appendTo.appendChild(el);
        }
        return el;
      }

      const $el = $("<div>").addClass(className);
      if (html) {
        $el.html(html);
      }
      if (appendTo) {
        $el.appendTo(appendTo);
      }
      return $el;
    }

  } /* XpopupWindowCtrl end */

  // Подключаем методы-модули (mixin'ы), зарегистрированные в
  // xpopup_window_image.js, xpopup_window_ui.js, xpopup_window_size.js и
  // xpopup_window_anim.js до этого файла.
  const windowCtrlMixins = xpopupApi._windowCtrlMixins || {};
  Object.keys(windowCtrlMixins).forEach(function (name) {
    Object.assign(XpopupWindowCtrl.prototype, windowCtrlMixins[name]);
  });

  xpopupApi.registerPlugin("window_ctrl", new XpopupWindowCtrl());

})(jQuery);
