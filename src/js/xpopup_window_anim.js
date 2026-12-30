(function ($) {
  const xpopupApi = globalThis.XPopup;
  const xpopupUtils = xpopupApi.getUtils();
  const mixins = (xpopupApi._windowCtrlMixins =
    xpopupApi._windowCtrlMixins || {});

  // Общие WAAPI-хелперы определены в xpopup_window_size.js.
  const {
    prefersReducedMotion: _prefersReducedMotion,
    cancelWaapi: _cancelWaapi,
    startWaapi: _startWaapi,
  } = xpopupApi._windowCtrlAnim;

  function _hasOwn(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  // Mixin контроллера окна: анимации открытия/закрытия бокса и фона.
  // Методы подключаются к XpopupWindowCtrl.prototype в xpopup_window_ctrl.js.
  mixins.window_anim = {
    /**
     * Запускает анимацию бокса через Web Animations API.
     *
     * @param {string} animationType - 'box-open' или 'box-close'
     * @returns {Promise|null} - Promise, который резолвится после завершения анимации,
     *                           или null, если анимация отключена
     */
    _updateBoxAnimation(animationType, elArg, winDataArg) {
      const st = this.getStorage();
      const el = elArg || st.getElements();
      const winData =
        winDataArg || st.getCurrentWindow(el && el._boxId);
      const boxData = winData
        ? st.getBox(winData.boxId)
        : st.getBox(el && el._boxId);

      // На закрытии прежняя анимация (например, ещё идущее открытие) должна
      // быть остановлена, даже если новая анимация отключена или недоступна.
      // Иначе её fill:both может удерживать opacity поверх скрытия окна.
      const stopOnClose = function () {
        if (animationType === "box-close") {
          _cancelWaapi(el._boxAnim);
          el._boxAnim = null;
        }
      };

      if (!winData || !winData.opts.boxAnimation) {
        stopOnClose();
        return null;
      }

      // Анимация открытия нужна только при первом открытии этого бокса
      // (статус 'opening'). При update/цепочке/«Назад» бокс уже 'opened'.
      // Проверяем именно текущий бокс, чтобы независимые боксы анимировались.
      if (animationType === "box-open" && boxData.status !== "opening") {
        return null;
      }

      // Цель анимации
      const $target =
        winData.opts.type === "image"
          ? el.$container.find(".b-xpopup-image__anim-layer")
          : el.$container;

      if (!$target.length) {
        stopOnClose();
        return null;
      }

      if (
        _prefersReducedMotion() ||
        typeof $target[0].animate !== "function"
      ) {
        stopOnClose();
        return null;
      }

      // Определяем эффект
      let effectName =
        animationType === "box-open"
          ? winData.opts.boxAnimationOpen
          : winData.opts.boxAnimationClose;

      // Для drawer-позиций по умолчанию выезжаем с соответствующей стороны.
      const position = xpopupUtils.resolvePosition(
        winData.opts.resolvedPosition || winData.opts.position,
      );
      if (position !== "center" && winData.opts.drawerAnimation !== false) {
        // Для drawer-позиций всегда выезжаем/уезжаем в сторону края,
        // независимо от глобальных fade-in/fade-out и прочих настроек анимации.
        // Кастомную анимацию можно вернуть через drawerAnimation: false.
        effectName =
          animationType === "box-open"
            ? "slide-in-" + position
            : "slide-out-" + position;
      }

      if (!effectName || effectName === "none") {
        stopOnClose();
        return null;
      }

      // Словарь ключевых кадров (keyframes) для каждого эффекта.
      // Эффекты открытия и закрытия разведены: один и тот же эффект
      // (например zoom-out) имеет разные направления в зависимости
      // от типа анимации, поэтому переопределять ключи нельзя.
      const openKeyframesMap = {
        // === Открытие ===
        "fade-in": [
          { opacity: 0, offset: 0 },
          { opacity: 1, offset: 1 },
        ],
        "slide-down": [
          { opacity: 0, transform: "translateY(-50px)", offset: 0 },
          { opacity: 1, transform: "translateY(0)", offset: 1 },
        ],
        "zoom-in": [
          { opacity: 0, transform: "scale(0.7)", offset: 0 },
          { opacity: 1, transform: "scale(1)", offset: 1 },
        ],
        "slide-in-left": [
          { opacity: 1, transform: "translateX(-100%)", offset: 0 },
          { opacity: 1, transform: "translateX(0)", offset: 1 },
        ],
        "slide-in-right": [
          { opacity: 1, transform: "translateX(100%)", offset: 0 },
          { opacity: 1, transform: "translateX(0)", offset: 1 },
        ],
        "slide-in-top": [
          { opacity: 1, transform: "translateY(-100%)", offset: 0 },
          { opacity: 1, transform: "translateY(0)", offset: 1 },
        ],
        "slide-in-bottom": [
          { opacity: 1, transform: "translateY(100%)", offset: 0 },
          { opacity: 1, transform: "translateY(0)", offset: 1 },
        ],
        // zoom-out при открытии — из увеличенного состояния к нормальному
        "zoom-out": [
          { opacity: 0, transform: "scale(1.3)", offset: 0 },
          { opacity: 1, transform: "scale(1)", offset: 1 },
        ],
      };

      const closeKeyframesMap = {
        // === Закрытие ===
        "fade-out": [
          { opacity: 1, offset: 0 },
          { opacity: 0, offset: 1 },
        ],
        "slide-up": [
          { opacity: 1, transform: "translateY(0)", offset: 0 },
          { opacity: 0, transform: "translateY(-50px)", offset: 1 },
        ],
        "zoom-out": [
          { opacity: 1, transform: "scale(1)", offset: 0 },
          { opacity: 0, transform: "scale(0.7)", offset: 1 },
        ],
        "slide-out-left": [
          { opacity: 1, transform: "translateX(0)", offset: 0 },
          { opacity: 1, transform: "translateX(-100%)", offset: 1 },
        ],
        "slide-out-right": [
          { opacity: 1, transform: "translateX(0)", offset: 0 },
          { opacity: 1, transform: "translateX(100%)", offset: 1 },
        ],
        "slide-out-top": [
          { opacity: 1, transform: "translateY(0)", offset: 0 },
          { opacity: 1, transform: "translateY(-100%)", offset: 1 },
        ],
        "slide-out-bottom": [
          { opacity: 1, transform: "translateY(0)", offset: 0 },
          { opacity: 1, transform: "translateY(100%)", offset: 1 },
        ],
      };

      // На закрытии доступны все эффекты (как и раньше): если эффекта нет
      // в «своём» наборе — пробуем набор противоположного направления.
      const keyframes =
        animationType === "box-open"
          ? openKeyframesMap[effectName] || closeKeyframesMap[effectName]
          : closeKeyframesMap[effectName] || openKeyframesMap[effectName];
      if (!keyframes) {
        if (xpopupApi.isDebug()) {
          console.warn("XPopup: unknown animation effect:", effectName);
        }
        stopOnClose();
        return null;
      }

      // Настройки длительности для каждого эффекта
      const timingMap = {
        "fade-in": { duration: 300, easing: "ease", fill: "both" },
        "slide-down": { duration: 250, easing: "ease", fill: "both" },
        "zoom-in": {
          duration: 220,
          easing: "cubic-bezier(.25, .46, .45, .94)",
          fill: "both",
        },
        "fade-out": { duration: 200, easing: "ease", fill: "both" },
        "slide-up": { duration: 200, easing: "ease", fill: "both" },
        "zoom-out": {
          duration: 200,
          easing: "cubic-bezier(.55, .055, .675, .19)",
          fill: "both",
        },
        "slide-in-left": { duration: 260, easing: "ease-out", fill: "both" },
        "slide-in-right": { duration: 260, easing: "ease-out", fill: "both" },
        "slide-in-top": { duration: 260, easing: "ease-out", fill: "both" },
        "slide-in-bottom": { duration: 260, easing: "ease-out", fill: "both" },
        "slide-out-left": { duration: 220, easing: "ease-in", fill: "both" },
        "slide-out-right": { duration: 220, easing: "ease-in", fill: "both" },
        "slide-out-top": { duration: 220, easing: "ease-in", fill: "both" },
        "slide-out-bottom": {
          duration: 220,
          easing: "ease-in",
          fill: "both",
        },
      };

      const timing = timingMap[effectName] || {
        duration: 300,
        easing: "ease",
        fill: "both",
      };

      // Если закрываем во время анимации открытия, стартуем с текущего
      // визуального состояния, чтобы отмена предыдущей не давала скачка.
      let startKeyframes = keyframes;
      if (animationType === "box-close" && el._boxAnim) {
        const cs = window.getComputedStyle($target[0]);
        const first = { ...keyframes[0] };
        const currentOpacity = parseFloat(cs.opacity);
        if (Number.isFinite(currentOpacity)) {
          first.opacity = currentOpacity;
        }
        if (
          _hasOwn(first, "transform") &&
          cs.transform &&
          cs.transform !== "none"
        ) {
          first.transform = cs.transform;
        }
        startKeyframes = [first].concat(keyframes.slice(1));
      }

      // Запускаем анимацию, отменяя предыдущую анимацию этого слота
      const animation = _startWaapi(
        el,
        "_boxAnim",
        $target[0],
        startKeyframes,
        timing,
      );

      // Анимация открытия двигает/масштабирует слой бокса: если пользователь
      // успел сзумить картинку во время анимации, после неё нужно заново
      // замерить геометрию и пересчитать границы панорамирования.
      if (
        animationType === "box-open" &&
        animation &&
        animation.finished &&
        typeof animation.finished.then === "function"
      ) {
        const win = this;
        animation.finished.then(
          function () {
            const currentBoxId =
              winData && winData.boxId !== undefined
                ? winData.boxId
                : el._boxId;
            if (xpopupApi.getStorage().getElements(currentBoxId) !== el)
              return;
            win._refreshImageZoom(el);
          },
          function () {
            /* анимация отменена */
          },
        );
      }

      // Возвращаем Promise, который резолвится после завершения
      return animation && animation.finished ? animation.finished : null;
    },

    /**
     * Запускает анимацию фона через Web Animations API.
     *
     * @param {string} animationType - 'box-open' или 'box-close'
     * @returns {Promise|null}
     */
    _updateBgAnimation(animationType, elArg, winDataArg) {
      const st = this.getStorage();
      const el = elArg || st.getElements();
      const winData =
        winDataArg || st.getCurrentWindow(el && el._boxId);
      const boxData = winData
        ? st.getBox(winData.boxId)
        : st.getBox(el && el._boxId);

      if (!winData || !el.$bg) {
        return null;
      }

      // Анимация открытия нужна только при первом открытии текущего бокса
      if (animationType === "box-open" && boxData.status !== "opening") {
        return null;
      }

      const bgEl = el.$bg[0];
      const canAnimate =
        !!bgEl &&
        typeof bgEl.animate === "function" &&
        !_prefersReducedMotion();

      // При прерывании предыдущей анимации фона (открытие ↔ закрытие)
      // начинаем с текущей прозрачности, чтобы не было скачка.
      let startOpacity = null;
      if (el._bgAnim && bgEl) {
        const currentOpacity = parseFloat(
          window.getComputedStyle(bgEl).opacity,
        );
        if (Number.isFinite(currentOpacity)) {
          startOpacity = currentOpacity;
        }
      }

      if (animationType === "box-open") {
        if (!winData.opts.bgAnimation || !canAnimate) {
          // Без анимации — мгновенно показываем фон
          _cancelWaapi(el._bgAnim);
          el._bgAnim = null;
          el.$bg.css("opacity", 1);
          return null;
        }
        // С анимацией
        const animation = _startWaapi(
          el,
          "_bgAnim",
          bgEl,
          [
            { opacity: startOpacity !== null ? startOpacity : 0 },
            { opacity: 1 },
          ],
          {
            duration: 300,
            easing: "ease",
            fill: "both",
          },
        );
        return animation && animation.finished ? animation.finished : null;
      }

      if (animationType === "box-close") {
        if (!winData.opts.bgAnimation || !canAnimate) {
          // Без анимации — мгновенно скрываем фон
          _cancelWaapi(el._bgAnim);
          el._bgAnim = null;
          el.$bg.css("opacity", 0);
          return null;
        }
        // С анимацией
        const animation = _startWaapi(
          el,
          "_bgAnim",
          bgEl,
          [
            { opacity: startOpacity !== null ? startOpacity : 1 },
            { opacity: 0 },
          ],
          {
            duration: 200,
            easing: "ease",
            fill: "both",
          },
        );
        return animation && animation.finished ? animation.finished : null;
      }

      return null;
    }
  };
})(jQuery);
