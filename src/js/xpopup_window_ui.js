(function ($) {
  const xpopupApi = $.xpopup;
  const mixins = ($.xpopup._windowCtrlMixins =
    $.xpopup._windowCtrlMixins || {});

  // Mixin контроллера окна: построение шапки, подвала и стрелок навигации.
  // Методы подключаются к XpopupWindowCtrl.prototype в xpopup_window_ctrl.js.
  mixins.window_ui = {
    _buildHeader($headerContainer, calcMode) {
      const st = this.getStorage();
      const winData = st.getCurrentWindow();
      const el = st.getElements();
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
        let headerActions = "";
        let headerClasses = "b-xpopup__header";

        if (caption) {
          if (
            captionIsSelector &&
            typeof caption === "string" &&
            caption.charAt(0) === "."
          ) {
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
          if (winData.opts.backBtn && winData.parentId) {
            const iconTitle = xpopupApi.t("Label__Back", null, winData);

            headerBack =
              "<span title='" +
              iconTitle +
              "' class='b-xpopup__back b-xpopup-action b-xpopup-action_type_back'><span class='b-xpopup-ico b-xpopup-ico_back'></span></span>";
            headerClasses += " b-xpopup__header_has-back";
          }

          if (
            !calcMode &&
            !winData.opts.headerActionsHide &&
            winData.opts.headerActions
          ) {
            const iconTitle = xpopupApi.t("Label__Actions", null, winData);

            headerActions = "<div class='b-xpopup__header-actions'>";
            headerActions +=
              "<div class='b-xpopup__header-actions-toggler' role='button'><span class='b-xpopup-ico b-xpopup-ico_actions'></span><span class='b-xpopup__header-actions-toggler-text'>" +
              iconTitle +
              "</span></div>";
            headerActions += "<ul class='b-xpopup__header-actions-items'>";

            winData.opts.headerActions.forEach(function (action, index) {
              action.type = action.type || "link";
              if (action.type === "separator") {
                headerActions +=
                  "<li class='b-xpopup__header-actions-divider' role='separator' />";
              } else if (action.type === "header") {
                headerActions +=
                  "<li class='b-xpopup__header-actions-header'>" +
                  action.title +
                  "</li>";
              } else {
                action.attributes = action.attributes || {};
                action.attributes.class = action.attributes.class || "";
                action.attributes.class =
                  "b-xpopup__header-action-link " + action.attributes.class;

                let icon = "";
                if (action.iconClass) {
                  icon = "<i class='" + action.iconClass + "' ></i> ";
                }
                let hint = "";
                if (action.hint) {
                  hint =
                    "<span class='b-xpopup-ico b-xpopup-ico_question __hint-icon' title='" +
                    action.hint +
                    "' ></span>";
                }
                if (icon || hint) {
                  action.attributes.class += " _has-icons";
                }

                let attrs = "";
                Object.keys(action.attributes).forEach((key) => {
                  attrs += " " + key + "='" + action.attributes[key] + "' ";
                });

                headerActions += "<li class='b-xpopup__header-action'>";
                headerActions += "<a href='" + action.url + "' " + attrs;
                headerActions += " >";
                headerActions += icon + action.title + hint;
                headerActions += "</a>";
                headerActions += "</li>";
              }
            });
            headerActions += "</ul>";
            headerActions += "</div>";
            headerClasses += " b-xpopup__header_has-actions";
          }

          const $header = $(
            "<div class='" +
              headerClasses +
              "'>" +
              headerBack +
              headerIcon +
              headerCaption +
              headerActions +
              "</div>",
          ).prependTo($headerContainer);
          if (!calcMode) {
            $header
              .find(".b-xpopup__header-actions-toggler")
              .on("click", function () {
                $(this).next(".b-xpopup__header-actions-items").toggle();
              });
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
        switch (closeBtnType) {
          case "inside":
            // Внутри контейнера (шапки или контента)
            el.$closeBtn = $(
              '<span type="button" class="b-xpopup__close b-xpopup__close_type_inside"><span class="b-xpopup-ico b-xpopup-ico_close"></span></span>',
            );
            if (hasHeader) {
              el.$closeBtn.appendTo($headerContainer);
            } else {
              el.$closeBtn.appendTo(el.$contentContainer);
            }
            break;

          case "outside":
            // Снаружи контейнера, рядом с верхним правым углом
            // Крепим к $box, чтобы overflow:hidden на контейнере не обрезал кнопку
            // Позиционирование задаётся через CSS-переменные, которые обновляются при ресайзе
            el.$closeBtn = $(
              '<span type="button" class="b-xpopup__close b-xpopup__close_type_outside"><span class="b-xpopup-ico b-xpopup-ico_close"></span></span>',
            );
            el.$closeBtn.appendTo(el.$box);
            break;

          case "screen":
            // Фиксированная кнопка в углу экрана (для image и полноэкранных)
            el.$closeBtn = $(
              '<span type="button" class="b-xpopup__close b-xpopup__close_type_screen"><span class="b-xpopup-ico b-xpopup-ico_close"></span></span>',
            );
            el.$closeBtn.appendTo(el.$box);
            break;

          // case 'none' — кнопка не создаётся
        }
      }

      return hasHeader;
    },

    _buildFooter(appendTo) {
      const st = this.getStorage();
      const winData = st.getCurrentWindow();
      const el = st.getElements();

      // Старый футер удаляет disposeContent(); подстрахуемся и очистим
      // контейнер явно, чтобы футеры не накапливались при пропущенном dispose.
      $(appendTo).children(".b-xpopup__footer").remove();
      el.$footer = null;

      if (winData.opts.footerActions && !winData.opts.footerHide) {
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

            // Обработка xtype: 'close' — создаём кнопку закрытия
            if (typeof item.xtype === "string") {
              if (item.xtype === "close") {
                item.href = "javascript:void(0);";
                $action.addClass("b-xpopup-action b-xpopup-action_type_close");
                if (!item.text) {
                  const iconTitle = xpopupApi.t("Label__Close", null, winData);

                  item.text = iconTitle;
                }
                if (!item.classes) {
                  $action.addClass("btn btn-default");
                }
              }
            }

            // Применяем CSS-классы
            if (typeof item.classes === "string") {
              $action.addClass(item.classes);
            }

            // Применяем href
            if (typeof item.href === "string") {
              $action.attr("href", item.href);
            }

            // Применяем текст
            if (typeof item.text === "string") {
              $action.text(item.text);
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
    },

    _updateArrow(type) {
      const st = this.getStorage();
      const winData = st.getCurrentWindow();
      const el = st.getElements();
      if (!winData || !winData.opts) return;
      const opts = winData.opts;

      let $arrow = null;
      let arrowData = null;
      let $arrowTrigger = null;
      let galleryArrow = null;

      //Сформируем стрелку
      if (opts[type + "ArrowData"]) {
        arrowData = opts[type + "ArrowData"];
      } else if (opts[type + "ArrowUrl"]) {
        arrowData = arrowData || {};
        arrowData["content"] = opts[type + "ArrowUrl"];
      } else if (opts[type + "ArrowTrigger"]) {
        $arrowTrigger = $(opts[type + "ArrowTrigger"]);
      } else if (opts.type === "image") {
        // Навигация внутри галереи изображений (локальная карусель)
        const gallery = $.xpopup.pluginGet("gallery");
        if (gallery && typeof gallery.getArrowInfo === "function") {
          galleryArrow = gallery.getArrowInfo(winData, type);
        }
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

        if (galleryArrow && !arrowData && !$arrowTrigger) {
          // Листание галереи: переход в локальной сцене без нового окна
          $arrow.click(function (event) {
            if (event) {
              event.preventDefault();
              event.stopPropagation();
            }
            const gallery = $.xpopup.pluginGet("gallery");
            if (gallery && typeof gallery.go === "function") {
              gallery.go(type);
            }
          });
        } else {
          //начало листания (и анимации смены кадров) для явных стрелок
          $arrow.click(function () {
            arrowData = arrowData || {};

            // ===================================================================
            // Нужно, чтобы при открытии следующего окна новый winData наследовал
            // все пользовательские опции от текущего окна.
            // ===================================================================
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

            $.xpopup.open(arrowData, $arrowTrigger);
          });
        }

        // подсветка активной стрелки (последнее направление листания)
        // Если это направление совпадает с последним кликом — делаем стрелку ярче
        const lastClickedArrow = opts.clickedArrow;
        if (lastClickedArrow === type) {
          $arrow.addClass("b-xpopup__arrow_active");
        }
      }

      //Обновим стрелку и её контейнер
      const $type = "$" + type;
      if (el[$type + "Arrow"]) {
        el[$type + "Arrow"].remove();
      }
      el[$type + "Arrow"] = $arrow;

      if ($arrow) {
        // ВАЖНО: для типа image стрелки вставляются в $box,
        // чтобы не анимироваться вместе с контентом при смене кадров.
        // Для остальных типов — как раньше, в $container.
        // if (winData.opts.type === "image") {
        //   el.$box.append(el[$type + "Arrow"]);
        // } else if (el.$container) {
        //   el.$container.append(el[$type + "Arrow"]);
        // }
        //теперь так:
        el.$box.append(el[$type + "Arrow"]);
      }
    }
  };
})(jQuery);
