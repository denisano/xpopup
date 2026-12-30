(function ($) {
  const xpopupApi = globalThis.XPopup;
  const mixins = (xpopupApi._windowCtrlMixins =
    xpopupApi._windowCtrlMixins || {});

  // Mixin контроллера окна: зум изображений и жесты (pan/pinch/click).
  // Методы подключаются к XpopupWindowCtrl.prototype в xpopup_window_ctrl.js.
  mixins.window_image = {
    /**
     * Режим запуска зума из опции imageZoomTrigger.
     * 'click' (по умолчанию) — одиночный клик/тап,
     * 'dblclick' — двойной клик/тап,
     * 'none' — зум полностью отключён (кнопка-лупа тоже скрывается).
     * Дополнительно принимаем числовые алиасы: 1, 2, false/0.
     */
    _getImageZoomTrigger(winData) {
      const opts = (winData && winData.opts) || {};
      const raw = opts.imageZoomTrigger;
      const value =
        typeof raw === "string" ? raw.trim().toLowerCase() : raw;

      if (
        value === "none" ||
        value === "off" ||
        value === "false" ||
        value === false ||
        value === 0 ||
        value === "0"
      ) {
        return "none";
      }
      if (
        value === "dblclick" ||
        value === "double" ||
        value === "dbl" ||
        value === 2 ||
        value === "2"
      ) {
        return "dblclick";
      }
      // Неизвестное значение — безопасный режим по умолчанию
      return "click";
    },

    /**
     * Кратность зума из опций окна.
     * false, 0 или значение <= 1 — зум отключён (возвращает 0).
     * При imageZoomTrigger: 'none' зум также полностью отключён.
     */
    _getImageZoomScale(winData) {
      const opts = (winData && winData.opts) || {};
      if (this._getImageZoomTrigger(winData) === "none") return 0;

      let value = opts.imageZoomScale;
      if (value === undefined || value === null || value === "") {
        value = 2;
      }
      if (value === false || value === 0) return 0;

      const scale = parseFloat(value);
      if (!isFinite(scale) || scale <= 1) return 0;
      // Разумный предел на случай случайного огромного значения
      return Math.min(scale, 10);
    },

    _isImageZoomed(el) {
      el = el || this.getStorage().getElements();
      const zoom = el && el._zoom;
      return !!(zoom && zoom.scale > 1.001);
    },

    /**
     * Базовая геометрия картинки без учёта transform.
     * Картинка центрируется flex-слоем .b-xpopup-image__anim-layer,
     * поэтому центр картинки совпадает с центром слоя.
     */
    _getZoomGeometry(img) {
      // Геометрия слоя и картинки не меняется во время жеста; повторные
      // getBoundingClientRect/offsetWidth на каждом pointermove вызывают
      // лишний пересчёт layout. Инвалидируем кэш при resize/сбросе зума.
      if (img && img._xpopupZoomGeometry) {
        return img._xpopupZoomGeometry;
      }

      const layer =
        img.closest(".b-xpopup-image__anim-layer") || img.parentElement;
      const rect = layer.getBoundingClientRect();
      const geom = {
        cx: rect.left + rect.width / 2,
        cy: rect.top + rect.height / 2,
        layerW: rect.width,
        layerH: rect.height,
        baseW: img.offsetWidth,
        baseH: img.offsetHeight,
      };
      // Нулевую геометрию (картинка ещё не загружена/не отрисована) не кэшируем.
      if (
        img &&
        geom.baseW > 0 &&
        geom.baseH > 0 &&
        geom.layerW > 0 &&
        geom.layerH > 0
      ) {
        img._xpopupZoomGeometry = geom;
      }
      return geom;
    },

    _invalidateZoomGeometry(img) {
      if (img) {
        delete img._xpopupZoomGeometry;
      }
    },

    _cancelZoomApplyFrame(zoom) {
      if (!zoom) return;
      if (zoom.applyRaf) {
        cancelAnimationFrame(zoom.applyRaf);
      }
      zoom.applyRaf = null;
      zoom.pendingApplyImg = null;
    },

    /** Немедленно применяет накопленный за кадр transform изображения. */
    _flushZoomApply(el, zoom) {
      const target = zoom && (zoom.pendingApplyImg || zoom.img);
      this._cancelZoomApplyFrame(zoom);
      if (zoom && target && document.body.contains(target)) {
        this._applyZoomTransform(target, zoom);
        this._applyZoomState(el, zoom);
      }
    },

    /** Ограничивает сдвиг картинки, чтобы она не уезжала за пределы слоя */
    _clampZoom(zoom, geom) {
      const maxX = Math.max(0, (geom.baseW * zoom.scale - geom.layerW) / 2);
      const maxY = Math.max(0, (geom.baseH * zoom.scale - geom.layerH) / 2);
      zoom.x = Math.max(-maxX, Math.min(maxX, zoom.x));
      zoom.y = Math.max(-maxY, Math.min(maxY, zoom.y));
    },

    _applyZoomTransform(img, zoom) {
      img.style.transform =
        zoom.scale > 1.001
          ? "translate3d(" +
            zoom.x.toFixed(2) +
            "px," +
            zoom.y.toFixed(2) +
            "px,0) scale(" +
            zoom.scale.toFixed(4) +
            ")"
          : "";
    },

    _updateZoomButton(el, zoomed) {
      if (!el || !el.$imageActions) return;
      const $btn = el.$imageActions.find(".b-xpopup__image-action_zoom");
      if (!$btn.length) return;

      const winData = this.getStorage().getCurrentWindow(el && el._boxId);
      const label = xpopupApi.t(
        zoomed ? "Label__ZoomOut" : "Label__ZoomIn",
        null,
        winData,
      );
      $btn
        .toggleClass("b-xpopup__image-action_active", !!zoomed)
        .attr("aria-pressed", zoomed ? "true" : "false")
        .attr("aria-label", label)
        .attr("title", label);
      $btn
        .find(".b-xpopup-ico")
        .toggleClass("b-xpopup-ico_zoom-in", !zoomed)
        .toggleClass("b-xpopup-ico_zoom-out", !!zoomed);
    },

    _applyZoomState(el, zoom) {
      const zoomed = zoom.scale > 1.001;
      if (zoom._appliedZoomed === zoomed) return;
      zoom._appliedZoomed = zoomed;

      if (el.$box) {
        el.$box.toggleClass("b-xpopup-option_zoomed_true", zoomed);
      }
      this._updateZoomButton(el, zoomed);
    },

    /**
     * Меняет масштаб с сохранением точки под якорем (anchorX, anchorY).
     * Если якорь не передан — используется центр картинки.
     */
    _zoomTo(el, img, scale, anchorX, anchorY) {
      const zoom = el._zoom;
      if (!zoom) return;

      const maxScale =
        this._getImageZoomScale(
          this.getStorage().getCurrentWindow(el && el._boxId),
        ) || 1;
      const next = Math.max(1, Math.min(scale, maxScale));

      if (next <= 1.001) {
        this._resetImageZoom(el);
        return;
      }

      const geom = this._getZoomGeometry(img);
      const prev = zoom.scale;
      const ax = typeof anchorX === "number" ? anchorX : geom.cx;
      const ay = typeof anchorY === "number" ? anchorY : geom.cy;

      this._cancelZoomApplyFrame(zoom);

      // Экранная точка = центр картинки + scale * локальная точка + translate.
      // Подбираем translate так, чтобы точка под якорем осталась на месте.
      zoom.x = ax - geom.cx - (ax - geom.cx - zoom.x) * (next / prev);
      zoom.y = ay - geom.cy - (ay - geom.cy - zoom.y) * (next / prev);
      zoom.scale = next;
      zoom.img = img;

      this._clampZoom(zoom, geom);
      img.classList.remove("b-xpopup-image__img_dragging");
      this._applyZoomTransform(img, zoom);
      this._applyZoomState(el, zoom);
    },

    _zoomToggleAt(el, img, clientX, clientY) {
      const zoom = el._zoom;
      if (!zoom) return;

      const maxScale = this._getImageZoomScale(
        this.getStorage().getCurrentWindow(el && el._boxId),
      );
      if (maxScale <= 1) return;

      if (zoom.scale > 1.001) {
        this._resetImageZoom(el);
      } else {
        this._zoomTo(el, img, maxScale, clientX, clientY);
      }
    },

    _resetImageZoom(el) {
      el = el || this.getStorage().getElements();
      if (!el) return;
      const zoom = el._zoom;
      if (!zoom) return;

      if (zoom.followRaf) {
        cancelAnimationFrame(zoom.followRaf);
        zoom.followRaf = null;
      }
      this._cancelZoomApplyFrame(zoom);
      zoom.followTarget = null;

      if (zoom.img && document.body.contains(zoom.img)) {
        this._invalidateZoomGeometry(zoom.img);
        zoom.img.style.transform = "";
        zoom.img.classList.remove("b-xpopup-image__img_dragging");
      }
      zoom.img = null;
      zoom.scale = 1;
      zoom.x = 0;
      zoom.y = 0;
      zoom._appliedZoomed = false;

      if (zoom.pointers) {
        zoom.pointers.forEach(function (p, id) {
          try {
            if (
              p.img &&
              p.img.hasPointerCapture &&
              p.img.hasPointerCapture(id)
            ) {
              p.img.releasePointerCapture(id);
            }
          } catch (e) {
            /* игнорируем */
          }
        });
        zoom.pointers.clear();
      }
      zoom.pinch = null;
      zoom.drag = null;
      zoom.lastTapTime = 0;

      if (el.$box) {
        el.$box.removeClass("b-xpopup-option_zoomed_true");
      }
      this._updateZoomButton(el, false);
    },

    /** Пересчитывает границы панорамирования после ресайза окна */
    _refreshImageZoom(elArg) {
      const el = elArg || this.getStorage().getElements();
      const zoom = el && el._zoom;
      if (!zoom || zoom.scale <= 1.001 || !zoom.img) return;
      if (!document.body.contains(zoom.img)) return;

      this._invalidateZoomGeometry(zoom.img);
      this._cancelZoomApplyFrame(zoom);
      this._clampZoom(zoom, this._getZoomGeometry(zoom.img));
      this._applyZoomTransform(zoom.img, zoom);
    },

    _destroyImageZoom(el) {
      const zoom = el && el._zoom;
      if (!zoom) return;

      if (zoom.followRaf) {
        cancelAnimationFrame(zoom.followRaf);
        zoom.followRaf = null;
      }
      this._cancelZoomApplyFrame(zoom);
      if (zoom.img) {
        this._invalidateZoomGeometry(zoom.img);
      }

      const h = zoom.handlers;
      if (h && h.boxEl) {
        h.boxEl.removeEventListener("wheel", h.wheel);
        h.boxEl.removeEventListener("pointerdown", h.pointerDown, true);
        h.boxEl.removeEventListener("pointermove", h.pointerMove, true);
        h.boxEl.removeEventListener("pointerup", h.pointerUp, true);
        h.boxEl.removeEventListener("pointercancel", h.pointerUp, true);
        h.boxEl.removeEventListener("pointerleave", h.pointerLeave, true);
        h.boxEl.removeEventListener("click", h.click, true);
      }
      if (el.$container) el.$container.off(".xpopupZoom");
      if (el.$box) el.$box.off(".xpopupZoom");

      el._zoom = null;
    },

    _initImageZoom(elArg, winDataArg) {
      const win = this;
      const st = this.getStorage();
      const el = elArg || st.getElements();
      const winData =
        winDataArg || st.getCurrentWindow(el && el._boxId);
      const boxId = winData ? winData.boxId : el && el._boxId;

      win._destroyImageZoom(el);

      const zoom = {
        scale: 1,
        x: 0,
        y: 0,
        img: null,
        _appliedZoomed: false,
        pointers: new Map(), // pointerId -> { x, y, img }
        drag: null,
        pinch: null,
        lastTapTime: 0,
        lastTapX: 0,
        lastTapY: 0,
        lastTouchTime: 0,
        suppressDblClickUntil: 0,
        blockSwipeUntil: 0,
        blockClickUntil: 0,
        suppressClickUntil: 0,
        followRaf: null,
        followTarget: null,
        applyRaf: null,
        pendingApplyImg: null,
        handlers: null,
      };
      el._zoom = zoom;

      const $container = el.$container;
      const $box = el.$box;
      const boxEl = $box[0];

      function isZoomEnabled() {
        const cur = st.getCurrentWindow(boxId);
        return (
          !!cur &&
          cur.opts.type === "image" &&
          win._getImageZoomScale(cur) > 1
        );
      }

      function getZoomImg() {
        if (zoom.img && document.body.contains(zoom.img)) return zoom.img;
        if (!el.$content) return null;
        return el.$content.find(".b-xpopup-image__img")[0] || null;
      }

      /** Плавное следование картинки за курсором (через requestAnimationFrame) */
      function scheduleFollow(target) {
        zoom.followTarget = target;
        if (zoom.followRaf) return;

        zoom.followRaf = requestAnimationFrame(function () {
          zoom.followRaf = null;
          if (el._zoom !== zoom || zoom.scale <= 1.001 || !zoom.img) return;
          if (!zoom.followTarget || !document.body.contains(zoom.img)) return;
          if (zoom.pointers.size > 0 || zoom.pinch || zoom.drag) return;

          zoom.x = zoom.followTarget.x;
          zoom.y = zoom.followTarget.y;
          win._clampZoom(zoom, win._getZoomGeometry(zoom.img));
          win._applyZoomTransform(zoom.img, zoom);
        });
      }

      /** Применяет transform не чаще одного раза за кадр (drag/pinch). */
      function scheduleZoomApply(img) {
        zoom.pendingApplyImg = img || zoom.img;
        if (zoom.applyRaf) return;

        zoom.applyRaf = requestAnimationFrame(function () {
          zoom.applyRaf = null;
          const target = zoom.pendingApplyImg;
          zoom.pendingApplyImg = null;
          if (
            el._zoom !== zoom ||
            !target ||
            !document.body.contains(target)
          ) {
            return;
          }
          win._applyZoomTransform(target, zoom);
          win._applyZoomState(el, zoom);
        });
      }

      /** Двойной тап по тач-устройствам (нативный dblclick на iOS ненадёжен) */
      function handleTap(img, x, y) {
        const now = Date.now();
        if (
          now - zoom.lastTapTime < 320 &&
          Math.hypot(x - zoom.lastTapX, y - zoom.lastTapY) < 30
        ) {
          zoom.lastTapTime = 0;
          win._zoomToggleAt(el, img, x, y);
        } else {
          zoom.lastTapTime = now;
          zoom.lastTapX = x;
          zoom.lastTapY = y;
        }
      }

      function startPinch() {
        const pts = Array.from(zoom.pointers.values());
        if (pts.length < 2 || !pts[0].img) return;

        const p1 = pts[0];
        const p2 = pts[1];
        zoom.img = p1.img;
        zoom.drag = null;
        zoom.pinch = {
          dist: Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1,
          midX: (p1.x + p2.x) / 2,
          midY: (p1.y + p2.y) / 2,
          scale: zoom.scale,
          x: zoom.x,
          y: zoom.y,
        };
        zoom.img.classList.add("b-xpopup-image__img_dragging");

        // Захватываем указатели, чтобы получать move/up за пределами картинки
        zoom.pointers.forEach(function (p, id) {
          try {
            p.img.setPointerCapture(id);
          } catch (e) {
            /* игнорируем */
          }
        });
      }

      function updatePinch() {
        const pinch = zoom.pinch;
        if (!pinch) return;
        const pts = Array.from(zoom.pointers.values());
        if (pts.length < 2 || !zoom.img) return;

        const p1 = pts[0];
        const p2 = pts[1];
        const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
        const midX = (p1.x + p2.x) / 2;
        const midY = (p1.y + p2.y) / 2;
        const maxScale = win._getImageZoomScale(st.getCurrentWindow(boxId));
        const geom = win._getZoomGeometry(zoom.img);

        const next = Math.max(
          1,
          Math.min(pinch.scale * (dist / pinch.dist), maxScale),
        );
        // Точка под начальной серединой пальцев следует за текущей серединой
        const px = (pinch.midX - geom.cx - pinch.x) / pinch.scale;
        const py = (pinch.midY - geom.cy - pinch.y) / pinch.scale;
        zoom.scale = next;
        zoom.x = midX - geom.cx - next * px;
        zoom.y = midY - geom.cy - next * py;

        win._clampZoom(zoom, geom);
        scheduleZoomApply(zoom.img);
      }

      function onPointerDown(e) {
        if (!isZoomEnabled()) return;
        const img =
          e.target && e.target.closest
            ? e.target.closest(".b-xpopup-image__img")
            : null;
        if (!img) return;
        if (e.pointerType === "mouse" && e.button !== 0) return;

        zoom.img = img;
        if (e.pointerType === "touch") {
          zoom.lastTouchTime = Date.now();
        }
        zoom.pointers.set(e.pointerId, {
          x: e.clientX,
          y: e.clientY,
          startX: e.clientX,
          startY: e.clientY,
          img: img,
        });

        if (zoom.pointers.size >= 2) {
          startPinch();
          e.preventDefault();
          return;
        }

        if (zoom.scale > 1.001) {
          zoom.drag = {
            id: e.pointerId,
            startX: e.clientX,
            startY: e.clientY,
            originX: zoom.x,
            originY: zoom.y,
            moved: false,
          };
          zoom.followTarget = null;
          try {
            img.setPointerCapture(e.pointerId);
          } catch (err) {
            /* игнорируем */
          }
        }
      }

      function onPointerMove(e) {
        if (zoom.pointers.has(e.pointerId)) {
          const p = zoom.pointers.get(e.pointerId);
          p.x = e.clientX;
          p.y = e.clientY;

          if (zoom.pinch) {
            updatePinch();
            e.preventDefault();
            return;
          }

          if (zoom.drag && zoom.drag.id === e.pointerId) {
            const dx = e.clientX - zoom.drag.startX;
            const dy = e.clientY - zoom.drag.startY;
            if (
              !zoom.drag.moved &&
              Math.max(Math.abs(dx), Math.abs(dy)) < 4
            ) {
              return;
            }
            if (!zoom.drag.moved) {
              zoom.drag.moved = true;
              zoom.img.classList.add("b-xpopup-image__img_dragging");
            }
            zoom.x = zoom.drag.originX + dx;
            zoom.y = zoom.drag.originY + dy;
            win._clampZoom(zoom, win._getZoomGeometry(zoom.img));
            scheduleZoomApply(zoom.img);
            e.preventDefault();
          }
          return;
        }

        // Следование за курсором (мышь/перо, без нажатия) при переполнении
        if (
          e.pointerType === "touch" ||
          zoom.scale <= 1.001 ||
          zoom.pointers.size > 0 ||
          zoom.pinch ||
          zoom.drag ||
          (e.buttons & 1) !== 0 ||
          !zoom.img ||
          !document.body.contains(zoom.img)
        ) {
          return;
        }
        if (
          e.target &&
          e.target.closest &&
          e.target.closest(
            ".b-xpopup__arrow, .b-xpopup__close, .b-xpopup__image-actions, .b-xpopup-image__thumbs",
          )
        ) {
          return;
        }

        const geom = win._getZoomGeometry(zoom.img);
        const maxX = Math.max(
          0,
          (geom.baseW * zoom.scale - geom.layerW) / 2,
        );
        const maxY = Math.max(
          0,
          (geom.baseH * zoom.scale - geom.layerH) / 2,
        );
        if (maxX === 0 && maxY === 0) return;

        const nx = Math.max(
          -1,
          Math.min(1, (e.clientX - geom.cx) / (geom.layerW / 2 || 1)),
        );
        const ny = Math.max(
          -1,
          Math.min(1, (e.clientY - geom.cy) / (geom.layerH / 2 || 1)),
        );
        // Курсор правее — показываем правую часть картинки (сдвиг влево)
        scheduleFollow({ x: -nx * maxX, y: -ny * maxY });
      }

      function onPointerUp(e) {
        if (!zoom.pointers.has(e.pointerId)) return;
        const pointer = zoom.pointers.get(e.pointerId);
        zoom.pointers.delete(e.pointerId);
        try {
          if (
            pointer.img &&
            pointer.img.hasPointerCapture &&
            pointer.img.hasPointerCapture(e.pointerId)
          ) {
            pointer.img.releasePointerCapture(e.pointerId);
          }
        } catch (err) {
          /* игнорируем */
        }

        const img = pointer.img;
        zoom.img = img;
        // Финальный кадр жеста фиксируем синхронно, не дожидаясь rAF.
        win._flushZoomApply(el, zoom);
        const moved = Math.hypot(
          e.clientX - pointer.startX,
          e.clientY - pointer.startY,
        );

        // Завершение pinch
        if (zoom.pinch) {
          zoom.pinch = null;
          zoom.blockSwipeUntil = Date.now() + 150;
          zoom.blockClickUntil = Date.now() + 150;
          zoom.suppressDblClickUntil = Date.now() + 350;

          if (zoom.pointers.size === 1 && zoom.scale > 1.001) {
            // Один палец остался — продолжаем как перетаскивание
            const entry = zoom.pointers.entries().next().value;
            const id = entry[0];
            const p = entry[1];
            zoom.drag = {
              id: id,
              startX: p.x,
              startY: p.y,
              originX: zoom.x,
              originY: zoom.y,
              moved: true,
            };
            if (img) {
              img.classList.add("b-xpopup-image__img_dragging");
              try {
                img.setPointerCapture(id);
              } catch (err) {
                /* игнорируем */
              }
            }
          } else {
            if (img) img.classList.remove("b-xpopup-image__img_dragging");
            if (zoom.scale <= 1.001) {
              win._resetImageZoom(el);
            } else {
              win._applyZoomState(el, zoom);
            }
          }
          return;
        }

        // Завершение перетаскивания
        if (zoom.drag) {
          const drag = zoom.drag;
          zoom.drag = null;
          if (img) img.classList.remove("b-xpopup-image__img_dragging");
          if (drag.moved) {
            zoom.blockSwipeUntil = Date.now() + 150;
            zoom.blockClickUntil = Date.now() + 150;
            zoom.suppressDblClickUntil = Date.now() + 350;
            return;
          }
        }

        // Тап по тач-устройствам
        if (e.pointerType === "touch" && zoom.pointers.size === 0) {
          if (moved > 10) {
            zoom.lastTapTime = 0;
            // Свайп/жест: гасим возможный синтетический click,
            // чтобы он не запустил зум после листания
            zoom.suppressClickUntil = Date.now() + 400;
            return;
          }

          const trigger = win._getImageZoomTrigger(st.getCurrentWindow(boxId));
          if (trigger === "click") {
            // Одиночный тап: зум/сброс зума. Браузерный click после тапа
            // подавляем, чтобы не переключить зум второй раз.
            zoom.lastTapTime = 0;
            zoom.suppressClickUntil = Date.now() + 400;
            win._zoomToggleAt(el, img, e.clientX, e.clientY);
          } else if (trigger === "dblclick") {
            // Двойной тап: нативный dblclick на iOS ненадёжен
            handleTap(img, e.clientX, e.clientY);
          }
        }
      }

      function onPointerLeave(e) {
        if (e.pointerType === "touch") return;
        if (zoom.scale <= 1.001 || zoom.pointers.size > 0 || !zoom.img) return;
        scheduleFollow({ x: 0, y: 0 });
      }

      // После перетаскивания/пинча или обработанного тапа/свайпа гасим
      // случайный click (например, чтобы не закрылся попап при
      // closeOnContentClick или зум не переключился повторно)
      function onClickCapture(e) {
        const now = Date.now();
        const img =
          e.target && e.target.closest
            ? e.target.closest(".b-xpopup-image__img")
            : null;

        if (zoom.blockClickUntil && now < zoom.blockClickUntil) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }

        // Синтетический click после touch-тапа/свайпа — только по картинке,
        // клики по кнопкам управления не задерживаем
        if (zoom.suppressClickUntil && now < zoom.suppressClickUntil && img) {
          zoom.suppressClickUntil = 0;
          e.preventDefault();
          e.stopPropagation();
          return;
        }

        // Одиночный клик мышью/пером по изображению (режим 'click')
        if (
          img &&
          e.button === 0 &&
          win._getImageZoomTrigger(st.getCurrentWindow(boxId)) === "click"
        ) {
          if (!isZoomEnabled()) return;

          // На тач-устройстве тап уже обработан в pointerup
          if (zoom.lastTouchTime && now - zoom.lastTouchTime < 700) {
            zoom.suppressClickUntil = 0;
            e.preventDefault();
            e.stopPropagation();
            return;
          }

          e.preventDefault();
          e.stopPropagation();
          win._zoomToggleAt(el, img, e.clientX, e.clientY);
        }
      }

      function onWheel(e) {
        if (!isZoomEnabled()) return;
        const img =
          e.target && e.target.closest
            ? e.target.closest(".b-xpopup-image__img")
            : null;
        if (!img) return;
        // Не мешаем активному touch-жесту
        if (zoom.pointers.size > 0 || zoom.pinch) return;
        // Горизонтальный жест трекпада — листание галереи, а не зум.
        if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;

        e.preventDefault();
        zoom.img = img;

        const maxScale = win._getImageZoomScale(st.getCurrentWindow(boxId));
        const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
        const factor = Math.exp(-delta * (e.ctrlKey ? 0.01 : 0.0015));
        const prev = zoom.scale;
        const next = Math.max(1, Math.min(maxScale, prev * factor));
        if (Math.abs(next - prev) < 0.0005) return;

        if (zoom.followRaf) {
          cancelAnimationFrame(zoom.followRaf);
          zoom.followRaf = null;
        }
        zoom.followTarget = null;
        win._zoomTo(el, img, next, e.clientX, e.clientY);
      }

      // Двойной клик мышью по изображению (только в режиме 'dblclick')
      $container.on(
        "dblclick.xpopupZoom",
        ".b-xpopup-image__img",
        function (e) {
          if (!isZoomEnabled()) return;
          if (win._getImageZoomTrigger(st.getCurrentWindow(boxId)) !== "dblclick")
            return;
          const now = Date.now();
          if (now < zoom.suppressDblClickUntil) return;
          if (now - zoom.lastTouchTime < 700) return; // уже обработано как двойной тап
          e.preventDefault();
          e.stopPropagation();
          win._zoomToggleAt(el, this, e.clientX, e.clientY);
        },
      );

      // Кнопка-лупа в панели действий
      $box.on(
        "click.xpopupZoom",
        ".b-xpopup__image-action_zoom",
        function (e) {
          e.preventDefault();
          e.stopPropagation();
          if (!isZoomEnabled()) return;
          const img = getZoomImg();
          if (!img) return;
          win._zoomToggleAt(el, img, null, null);
        },
      );

      zoom.handlers = {
        boxEl: boxEl,
        wheel: onWheel,
        pointerDown: onPointerDown,
        pointerMove: onPointerMove,
        pointerUp: onPointerUp,
        pointerLeave: onPointerLeave,
        click: onClickCapture,
      };
      boxEl.addEventListener("wheel", onWheel, { passive: false });
      boxEl.addEventListener("pointerdown", onPointerDown, true);
      boxEl.addEventListener("pointermove", onPointerMove, true);
      boxEl.addEventListener("pointerup", onPointerUp, true);
      boxEl.addEventListener("pointercancel", onPointerUp, true);
      boxEl.addEventListener("pointerleave", onPointerLeave, true);
      boxEl.addEventListener("click", onClickCapture, true);
    }
  };
})(jQuery);
