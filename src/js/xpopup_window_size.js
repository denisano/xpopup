(function ($) {
  const xpopupApi = globalThis.XPopup;
  const mixins = (xpopupApi._windowCtrlMixins =
    xpopupApi._windowCtrlMixins || {});

  /**
   * Private module vars
   */
  const xpopupUtils = xpopupApi.getUtils();
  const $window = $(window);

  // Анимация изменения размеров окна (update/цепочки/смена опций)
  const RESIZE_ANIMATION_DURATION = 280;
  const RESIZE_ANIMATION_EASING = "cubic-bezier(0.2, 0, 0, 1)";
  // При уменьшении высоты плавный ease-in-out выглядит мягче, чем резкий
  // ease-out: окно не «схлопывается» рывком в первые кадры анимации.
  const RESIZE_ANIMATION_EASING_SHRINK = "cubic-bezier(0.4, 0, 0.2, 1)";
  const RESIZE_ANIMATION_MIN_DELTA = 1; // px: меньшие изменения не анимируем
  // Слишком большая разница высот (от высоты viewport) анимируется некрасиво:
  // окно резко меняет размер и «прыгает» — в таком случае меняем мгновенно.
  const RESIZE_ANIMATION_MAX_HEIGHT_DELTA_RATIO = 0.1;

  function _prefersReducedMotion() {
    return !!(
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  }

  function _cancelWaapi(animation) {
    if (animation && typeof animation.cancel === "function") {
      try {
        animation.cancel();
      } catch (e) {
        /* анимация уже завершена или недоступна */
      }
    }
  }

  /** Текущее CSS-значение top (в px) с учётом активной WAAPI-анимации. */
  function _getContainerTop(container) {
    const top = parseFloat(window.getComputedStyle(container).top);
    return Number.isFinite(top) ? top : 0;
  }

  /**
   * Запускает WAAPI-анимацию элемента, отменяя предыдущую собственную
   * анимацию этого слота. Возвращает объект Animation либо null.
   */
  function _startWaapi(el, key, target, keyframes, timing) {
    _cancelWaapi(el[key]);
    el[key] = null;

    if (!target || typeof target.animate !== "function") {
      return null;
    }

    let animation;
    try {
      animation = target.animate(keyframes, timing);
    } catch (e) {
      return null;
    }

    el[key] = animation;
    const finished = animation && animation.finished;
    if (finished && typeof finished.then === "function") {
      // Держим ссылку актуальной. Обработчик также помечает Promise как
      // обработанный, чтобы отмена не давала unhandled rejection.
      const clear = function () {
        if (el[key] === animation) el[key] = null;
      };
      finished.then(clear, clear);
    }
    return animation;
  }

  /**
   * Парсит размер из value относительно базового размера (ширины или высоты).
   * Если value имеет вид <число>%, то высчитывает процент от baseSize.
   *
   * замена $.isNumeric на проверку typeof + isNaN
   */
  function _parseSize(value, baseSize) {
    if (typeof value === "undefined") return value;
    if (typeof value === "number") return value; // уже число — не парсим

    if (typeof value === "string" && value.endsWith("%")) {
      return (parseInt(value) / 100) * baseSize;
    }
    return parseInt(value);
  }

  // Эти хелперы нужны и анимациям открытия/закрытия бокса в
  // xpopup_window_ctrl.js, поэтому публикуем их во внутреннем namespace.
  xpopupApi._windowCtrlAnim = {
    prefersReducedMotion: _prefersReducedMotion,
    cancelWaapi: _cancelWaapi,
    startWaapi: _startWaapi,
  };

  // Mixin контроллера окна: размеры окна, скроллбар и анимация resize.
  // Методы подключаются к XpopupWindowCtrl.prototype в xpopup_window_ctrl.js.
  mixins.window_size = {
    _updateBoxSize(el, winData) {
      const st = this.getStorage();
      el =
        el ||
        (winData && winData.boxId !== undefined
          ? st.getElements(winData.boxId)
          : st.getElements());
      winData = winData || st.getCurrentWindow(el && el._boxId);
      //Если размер окна изменился, необходимо пересчитать размер popup
      this._updateContainerSizes(false, el, winData);
      // Если изображение увеличено — пересчитываем границы панорамирования
      this._refreshImageZoom(el);
    },

    _hasScrollBar(winHeight) {
      return document.body.scrollHeight > (winHeight || $window.height());
    },

    /**
     * Обновляет компенсацию ширины классического скроллбара (margin-right)
     * у контейнера, в который вставлен попап. Ширина скроллбара и режим
     * overlay могут измениться при ресайзе/повороте экрана, поэтому
     * значение вычисляется заново и не кэшируется.
     */
    _applyScrollbarCompensation(elArg) {
      const st = this.getStorage();
      const el = elArg || st.getElements();
      if (!el.$boxContainer) return;

      el.$boxContainer.css("margin-right", "");

      if (xpopupUtils.isScrollbarOverlay()) return;

      const scrollbarWidth = this._getScrollbarSize();
      if (scrollbarWidth > 0) {
        el.$boxContainer.css({ marginRight: scrollbarWidth + "px" });
      }
    },

    _getScrollbarSize() {
      if (typeof document === "undefined" || !document.body) {
        return 0;
      }

      const scrollDiv = document.createElement("div");
      scrollDiv.style.cssText =
        "width: 99px; height: 99px; overflow: scroll; position: absolute; top: -9999px;";
      document.body.appendChild(scrollDiv);
      const scrollbarSize = scrollDiv.offsetWidth - scrollDiv.clientWidth;
      document.body.removeChild(scrollDiv);

      return scrollbarSize;
    },

    /**
     * Плановый пересчёт размеров бокса в одном кадре.
     * Объединяет resize окна и уведомления ResizeObserver, чтобы не
     * выполнять двойную работу и не чередовать чтения/записи layout.
     */
    _scheduleSizeUpdate(el, fromWindowResize) {
      if (!el) return;
      if (fromWindowResize) {
        el._resizeWindowPending = true;
      }
      if (el._sizeRaf) return;

      const win = this;
      el._sizeRaf = requestAnimationFrame(function () {
        el._sizeRaf = null;
        const fromWindow = !!el._resizeWindowPending;
        el._resizeWindowPending = false;

        if (
          !el.$box ||
          !el.$box[0] ||
          !el.$box[0].isConnected ||
          !el.$container ||
          !el.$container[0]
        ) {
          return;
        }

        if (fromWindow) {
          // При ресайзе окна браузера размеры пересчитываются мгновенно:
          // прерываем плавную анимацию, чтобы не спорить с новым layout.
          win._cancelResizeAnimation(el);
          // Сначала компенсация скроллбара, затем замеры — чтобы геометрия
          // окна и зума считалась по финальной ширине.
          win._applyScrollbarCompensation(el);
          win._updateBoxSize(el);
        } else {
          win._updateBoxSize(el);
        }
      });
    },

    /**
     * Отменяет активную анимацию изменения размеров (окна и outside-кнопки).
     * Ссылки обнуляем до cancel(), чтобы обработчик завершения не запускал
     * финальный пересчёт для отменённой анимации.
     */
    _cancelResizeAnimation(el) {
      el = el || this.getStorage().getElements();
      if (!el) return;

      const animation = el._resizeAnim;
      const buttonAnimation = el._resizeBtnAnim;
      el._resizeAnim = null;
      el._resizeBtnAnim = null;
      el._resizeFrom = null;
      _cancelWaapi(animation);
      _cancelWaapi(buttonAnimation);
    },

    /**
     * Запоминает визуальный размер контейнера (и позицию outside-кнопки)
     * перед намеренным изменением контента/опций (update, цепочки, «Назад»).
     * Если анимация не положена, оставляет маркер: он отменит старую анимацию
     * при следующем пересчёте.
     */
    _captureResizeFrame(winData) {
      const st = this.getStorage();
      const boxId = winData && winData.boxId;
      const el = st.getElements(boxId);
      const box = st.getBox(boxId);
      const container = el && el.$container && el.$container[0];

      if (el._resizeFramePrepared) {
        // Кадр уже снят до очистки контента (closeWindow), не перезамеряем
        // опустевший контейнер — иначе анимация стартует с высоты шапки.
        el._resizeFramePrepared = false;
        return;
      }

      el._resizeFrom = { eligible: false };

      if (
        !container ||
        !box ||
        box.status !== "opened" ||
        !winData ||
        !winData.opts ||
        winData.opts.resizeAnimation === false ||
        winData.opts.type === "image" ||
        _prefersReducedMotion() ||
        typeof container.animate !== "function"
      ) {
        return;
      }

      const rect = container.getBoundingClientRect();
      if (!rect || rect.width <= 0 || rect.height <= 0) {
        return;
      }

      let closeBtn = null;
      if (
        el.$box &&
        el.$box.length &&
        el.$closeBtn &&
        el.$closeBtn.length &&
        el.$closeBtn.hasClass("b-xpopup__close_type_outside")
      ) {
        const btnEl = el.$closeBtn[0];
        const btnRect = btnEl.getBoundingClientRect();
        const boxRect = el.$box[0].getBoundingClientRect();
        if (btnRect && boxRect && btnRect.width > 0 && btnRect.height > 0) {
          // Ширина окна меняется мгновенно, поэтому кнопку двигаем только
          // по вертикали — вместе с анимацией высоты/позиции окна.
          closeBtn = { top: btnRect.top - boxRect.top };
        } else if (el._closeBtnPos && el._closeBtnPos.el === btnEl) {
          // Во время загрузки контента кнопка скрыта статусом loading
          // (.b-xpopup_status_loading .b-xpopup__close), поэтому её rect
          // нулевой. Берём последнюю рассчитанную позицию относительно бокса.
          closeBtn = { top: el._closeBtnPos.top };
        }
      }

      el._resizeFrom = {
        eligible: true,
        container: container,
        height: rect.height,
        // Визуальная верхняя граница: CSS top отсчитывается от padding бокса,
        // а он может измениться (например, вместе со скином при переходе).
        rectTop: rect.top,
        closeBtn: closeBtn,
      };
    },

    /**
     * Запускает плавный переход контейнера от прежнего размера к новому.
     * Стили уже итоговые, поэтому по завершении ничего восстанавливать не нужно.
     * Для outside-кнопки, которая пересоздаётся при рендере шапки, двигаем
     * новый элемент через CSS translate от прежней видимой позиции к финальной.
     */
    _startResizeAnimation(el, from, to, closeBtnMove) {
      const container = el.$container && el.$container[0];
      if (!container || typeof container.animate !== "function") {
        return;
      }

      const previous = el._resizeAnim;
      const previousBtn = el._resizeBtnAnim;
      el._resizeAnim = null;
      el._resizeBtnAnim = null;
      _cancelWaapi(previous);
      _cancelWaapi(previousBtn);

      const isShrink = to.height < from.height - 0.5;
      const timing = {
        duration: RESIZE_ANIMATION_DURATION,
        easing: isShrink
          ? RESIZE_ANIMATION_EASING_SHRINK
          : RESIZE_ANIMATION_EASING,
      };

      // Анимируем только высоту и вертикальную позицию: ширина меняется
      // мгновенно, чтобы текст и кнопки нового контента сразу раскладывались
      // в итоговой ширине и не перестраивались/не «прыгали» по ходу движения.
      let animation;
      try {
        animation = container.animate(
          [
            {
              height: from.height + "px",
              top: from.top + "px",
              // Итоговые min/max-height могли бы сразу обрезать старую
              // высоту (или растянуть её), поэтому ведём их вместе с height.
              minHeight: from.height + "px",
              maxHeight: from.height + "px",
            },
            {
              height: to.height + "px",
              top: to.top + "px",
              minHeight: to.height + "px",
              maxHeight: to.height + "px",
            },
          ],
          timing,
        );
      } catch (e) {
        return;
      }

      el._resizeAnim = animation;

      if (
        closeBtnMove &&
        closeBtnMove.el &&
        typeof closeBtnMove.el.animate === "function"
      ) {
        _startWaapi(
          el,
          "_resizeBtnAnim",
          closeBtnMove.el,
          [
            { translate: "0px " + closeBtnMove.dy + "px" },
            { translate: "0px 0px" },
          ],
          timing,
        );
      }

      const finished = animation && animation.finished;
      if (!finished || typeof finished.then !== "function") {
        // Без Promise завершения не считаем анимацию активной
        el._resizeAnim = null;
        _cancelWaapi(animation);
        _cancelWaapi(el._resizeBtnAnim);
        el._resizeBtnAnim = null;
        return;
      }

      const win = this;
      finished.then(
        function () {
          if (el._resizeAnim !== animation) return;
          el._resizeAnim = null;

          const boxEl = el.$box && el.$box[0];
          if (!boxEl || !boxEl.isConnected) return;

          // Один финальный пересчёт без анимации: синхронизирует размеры
          // на случай, если контент менялся во время движения окна.
          win._updateBoxSize(el);
          if (el.$contentContainer) {
            el._lastContentWidth = el.$contentContainer.outerWidth();
            el._lastContentHeight = el.$contentContainer.outerHeight();
          }
        },
        function () {
          /* отменённая анимация — ничего не делаем */
        },
      );
    },

    _updateContainerSizes(isMobileInsetRetry, elArg, winDataArg) {
      const win = this;
      const st = this.getStorage();
      const el =
        elArg ||
        (winDataArg && winDataArg.boxId !== undefined
          ? st.getElements(winDataArg.boxId)
          : st.getElements());
      const winData =
        winDataArg || st.getCurrentWindow(el && el._boxId);

      if (!el.$container || !winData) {
        // Если $container пустой, значит _updateContainerSizes() был вызван при закрытии бокса.
        // В этом случае никаких пересчетов делать не нужно.
        return;
      }

      const fromFrame = el._resizeFrom || null;
      el._resizeFrom = null;

      // Побочный пересчёт во время активной анимации (ResizeObserver,
      // повторный _updateBoxSize в _performRender) не должен сбрасывать
      // стили и прерывать движение.
      if (!fromFrame && el._resizeAnim) {
        return;
      }

      // Намеренное обновление окна во время анимации: прерываем старую,
      // чтобы новый переход стартовал с сохранённого визуального кадра.
      if (fromFrame && el._resizeAnim) {
        win._cancelResizeAnimation(el);
      }

      const canAnimateFrom =
        !!(fromFrame && fromFrame.eligible) &&
        fromFrame.container === el.$container[0];

      // ===================================================================
      // ВЫЧИСЛЕНИЕ БАЗОВЫХ РАЗМЕРОВ
      // ===================================================================

      // ===================================================================
      // АДАПТИВНЫЙ РЕЖИМ (RESPONSIVE)
      // Включается на смартфоне для sizeMode 'auto' и 'screen'.
      // Класс ставим ДО расчёта размеров: он обнуляет CSS-переменные
      // отступов и скруглений скина, поэтому winHeight должен считаться
      // уже без вертикальных отступов бокса.
      // Inline min-height контента мог остаться от прошлого расчёта —
      // сбрасываем, иначе он растянет окно на десктопе или при смене окна.
      // ===================================================================
      const isPhone = xpopupUtils.isPhone();
      const resolvedPosition = xpopupUtils.resolvePosition
        ? xpopupUtils.resolvePosition(
            winData.opts.resolvedPosition || winData.opts.position,
          )
        : "center";
      const isDrawer = resolvedPosition !== "center";
      const isResponsive = !!(
        !isDrawer &&
        winData.opts.responsive &&
        winData.opts.sizeMode !== "strict" &&
        isPhone
      );
      const canUseSideInset = !!(
        !isDrawer &&
        !isResponsive &&
        winData.opts.sizeMode !== "screen"
      );

      // Сначала оба изменения стилей, затем чтение вычисленного padding:
      // браузер пересчитает layout один раз, без чередования запись/чтение.
      el.$box.toggleClass("b-xpopup_responsive", isResponsive);
      if (!isMobileInsetRetry) {
        el.$box.removeClass("b-xpopup_mobile-inset");
      }
      el.$contentContainer.css("min-height", "");

      // Учтём отступы xpopup-окна, если они были заданы в стилях xpopup
      const vertMargins =
        (parseInt(el.$box.css("padding-top"), 10) || 0) +
        (parseInt(el.$box.css("padding-bottom"), 10) || 0);
      const horizMargins =
        (parseInt(el.$box.css("padding-left"), 10) || 0) +
        (parseInt(el.$box.css("padding-right"), 10) || 0);
      const winWidth = window.innerWidth - horizMargins;
      const winHeight = window.innerHeight - vertMargins;

      const css = {};

      // Сбросим размеры/стили окна
      el.$container.attr("style", "");

      // ===================================================================
      // ПРИМЕНЕНИЕ ЗАДАННЫХ РАЗМЕРОВ
      // ===================================================================

      if (winData.opts.minWidth) {
        css.minWidth = _parseSize(winData.opts.minWidth, winWidth);
        if (css.minWidth > winWidth) {
          css.minWidth = winWidth;
        }
      }
      if (winData.opts.width) {
        css.width = _parseSize(winData.opts.width, winWidth);
        if (css.width > winWidth) {
          css.width = winWidth;
        }
      }
      if (winData.opts.maxWidth) {
        css.maxWidth = _parseSize(winData.opts.maxWidth, winWidth);
      }

      if (winData.opts.minHeight) {
        css.minHeight = _parseSize(winData.opts.minHeight, winHeight);
      }
      if (winData.opts.height) {
        css.height = _parseSize(winData.opts.height, winHeight);
      }
      if (winData.opts.maxHeight) {
        css.maxHeight = _parseSize(winData.opts.maxHeight, winHeight);
      }

      // ===================================================================
      // УСЛОВНАЯ УСТАНОВКА РАЗМЕРОВ ОКНА
      // 1) Если заданы maxHeight, height — используем их
      // 2) Если sizeMode == 'screen' — height = winHeight (на весь экран)
      // 3) Если sizeMode == 'auto' — вычисляем оптимальные размеры (с кэшированием)
      // ===================================================================
      let shouldCenter = false;

      if (isDrawer) {
        // Drawer / bottom-sheet: панель прижата к выбранному краю.
        if (resolvedPosition === "left" || resolvedPosition === "right") {
          let drawerWidth = winData.opts.width;
          if (!drawerWidth) {
            let cssVar = "";
            try {
              if (window.getComputedStyle && el.$box && el.$box[0]) {
                cssVar = String(
                  window
                    .getComputedStyle(el.$box[0])
                    .getPropertyValue("--xpopup_drawer_width") || "",
                ).trim();
              }
            } catch (e) {
              cssVar = "";
            }
            drawerWidth = cssVar || 360;
          }
          const parsedWidth = _parseSize(drawerWidth, winWidth) || 360;
          const finalWidth = Math.max(0, Math.min(parsedWidth, winWidth));
          css.width = css.minWidth = css.maxWidth = finalWidth;
          css.height = css.minHeight = css.maxHeight = winHeight;
          css.top = 0;
          css.overflow = "hidden";
        } else {
          // top / bottom: ширина 100%, высота по контенту до max-height (85vh)
          const drawerMax = Math.round(winHeight * 0.85);
          const maxH = Math.max(
            0,
            Math.min(
              winData.opts.maxHeight
                ? _parseSize(winData.opts.maxHeight, winHeight)
                : drawerMax,
              winHeight,
            ),
          );
          css.width = css.minWidth = css.maxWidth = winWidth;
          css.top = 0;
          css.overflow = "hidden";
          if (winData.opts.height) {
            const h = Math.max(
              0,
              Math.min(_parseSize(winData.opts.height, winHeight), winHeight),
            );
            css.height = css.minHeight = Math.min(h, maxH || h);
            css.maxHeight = Math.max(maxH, css.height);
          } else {
            css.maxHeight = maxH;
            if (winData.opts.minHeight) {
              css.minHeight = Math.min(
                _parseSize(winData.opts.minHeight, winHeight),
                maxH,
              );
            }
          }
        }
        winData._isFixedSize = true;
      } else if (winData.opts.sizeMode === "auto") {
        if (css.maxWidth && css.maxWidth > winWidth) {
          css.maxWidth = winWidth;
        }

        // Определяем, фиксирован ли размер окна.
        const hasExplicitHeight = winData.opts.height || winData.opts.minHeight;
        const hasExplicitWidth = winData.opts.width || winData.opts.maxWidth;
        const sizeModeFixed = winData.opts.sizeMode !== "auto";
        winData._isFixedSize =
          sizeModeFixed || (hasExplicitHeight && hasExplicitWidth);

        // Нужно ли вычислять размеры контента через клонирование DOM
        const needCalcSize =
          !sizeModeFixed && !css.maxWidth && !hasExplicitWidth;

        if (needCalcSize) {
          let contentSize = winData._cachedContentSize;

          // ===================================================================
          // Сбрасываем кэш, если он больше текущей ширины окна.
          // Это предотвращает скачки ширины при ресайзе браузера:
          // кэшированный размер, вычисленный для более широкого экрана,
          // не должен применяться на узком (и наоборот).
          // ===================================================================
          if (contentSize && contentSize.width >= winWidth) {
            winData._cachedContentSize = null;
            contentSize = null;
          }

          if (!contentSize) {
            contentSize = win._calcContentSize(css, el);
            const hasContentSize =
              contentSize && Object.keys(contentSize).length > 0;

            if (hasContentSize) {
              // Кэшируем только если размер меньше ширины окна
              if (contentSize.width < winWidth) {
                winData._cachedContentSize = contentSize;
              }
              css.maxWidth = contentSize.width;
            }
          } else {
            css.maxWidth = contentSize.width;
          }

          // Если автоматически полученный css.maxWidth равен ширине окна,
          // принудительно уменьшаем для удобства восприятия
          if (css.maxWidth === winWidth) {
            if (css.maxWidth >= 768 && css.maxWidth < 1024) {
              css.maxWidth = winWidth * 0.85;
            } else if (css.maxWidth > 1024) {
              css.maxWidth = winWidth * 0.75;
            }
          }
        }

        // На смартфоне адаптивное окно занимает всю высоту экрана и
        // прижато к верху. top: 0 обязателен: до этого окно могло быть
        // отцентрировано по своей старой (меньшей) высоте.
        if (isResponsive) {
          css.minHeight = winHeight;
          css.top = 0;
        } else {
          shouldCenter = true;
        }
      } else if (winData.opts.sizeMode === "screen") {
        // Режим "на весь экран" — размеры фиксированы
        css.height = css.minHeight = css.maxHeight = winHeight;
        css.width = css.minWidth = css.maxWidth = winWidth;
        css.overflow = "hidden";
      } else {
        /* strict mode */
        // Режим strict — размеры заданы явно, центрируем по вертикали
        shouldCenter = true;
      }

      // Применяем итоговые размеры контейнера одним пакетом
      if (Object.keys(css).length > 0) {
        el.$container.css(css);
      }

      // ===================================================================
      // ЧТЕНИЕ ГЕОМЕТРИИ ПЕРЕД ПОСЛЕДУЮЩИМИ ЗАПИСЯМИ СТИЛЕЙ
      // Объединяем замеры в один проход, чтобы не чередовать чтение и запись
      // layout и не вызывать лишние пересчёты геометрии.
      // ===================================================================
      const containerHeight = el.$container.height();
      const containerOuterHeight = el.$container.outerHeight();
      const containerWidth = el.$container.width();
      const headerOuterHeight =
        isResponsive && el.$header ? el.$header.outerHeight() : 0;
      const footerOuterHeight =
        isResponsive && el.$footer ? el.$footer.outerHeight() : 0;
      const newHeaderHeight = el.$headerContainer.outerHeight() + "px";
      const newWindowHeight = containerOuterHeight + "px";

      // Компактные окна (высота меньше экрана), которые упираются в боковые
      // края viewport, не должны прилипать к ним. Полноэкранные и высокие
      // окна остаются edge-to-edge. Ширину нужно пересчитать уже с учётом
      // padding бокса, поэтому делаем один повторный проход после замера.
      if (
        canUseSideInset &&
        !isMobileInsetRetry &&
        containerOuterHeight < winHeight &&
        containerWidth + 0.5 >= winWidth
      ) {
        el.$box.addClass("b-xpopup_mobile-inset");
        if (fromFrame) {
          el._resizeFrom = fromFrame;
        }
        win._updateContainerSizes(true, el, winData);
        return;
      }

      // Вертикальное центрирование для auto/strict режимов
      const centeredTop =
        shouldCenter && containerOuterHeight && containerOuterHeight < winHeight
          ? (winHeight - containerOuterHeight) / 2
          : null;

      // Растягиваем контент на высоту окна за вычетом шапки и футера
      if (isResponsive) {
        el.$contentContainer.css(
          "min-height",
          Math.max(0, winHeight - headerOuterHeight - footerOuterHeight),
        );
      }
      if (centeredTop !== null) {
        el.$container.css({ top: centeredTop });
      }

      // ===================================================================
      // SIZE-HOLDER: применяем размеры области контента к держателю (iframe и т.п.)
      // Берём внутренние (content-box) размеры .b-xpopup__content, а не всего
      // контейнера: иначе padding контента скина добавляется к высоте iframe, и
      // через ResizeObserver окно постепенно «ползёт» вверх до max-height.
      // ===================================================================
      const $sizeHolder = el.$container.find(".b-xpopup__size-holder");
      if ($sizeHolder.length > 0) {
        const hasContentArea = !!(el.$contentContainer && el.$contentContainer.length);
        const holderWidth = hasContentArea
          ? el.$contentContainer.width()
          : containerWidth;
        const holderHeight = hasContentArea
          ? el.$contentContainer.height()
          : containerHeight;
        $sizeHolder.css({
          width: holderWidth,
          height: holderHeight,
        });
      }

      const boxEl = el.$box.get(0);

      // ===================================================================
      // УПРАВЛЕНИЕ СКРОЛЛОМ БОКСА
      // Если высота попапа <= высоты окна — скрываем скролл
      // Если больше — показываем вертикальную полосу прокрутки
      // ===================================================================
      if (isDrawer || containerHeight <= winHeight) {
        el.$box.css({
          overflowX: "hidden",
          overflowY: "hidden",
        });
      } else {
        el.$box.css({
          overflowX: "hidden",
          overflowY: "auto",
        });
      }

      // ===================================================================
      // CSS-ПЕРЕМЕННЫЕ БОКСА
      // Обновляем переменные для использования в CSS-стилях содержимого
      // ===================================================================
      // Обновляем переменные только при реальном изменении значений
      if (
        boxEl.style.getPropertyValue("--xpopup-window-height") !==
          newWindowHeight ||
        boxEl.style.getPropertyValue("--xpopup-window-header-height") !==
          newHeaderHeight
      ) {
        boxEl.style.setProperty("--xpopup-window-height", newWindowHeight);
        boxEl.style.setProperty(
          "--xpopup-window-header-height",
          newHeaderHeight,
        );
      }

      // ===================================================================
      // ПОДГОТОВКА АНИМАЦИИ ИЗМЕНЕНИЯ РАЗМЕРОВ
      // Фиксируем итоговый rect и решаем, есть ли заметная разница.
      // Анимируем только вертикаль (высоту и top): ширина применяется
      // сразу, чтобы контент не перестраивался в промежуточной ширине.
      // ===================================================================
      let resizeTo = null;
      let resizeFromTop = null;
      let containerRect = null;
      if (canAnimateFrom) {
        const containerEl = el.$container[0];
        const toRect = containerEl.getBoundingClientRect();
        containerRect = toRect;
        const toTop = _getContainerTop(containerEl);
        if (toRect && toRect.width > 0 && toRect.height > 0) {
          const viewportHeight =
            window.innerHeight ||
            (document.documentElement &&
              document.documentElement.clientHeight) ||
            winHeight;
          const oldRectBottom = fromFrame.rectTop + fromFrame.height;
          const newRectBottom = toRect.top + toRect.height;
          const outOfViewport =
            fromFrame.rectTop < -0.5 ||
            oldRectBottom > viewportHeight + 0.5 ||
            toRect.top < -0.5 ||
            newRectBottom > viewportHeight + 0.5;
          const heightDelta = Math.abs(
            toRect.height - fromFrame.height,
          );
          const tooLargeHeightDelta =
            heightDelta >
            viewportHeight * RESIZE_ANIMATION_MAX_HEIGHT_DELTA_RATIO + 0.5;

          // Если окно не помещается в viewport или высота меняется слишком
          // сильно (больше 10% высоты экрана), анимация выглядит рвано —
          // применяем новый размер сразу.
          if (!outOfViewport && !tooLargeHeightDelta) {
            // Переводим прежнюю визуальную верхнюю границу в CSS top
            // относительно актуального padding бокса, чтобы окно не прыгало
            // в начале, если padding изменился вместе со скином/опциями.
            const offsetTop = toRect.top - toTop;
            resizeFromTop = fromFrame.rectTop - offsetTop;
            if (
              heightDelta >= RESIZE_ANIMATION_MIN_DELTA ||
              Math.abs(toRect.top - fromFrame.rectTop) >=
                RESIZE_ANIMATION_MIN_DELTA
            ) {
              resizeTo = {
                height: toRect.height,
                top: toTop,
              };
            }
          }
        }
      }

      let closeBtnMove = null;

      // ===================================================================
      // ОБНОВЛЕНИЕ ПОЗИЦИИ OUTSIDE-КНОПКИ ЗАКРЫТИЯ
      //
      // Алгоритм адаптивного позиционирования...
      // ===================================================================
      if (
        el.$closeBtn &&
        el.$closeBtn.hasClass("b-xpopup__close_type_outside")
      ) {
        const MARGIN = 15;

        if (!containerRect) {
          containerRect = el.$container[0].getBoundingClientRect();
        }
        const boxRect = el.$box[0].getBoundingClientRect();

        const isRtl = el.$box && el.$box.attr("dir") === "rtl";
        const spaceTop = containerRect.top;
        const spaceSide = isRtl
          ? containerRect.left
          : winWidth - containerRect.right;

        const btnHalfSize = 15;
        const btnSize = 30;

        const canPlaceOutsideX = spaceSide >= btnHalfSize;
        const canPlaceOutsideY = spaceTop >= btnHalfSize;

        const containerSideRelBox = isRtl
          ? containerRect.left - boxRect.left
          : containerRect.right - boxRect.left;
        const containerTopRelBox = containerRect.top - boxRect.top;

        const outX = isRtl
          ? containerSideRelBox - MARGIN
          : containerSideRelBox + MARGIN;
        const outY = containerTopRelBox - MARGIN;

        const inX = isRtl
          ? containerSideRelBox + MARGIN
          : containerSideRelBox - btnSize - MARGIN;
        const inY = containerTopRelBox + MARGIN;

        let posX, posY;
        let needTransformX = false;
        let needTransformY = false;
        let insideX = false;
        let insideY = false;

        if (canPlaceOutsideX) {
          posX = outX;
          needTransformX = true;
          insideX = false;
        } else {
          posX = inX;
          needTransformX = false;
          insideX = true;
        }

        if (canPlaceOutsideY) {
          posY = outY;
          needTransformY = true;
          insideY = false;
        } else {
          posY = inY;
          needTransformY = false;
          insideY = true;
        }

        // Класс _inside-corner: только если обе координаты внутри
        if (insideX && insideY) {
          el.$closeBtn.addClass("_inside-corner");
        } else {
          el.$closeBtn.removeClass("_inside-corner");
        }

        // Transform
        let transformValue = "";
        if (needTransformX && needTransformY) {
          transformValue = "translate(-50%, -50%)";
        } else if (needTransformX && !needTransformY) {
          transformValue = "translate(-50%, 0)";
        } else if (!needTransformX && needTransformY) {
          transformValue = "translate(0, -50%)";
        } else {
          transformValue = "none";
        }
        el.$closeBtn.css("transform", transformValue);

        el.$closeBtn[0].style.setProperty(
          "--xpopup__close_outside_top",
          posY + "px",
        );
        el.$closeBtn[0].style.setProperty(
          "--xpopup__close_outside_left",
          posX + "px",
        );

        // Аналитическая вертикальная позиция кнопки относительно бокса
        // (top из CSS-переменной с учётом transform). Нужна и во время
        // загрузки, когда кнопка скрыта и её getBoundingClientRect() нулевой.
        const yOffset = needTransformY ? -btnHalfSize : 0;
        let newBtnTop = posY + yOffset;

        const newBtnRect = el.$closeBtn[0].getBoundingClientRect();
        if (
          newBtnRect &&
          boxRect &&
          newBtnRect.width > 0 &&
          newBtnRect.height > 0
        ) {
          newBtnTop = newBtnRect.top - boxRect.top;
        }

        // Запоминаем рассчитанную позицию: пригодится, если кнопка
        // снова окажется скрыта статусом loading во время обновления.
        el._closeBtnPos = {
          el: el.$closeBtn[0],
          top: newBtnTop,
        };

        // Вертикальный сдвиг новой кнопки относительно её прежней позиции.
        // Ширина меняется мгновенно, поэтому по горизонтали кнопка уже на
        // финальном месте; по вертикали едет вместе с контейнером тем же
        // timing-ом, даже если при перестройке шапки элемент пересоздан.
        if (resizeTo && fromFrame.closeBtn) {
          const dy = fromFrame.closeBtn.top - newBtnTop;
          if (Math.abs(dy) >= 0.5) {
            closeBtnMove = { el: el.$closeBtn[0], dy };
          }
        }
      }

      if (resizeTo) {
        win._startResizeAnimation(
          el,
          { height: fromFrame.height, top: resizeFromTop },
          resizeTo,
          closeBtnMove,
        );
      }

      // После изменения размеров/позиции окна открытое меню действий
      // должно оставаться в пределах актуального viewport.
      win._positionHeaderActions(el);
    },

    /**
     * Высчитывает реальные размер окна с содержимым content с учётом текущего скина
     * @param  {[type]} obj [description]
     * @return {[type]}     [description]
     */
    _calcContentSize(css, elArg) {
      const st = this.getStorage();
      const el = elArg || st.getElements();

      if (!el.$content) {
        return {};
      }

      const $boxClone = el.$box.clone().css({
        visibility: "hidden",
      });
      // Клон нужен только для замера ширины контента. Вложенные iframe при
      // клонировании начали бы загружаться заново (и выполнять свои скрипты),
      // поэтому гасим их src. Размеры iframe задаются атрибутами width/height
      // или CSS и не зависят от содержимого, так что замер от этого не меняется.
      $boxClone.find("iframe").attr("src", "about:blank");
      const $container = $boxClone.find(".b-xpopup__content-container");
      const $sizeEl = $container.find(".b-xpopup-size").first();

      //Применим новые размеры к окну, если они были заданы
      // замена $.isEmptyObject на проверку количества ключей
      if (Object.keys(css).length > 0) {
        $container.css(css);
      }

      if ($sizeEl.length > 0) {
        //Когда есть класс 'b-xpopup-size', для автоматического вычисления размера блока
        //необходимо установить float:left. В этом случае нормально отработает выражение вида: style='max-width: 730px; width: 100%;'
        //ВАЖНО: не рекомендуется использовать данный подход и класс b-xpopup-size. Вместо этого лучше исопльзовать b-xpopup-data-container и data-аттрибуты
        $boxClone.css({
          float: "left",
        });

        const sizeEl = $sizeEl.get(0);
        const containerEl = $container.get(0);

        //Наст интересует только значеие sizeEl.style.maxWidth
        if (sizeEl.style.maxWidth && !containerEl.style.width) {
          //Сбросим стиль контейнера (чтобы при смене контента в окне старые установки размеров окна не применялись)
          // $container.attr('style', ''); //должно уже быть сброшено где-то выше, поэтому лишнее
          //Установим containerEl.style.width в sizeEl.style.maxWidth, чтобы выполнить подсчет оптимальных размеров окна
          // containerEl.style.width = sizeEl.style.maxWidth;
          containerEl.style.maxWidth = sizeEl.style.maxWidth;
        }

        const winWidth = $window.width();
        //containerEl.style.width будет в виде 120px, поэтому нужно сделать parsetInt()
        if (parseInt(containerEl.style.width) > winWidth) {
          //Ширина окна не должна быть больше winWidth
          // containerEl.style.width = winWidth;
          containerEl.style.maxWidth = winWidth;
        }
      } else {
        $boxClone.css({
          display: "inline-flex",
        });
      }

      $boxClone.appendTo("body");

      const dim = {
        width: $container.outerWidth(),
        height: $container.height(),
      };

      $boxClone.remove();

      return dim;
    }
  };
})(jQuery);
