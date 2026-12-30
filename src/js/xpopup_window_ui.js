(function ($) {
  const xpopupApi = globalThis.XPopup;
  const mixins = (xpopupApi._windowCtrlMixins =
    xpopupApi._windowCtrlMixins || {});

  // Mixin контроллера окна: построение шапки и подвала.
  // Методы подключаются к XpopupWindowCtrl.prototype в xpopup_window_ctrl.js.
  mixins.window_ui = {
    _buildHeader($headerContainer, calcMode, winDataArg, elArg) {
      const win = this;
      const st = this.getStorage();
      const el = elArg || st.getElements();
      const winData =
        winDataArg || st.getCurrentWindow(el && el._boxId);
      const type = winData.opts.type;

      let hasHeader = false;

      if (!calcMode) {
        // Новая шапка добавляется в НАЧАЛО контейнера, а удалением старой
        // занимается disposeContent(). Если dispose не был вызван (перерисовка
        // того же окна, совпадение id окон), старые шапки оставались в DOM и
        // накапливались — в цепочках окон было видно несколько шапок сразу.
        // Очищаем контейнер от прошлых шапок явно. Кнопка закрытия
        // (b-xpopup__close) при этом не затрагивается.
        $headerContainer.children(".b-xpopup__header").remove();
        el.$header = null;
      }

      if (winData.opts.headerCaption && !winData.opts.headerHide) {
        let caption = winData.opts.headerCaption;
        let captionIsSelector = winData.opts.headerCaptionIsSelector ?? false;
        let headerCaption = null;
        let headerIcon = "";
        let headerBack = "";
        let headerClasses = "b-xpopup__header";

        if (caption) {
          // Селектором считаем строку, начинающуюся с "." или "#".
          const captionIsSelectorString =
            typeof caption === "string" &&
            (caption.charAt(0) === "." || caption.charAt(0) === "#");
          if (captionIsSelector && captionIsSelectorString) {
            caption = $(caption, winData.opts.html).html();
          } else {
            caption =
              "<span class='b-xtip' title='" +
              caption +
              "'>" +
              caption +
              "</span>";
          }
        }

        if (type !== "image") {
          if (winData.opts.headerSticked) {
            $headerContainer.addClass("b-xpopup-stick-top");
          }
          if (winData.opts.headerSubcaption) {
            let subcaption = winData.opts.headerSubcaption;
            if (typeof subcaption === "string" && subcaption.charAt(0) === ".") {
              subcaption = $(subcaption, winData.opts.html).html();
            }
            if (subcaption) {
              headerCaption =
                "<div class='b-xpopup__header-caption'>" +
                caption +
                "<div class='b-xpopup__header-subcaption'>" +
                subcaption +
                "</div></div>";
              headerClasses += " b-xpopup__header_has-subcaption";
            }
          }
          if (!headerCaption) {
            headerCaption =
              "<div class='b-xpopup__header-caption'>" + caption + "</div>";
          }
          if (winData.opts.headerIcon) {
            headerIcon =
              "<div class='b-xpopup__header-icon'>" +
              winData.opts.headerIcon +
              "</div>";
            headerClasses += " b-xpopup__header_has-icon";
          }
          if (
            winData.opts.backBtn &&
            winData.parentId !== undefined &&
            winData.parentId !== null &&
            winData.parentId !== ""
          ) {
            const iconTitle = xpopupApi.t("Label__Back", null, winData);

            headerBack =
              "<span title='" +
              xpopupApi.escapeHtml(iconTitle) +
              "' role='button' tabindex='0' aria-label='" +
              xpopupApi.escapeHtml(iconTitle) +
              "' class='b-xpopup__back b-xpopup-action b-xpopup-action_type_back'><span class='b-xpopup-ico b-xpopup-ico_back'></span></span>";
            headerClasses += " b-xpopup__header_has-back";
          }

          let $headerActions = null;
          if (
            !calcMode &&
            !winData.opts.headerActionsHide &&
            winData.opts.headerActions &&
            (!Array.isArray(winData.opts.headerActions) ||
              winData.opts.headerActions.length > 0)
          ) {
            const iconTitle = xpopupApi.t("Label__Actions", null, winData);

            // DOM id меню должен быть уникальным между боксами: одинаковые
            // window.id в разных боксах не должны давать дубли id в документе.
            // Для одиночного бокса сохраняем прежний формат id.
            const baseMenuId = "xpopup-header-actions-items-" + winData.id;
            let menuId = baseMenuId;
            const existingMenu = document.getElementById(baseMenuId);
            if (
              existingMenu &&
              (!el.$box ||
                !el.$box[0] ||
                !el.$box[0].contains(existingMenu))
            ) {
              menuId = baseMenuId + "-box-" + winData.boxId;
              let suffix = 2;
              while (document.getElementById(menuId)) {
                menuId = baseMenuId + "-box-" + winData.boxId + "-" + suffix++;
              }
            }

            $headerActions = $("<div class='b-xpopup__header-actions'></div>");

            const $toggler = $(
              "<div class='b-xpopup__header-actions-toggler' role='button' tabindex='0' aria-haspopup='true' aria-expanded='false'></div>",
            )
              .attr("aria-label", iconTitle)
              .attr("aria-controls", menuId)
              .append(
                "<span class='b-xpopup-ico b-xpopup-ico_actions'></span>",
              )
              .append(
                $(
                  "<span class='b-xpopup__header-actions-toggler-text'></span>",
                ).text(iconTitle),
              );

            const $items = $(
              "<div class='b-xpopup__header-actions-items'></div>",
            ).attr("id", menuId);
            const $list = $(
              "<ul class='b-xpopup__header-actions-list'></ul>",
            ).appendTo($items);
            let hasLeadingIcons = false;

            if (Array.isArray(winData.opts.headerActions)) {
              winData.opts.headerActions.forEach(function (action, index) {
                if (!action || typeof action !== "object") return;

                const actionType = action.type || "link";
                if (actionType === "separator") {
                  $list.append(
                    "<li class='b-xpopup__header-actions-divider' role='separator'></li>",
                  );
                  return;
                }
                if (actionType === "header") {
                  $list.append(
                    $(
                      "<li class='b-xpopup__header-actions-header'></li>",
                    ).text(action.title === undefined ? "" : action.title),
                  );
                  return;
                }

                const $li = $("<li class='b-xpopup__header-action'></li>");
                const $link = $("<a></a>").addClass(
                  "b-xpopup__header-action-link",
                );

                $link.attr("data-xpopup-header-action-index", index);
                if (
                  action.id !== undefined &&
                  action.id !== null &&
                  action.id !== ""
                ) {
                  $link.attr("data-xpopup-header-action-id", action.id);
                }

                const actionClasses = [];
                if (action.classes) {
                  actionClasses.push(action.classes);
                }
                const attributes = action.attributes || {};
                Object.keys(attributes).forEach(function (key) {
                  if (key === "class") {
                    if (attributes[key]) {
                      actionClasses.push(attributes[key]);
                    }
                    return;
                  }
                  if (
                    attributes[key] !== undefined &&
                    attributes[key] !== null
                  ) {
                    $link.attr(key, attributes[key]);
                  }
                });
                if (actionClasses.length) {
                  $link.addClass(actionClasses.join(" "));
                }

                const iconClass = action.iconClass || action.icon;
                let $icon = null;
                if (iconClass) {
                  $icon = $("<i></i>").addClass(iconClass);
                  hasLeadingIcons = true;
                }
                let $hint = null;
                if (action.hint) {
                  $hint = $(
                    "<span class='b-xpopup-ico b-xpopup-ico_question __hint-icon'></span>",
                  ).attr("title", action.hint);
                }
                if ($icon || $hint) {
                  $link.addClass("_has-icons");
                }

                const hasAction = typeof action.action === "function";
                const hasAjax = win._isHeaderActionAjax(action);
                const href =
                  action.url ||
                  action.href ||
                  (hasAction || hasAjax ? "javascript:void(0);" : "#");
                $link.attr("href", href);
                if (hasAction || hasAjax) {
                  $link.attr("role", "button");
                }
                if (action.disabled === true) {
                  $link.addClass("_disabled").attr("aria-disabled", "true");
                }
                if (win._isHeaderActionBusy(winData, action, index)) {
                  $link.addClass("_loading").attr("aria-busy", "true");
                }

                // Слот иконки есть у всех пунктов: если в меню есть хотя бы один
                // пункт с иконкой, колонка резервируется для всех, чтобы подписи
                // выравнивались (пункты без иконки получают пустой слот).
                const $iconSlot = $(
                  "<span class='b-xpopup__header-action-icon' aria-hidden='true'></span>",
                );
                if ($icon) {
                  $iconSlot.append($icon);
                }
                $link.append($iconSlot);
                $link.append(
                  $("<span class='b-xpopup__header-action-title'></span>").text(
                    action.title === undefined ? "" : String(action.title),
                  ),
                );
                if ($hint) {
                  $link.append($hint);
                }

                $link.on("click", function (e) {
                  return win._handleHeaderActionClick(
                    winData,
                    action,
                    index,
                    $link,
                    e,
                  );
                });

                $li.append($link);
                $list.append($li);
              });
            }
            if (hasLeadingIcons) {
              $list.addClass("_has-icons");
            }

            $toggler.on("click", function (e) {
              e.stopPropagation();
              const $tog = $(this);
              const $menu = $tog.next(".b-xpopup__header-actions-items");
              const willOpen = $tog.attr("aria-expanded") !== "true";
              $menu.toggle(willOpen);
              $tog.attr("aria-expanded", willOpen ? "true" : "false");
              $tog
                .closest(".b-xpopup__box")
                .toggleClass("b-xpopup_has-header-actions-open", willOpen);
              if (willOpen) {
                win._positionHeaderActions(el);
              }
            });

            $headerActions.append($toggler).append($items);
            headerClasses += " b-xpopup__header_has-actions";
          }

          const $header = $("<div></div>")
            .addClass(headerClasses)
            .append(headerBack)
            .append(headerIcon)
            .append(headerCaption);
          if ($headerActions) {
            $header.append($headerActions);
          }
          $header.prependTo($headerContainer);
          if (!calcMode) {
            el.$header = $header;
          }
          hasHeader = true;
        }
      }

      // ===================================================================
      // СОЗДАНИЕ КНОПКИ ЗАКРЫТИЯ
      // Логика выбора режима:
      // - 'none'         — кнопка не отображается
      // - 'inside'       — внутри контейнера (шапки или контента)
      // - 'outside'      — снаружи контейнера, рядом с верхним правым углом
      // - 'screen'       — фиксированно в углу экрана (для image/screen режимов)
      // - 'auto'         — автоматический выбор:
      //      - есть header → inside
      //      - screen-режим или image → screen
      //      - иначе → outside
      // ===================================================================
      if (!calcMode) {
        if (el.$closeBtn) {
          el.$closeBtn.remove();
        }

        let closeBtnType = null;
        if (winData.opts.closeBtnType !== "none") {
          closeBtnType = winData.opts.closeBtnType;

          // Автоматический выбор режима
          if (closeBtnType === "auto") {
            if (hasHeader) {
              // Есть шапка — кнопка внутри неё
              closeBtnType = "inside";
            } else if (
              winData.opts.sizeMode === "screen" ||
              winData.opts.type === "image"
            ) {
              // Полноэкранный режим — фиксированная кнопка
              closeBtnType = "screen";
            } else {
              // Маленькое окно без шапки — снаружи контейнера
              closeBtnType = "outside";
            }
          }
        }

        // Создаём кнопку в зависимости от режима
        const closeLabel = xpopupApi.escapeHtml(
          xpopupApi.t("Label__Close", null, winData),
        );
        switch (closeBtnType) {
          case "inside":
            // Внутри контейнера (шапки или контента)
            el.$closeBtn = $(
              '<span role="button" tabindex="0" aria-label="' +
                closeLabel +
                '" class="b-xpopup__close b-xpopup__close_type_inside"><span class="b-xpopup-ico b-xpopup-ico_close"></span></span>',
            );
            if (hasHeader) {
              el.$closeBtn.appendTo($headerContainer);
            } else {
              // Без шапки кнопка ложится на контент (iframe/HTML), который может
              // быть светлым. Помечаем её, чтобы CSS взял контрастный цвет
              // контента, а не цвет шапки скина (у vk/strong он белый).
              el.$closeBtn.addClass("b-xpopup__close_on-content");
              el.$closeBtn.appendTo(el.$contentContainer);
            }
            break;

          case "outside":
            // Снаружи контейнера, рядом с верхним правым углом
            // Крепим к $box, чтобы overflow:hidden на контейнере не обрезал кнопку
            // Позиционирование задаётся через CSS-переменные, которые обновляются при ресайзе
            el.$closeBtn = $(
              '<span role="button" tabindex="0" aria-label="' +
                closeLabel +
                '" class="b-xpopup__close b-xpopup__close_type_outside"><span class="b-xpopup-ico b-xpopup-ico_close"></span></span>',
            );
            el.$closeBtn.appendTo(el.$box);
            break;

          case "screen":
            // Фиксированная кнопка в углу экрана (для image и полноэкранных)
            el.$closeBtn = $(
              '<span role="button" tabindex="0" aria-label="' +
                closeLabel +
                '" class="b-xpopup__close b-xpopup__close_type_screen"><span class="b-xpopup-ico b-xpopup-ico_close"></span></span>',
            );
            el.$closeBtn.appendTo(el.$box);
            break;

          // case 'none' — кнопка не создаётся
        }
      }

      return hasHeader;
    },

    /**
     * Позиционирует открытое меню действий в шапке относительно переключателя:
     * переворачивает вверх при нехватке места снизу, сдвигает по горизонтали
     * в пределах viewport и ограничивает высоту с внутренней прокруткой.
     * При нулевой геометрии (jsdom, скрытый layout) ничего не меняет.
     */
    _positionHeaderActions(elArg) {
      const st = this.getStorage();
      const el = elArg || st.getElements();
      if (!el || !el.$box || !el.$box.length) return;

      const $actions = el.$box.find(".b-xpopup__header-actions");
      const $tog = $actions.find(".b-xpopup__header-actions-toggler");
      if (!$tog.length || $tog.attr("aria-expanded") !== "true") return;

      const $menu = $tog.next(".b-xpopup__header-actions-items");
      const $list = $menu.find(".b-xpopup__header-actions-list");
      if (!$menu.length || !$list.length) return;

      const togEl = $tog[0];
      const menuEl = $menu[0];
      const listEl = $list[0];
      const togRect = togEl.getBoundingClientRect();
      if (!togRect || togRect.width <= 0 || togRect.height <= 0) return;

      const docEl = document.documentElement;
      const vw = window.innerWidth || (docEl && docEl.clientWidth) || 0;
      const vh = window.innerHeight || (docEl && docEl.clientHeight) || 0;
      if (vw <= 0 || vh <= 0) return;

      // Переключатель ушёл за пределы viewport при прокрутке — меню
      // продолжает двигаться вместе с шапкой, не прибиваем его к краю.
      if (togRect.bottom <= 0 || togRect.top >= vh) return;

      const MARGIN = 8;
      const MAX_MENU_WIDTH = 360;
      const ARROW_MIN = 16;
      // 12px высота стрелки + 5px от её острия до центра переключателя.
      const VERTICAL_OFFSET = 17;

      // Сбрасываем прошлые inline-стили, чтобы измерить меню заново.
      menuEl.style.top = "";
      menuEl.style.bottom = "";
      menuEl.style.left = "";
      menuEl.style.right = "";
      menuEl.style.maxWidth = "";
      menuEl.style.removeProperty("--xpopup-header-actions-arrow-x");
      menuEl.classList.remove("_above");
      listEl.style.maxHeight = "";
      listEl.style.overflowY = "";

      menuEl.style.maxWidth =
        Math.max(0, Math.min(MAX_MENU_WIDTH, vw - MARGIN * 2)) + "px";

      const menuRect = menuEl.getBoundingClientRect();
      if (!menuRect || menuRect.width <= 0 || menuRect.height <= 0) return;

      const actionsEl = $actions[0];
      const containerRect = actionsEl
        ? actionsEl.getBoundingClientRect()
        : { left: 0, top: 0 };
      const containerLeft =
        containerRect && isFinite(containerRect.left) ? containerRect.left : 0;
      const containerTop =
        containerRect && isFinite(containerRect.top) ? containerRect.top : 0;

      const togCenterX = (togRect.left + togRect.right) / 2;
      const togMidY = (togRect.top + togRect.bottom) / 2;
      const spaceBelow = Math.max(
        0,
        vh - MARGIN - (togMidY + VERTICAL_OFFSET),
      );
      const spaceAbove = Math.max(0, togMidY - VERTICAL_OFFSET - MARGIN);

      let placeAbove;
      if (menuRect.height <= spaceBelow + 0.5) {
        placeAbove = false;
      } else if (menuRect.height <= spaceAbove + 0.5) {
        placeAbove = true;
      } else {
        // Не помещается нигде — выбираем сторону с большим запасом.
        placeAbove = spaceAbove > spaceBelow;
      }

      const available = Math.max(
        0,
        Math.floor(placeAbove ? spaceAbove : spaceBelow),
      );
      let finalHeight = menuRect.height;
      if (finalHeight > available + 0.5) {
        finalHeight = available;
        listEl.style.maxHeight = available + "px";
        listEl.style.overflowY = "auto";
      }

      const topViewport = placeAbove
        ? togMidY - VERTICAL_OFFSET - finalHeight
        : togMidY + VERTICAL_OFFSET;
      menuEl.style.top = Math.round((topViewport - containerTop) * 100) / 100 + "px";
      menuEl.style.bottom = "auto";

      const isRtl = el.$box && el.$box.attr("dir") === "rtl";
      const preferredLeft = isRtl
        ? togRect.left + 2
        : togRect.right - menuRect.width - 2;
      const maxLeft = Math.max(MARGIN, vw - MARGIN - menuRect.width);
      const leftViewport = Math.min(Math.max(preferredLeft, MARGIN), maxLeft);
      menuEl.style.left =
        Math.round((leftViewport - containerLeft) * 100) / 100 + "px";
      menuEl.style.right = "auto";

      // Стрелка остаётся напротив переключателя, но не выходит за края меню.
      const arrowX = Math.min(
        Math.max(togCenterX - leftViewport, ARROW_MIN),
        Math.max(ARROW_MIN, menuRect.width - ARROW_MIN),
      );
      menuEl.style.setProperty(
        "--xpopup-header-actions-arrow-x",
        Math.round(arrowX * 100) / 100 + "px",
      );
      if (placeAbove) {
        menuEl.classList.add("_above");
      }
    },

    _headerActionKey(action, index) {
      if (
        action &&
        action.id !== undefined &&
        action.id !== null &&
        action.id !== ""
      ) {
        return "id:" + action.id;
      }
      return "index:" + index;
    },

    _isHeaderActionBusy(winData, action, index) {
      return !!(
        winData &&
        winData._headerActionsBusy &&
        winData._headerActionsBusy[this._headerActionKey(action, index)]
      );
    },

    _setHeaderActionBusy(winData, action, index, busy, $link) {
      if (!winData) return;
      const key = this._headerActionKey(action, index);
      if (!winData._headerActionsBusy) {
        winData._headerActionsBusy = {};
      }
      if (busy) {
        winData._headerActionsBusy[key] = true;
      } else {
        delete winData._headerActionsBusy[key];
      }
      if ($link && $link.length) {
        $link.toggleClass("_loading", !!busy);
        if (busy) {
          $link.attr("aria-busy", "true");
        } else {
          $link.removeAttr("aria-busy");
        }
      }
    },

    _isHeaderActionAjax(action) {
      return !!(action && (action.ajax || action.type === "ajax"));
    },

    _buildHeaderActionAjaxSettings(action) {
      const settings = {};
      if (action.ajax && typeof action.ajax === "object") {
        Object.assign(settings, action.ajax);
      }
      [
        "method",
        "data",
        "dataType",
        "headers",
        "contentType",
        "processData",
        "cache",
        "timeout",
        "traditional",
      ].forEach(function (key) {
        if (action[key] !== undefined && settings[key] === undefined) {
          settings[key] = action[key];
        }
      });
      if (!settings.url && action.url) {
        settings.url = action.url;
      }
      if (!settings.type && !settings.method) {
        settings.type = "GET";
      } else if (settings.method && !settings.type) {
        settings.type = settings.method;
      }
      return settings;
    },

    _buildHeaderActionContext(winData, action, index, $link, event) {
      const win = this;
      const el = this.getStorage().getElements(winData.boxId);
      const key = this._headerActionKey(action, index);
      const actionRef =
        action.id !== undefined && action.id !== null && action.id !== ""
          ? action.id
          : index;
      return {
        action: action,
        actionId: action.id,
        actionIndex: index,
        actionKey: key,
        windowId: winData.id,
        boxId: winData.boxId,
        winData: winData,
        event: event,
        $link: $link,
        $item: $link.closest(".b-xpopup__header-action"),
        $menu: $link.closest(".b-xpopup__header-actions-items"),
        $box: el && el.$box,
        request: null,
        updateAction(patch) {
          return xpopupApi.updateHeaderAction(
            actionRef,
            patch,
            winData.id,
            winData.boxId,
          );
        },
        updateActions(actions) {
          return xpopupApi.updateHeaderActions(
            actions,
            winData.id,
            winData.boxId,
          );
        },
        setBusy(busy) {
          win._setHeaderActionBusy(winData, action, index, !!busy, $link);
        },
        closeMenu() {
          const $menu = $link.closest(".b-xpopup__header-actions-items");
          if ($menu.length) {
            $menu.hide();
            $menu
              .prev(".b-xpopup__header-actions-toggler")
              .attr("aria-expanded", "false");
            $menu
              .closest(".b-xpopup__box")
              .removeClass("b-xpopup_has-header-actions-open");
          }
        },
      };
    },

    _handleHeaderActionClick(winData, action, index, $link, e) {
      if (!action) return;
      if (action.disabled === true) {
        e.preventDefault();
        return false;
      }
      if (this._isHeaderActionBusy(winData, action, index)) {
        e.preventDefault();
        return false;
      }

      const ctx = this._buildHeaderActionContext(
        winData,
        action,
        index,
        $link,
        e,
      );

      if (typeof action.action === "function") {
        const result = action.action.call($link[0], ctx, e);
        if (result === false) {
          e.preventDefault();
          return false;
        }
      }

      if (this._isHeaderActionAjax(action)) {
        e.preventDefault();
        this._sendHeaderActionAjax(winData, action, index, $link, ctx);
        return false;
      }

      const href = $link.attr("href");
      if (!href || /^javascript:/i.test(href) || href === "#") {
        e.preventDefault();
      }
      return true;
    },

    _sendHeaderActionAjax(winData, action, index, $link, ctx) {
      const settings = this._buildHeaderActionAjaxSettings(action);
      if (!settings.url) {
        if (xpopupApi.isDebug()) {
          console.warn(
            "XPopup headerActions: ajax request requires url",
            action,
          );
        }
        return null;
      }

      const win = this;
      const userSuccess = settings.success;
      const userError = settings.error;
      const userComplete = settings.complete;
      let settled = false;

      const finish = function () {
        if (settled) return;
        settled = true;
        win._setHeaderActionBusy(winData, action, index, false, $link);
      };

      settings.success = function (response, textStatus, xhr) {
        finish();
        if (typeof userSuccess === "function") {
          userSuccess.apply(this, arguments);
        }
        if (typeof action.onSuccess === "function") {
          action.onSuccess(response, textStatus, xhr, ctx);
        }
      };
      settings.error = function (xhr, textStatus, errorThrown) {
        finish();
        if (typeof userError === "function") {
          userError.apply(this, arguments);
        }
        if (typeof action.onError === "function") {
          action.onError(xhr, textStatus, errorThrown, ctx);
        }
      };
      settings.complete = function (xhr, textStatus) {
        finish();
        if (typeof userComplete === "function") {
          userComplete.apply(this, arguments);
        }
        if (typeof action.onComplete === "function") {
          action.onComplete(xhr, textStatus, ctx);
        }
      };

      this._setHeaderActionBusy(winData, action, index, true, $link);
      try {
        ctx.request = $.ajax(settings);
      } catch (err) {
        finish();
        if (xpopupApi.isDebug()) {
          console.warn("XPopup headerActions: ajax request failed", err);
        }
        if (typeof action.onError === "function") {
          action.onError(null, "error", err, ctx);
        }
      }
      return ctx.request;
    },

    _buildFooter(appendTo, winDataArg, elArg) {
      const st = this.getStorage();
      const el = elArg || st.getElements();
      const winData =
        winDataArg || st.getCurrentWindow(el && el._boxId);

      // Старый футер удаляет disposeContent(); подстрахуемся и очистим
      // контейнер явно, чтобы футеры не накапливались при пропущенном dispose.
      $(appendTo).children(".b-xpopup__footer").remove();
      el.$footer = null;

      // Подвал скрывается опцией footerHide; footerActionsHide оставлен как
      // симметричный headerActionsHide алиас (см. defaults в jquery.xpopup.js).
      if (
        Array.isArray(winData.opts.footerActions) &&
        !winData.opts.footerHide &&
        !winData.opts.footerActionsHide
      ) {
        const $footer = $("<div>").addClass("b-xpopup__footer");

        // Добавляем кастомные классы футера, если переданы
        if (typeof winData.opts.footerClasses === "string") {
          $footer.addClass(winData.opts.footerClasses);
        }

        // Группируем кнопки по позициям
        const groups = {
          left: [], // кнопки слева
          center: [], // кнопки по центру
          right: [], // кнопки справа (по умолчанию)
        };

        // Распределяем кнопки по группам
        winData.opts.footerActions.forEach(function (item) {
          if (!item || typeof item !== "object") return;
          const position = item.position || "right"; // по умолчанию right
          if (!groups[position]) {
            groups[position] = [];
          }
          groups[position].push(item);
        });

        // Создаём контейнеры для каждой группы
        const positions = ["left", "center", "right"];

        positions.forEach(function (position) {
          const items = groups[position];
          if (!items || items.length === 0) return;

          // Создаём обёртку группы
          const $group = $("<div>").addClass("b-xpopup__footer-group");

          // Добавляем класс позиционирования
          $group.addClass("b-xpopup__footer-group_" + position);

          // Создаём кнопки внутри группы
          items.forEach(function (item) {
            const $action = $("<a>");
            $action.addClass("b-xpopup__footer-action");

            const isCloseAction = item.xtype === "close";
            let href = item.href;
            let text = item.text;
            let classes = item.classes;

            // Обработка xtype: 'close' — создаём кнопку закрытия.
            // Не изменяем объект item: он принадлежит вызывающему коду и может
            // переиспользоваться при повторном рендере/открытии окна.
            if (typeof item.xtype === "string" && isCloseAction) {
              href = "javascript:void(0);";
              $action.addClass("b-xpopup-action b-xpopup-action_type_close");
              if (!text) {
                text = xpopupApi.t("Label__Close", null, winData);
              }
              if (!classes) {
                $action.addClass("btn btn-default");
              }
            }

            // Применяем CSS-классы
            if (typeof classes === "string") {
              $action.addClass(classes);
            }

            // Применяем href
            if (typeof href === "string") {
              $action.attr("href", href);
            }

            // Применяем текст
            if (typeof text === "string") {
              $action.text(text);
            }

            // Применяем data-атрибуты
            if (Array.isArray(item.attrs)) {
              item.attrs.forEach(function (attr) {
                $action.attr(attr.name, attr.value);
              });
            }

            $group.append($action);
          });

          $footer.append($group);
        });

        $footer.appendTo(appendTo);
        el.$footer = $footer;

        return true;
      }
      return false;
    }
  };
})(jQuery);
