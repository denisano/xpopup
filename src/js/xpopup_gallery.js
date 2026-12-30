(function ($) {
  const xpopupApi = globalThis.XPopup;

  /** Учитывает системную настройку уменьшенного движения. */
  function _prefersReducedMotion() {
    try {
      return !!(
        window.matchMedia &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches
      );
    } catch (e) {
      return false;
    }
  }

  /** Достает data-xpopup-* опции элемента-триггера. */
  function _extractTriggerOptions(el) {
    if (!el) return null;
    const data = $(el).data();
    const o = {};
    Object.keys(data).forEach(function (key) {
      if (key.indexOf("xpopup") !== 0) return;
      let name = key.slice(6);
      if (!name) return;
      name = name.charAt(0).toLowerCase() + name.slice(1);
      const value = data[key];
      o[name] = value === "true" ? true : value === "false" ? false : value;
    });
    return Object.keys(o).length ? o : null;
  }

  function _translateX(px) {
    return "translate3d(" + px + "px, 0px, 0px)";
  }

  // Пауза между wheel-событиями, после которой жест считается новым.
  // На трекпаде Chrome инерция дополнительно помечается event.momentum.
  const WHEEL_GESTURE_GAP = 60;
  const WHEEL_IDLE_TIME = 120;

  // Бюджет предзагрузки и кэша кадров: держим рядом с текущим только
  // ограниченное окно и не выкачиваем весь альбом целиком.
  const PRELOAD_FORWARD = 5;
  const PRELOAD_BACKWARD = 2;
  const PRELOAD_DELAY = 500;
  const CACHE_LIMIT = 10;

  function _isOnlyImageSource(winData) {
    return !!(winData && winData.opts && winData.opts.type === "image");
  }

  /**
   * Контроллер галереи изображений.
   *
   * Отвечает за:
   * - сбор элементов одной галереи (rel="xbox[...]", .b-xpopup-gallery, galleryId);
   * - кэш и предзагрузку соседних изображений;
   * - сцену со слайдами и переходы только через transform translate3d;
   * - стрелки/клавиатуру/горизонтальный drag и возврат на краях;
   * - вертикальный свайп закрытия;
   * - очистку ресурсов при закрытии/замене контента.
   */
  class XpopupGallery {
    constructor() {
      // Значение по умолчанию для плагина (на случай использования вне image).
      this.defaults = {};
    }

    /** Собирает элементы текущей галереи и начальный индекс. */
    _resolve(winData, currentSrc) {
      const trigger = winData && winData.triggerEl;
      const opts = (winData && winData.opts) || {};
      const items = [];
      let index = 0;

      if (trigger && _isOnlyImageSource(winData)) {
        const $trigger = $(trigger);
        const rel = trigger.getAttribute && trigger.getAttribute("rel");
        const triggerGalleryId =
          $trigger.data("xpopupGalleryId") ||
          (trigger.getAttribute && trigger.getAttribute("data-xpopup-gallery-id"));
        const hasGalleryClass =
          trigger.classList && trigger.classList.contains("b-xpopup-gallery");

        let group = [];
        if (rel && rel.indexOf("xbox") !== -1) {
          group = Array.prototype.slice
            .call(document.querySelectorAll("[rel]"))
            .filter(function (el) {
              return el.getAttribute("rel") === rel;
            });
        } else if (hasGalleryClass || opts.galleryId) {
          const galleryId = hasGalleryClass
            ? triggerGalleryId || "default"
            : opts.galleryId;
          group = Array.prototype.slice
            .call(document.querySelectorAll(".b-xpopup-gallery"))
            .filter(function (el) {
              const id = $(el).data("xpopupGalleryId") || "default";
              return id === galleryId;
            });
        }

        if (group.length) {
          group.forEach(function (el) {
            if (items.indexOf(el) === -1) items.push(el);
          });
          index = items.indexOf(trigger);
          if (index === -1) {
            items.unshift(trigger);
            index = 0;
          }
        } else {
          items.push(trigger);
          index = 0;
        }
      }

      if (!items.length) {
        items.push(null);
      }

      const resolved = items.map(
        function (el, itemIndex) {
          const triggerOptions = _extractTriggerOptions(el);
          let src = "";
          if (el) {
            src =
              (triggerOptions && triggerOptions.content) ||
              el.getAttribute("href") ||
              el.getAttribute("src") ||
              "";
          }
          if (!src && itemIndex === index) {
            src = currentSrc || opts.content || "";
          }
          const title =
            (triggerOptions && triggerOptions.headerCaption) ||
            (el && el.getAttribute && el.getAttribute("title")) ||
            "";
          let thumb =
            (triggerOptions && triggerOptions.thumb) ||
            (el && el.getAttribute &&
              (el.getAttribute("data-xpopup-thumb") ||
                el.getAttribute("data-thumb"))) ||
            "";
          if (!thumb && el && el.querySelector) {
            const preview = el.querySelector("img");
            if (preview) {
              // Сначала берём реальный источник ленивого превью, затем src.
              thumb =
                preview.getAttribute("data-src") ||
                preview.getAttribute("data-lazy-src") ||
                preview.getAttribute("src") ||
                preview.currentSrc ||
                "";
            }
          }
          if (!thumb) thumb = src;
          return {
            el: el,
            src: src,
            title: title,
            thumb: thumb,
            triggerOptions: triggerOptions,
          };
        }.bind(this),
      );

      // Если изображение открыли программно с другим content, текущий кадр
      // должен показывать именно его.
      if (
        currentSrc &&
        resolved[index] &&
        resolved[index].src !== currentSrc
      ) {
        resolved[index].src = currentSrc;
      }

      return { items: resolved, index: index };
    }

    /** Готовит состояние галереи для окна (вызывается при загрузке image). */
    prepare(winData, currentSrc) {
      if (!winData || !winData.opts) return null;
      const previous = winData._gallery;
      if (previous && previous.cache) this.release(winData);

      const resolved = this._resolve(winData, currentSrc);

      // Явно переданный заголовок окна (не из data-атрибута триггера)
      // должен оставаться одинаковым для всех кадров галереи.
      let captionOverride = null;
      if (
        winData.overrideOptions &&
        Object.prototype.hasOwnProperty.call(
          winData.overrideOptions,
          "headerCaption",
        )
      ) {
        captionOverride = winData.overrideOptions.headerCaption;
      } else if (
        winData.passedOptions &&
        Object.prototype.hasOwnProperty.call(
          winData.passedOptions,
          "headerCaption",
        )
      ) {
        captionOverride = winData.passedOptions.headerCaption;
      }

      const meta = {
        items: resolved.items,
        index: resolved.index,
        active: resolved.items.length > 1,
        captionOverride: captionOverride,
        cache: Object.create(null),
        preloadTimer: null,
      };
      winData._gallery = meta;

      if (winData.opts.preloader !== false) {
        this._preloadAround(winData, meta.index);
      }
      return meta;
    }

    /** Текущий элемент галереи. */
    getCurrentItem(winData) {
      const meta = winData && winData._gallery;
      if (!meta || !meta.items) return null;
      return meta.items[meta.index] || null;
    }

    /** Заголовок текущего изображения (для .b-xpopup__image-title). */
    getTitle(winData) {
      const meta = winData && winData._gallery;
      if (meta) {
        if (meta.captionOverride !== null && meta.captionOverride !== undefined) {
          return meta.captionOverride;
        }
        const item = this.getCurrentItem(winData);
        return (item && item.title) || "";
      }
      const opts = (winData && winData.opts) || {};
      if (opts.headerCaption) return opts.headerCaption;
      if (winData && winData.triggerEl) {
        return winData.triggerEl.getAttribute("title") || "";
      }
      return "";
    }

    /** Данные для счётчика галереи. */
    getCounter(winData) {
      const meta = winData && winData._gallery;
      if (!meta || !meta.items) return null;
      return { index: meta.index, count: meta.items.length };
    }

    /** Активна ли gallery-навигация (больше одного изображения). */
    isActive(winData) {
      const meta = winData && winData._gallery;
      return !!(meta && meta.active);
    }

    /**
     * Индекс соседнего кадра в направлении direction ('left'|'right').
     * Возвращает -1, если кадра нет (например, край без galleryLoop).
     */
    getNeighborIndex(winData, direction) {
      const meta = winData && winData._gallery;
      if (!meta || !meta.active) return -1;
      const len = meta.items.length;
      if (len < 2) return -1;
      const step = direction === "right" ? 1 : -1;
      const loop = winData.opts.galleryLoop !== false;
      let next = meta.index + step;
      if (next < 0 || next >= len) {
        if (!loop) return -1;
        next = (next + len) % len;
      }
      return next;
    }

    /** Информация для стрелки навигации. */
    getArrowInfo(winData, type) {
      const direction = type === "right" ? "right" : "left";
      const targetIndex = this.getNeighborIndex(winData, direction);
      if (targetIndex === -1) return null;
      const item = winData._gallery.items[targetIndex];
      return {
        direction: direction,
        targetIndex: targetIndex,
        title: (item && item.title) || "",
      };
    }

    // -----------------------------------------------------------------
    // СТРЕЛКИ НАВИГАЦИИ
    // -----------------------------------------------------------------

    /**
     * Создаёт/обновляет обе стрелки и подсветку активного направления.
     * Вызывается контроллером окна после вставки контента и смены кадра.
     */
    syncArrows(winData, el) {
      if (!winData || !winData.opts || !el) return;
      this._updateArrow(winData, el, "left");
      this._updateArrow(winData, el, "right");
      this._applyArrowHighlight(winData, el);
    }

    /** Создаёт стрелку нужного направления: галерея или явная опция. */
    _updateArrow(winData, el, type) {
      const opts = winData.opts;
      if (!opts) return;

      let $arrow = null;
      let arrowData = null;
      let $arrowTrigger = null;
      let galleryArrow = null;

      if (opts[type + "ArrowData"]) {
        arrowData = opts[type + "ArrowData"];
      } else if (opts[type + "ArrowUrl"]) {
        arrowData = arrowData || {};
        arrowData["content"] = opts[type + "ArrowUrl"];
      } else if (opts[type + "ArrowTrigger"]) {
        $arrowTrigger = $(opts[type + "ArrowTrigger"]);
      } else if (opts.type === "image") {
        // Навигация внутри галереи изображений (локальная карусель)
        galleryArrow = this.getArrowInfo(winData, type);
      }

      if (arrowData || $arrowTrigger || galleryArrow) {
        if (opts[type + "ArrowTitle"]) {
          if (arrowData || $arrowTrigger) {
            arrowData = arrowData || {};
            arrowData.headerCaption = opts[type + "ArrowTitle"];
          } else if (galleryArrow) {
            galleryArrow = {
              direction: galleryArrow.direction,
              targetIndex: galleryArrow.targetIndex,
              title: opts[type + "ArrowTitle"],
            };
          }
        }

        const arrowClasses =
          "b-xpopup__arrow b-xpopup__arrow_" +
          type +
          "  b-xpopup-option_close_off";
        const iconClass =
          type === "left"
            ? "b-xpopup-ico_arrow-left"
            : "b-xpopup-ico_arrow-right";
        $arrow = $(
          "<span class='" +
            arrowClasses +
            "' >" +
            "<span class='b-xpopup__arrow-icon'>" +
            "<span class='b-xpopup-ico " +
            iconClass +
            "'></span>" +
            "</span>" +
            "</span>",
        );
        let arrowTitle = null;
        if ($arrowTrigger) {
          arrowTitle = $arrowTrigger.attr("title");
        } else if (galleryArrow) {
          arrowTitle = galleryArrow.title;
        }
        if (arrowTitle) {
          $arrow.find(".b-xpopup__arrow-icon").attr("title", arrowTitle);
        }

        const arrowLabel =
          ($arrowTrigger && $arrowTrigger.attr("title")) ||
          xpopupApi.t(
            type === "left" ? "Label__Previous" : "Label__Next",
            null,
            winData,
          );
        $arrow.attr({
          role: "button",
          tabindex: "0",
          "aria-label": arrowLabel,
        });

        if (galleryArrow && !arrowData && !$arrowTrigger) {
          // Листание галереи: переход в локальной сцене без нового окна
          $arrow.on("click", function (event) {
            if (event) {
              event.preventDefault();
              event.stopPropagation();
            }
            const gallery = xpopupApi.pluginGet("gallery");
            if (gallery && typeof gallery.go === "function") {
              gallery.go(type, winData.boxId);
            }
          });
        } else {
          // Явные стрелки: открытие следующего окна в цепочке
          $arrow.on("click", function () {
            arrowData = arrowData || {};

            // Новый winData наследует пользовательские опции текущего окна.
            const inheritOpts = [
              "skin",
              "skinMod",
              "darkMode",
              "boxAnimation",
              "boxAnimationOpen",
              "boxAnimationClose",
              "resizeAnimation",
              "bgAnimation",
              "closeBtnType",
              "closeOnBgClick",
              "closeOnEsc",
              "galleryLoop",
              "imageShareAction",
              "imageDownloadAction",
              "imageZoomScale",
              "imageZoomTrigger",
              "imageZoomAction",
              "modal",
              "preloader",
              "bodyScrollable",
              "responsive",
            ];

            inheritOpts.forEach(function (key) {
              if (opts[key] !== undefined && arrowData[key] === undefined) {
                arrowData[key] = opts[key];
              }
            });

            arrowData.clickedArrow = type;

            xpopupApi.open(arrowData, $arrowTrigger);
          });
        }

        // Подсветка активной стрелки (последнее направление листания)
        if (opts.clickedArrow === type) {
          $arrow.addClass("b-xpopup__arrow_active");
        }
      }

      // Обновляем стрелку и её контейнер (для image — в $box, чтобы не
      // анимировалась вместе с контентом при смене кадров)
      const propName = "$" + type + "Arrow";
      if (el[propName]) {
        el[propName].remove();
      }
      el[propName] = $arrow;

      if ($arrow) {
        el.$box.append(el[propName]);
      }
    }

    /** Подсвечивает последнюю стрелку/направление листания. */
    _applyArrowHighlight(winData, el) {
      if (!el || !el.$box) return;
      el.$box
        .removeClass("b-clicked-arrow_left")
        .removeClass("b-clicked-arrow_right");
      if (el.$leftArrow) el.$leftArrow.removeClass("b-xpopup__arrow_active");
      if (el.$rightArrow) el.$rightArrow.removeClass("b-xpopup__arrow_active");

      const direction = winData && winData.opts && winData.opts.clickedArrow;
      if (!direction) return;
      el.$box.addClass("b-clicked-arrow_" + direction);
      if (direction === "left" && el.$leftArrow) {
        el.$leftArrow.addClass("b-xpopup__arrow_active");
      } else if (direction === "right" && el.$rightArrow) {
        el.$rightArrow.addClass("b-xpopup__arrow_active");
      }
    }

    /**
     * Обработка ArrowLeft/ArrowRight: клик по соответствующей стрелке.
     * Возвращает true, если клавиша обработана (нужно остановить событие).
     */
    handleArrowKey(e, el) {
      if (!e || !el || (e.keyCode !== 37 && e.keyCode !== 39)) return false;
      const active = document.activeElement;
      const activeTag = active && active.tagName;
      if (
        activeTag === "TEXTAREA" ||
        activeTag === "INPUT" ||
        activeTag === "SELECT" ||
        (active && active.isContentEditable)
      ) {
        return false;
      }
      if (e.keyCode === 37 && el.$leftArrow) {
        el.$leftArrow.click();
        return true;
      }
      if (e.keyCode === 39 && el.$rightArrow) {
        el.$rightArrow.click();
        return true;
      }
      return false;
    }

    // -----------------------------------------------------------------
    // КЭШ И ПРЕДЗАГРУЗКА
    // -----------------------------------------------------------------

    /**
     * Удаляет запись кэша, отменяя незавершённую загрузку и ожидающих.
     * Вызывается при вытеснении старых кадров и при закрытии окна.
     */
    _evictCacheEntry(meta, src) {
      const cache = meta && meta.cache;
      if (!cache) return;
      const entry = cache[src];
      if (!entry) return;

      delete cache[src];

      if (entry.waiters && entry.waiters.length) {
        const waiters = entry.waiters;
        entry.waiters = [];
        waiters.forEach(function (resolve) {
          resolve(false);
        });
      }
      if (entry.img) {
        try {
          entry.img.onload = null;
          entry.img.onerror = null;
          entry.img.src = "";
        } catch (e) {
          /* игнорируем */
        }
      }
    }

    /**
     * Ограничивает кэш CACHE_LIMIT кадрами, вытесняя самые далёкие от
     * текущего индекса записи (кроме текущего и реально показанных в сцене).
     */
    _pruneCache(meta) {
      if (!meta || !meta.cache) return;
      const keys = Object.keys(meta.cache);
      if (keys.length <= CACHE_LIMIT) return;

      const distance = Object.create(null);
      const items = meta.items || [];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (!item || !item.src) continue;
        const key = item.src;
        if (!meta.cache[key]) continue;
        const d = Math.abs(i - meta.index);
        if (distance[key] === undefined || d < distance[key]) {
          distance[key] = d;
        }
      }

      const candidates = keys
        .map(function (src, order) {
          return {
            src: src,
            order: order,
            distance:
              distance[src] === undefined ? Infinity : distance[src],
          };
        })
        .sort(function (a, b) {
          if (a.distance !== b.distance) return b.distance - a.distance;
          return a.order - b.order;
        });

      let excess = keys.length - CACHE_LIMIT;
      for (let i = 0; i < candidates.length && excess > 0; i++) {
        const src = candidates[i].src;
        const entry = meta.cache[src];
        if (!entry) continue;
        // Текущий кадр и кадры, вставленные в DOM сцены, не вытесняем.
        if (distance[src] === 0) continue;
        if (entry.img && entry.img.isConnected) continue;
        this._evictCacheEntry(meta, src);
        excess--;
      }
    }

    _requestItem(winData, index) {
      const meta = winData && winData._gallery;
      if (!meta || !meta.cache) return null;
      const item = meta.items[index];
      if (!item || !item.src) return null;
      const src = item.src;
      let entry = meta.cache[src];
      // Статус (загружено/ошибка) кэшируется на время жизни окна галереи,
      // чтобы битый кадр не запрашивался повторно при каждом листании.
      if (entry) return entry;

      const image = new Image();
      entry = {
        src: src,
        img: image,
        status: "loading",
        waiters: [],
      };
      meta.cache[src] = entry;

      const finish = function (status) {
        // Запись могли вытеснить из кэша, пока изображение грузилось.
        if (meta.cache[src] !== entry) return;
        if (entry.status === status) return;
        entry.status = status;
        image.onload = null;
        image.onerror = null;
        const waiters = entry.waiters;
        entry.waiters = [];
        waiters.forEach(function (resolve) {
          // И загруженный, и ошибочный кадр считаются готовыми к показу.
          resolve(status === "loaded" || status === "error");
        });
      };
      image.onload = function () {
        finish("loaded");
      };
      image.onerror = function () {
        finish("error");
      };
      image.src = src;
      this._pruneCache(meta);
      return entry;
    }

    /** Помечает текущее изображение как загруженное (после успешного fetch). */
    markLoaded(winData, src, imageEl) {
      const meta = winData && winData._gallery;
      if (!meta || !meta.cache || !src) return;
      const previous = meta.cache[src];
      const entry = {
        src: src,
        img: imageEl || null,
        status: "loaded",
        waiters: [],
      };
      meta.cache[src] = entry;
      if (previous) {
        if (previous.img && previous.img !== imageEl) {
          try {
            previous.img.onload = null;
            previous.img.onerror = null;
            previous.img.src = "";
          } catch (e) {
            /* игнорируем */
          }
        }
        previous.waiters.forEach(function (resolve) {
          resolve(true);
        });
        previous.waiters = [];
      }
      this._pruneCache(meta);
    }

    /** Помечает текущее изображение как ошибочное (после неудачного fetch). */
    markError(winData, src, imageEl) {
      const meta = winData && winData._gallery;
      if (!meta || !meta.cache || !src) return;
      const previous = meta.cache[src];
      const entry = {
        src: src,
        img: imageEl || null,
        status: "error",
        waiters: [],
      };
      meta.cache[src] = entry;
      if (previous) {
        if (previous.img && previous.img !== imageEl) {
          try {
            previous.img.onload = null;
            previous.img.onerror = null;
            previous.img.src = "";
          } catch (e) {
            /* игнорируем */
          }
        }
        previous.waiters.forEach(function (resolve) {
          resolve(true);
        });
        previous.waiters = [];
      }
      this._pruneCache(meta);
    }

    isLoaded(winData, index) {
      return this._getStatus(winData, index) === "loaded";
    }

    /** Статус кадра в кэше: 'loaded', 'error', 'loading' или null. */
    _getStatus(winData, index) {
      const meta = winData && winData._gallery;
      if (!meta || !meta.cache) return null;
      const item = meta.items[index];
      if (!item || !item.src) return null;
      const entry = meta.cache[item.src];
      return entry ? entry.status : null;
    }

    /** Кадр можно показывать: он загружен либо загрузка завершилась ошибкой. */
    isReady(winData, index) {
      const status = this._getStatus(winData, index);
      return status === "loaded" || status === "error";
    }

    /** Текущий кадр галереи не загрузился (показываем карточку ошибки). */
    isError(winData, index) {
      const meta = winData && winData._gallery;
      const target = index === undefined ? (meta ? meta.index : -1) : index;
      return this._getStatus(winData, target) === "error";
    }

    _preloadAround(winData, index) {
      const meta = winData && winData._gallery;
      if (!meta || !meta.cache) return;
      if (winData.opts.preloader === false) return;

      if (meta.preloadTimer) {
        clearTimeout(meta.preloadTimer);
        meta.preloadTimer = null;
      }

      const total = meta.items.length;
      const forward = Math.min(PRELOAD_FORWARD, total - index - 1);
      const backward = Math.min(PRELOAD_BACKWARD, index);
      for (let i = 1; i <= forward; i++) {
        this._requestItem(winData, index + i);
      }
      for (let i = 1; i <= backward; i++) {
        this._requestItem(winData, index - i);
      }

      // Догрузка оставшихся кадров имеет смысл только для небольших
      // галерей, которые целиком помещаются в бюджет кэша.
      if (
        total > forward + backward + 1 &&
        total <= CACHE_LIMIT
      ) {
        meta.preloadTimer = setTimeout(
          function () {
            meta.preloadTimer = null;
            const current = winData._gallery;
            if (!current || current !== meta || !current.cache) return;
            if (winData.opts.preloader === false) return;
            current.items.forEach(
              function (item, itemIndex) {
                if (itemIndex === current.index) return;
                this._requestItem(winData, itemIndex);
              }.bind(this),
            );
            this._pruneCache(current);
          }.bind(this),
          PRELOAD_DELAY,
        );
      }
      this._pruneCache(meta);
    }

    // -----------------------------------------------------------------
    // СЦЕНА
    // -----------------------------------------------------------------

    _sceneWidth(state) {
      const scene = state.scene;
      if (scene && scene.getBoundingClientRect) {
        const rect = scene.getBoundingClientRect();
        if (rect && rect.width > 0) return rect.width;
      }
      const layer = state.layer;
      if (layer && layer.getBoundingClientRect) {
        const rect = layer.getBoundingClientRect();
        if (rect && rect.width > 0) return rect.width;
      }
      return window.innerWidth || 1;
    }

    /** Заполняет слайд карточкой ошибки для незагрузившегося кадра. */
    _fillErrorSlide(slide, winData, item) {
      slide.classList.add("b-xpopup-image__slide_error");
      slide.innerHTML = "";
      const message = document.createElement("div");
      message.className = "b-xpopup-image__error";
      // Строка перевода уже экранирует URL и может содержать <em> для акцента.
      message.innerHTML = xpopupApi.t(
        "Msg__The_image_Xurl_is_not_available",
        { url: (item && item.src) || "" },
        winData,
      );
      slide.appendChild(message);
    }

    _makeSlide(winData, item, status) {
      const slide = document.createElement("div");
      slide.className = "b-xpopup-image__slide";
      if (status === "error") {
        this._fillErrorSlide(slide, winData, item);
        return { slide: slide, img: null, status: status };
      }
      // Переиспользуем уже загруженный элемент из кэша (предзагрузка или
      // ранее показанный кадр), чтобы не создавать новый <img> и не
      // запускать повторную загрузку/декодирование при листании.
      const meta = winData && winData._gallery;
      const entry =
        meta && meta.cache && item && item.src ? meta.cache[item.src] : null;
      let img = entry && entry.status === "loaded" ? entry.img : null;
      if (
        img &&
        img.nodeName === "IMG" &&
        (img.isConnected || document.body.contains(img))
      ) {
        // Элемент прямо сейчас на сцене (например, дубликат src) — не забираем.
        img = null;
      }
      if (img && img.nodeName === "IMG") {
        if (img.parentNode) img.parentNode.removeChild(img);
        img.className = "b-xpopup-image__img";
        img.classList.remove("b-xpopup-image__img_dragging");
        img.style.transform = "";
      } else {
        img = document.createElement("img");
        img.className = "b-xpopup-image__img";
      }
      img.setAttribute("draggable", "false");
      if (item.src && img.getAttribute("src") !== item.src) img.src = item.src;
      if (item.title) img.alt = item.title;
      slide.appendChild(img);
      return { slide: slide, img: img, status: "loaded" };
    }

    _neighborSlide(state, targetIndex, direction) {
      const item = state.winData._gallery.items[targetIndex];
      const status = this._getStatus(state.winData, targetIndex);
      const made = this._makeSlide(state.winData, item, status);
      made.slide.classList.add("b-xpopup-image__slide_neighbor");
      const width = this._sceneWidth(state);
      const sign = direction === "right" ? 1 : -1;
      made.slide.style.transform = _translateX(sign * width);
      const neighbor = {
        index: targetIndex,
        direction: direction,
        slide: made.slide,
        img: made.img,
      };
      state.scene.appendChild(made.slide);
      state.neighbor = neighbor;
      return neighbor;
    }

    _removeNeighborSlide(state) {
      const neighbor = state.neighbor;
      if (neighbor && neighbor.slide && neighbor.slide.parentNode) {
        neighbor.slide.parentNode.removeChild(neighbor.slide);
      }
      state.neighbor = null;
    }

    _setSlideX(slide, px) {
      if (!slide) return;
      slide.style.transform = _translateX(px);
    }

    _clearAnimations(state) {
      const transition = state.transition;
      if (transition) {
        if (typeof transition.cancelWait === "function") {
          transition.cancelWait();
        }
        if (transition.animations) {
          transition.animations.forEach(function (anim) {
            try {
              if (anim && typeof anim.cancel === "function") anim.cancel();
            } catch (e) {
              /* игнорируем */
            }
          });
        }
      }
      state.transition = null;
    }

    /**
     * Ждёт завершения набора WAAPI-анимаций.
     * В дополнение к animation.finished слушает событие finish и ставит
     * таймер-страховку: в некоторых браузерах Promise завершения может
     * прийти с задержкой, из-за чего слайд «зависает» после отпускания.
     */
    _waitForAnimations(animations, duration) {
      let resolveWait;
      let settled = false;
      let remaining = animations.length;
      let timer = null;
      const cleanups = [];
      const promise = new Promise(function (resolve) {
        resolveWait = resolve;
      });

      const finish = function () {
        if (settled) return;
        settled = true;
        if (timer !== null) {
          clearTimeout(timer);
          timer = null;
        }
        cleanups.forEach(function (cleanup) {
          try {
            cleanup();
          } catch (e) {
            /* игнорируем */
          }
        });
        cleanups.length = 0;
        resolveWait();
      };

      const doneOne = function () {
        remaining--;
        if (remaining <= 0) finish();
      };

      animations.forEach(function (anim) {
        let done = false;
        const markDone = function () {
          if (done) return;
          done = true;
          doneOne();
        };
        let subscribed = false;
        if (anim && typeof anim.addEventListener === "function") {
          subscribed = true;
          anim.addEventListener("finish", markDone);
          cleanups.push(function () {
            anim.removeEventListener("finish", markDone);
          });
        }
        const finished = anim && anim.finished;
        if (finished && typeof finished.then === "function") {
          subscribed = true;
          finished.then(markDone, markDone);
        }
        if (!subscribed) markDone();
      });

      if (!settled) {
        // Небольшой запас сверх длительности: в норме анимация завершится
        // раньше и снимет таймер; при сбое WAAPI кадр всё равно сменится.
        timer = setTimeout(finish, duration + 100);
      }
      return { promise: promise, cancel: finish };
    }

    _animateSlide(slide, fromX, toX, duration) {
      if (!slide || typeof slide.animate !== "function") return null;
      return slide.animate(
        [
          { transform: _translateX(fromX) },
          { transform: _translateX(toX) },
        ],
        {
          duration: duration,
          easing: "cubic-bezier(0.22, 0.61, 0.36, 1)",
          fill: "both",
        },
      );
    }

    _canAnimate(state) {
      return (
        !_prefersReducedMotion() &&
        state.slide &&
        typeof state.slide.animate === "function"
      );
    }

    /** Обновляет метаданные окна и элементы интерфейса после смены кадра. */
    _syncCurrentItem(state, item) {
      const winData = state.winData;
      const el = state.el;
      const winCtrl = xpopupApi.getWindowCtrl();
      if (winCtrl && typeof winCtrl._applyImageGalleryItem === "function") {
        winCtrl._applyImageGalleryItem(winData, item);
      }
      const title = this.getTitle(winData);
      const $title =
        el.$content &&
        el.$content.find(".b-xpopup__image-title");
      if ($title && $title.length) {
        $title.text(title).css("display", title ? "block" : "none");
      }
      this._syncThumbs(state);
      this._preloadAround(winData, winData._gallery.index);
    }

    _commitSlide(state, targetIndex) {
      const meta = state.winData && state.winData._gallery;
      const neighbor = state.neighbor;
      if (!meta || !neighbor) return;
      const oldSlide = state.slide;
      if (oldSlide && oldSlide.parentNode) {
        oldSlide.parentNode.removeChild(oldSlide);
      }
      neighbor.slide.classList.remove("b-xpopup-image__slide_neighbor");
      neighbor.slide.style.transform = "";
      state.slide = neighbor.slide;
      state.img = neighbor.img;
      state.neighbor = null;
      state.transition = null;
      meta.index = targetIndex;
      this._syncCurrentItem(state, meta.items[targetIndex]);
    }

    /**
     * Запускает переход к соседнему кадру.
     * fromOffset — текущий сдвиг (для отпускания пальца), по умолчанию 0.
     */
    _runTransition(state, targetIndex, direction, fromOffset, isDrag) {
      const meta = state.winData._gallery;
      if (!meta || !meta.items[targetIndex]) return Promise.resolve(false);
      state.winData.opts.clickedArrow = direction;
      const width = this._sceneWidth(state);
      const sign = direction === "right" ? 1 : -1;
      const startX = fromOffset || 0;
      const finalX = -sign * width;

      let neighbor = state.neighbor;
      if (
        !neighbor ||
        neighbor.index !== targetIndex ||
        neighbor.direction !== direction
      ) {
        this._removeNeighborSlide(state);
        neighbor = this._neighborSlide(state, targetIndex, direction);
      }
      state.slide.style.transform = _translateX(startX);
      neighbor.slide.style.transform = _translateX(startX + sign * width);

      const finishForward = () => {
        if (!state.el || state.el._galleryScene !== state) return false;
        state.slide.style.transform = "";
        neighbor.slide.style.transform = "";
        this._commitSlide(state, targetIndex);
        return true;
      };

      if (!this._canAnimate(state)) {
        const ok = finishForward();
        return Promise.resolve(ok);
      }

      const distance = Math.abs(finalX - startX);
      const duration = isDrag
        ? Math.max(120, Math.min(300, Math.round((distance / width) * 260) + 120))
        : 260;
      const currentAnim = this._animateSlide(
        state.slide,
        startX,
        finalX,
        duration,
      );
      const neighborAnim = this._animateSlide(
        neighbor.slide,
        startX + sign * width,
        0,
        duration,
      );
      const animations = [currentAnim, neighborAnim].filter(Boolean);
      if (!animations.length) return Promise.resolve(finishForward());

      const wait = this._waitForAnimations(animations, duration);
      const transition = {
        animations: animations,
        cancelWait: wait.cancel,
        promise: null,
      };
      transition.promise = wait.promise.then(
        function () {
          if (!state.el || state.el._galleryScene !== state) return false;
          if (state.transition !== transition) return false;
          // Снимаем fill-анимации, чтобы finished-эффект не перекрывал
          // последующие inline-transform слайдов.
          this._clearAnimations(state);
          state.slide.style.transform = "";
          neighbor.slide.style.transform = "";
          this._commitSlide(state, targetIndex);
          return true;
        }.bind(this),
      );
      state.transition = transition;
      // Возвращаем именно promise завершения с коммитом.
      return transition.promise;
    }

    /** Плавный (или мгновенный) возврат текущего слайда на место. */
    _runReturn(state, direction, fromOffset) {
      const width = this._sceneWidth(state);
      const startX = fromOffset || 0;
      const sign = direction === "right" ? 1 : -1;

      const finishReturn = () => {
        if (!state.el || state.el._galleryScene !== state) return;
        this._removeNeighborSlide(state);
        state.slide.style.transform = "";
        state.transition = null;
      };

      if (!this._canAnimate(state) || !startX) {
        finishReturn();
        return Promise.resolve();
      }

      const currentAnim = this._animateSlide(state.slide, startX, 0, 220);
      const neighbor = state.neighbor;
      let neighborAnim = null;
      if (neighbor) {
        neighborAnim = this._animateSlide(
          neighbor.slide,
          startX + sign * width,
          sign * width,
          220,
        );
      }
      const animations = [currentAnim, neighborAnim].filter(Boolean);
      if (!animations.length) {
        finishReturn();
        return Promise.resolve();
      }
      const wait = this._waitForAnimations(animations, 220);
      const transition = {
        animations: animations,
        cancelWait: wait.cancel,
        promise: null,
      };
      transition.promise = wait.promise.then(
        function () {
          if (state.transition !== transition) return;
          this._clearAnimations(state);
          finishReturn();
        }.bind(this),
      );
      state.transition = transition;
      return transition.promise;
    }

    // -----------------------------------------------------------------
    // НАВИГАЦИЯ ПО СТРЕЛКАМ/КЛАВИАТУРЕ
    // -----------------------------------------------------------------

    /**
     * Переход к соседнему изображению.
     * Навигация по клику/клавише выполняется только если кадр готов (загружен
     * или завершился ошибкой); иначе кадр ставится в очередь загрузки,
     * а текущий остаётся на месте.
     */
    go(direction, boxId) {
      const st = xpopupApi.getStorage();
      const winData = st.getCurrentWindow(boxId);
      const el = winData
        ? st.getElements(winData.boxId)
        : st.getElements(boxId);
      const state = el && el._galleryScene;
      if (!state || state.winData !== winData) return false;
      this._clearWheelPending(state);
      state.queue.push(direction);
      this._processQueue(state);
      return true;
    }

    _thumbsEnabled(winData) {
      const value = winData && winData.opts && winData.opts.imageThumbnails;
      return value === true || value === "true" || value === 1 || value === "1";
    }

    /** Переход к конкретному кадру (клик по миниатюре). */
    goTo(index, boxId) {
      const st = xpopupApi.getStorage();
      const winData = st.getCurrentWindow(boxId);
      const el = winData
        ? st.getElements(winData.boxId)
        : st.getElements(boxId);
      const state = el && el._galleryScene;
      if (!state || state.winData !== winData) return false;
      const meta = winData && winData._gallery;
      if (!meta || !meta.items || !meta.items[index]) return false;
      if (index === meta.index) return true;
      this._clearWheelPending(state);
      state.queue.push({ goTo: index });
      this._processQueue(state);
      return true;
    }

    _processQueue(state) {
      if (state.processing) return;
      state.processing = true;
      const step = function () {
        if (!state.el || state.el._galleryScene !== state) {
          state.queue.length = 0;
          state.processing = false;
          return;
        }
        if (!state.queue.length) {
          state.processing = false;
          return;
        }
        if (state.transition) {
          state.transition.promise.then(step, step);
          return;
        }
        if (state.wheel) {
          // Навигация во время жеста колесом/трекпадом: сначала плавно
          // возвращаем текущий слайд, затем переходим к соседнему кадру.
          const wheel = state.wheel;
          this._clearWheelFinishTimer(state);
          state.wheel = null;
          if (wheel.moved && wheel.direction) {
            this._runReturn(state, wheel.direction, wheel.offset || 0);
          } else {
            this._removeNeighborSlide(state);
            state.slide.style.transform = "";
          }
          if (state.transition) {
            state.transition.promise.then(step, step);
          } else {
            step();
          }
          return;
        }
        if (state.drag) {
          // Навигация во время drag: сначала плавно возвращаем текущий слайд,
          // затем переходим к соседнему кадру, не оставляя два drag/transition.
          this._cancelDrag(state);
          if (state.transition) {
            state.transition.promise.then(step, step);
          } else {
            step();
          }
          return;
        }
        const task = state.queue.shift();
        const result =
          task && typeof task === "object" && task.goTo !== undefined
            ? this._navigateTo(state, task.goTo)
            : this._navigate(state, task);
        if (result && typeof result.then === "function") {
          result.then(step, step);
        } else {
          step();
        }
      }.bind(this);
      step();
    }

    _navigate(state, direction) {
      const winData = state.winData;
      const meta = winData._gallery;
      if (!meta || !meta.active) return false;
      this._clearWheelPending(state);
      const targetIndex = this.getNeighborIndex(winData, direction);
      if (targetIndex === -1) return false;
      const startIndex = meta.index;

      const startTransition = function () {
        if (!state.el || state.el._galleryScene !== state) return false;
        if (state.winData._gallery !== meta || meta.index !== startIndex) {
          return false;
        }
        if (this.getNeighborIndex(winData, direction) !== targetIndex) {
          return false;
        }
        this._resetZoomForNavigation(state);
        return this._runTransition(state, targetIndex, direction, 0, false);
      }.bind(this);

      if (this.isReady(winData, targetIndex)) {
        return startTransition();
      }

      // Кадр ещё не загружен: остаёмся на текущем и переходим после загрузки.
      // Битый кадр тоже показываем (карточкой ошибки), чтобы его можно было
      // пролистнуть дальше.
      const entry = this._requestItem(winData, targetIndex);
      if (!entry) return false;
      return new Promise(function (resolve) {
        const onReady = function (ready) {
          resolve(ready ? startTransition() : false);
        };
        if (entry.waiters) {
          entry.waiters.push(onReady);
        } else {
          onReady(entry.status === "loaded" || entry.status === "error");
        }
      });
    }

    /** Прямой переход к кадру по индексу (для миниатюр). */
    _navigateTo(state, targetIndex) {
      const winData = state.winData;
      const meta = winData && winData._gallery;
      if (!meta || !meta.items || !meta.items[targetIndex]) return false;
      if (targetIndex === meta.index) return false;
      this._clearWheelPending(state);
      const direction = targetIndex > meta.index ? "right" : "left";
      const startIndex = meta.index;

      const startTransition = function () {
        if (!state.el || state.el._galleryScene !== state) return false;
        if (state.winData._gallery !== meta || meta.index !== startIndex) {
          return false;
        }
        this._resetZoomForNavigation(state);
        return this._runTransition(state, targetIndex, direction, 0, false);
      }.bind(this);

      if (this.isReady(winData, targetIndex)) {
        return startTransition();
      }
      const entry = this._requestItem(winData, targetIndex);
      if (!entry) return false;
      return new Promise(function (resolve) {
        const onReady = function (ready) {
          resolve(ready ? startTransition() : false);
        };
        if (entry.waiters) {
          entry.waiters.push(onReady);
        } else {
          onReady(entry.status === "loaded" || entry.status === "error");
        }
      });
    }

    // -----------------------------------------------------------------
    // DRAG / СВАЙПЫ
    // -----------------------------------------------------------------

    /** Сбрасывает зум текущего кадра перед переходом в галерее. */
    _resetZoomForNavigation(state) {
      const winCtrl = xpopupApi.getWindowCtrl();
      if (winCtrl && typeof winCtrl._resetImageZoom === "function") {
        winCtrl._resetImageZoom(state.el);
      }
    }

    _dragResist(dx, width) {
      const sign = dx < 0 ? -1 : 1;
      const abs = Math.abs(dx);
      const limit = width * 0.2;
      return sign * limit * (1 - 1 / (abs / (width * 0.5) + 1));
    }

    _updateDrag(state, dx, dy, gesture) {
      const drag = gesture || state.drag;
      if (!drag) return;
      drag.dx = dx;
      drag.dy = dy;
      const meta = state.winData._gallery;
      const width = drag.width || this._sceneWidth(state);
      drag.width = width;

      if (!meta || !meta.active) {
        return;
      }

      const direction = dx < 0 ? "right" : dx > 0 ? "left" : drag.direction;
      if (!direction) return;
      drag.direction = direction;
      const targetIndex = this.getNeighborIndex(state.winData, direction);

      if (targetIndex !== -1 && this.isReady(state.winData, targetIndex)) {
        let neighbor = state.neighbor;
        if (
          !neighbor ||
          neighbor.index !== targetIndex ||
          neighbor.direction !== direction
        ) {
          this._removeNeighborSlide(state);
          neighbor = this._neighborSlide(state, targetIndex, direction);
        }
        const sign = direction === "right" ? 1 : -1;
        this._setSlideX(state.slide, dx);
        this._setSlideX(neighbor.slide, dx + sign * width);
        drag.targetIndex = targetIndex;
        drag.canCommit = true;
        drag.offset = dx;
      } else {
        if (targetIndex !== -1 && !drag.requested[targetIndex]) {
          drag.requested[targetIndex] = true;
          this._requestItem(state.winData, targetIndex);
        }
        this._removeNeighborSlide(state);
        const resisted = this._dragResist(dx, width);
        this._setSlideX(state.slide, resisted);
        drag.targetIndex = -1;
        drag.canCommit = false;
        drag.offset = resisted;
      }
    }

    // -----------------------------------------------------------------
    // ГОРИЗОНТАЛЬНОЕ КОЛЕСО / СВАЙП ДВУМЯ ПАЛЬЦАМИ НА ТРЕКПАДЕ
    // -----------------------------------------------------------------

    _clearWheelFinishTimer(state) {
      if (state._wheelFinishTimer) {
        clearTimeout(state._wheelFinishTimer);
        state._wheelFinishTimer = null;
      }
    }

    _clearWheelPendingTimer(state) {
      if (state._wheelPendingTimer) {
        clearTimeout(state._wheelPendingTimer);
        state._wheelPendingTimer = null;
      }
    }

    _clearWheelPending(state) {
      this._clearWheelPendingTimer(state);
      state.wheelPending = null;
    }

    /** Фиксирует совершённый свайп и защищает от его инерционного хвоста. */
    _lockWheel(state, sign, now) {
      state.wheelLocked = true;
      state.wheelLockedSign = sign;
      state.wheelSawMomentum = false;
      state.wheelLastTime = now;
    }

    /**
     * Проверяет, можно ли принять событие после совершённого свайпа.
     * Возвращает false для продолжения того же жеста и его инерции;
     * новый свайп (другое направление, после инерции или паузы) снимает
     * блокировку.
     */
    _consumeWheelLock(state, momentum, sign, now) {
      if (!state.wheelLocked) return true;
      if (sign !== state.wheelLockedSign) {
        // Обратное движение — точно новый жест.
        state.wheelLocked = false;
        state.wheelLockedSign = 0;
        state.wheelSawMomentum = false;
        return true;
      }
      const gap = now - (state.wheelLastTime || 0);
      state.wheelLastTime = now;
      if (momentum === true) {
        // Инерционный хвост отпущенного трекпада.
        state.wheelSawMomentum = true;
        return false;
      }
      if (state.wheelSawMomentum) {
        // После инерции снова пошли обычные события — палец на трекпаде.
        state.wheelLocked = false;
        state.wheelLockedSign = 0;
        state.wheelSawMomentum = false;
        return true;
      }
      if (gap < WHEEL_GESTURE_GAP) {
        // Продолжение того же непрерывного жеста (палец ещё на трекпаде).
        return false;
      }
      state.wheelLocked = false;
      state.wheelLockedSign = 0;
      return true;
    }

    /**
     * Новый wheel-жест, начавшийся во время перехода/загрузки: визуально
     * вести слайд сейчас нельзя, но накопленный сдвиг ставит переход в
     * очередь, чтобы быстрый повторный свайп не терялся.
     */
    _onWheelPending(state, deltaX, sign, now) {
      let pending = state.wheelPending;
      if (
        pending &&
        pending.lastTime &&
        now - pending.lastTime > WHEEL_GESTURE_GAP
      ) {
        // Прошлый незавершённый жест уже закончился.
        pending.dx = 0;
      }
      if (!pending) {
        pending = state.wheelPending = {
          dx: 0,
          width: this._sceneWidth(state),
        };
      }
      pending.dx -= deltaX;
      pending.lastTime = now;

      this._clearWheelPendingTimer(state);
      state._wheelPendingTimer = setTimeout(
        function () {
          state._wheelPendingTimer = null;
          state.wheelPending = null;
        }.bind(this),
        WHEEL_IDLE_TIME,
      );

      const dx = pending.dx;
      const direction = dx < 0 ? "right" : dx > 0 ? "left" : null;
      if (!direction) return;
      const targetIndex = this.getNeighborIndex(state.winData, direction);
      if (targetIndex === -1) return;

      const width = pending.width || this._sceneWidth(state);
      const threshold = Math.max(48, Math.min(width * 0.2, 120));
      if (Math.abs(dx) < threshold) return;

      const meta = state.winData._gallery;
      if (!meta || !meta.active) return;
      this._clearWheelPending(state);
      this._lockWheel(state, sign, now);
      state.queue.push(direction);
      this._processQueue(state);
    }

    _finishWheel(state, wheel) {
      if (state.wheel !== wheel) return;
      state.wheel = null;
      if (!state.el || state.el._galleryScene !== state) return;
      if (state.transition || state.drag) return;
      if (wheel.moved && wheel.direction) {
        this._runReturn(state, wheel.direction, wheel.offset || 0);
        return;
      }
      this._removeNeighborSlide(state);
      state.slide.style.transform = "";
    }

    /**
     * Горизонтальный wheel-жест (два пальца на трекпаде или горизонтальное
     * колесо): слайд следует за жестом, при пересечении порога запускается
     * обычный плавный переход. Инерция после отпускания пальцев не листает
     * галерею повторно и не откладывает завершение перехода; новый свайп
     * во время перехода ставится в очередь.
     */
    _onWheel(state, e) {
      if (!state.el || state.el._galleryScene !== state) return;
      const winData = state.winData;
      if (
        !winData ||
        xpopupApi.getStorage().getCurrentWindow(winData.boxId) !== winData
      )
        return;
      if (!_isOnlyImageSource(winData)) return;
      if (
        e.target &&
        e.target.closest &&
        e.target.closest(".b-xpopup-image__thumbs")
      ) {
        return;
      }
      const meta = winData._gallery;
      if (!meta || !meta.active) return;

      const rawX = typeof e.deltaX === "number" ? e.deltaX : 0;
      const rawY = typeof e.deltaY === "number" ? e.deltaY : 0;
      const momentum = e.momentum === true;
      if (Math.abs(rawX) <= Math.abs(rawY) || Math.abs(rawX) < 0.5) {
        // Фазовые события трекпада могут иметь нулевую дельту. Отмечаем
        // инерцию/отпускание, чтобы следующий обычный свайп не потерялся.
        if (state.wheelLocked && momentum) {
          state.wheelSawMomentum = true;
          state.wheelLastTime = Date.now();
        }
        return;
      }

      // Не даём браузеру прокрутить страницу или запустить свайп истории.
      if (e.cancelable) e.preventDefault();

      // Горизонтальный жест трекпада листает галерею и при активном зуме
      // (вертикальный wheel остаётся за зумом картинки). Во время pinch или
      // активного перетаскивания жест не перехватываем.
      const zoom = state.el._zoom;
      if (
        zoom &&
        (zoom.pinch ||
          zoom.drag ||
          (zoom.pointers && zoom.pointers.size > 0))
      ) {
        return;
      }

      const unit =
        e.deltaMode === 1
          ? 16
          : e.deltaMode === 2
            ? window.innerWidth || 1
            : 1;
      const deltaX = rawX * unit;
      const sign = deltaX > 0 ? 1 : -1;
      const now = Date.now();

      if (!this._consumeWheelLock(state, momentum, sign, now)) return;

      if (state.drag) return;
      if (state.transition || state.processing) {
        this._onWheelPending(state, deltaX, sign, now);
        return;
      }

      let wheel = state.wheel;
      if (!wheel) {
        const pending = state.wheelPending;
        let startDx = 0;
        if (pending) {
          const fresh =
            !pending.lastTime ||
            now - pending.lastTime <= WHEEL_GESTURE_GAP;
          if (fresh) startDx = pending.dx;
          this._clearWheelPendingTimer(state);
          state.wheelPending = null;
        }
        wheel = state.wheel = {
          dx: startDx,
          dy: 0,
          mode: "horizontal",
          direction: null,
          targetIndex: -1,
          offset: 0,
          canCommit: false,
          moved: false,
          width: this._sceneWidth(state),
          requested: {},
        };
      }
      wheel.dx -= deltaX;
      wheel.moved = Math.abs(wheel.dx) > 0.5;
      this._updateDrag(state, wheel.dx, 0, wheel);

      this._clearWheelFinishTimer(state);
      if (wheel.canCommit && wheel.targetIndex !== -1) {
        const width = wheel.width || this._sceneWidth(state);
        const threshold = Math.max(48, Math.min(width * 0.2, 120));
        if (Math.abs(wheel.dx) >= threshold) {
          const targetIndex = wheel.targetIndex;
          const direction = wheel.direction;
          const offset = wheel.offset;
          state.wheel = null;
          this._lockWheel(state, sign, now);
          this._resetZoomForNavigation(state);
          this._runTransition(state, targetIndex, direction, offset, true);
          return;
        }
      }
      state._wheelFinishTimer = setTimeout(
        function () {
          state._wheelFinishTimer = null;
          this._finishWheel(state, wheel);
        }.bind(this),
        WHEEL_IDLE_TIME,
      );
    }

    _removeDragWindowListeners(state) {
      if (!state._dragMoveHandler) return;
      window.removeEventListener("pointermove", state._dragMoveHandler, true);
      window.removeEventListener("pointerup", state._dragUpHandler, true);
      window.removeEventListener("pointercancel", state._dragCancelHandler, true);
      state._dragMoveHandler = null;
      state._dragUpHandler = null;
      state._dragCancelHandler = null;
    }

    _cancelDrag(state) {
      const drag = state.drag;
      state.drag = null;
      this._removeDragWindowListeners(state);
      if (drag && drag.mode === "horizontal") {
        this._runReturn(state, drag.direction, drag.offset || 0);
      }
    }

    _onPointerDown(state, e) {
      if (
        state.el._galleryScene !== state ||
        state.transition ||
        state.processing
      ) {
        return;
      }
      if (state.wheel) {
        // Незавершённый wheel-жест гасим перед началом drag.
        const wheel = state.wheel;
        this._clearWheelFinishTimer(state);
        state.wheel = null;
        if (wheel.moved && wheel.direction) {
          this._runReturn(state, wheel.direction, wheel.offset || 0);
        } else {
          this._removeNeighborSlide(state);
          state.slide.style.transform = "";
        }
        return;
      }
      if (state.drag) {
        // Второй указатель (pinch) прерывает уже начатый drag.
        if (e.pointerId !== state.drag.pointerId) {
          this._cancelDrag(state);
        }
        return;
      }
      const current = xpopupApi
        .getStorage()
        .getCurrentWindow(state.winData && state.winData.boxId);
      if (!current || current !== state.winData) return;
      if (!_isOnlyImageSource(state.winData)) return;
      if (e.isPrimary === false) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if (e.button && e.button !== 0) return;

      const el = state.el;
      const zoom = el._zoom;
      const winCtrl = xpopupApi.getWindowCtrl();
      if (zoom) {
        if (zoom.pinch) return;
        if (zoom.pointers && zoom.pointers.size > 1) return;
        if (zoom.blockSwipeUntil && zoom.blockSwipeUntil > Date.now()) return;
      }
      const zoomed = !!(
        winCtrl &&
        winCtrl._isImageZoomed &&
        winCtrl._isImageZoomed(el)
      );

      const target = e.target;
      if (
        target &&
        target.closest &&
        target.closest(
          ".b-xpopup__arrow, .b-xpopup__close, .b-x-popup__image-actions, .b-xpopup__image-actions, .b-xpopup-image__thumbs, .b-x-popup__header, .b-xpopup__header, .b-x-popup__footer, .b-xpopup__footer, .b-xpopup__back, .b-xpopup-action, button, a, input, textarea, select",
        )
      ) {
        return;
      }
      if (
        !target ||
        !target.closest ||
        !target.closest(".b-xpopup__content")
      ) {
        return;
      }

      const drag = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        lastX: e.clientX,
        lastY: e.clientY,
        mode: zoomed ? "zoom" : "pending",
        direction: null,
        targetIndex: -1,
        offset: 0,
        canCommit: false,
        moved: false,
        width: zoomed ? 0 : this._sceneWidth(state),
        requested: {},
      };
      state.drag = drag;

      state._dragMoveHandler = function (moveEvent) {
        if (
          !state.drag ||
          state.drag !== drag ||
          moveEvent.pointerId !== drag.pointerId
        ) {
          return;
        }
        if (state.el._galleryScene !== state) {
          this._cancelDrag(state);
          return;
        }
        const zoomState = state.el._zoom;
        if (
          zoomState &&
          (zoomState.pinch ||
            (zoomState.pointers && zoomState.pointers.size > 1))
        ) {
          // Pinch или второй палец отменяет горизонтальный свайп.
          this._cancelDrag(state);
          return;
        }

        const dx = moveEvent.clientX - drag.startX;
        const dy = moveEvent.clientY - drag.startY;
        drag.lastX = moveEvent.clientX;
        drag.lastY = moveEvent.clientY;
        const absX = Math.abs(dx);
        const absY = Math.abs(dy);

        if (drag.mode === "zoom") {
          if (Math.max(absX, absY) < 6) return;
          if (absY > absX) {
            drag.mode = "vertical";
            drag.moved = true;
            return;
          }
          if (zoomState && zoomState.pinch) {
            drag.mode = "none";
            return;
          }
          if (
            zoomState &&
            zoomState.drag &&
            zoomState.drag.id === moveEvent.pointerId
          ) {
            // Пока картинка может панорамироваться — двигаем её. Как только
            // панорама дошла до края в сторону свайпа, остаток жеста
            // передаётся галерее для перехода к соседнему кадру.
            const geom =
              winCtrl && winCtrl._getZoomGeometry
                ? winCtrl._getZoomGeometry(zoomState.img)
                : { baseW: 0, baseH: 0, layerW: 0, layerH: 0 };
            const maxX = Math.max(
              0,
              (geom.baseW * zoomState.scale - geom.layerW) / 2,
            );
            const maxY = Math.max(
              0,
              (geom.baseH * zoomState.scale - geom.layerH) / 2,
            );
            const zdx = moveEvent.clientX - zoomState.drag.startX;
            const zdy = moveEvent.clientY - zoomState.drag.startY;
            const candidateX = zoomState.drag.originX + zdx;
            const candidateY = zoomState.drag.originY + zdy;
            const clampedX = Math.max(-maxX, Math.min(maxX, candidateX));
            const clampedY = Math.max(-maxY, Math.min(maxY, candidateY));
            zoomState.x = clampedX;
            zoomState.y = clampedY;
            const overflowX = candidateX - clampedX;
            if (!overflowX) return;

            const overflowDir = overflowX < 0 ? "right" : "left";
            if (this.getNeighborIndex(state.winData, overflowDir) === -1) {
              return;
            }

            // Завершаем панорамирование и забираем остаток жеста себе.
            zoomState.drag = null;
            if (zoomState.img) {
              zoomState.img.classList.remove("b-xpopup-image__img_dragging");
            }
            if (winCtrl && typeof winCtrl._flushZoomApply === "function") {
              winCtrl._flushZoomApply(state.el, zoomState);
            }
            drag.startX = moveEvent.clientX - overflowX;
            drag.mode = "horizontal";
            drag.moved = true;
            if (moveEvent.cancelable) moveEvent.preventDefault();
            this._updateDrag(state, overflowX, 0, drag);
            return;
          }
          // Зум активен, но перетаскивание началось не по картинке —
          // листаем как обычно.
          drag.startX = moveEvent.clientX - dx;
          drag.mode = "horizontal";
          drag.moved = true;
        }

        if (drag.mode === "pending") {
          if (Math.max(absX, absY) < 6) return;
          if (absY > absX) {
            drag.mode = "vertical";
            drag.moved = true;
            return;
          }
          // При активном зуме/пинче или фокусе в поле ввода не листаем.
          if (
            (winCtrl &&
              winCtrl._isImageZoomed &&
              winCtrl._isImageZoomed(state.el)) ||
            (zoomState && zoomState.pinch)
          ) {
            drag.mode = "none";
            return;
          }
          const active = document.activeElement;
          if (
            active &&
            /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)
          ) {
            drag.mode = "none";
            return;
          }
          const meta = state.winData._gallery;
          if (!meta || !meta.active) {
            drag.mode = "none";
            return;
          }
          drag.mode = "horizontal";
        }

        if (drag.mode === "horizontal") {
          if (moveEvent.cancelable) moveEvent.preventDefault();
          drag.moved = true;
          this._updateDrag(state, dx, dy);
        }
      }.bind(this);

      state._dragUpHandler = function (upEvent) {
        if (
          !state.drag ||
          state.drag !== drag ||
          upEvent.pointerId !== drag.pointerId
        ) {
          return;
        }
        const cancelled = upEvent.type === "pointercancel";
        this._removeDragWindowListeners(state);
        state.drag = null;

        const dx = upEvent.clientX - drag.startX;
        const dy = upEvent.clientY - drag.startY;
        const absX = Math.abs(dx);
        const absY = Math.abs(dy);

        if (drag.mode === "vertical" && !cancelled) {
          if (drag.moved) {
            state.suppressClickUntil = Date.now() + 400;
            const zoomNow = state.el && state.el._zoom;
            if (zoomNow) {
              zoomNow.blockClickUntil = Date.now() + 350;
              zoomNow.suppressClickUntil = Date.now() + 400;
            }
          }
          const zoomNow = state.el && state.el._zoom;
          if (
            !(winCtrl &&
              winCtrl._isImageZoomed &&
              winCtrl._isImageZoomed(state.el)) &&
            !(zoomNow &&
              zoomNow.blockSwipeUntil &&
              zoomNow.blockSwipeUntil > Date.now()) &&
            state.winData.opts.closeOnBgClick &&
            absY > 50 &&
            absY > absX * 1.5
          ) {
            if (winCtrl && typeof winCtrl.close === "function") {
              winCtrl.close();
            }
          }
          return;
        }

        if (drag.mode !== "horizontal") return;

        if (cancelled || !drag.moved) {
          this._runReturn(state, drag.direction, drag.offset || 0);
          return;
        }

        const now = Date.now();
        state.suppressClickUntil = now + 400;
        const zoomState = state.el._zoom;
        if (zoomState) {
          zoomState.blockClickUntil = now + 350;
          zoomState.suppressClickUntil = now + 400;
        }

        const width = drag.width || this._sceneWidth(state);
        const threshold = Math.max(48, Math.min(width * 0.2, 120));
        if (
          drag.canCommit &&
          drag.targetIndex !== -1 &&
          absX >= threshold &&
          Math.abs(dx) >= threshold
        ) {
          this._resetZoomForNavigation(state);
          this._runTransition(
            state,
            drag.targetIndex,
            drag.direction,
            dx,
            true,
          );
        } else {
          this._runReturn(state, drag.direction, drag.offset || 0);
        }
      }.bind(this);

      state._dragCancelHandler = function (cancelEvent) {
        if (
          !state.drag ||
          state.drag !== drag ||
          cancelEvent.pointerId !== drag.pointerId
        ) {
          return;
        }
        this._cancelDrag(state);
      }.bind(this);

      window.addEventListener("pointermove", state._dragMoveHandler, true);
      window.addEventListener("pointerup", state._dragUpHandler, true);
      window.addEventListener("pointercancel", state._dragCancelHandler, true);
    }

    // -----------------------------------------------------------------
    // ПОДКЛЮЧЕНИЕ / ОЧИСТКА
    // -----------------------------------------------------------------

    /** Создаёт полосу миниатюр для галереи (если включена опция). */
    _buildThumbs(winData, el, state) {
      if (!this._thumbsEnabled(winData)) return;
      const meta = winData && winData._gallery;
      if (!meta || !meta.items || meta.items.length <= 1) return;
      if (!el || !el.$box || !el.$box.length) return;

      const strip = document.createElement("div");
      strip.className = "b-xpopup-image__thumbs";
      strip.setAttribute("role", "group");
      strip.setAttribute(
        "aria-label",
        xpopupApi.t("Label__Thumbnails", null, winData),
      );

      meta.items.forEach(function (item, index) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "b-xpopup-image__thumb";
        btn.setAttribute("data-index", String(index));
        const title = (item && item.title) || "";
        const label = xpopupApi.t(
          "Label__Slide",
          { "@number": index + 1 },
          winData,
        );
        btn.setAttribute("aria-label", title ? label + ": " + title : label);
        if (title) btn.setAttribute("title", title);

        const img = document.createElement("img");
        img.src = (item && (item.thumb || item.src)) || "";
        img.alt = "";
        img.setAttribute("loading", "lazy");
        img.setAttribute("decoding", "async");
        img.setAttribute("draggable", "false");
        btn.appendChild(img);
        strip.appendChild(btn);
      });

      const self = this;
      const boxId = winData.boxId;
      strip.addEventListener("click", function (e) {
        const btn =
          e.target && e.target.closest
            ? e.target.closest(".b-xpopup-image__thumb")
            : null;
        if (!btn || !strip.contains(btn)) return;
        e.preventDefault();
        e.stopPropagation();
        const index = parseInt(btn.getAttribute("data-index"), 10);
        if (!isNaN(index)) self.goTo(index, boxId);
      });

      el.$box.append(strip);
      el.$box.addClass("b-xpopup_has-thumbs_true");
      state.thumbsEl = strip;
      this._syncThumbs(state);
    }

    /** Перестраивает полосу миниатюр после update() опций. */
    refreshThumbnails(winData, el) {
      el =
        el ||
        xpopupApi
          .getStorage()
          .getElements(winData && winData.boxId !== undefined ? winData.boxId : undefined);
      const state = el && el._galleryScene;
      if (!state) return;
      if (state.thumbsEl && state.thumbsEl.parentNode) {
        state.thumbsEl.parentNode.removeChild(state.thumbsEl);
      }
      state.thumbsEl = null;
      if (el.$box) el.$box.removeClass("b-xpopup_has-thumbs_true");
      this._buildThumbs(winData, el, state);
    }

    /** Обновляет активную миниатюру и подкручивает её в видимую область. */
    _syncThumbs(state) {
      const strip = state && state.thumbsEl;
      if (!strip) return;
      const meta = state.winData && state.winData._gallery;
      const active = meta ? meta.index : -1;
      const buttons = strip.querySelectorAll(".b-xpopup-image__thumb");
      for (let i = 0; i < buttons.length; i++) {
        const isActive = i === active;
        buttons[i].classList.toggle("b-xpopup-image__thumb_active", isActive);
        if (isActive) buttons[i].setAttribute("aria-current", "true");
        else buttons[i].removeAttribute("aria-current");
      }
      const activeBtn = buttons[active];
      if (
        activeBtn &&
        strip.clientWidth > 0 &&
        typeof activeBtn.offsetLeft === "number"
      ) {
        const target =
          activeBtn.offsetLeft -
          (strip.clientWidth - activeBtn.offsetWidth) / 2;
        strip.scrollLeft = Math.max(0, target);
      }
    }

    _onClickCapture(state, e) {
      if (state.suppressClickUntil && Date.now() < state.suppressClickUntil) {
        state.suppressClickUntil = 0;
        e.preventDefault();
        e.stopPropagation();
        return;
      }
    }

    /** Подключает сцену и обработчики к отрендеренному контенту image-окна. */
    attach(winData, el) {
      el =
        el ||
        xpopupApi
          .getStorage()
          .getElements(winData && winData.boxId !== undefined ? winData.boxId : undefined);
      if (!el || !el.$box || !el.$box.length || !el.$box[0]) return;
      this.detach(null, el);

      const content = el.$content;
      if (!content) return;
      const scene = content.find(".b-xpopup-image__scene")[0];
      if (!scene) return;
      const slide = scene.querySelector(".b-xpopup-image__slide");
      if (!slide) return;
      const img = slide.querySelector(".b-xpopup-image__img");
      const layer =
        scene.closest(".b-xpopup-image__anim-layer") ||
        scene.parentElement;

      const state = {
        winData: winData,
        el: el,
        scene: scene,
        layer: layer,
        slide: slide,
        img: img,
        neighbor: null,
        drag: null,
        wheel: null,
        wheelLocked: false,
        wheelLockedSign: 0,
        wheelSawMomentum: false,
        wheelLastTime: 0,
        wheelPending: null,
        _wheelFinishTimer: null,
        _wheelPendingTimer: null,
        transition: null,
        queue: [],
        processing: false,
        suppressClickUntil: 0,
      };
      el._galleryScene = state;

      state._pointerDownHandler = function (e) {
        this._onPointerDown(state, e);
      }.bind(this);
      state._clickCaptureHandler = function (e) {
        this._onClickCapture(state, e);
      }.bind(this);
      state._wheelHandler = function (e) {
        this._onWheel(state, e);
      }.bind(this);
      state._selectStartHandler = function (e) {
        e.preventDefault();
      };
      state._blockTouchMove = function (e) {
        if (
          e.target &&
          e.target.closest &&
          e.target.closest(".b-xpopup-image__thumbs")
        ) {
          return;
        }
        if (e.cancelable) e.preventDefault();
      };

      state.boxEl = el.$box[0];
      state.boxEl.addEventListener(
        "pointerdown",
        state._pointerDownHandler,
        true,
      );
      state.boxEl.addEventListener(
        "click",
        state._clickCaptureHandler,
        true,
      );
      state.boxEl.addEventListener("wheel", state._wheelHandler, {
        passive: false,
      });
      state.boxEl.addEventListener(
        "selectstart",
        state._selectStartHandler,
        true,
      );
      if (el.$box && el.$box[0]) {
        el.$box[0].addEventListener("touchmove", state._blockTouchMove, {
          passive: false,
        });
      }
      if (el.$bg && el.$bg[0]) {
        el.$bg[0].addEventListener("touchmove", state._blockTouchMove, {
          passive: false,
        });
      }

      // Полоса миниатюр (опция imageThumbnails).
      this._buildThumbs(winData, el, state);

      // Если кадр уже загружен — запомним его в кэше.
      const meta = winData && winData._gallery;
      if (meta && meta.cache) {
        const item = meta.items[meta.index];
        if (item && item.src) {
          const cached = meta.cache[item.src];
          if (!cached) {
            if (img && img.complete && img.naturalWidth > 0) {
              this.markLoaded(winData, item.src, img);
            }
          } else if (
            cached.status === "loaded" &&
            img &&
            img.complete &&
            img.naturalWidth > 0
          ) {
            // Контент мог быть перерисован после markLoaded — храним
            // актуальный DOM-элемент для повторного использования.
            cached.img = img;
          }
        }
        // Стартовый битый кадр показываем так же, как при листании.
        if (this.isError(winData, meta.index)) {
          this._fillErrorSlide(state.slide, winData, item);
          state.img = null;
          if (el.$content) {
            el.$content.find(".b-xpopup__image-text").text("").hide();
          }
        }
      }
    }

    /** Снимает сцену и обработчики (не очищая кэш). */
    detach(winData, el) {
      el =
        el ||
        xpopupApi
          .getStorage()
          .getElements(
            winData && winData.boxId !== undefined ? winData.boxId : undefined,
          );
      const state = el && el._galleryScene;
      if (!state) return;
      if (winData && state.winData && state.winData !== winData) return;

      state.queue.length = 0;
      state.processing = false;
      this._removeDragWindowListeners(state);
      this._clearWheelFinishTimer(state);
      this._clearWheelPending(state);
      this._clearAnimations(state);
      this._removeNeighborSlide(state);
      state.drag = null;
      state.wheel = null;
      state.wheelLocked = false;
      state.wheelLockedSign = 0;
      state.wheelSawMomentum = false;
      state.wheelLastTime = 0;
      state.suppressClickUntil = 0;

      if (state.thumbsEl && state.thumbsEl.parentNode) {
        state.thumbsEl.parentNode.removeChild(state.thumbsEl);
      }
      state.thumbsEl = null;
      if (state.el && state.el.$box) {
        state.el.$box.removeClass("b-xpopup_has-thumbs_true");
      }

      if (state.boxEl) {
        state.boxEl.removeEventListener(
          "pointerdown",
          state._pointerDownHandler,
          true,
        );
        state.boxEl.removeEventListener(
          "click",
          state._clickCaptureHandler,
          true,
        );
        state.boxEl.removeEventListener("wheel", state._wheelHandler);
        state.boxEl.removeEventListener(
          "selectstart",
          state._selectStartHandler,
          true,
        );
      }
      if (state.el && state.el.$box && state.el.$box[0]) {
        state.el.$box[0].removeEventListener(
          "touchmove",
          state._blockTouchMove,
        );
      }
      if (state.el && state.el.$bg && state.el.$bg[0]) {
        state.el.$bg[0].removeEventListener(
          "touchmove",
          state._blockTouchMove,
        );
      }
      state.el = null;
      state.winData = null;
      el._galleryScene = null;
    }

    /** Освобождает кэш/таймер предзагрузки окна. */
    release(winData) {
      const meta = winData && winData._gallery;
      if (!meta) return;
      if (meta.preloadTimer) {
        clearTimeout(meta.preloadTimer);
        meta.preloadTimer = null;
      }
      const cache = meta.cache;
      if (cache) {
        const gallery = this;
        Object.keys(cache).forEach(function (src) {
          gallery._evictCacheEntry(meta, src);
        });
      }
      meta.cache = null;
      meta.items = [];
      meta.active = false;
      meta.index = 0;
      if (winData._gallery === meta) {
        winData._gallery = null;
      }
    }

    /** Полная очистка при disposeContent / закрытии окна. */
    dispose(winData, el) {
      this.detach(winData, el);
      this.release(winData);
    }
  }

  xpopupApi.registerPlugin("gallery", new XpopupGallery());
})(jQuery);
