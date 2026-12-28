(function ($) {
  const xpopupApi = globalThis.XPopup;

  /**
   * Автоматическая инициализация xpopup-действий через data-атрибуты
   *
   * data-xpopup-open  — открыть попап
   * data-xpopup-close — закрыть попап
   * data-xpopup-back  — вернуться к родительскому окну
   *
   * Примеры:
   *   <a href="photo.jpg" data-xpopup-open>Открыть фото</a>
   *   <a href="#content" data-xpopup-open data-xpopup-skin="ios">Окно iOS</a>
   *   <button data-xpopup-close>Закрыть</button>
   *   <button data-xpopup-back>Назад</button>
   */
  $(document).on("click", "[data-xpopup-open]", function (e) {
    e.preventDefault();

    var $el = $(this);
    var options = {};

    // Извлекаем только собственные data-xpopup-* атрибуты в объект опций:
    // посторонние data-* (аналитика, id трекинга и т.п.) не должны попадать
    // в настройки окна.
    var el = $el[0];
    var attrs = (el && el.attributes) || [];
    for (var i = 0; i < attrs.length; i++) {
      var attrName = attrs[i].name;
      if (!/^data-xpopup-/i.test(attrName)) continue;
      var jqKey = attrName
        .slice(5)
        .replace(/-([a-z])/g, function (m, ch) {
          return ch.toUpperCase();
        });
      var propName = jqKey.slice("xpopup".length);
      propName = propName.charAt(0).toLowerCase() + propName.slice(1);
      var value = $el.data(jqKey);

      if (value === "true" || value === "false") {
        options[propName] = value === "true";
      } else {
        options[propName] = value;
      }
    }

    // Если это ссылка с href — используем href как content
    if (
      !options.content &&
      $el.attr("href") &&
      $el.attr("href") !== "javascript:void(0);"
    ) {
      options.content = $el.attr("href");
    }

    xpopupApi.open(options, $el[0]);
  });

  $(document).on("click", "[data-xpopup-close]", function (e) {
    e.preventDefault();
    xpopupApi.close();
  });

  $(document).on("click", "[data-xpopup-back]", function (e) {
    e.preventDefault();
    xpopupApi.back({}, this);
  });

  /**
   * Реализация автооткрытия xpopup-окна.
   * В настоящий момент реализован обработчик для открытия окна при наличии спец. хэша в URL страницы.
   * В будущем возможно добавление иных триггеров для автооткрытия xpopup-окна.
   */
  if (!xpopupApi._autorunStarted) {
    // Разрешаем запуск только один раз (без глобальной переменной window.*)
    xpopupApi._autorunStarted = true;

    let lastUrl = location.href;
    if (typeof xpopupApi._knownHistoryLength === "undefined") {
      xpopupApi._knownHistoryLength = window.history.length;
    }

    // Запускаем обработку при загрузке страницы
    $(document).ready(function () {
      lastUrl = location.href;
      xpopupProcessUrlHash(true, false);
    });

    // Отслеживаем изменения URL: как события History API (Back/Forward),
    // так и изменения хэша (переход по якорям/табам внутри страницы и попапа).
    const onUrlChanged = function () {
      if (location.href === lastUrl) {
        // popstate и hashchange могут прийти парой на один и тот же переход
        return;
      }
      lastUrl = location.href;
      const isNewHistoryEntry =
        window.history.length > xpopupApi._knownHistoryLength;
      xpopupApi._knownHistoryLength = window.history.length;
      xpopupProcessUrlHash(false, isNewHistoryEntry);
    };

    window.addEventListener("popstate", onUrlChanged);
    window.addEventListener("hashchange", onUrlChanged);
  }

  let lastOpenedXpopupHash = null;

  function xpopupProcessUrlHash(isInitial, isNewHistoryEntry) {
    const isOpen = xpopupApi.isOpen();

    if (xpopupApi.isDebug())
      console.debug(
        "xpopupProcessUrlHash called, isOpen:",
        isOpen,
        "hash:",
        location.hash,
      );

    if (!location.hash) {
      // Если хэш пустой и окно открыто — закроем его
      // (например, программное закрытие через window.location.hash = '').
      if (!isInitial && isOpen) {
        xpopupApi.close();
      }
      return;
    }

    const hashValue = location.hash.substring(1); // Удалим #
    const equalSignIndex = hashValue.indexOf("=");

    if (equalSignIndex === -1) {
      // Нет знака '=', это не xpopup-хэш (например, #tab внутри попапа).
      // Не закрываем окно, если это новая запись истории (клик по якорю/табу).
      if (!isInitial && isOpen && !isNewHistoryEntry) {
        xpopupApi.close();
      }
      return;
    }

    const hashName = hashValue.substring(0, equalSignIndex);
    const hashParams = hashValue.substring(equalSignIndex + 1);

    if (hashName !== "xpopup") {
      // Чужой хэш с '=': аналогично не трогаем открытый попап при новой навигации.
      if (!isInitial && isOpen && !isNewHistoryEntry) {
        xpopupApi.close();
      }
      return;
    }

    if (isOpen && hashValue === lastOpenedXpopupHash) {
      // Возврат по истории к тому же xpopup-хэшу при уже открытом окне
      return;
    }

    // Кажется наш случай..
    // Будем обрабатывать xpopup-хэш и показывать окно.
    const hashItems = hashParams.split(",");
    const options = {};

    hashItems.forEach(function (item) {
      const colonIndex = item.indexOf(":");
      if (colonIndex === -1) {
        return; // Пропускаем некорректные элементы
      }
      const propKey = item.substring(0, colonIndex);
      let propVal = item.substring(colonIndex + 1);

      try {
        propVal = decodeURIComponent(propVal);
      } catch (e) {
        // Оставляем исходное значение при некорректном URL-кодировании
      }

      // Преобразуем типы значений
      if (propVal === "true") {
        propVal = true;
      } else if (propVal === "false") {
        propVal = false;
      } else if (!isNaN(propVal) && propVal !== "") {
        // Проверяем, является ли значение числом
        if (propVal.indexOf(".") !== -1) {
          propVal = parseFloat(propVal);
        } else {
          propVal = parseInt(propVal, 10);
        }
      }

      options[propKey] = propVal;
    });

    if (options.type) {
      lastOpenedXpopupHash = hashValue;
      xpopupApi.open(options);
    }
  }
})(jQuery);
