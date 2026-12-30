(function ($) {
  const xpopupApi = globalThis.XPopup;

  /** Сравнивает id, допуская числовое и строковое представление одного значения. */
  function _isSameId(a, b) {
    if (a === b) return true;
    if (a === null || a === undefined || b === null || b === undefined) {
      return false;
    }
    return String(a) === String(b);
  }

  /** Возвращает true, если значение id/boxId задано (включая 0). */
  function _hasValue(value) {
    return value !== undefined && value !== null && value !== "";
  }

  /** Возвращает числовое значение id или null, если значение не числовое. */
  function _toNumericId(value) {
    if (typeof value === "number") {
      return Number.isFinite(value) ? value : null;
    }
    if (typeof value === "string" && value.trim() !== "") {
      const numeric = Number(value);
      return Number.isFinite(numeric) ? numeric : null;
    }
    return null;
  }

  class XpopupStorage {
    /** Счётчик для разрешения коллизий id окон (см. addWindowToBox) */
    static _idSeq = 0;

    constructor() {
      this.activeBoxId = undefined;
      this._boxes = [];
    }

    getElements(boxId) {
      const elements = this.getBox(boxId).elements;
      return elements;
    }

    clearElements(boxId) {
      let boxData = this.getBox(boxId);
      // Очищаем объект на месте, чтобы не ломать ссылки клиентского кода
      // на результат st.getElements().
      Object.keys(boxData.elements).forEach(function (key) {
        delete boxData.elements[key];
      });
    }

    setBoxNewWindow(id, boxId) {
      this.getBox(boxId).newWindowId = id;
    }

    getBoxNewWindow(boxId) {
      const box = this.getBox(boxId);
      const id = box.newWindowId;
      const win = this.findBoxWindows({ id: id }, box.id)[0];
      return win;
    }

    setCurWindow(id, boxId) {
      this.getBox(boxId).curWindowId = id;
    }

    /**
     * Возвращает свободный id нового бокса выше всех существующих числовых id.
     * Используется для специального значения boxId: "next".
     */
    getNextBoxId() {
      let maxBoxId = 0;
      const consider = (value) => {
        const numeric = _toNumericId(value);
        if (numeric !== null && numeric > maxBoxId) {
          maxBoxId = numeric;
        }
      };

      this._boxes.forEach((box) => {
        if (box) consider(box.id);
      });
      consider(this.activeBoxId);

      return maxBoxId + 1;
    }

    ensureBox(boxId) {
      let box = this.findBoxById(boxId);
      if (!box) {
        box = {
          id: boxId,
          status: null,
          curWindowId: null,
          elements: {},
          windows: [],
        };
        this._boxes.push(box);
      }
      return box;
    }

    activateBox(boxId) {
      if (boxId === "next") {
        boxId = this.getNextBoxId();
      }
      if (typeof boxId === "undefined") {
        if (typeof this.activeBoxId === "undefined") {
          boxId = 1;
        } else {
          boxId = this.activeBoxId;
        }
      }
      const box = this.ensureBox(boxId);
      this.activeBoxId = box.id;
      this.syncBoxZIndexes();
      return this.activeBoxId;
    }

    /**
     * Пересчитывает z-index всех боксов. Базовый z-index зависит от id бокса
     * (1000 + 10 * boxId), активный бокс дополнительно получает +1000 и всегда
     * оказывается поверх остальных. Вызывается при смене активного бокса и при
     * изменении состава боксов, чтобы ранее активный бокс не остался с устаревшим
     * завышенным z-index поверх нового активного (например, галерея, открытая
     * из бокса с большим id).
     */
    syncBoxZIndexes() {
      for (let i = 0; i < this._boxes.length; i++) {
        const box = this._boxes[i];
        const elements = box && box.elements;
        if (!elements) continue;
        const isActive = _isSameId(this.activeBoxId, box.id);
        const zIndex = 1000 + 10 * box.id + (isActive ? 1000 : 0);
        if (elements.$box && elements.$box.length) {
          elements.$box.css({ zIndex: zIndex });
        }
        if (elements.$bg && elements.$bg.length) {
          elements.$bg.css({ zIndex: zIndex - 1 });
        }
      }
    }

    /** Возвращает копию списка всех боксов (для внутренних сервисов). */
    getBoxes() {
      return (this._boxes || []).slice();
    }

    getBox(boxId) {
      if (typeof boxId === "undefined") {
        boxId = this.activeBoxId;
      }
      let box = this.findBoxById(boxId);
      if (!box)
        box = {
          status: null,
          curWindowId: null,
          elements: {},
          windows: [],
        };
      return box;
    }

    deleteBox(boxId) {
      if (xpopupApi.isDebug()) console.debug("XpopupStorage.deleteBox called");

      const targetBoxId =
        typeof boxId === "undefined" ? this.activeBoxId : boxId;
      const boxIndex = this.findBoxIndex(targetBoxId);
      if (boxIndex !== -1) {
        const box = this._boxes[boxIndex];
        // Удаляем бокс из массива. Важно: после splice индексы сдвигаются,
        // поэтому никаких дополнительных delete по этому индексу быть не должно —
        // иначе из массива пропадёт соседний бокс и появится "дырка" (undefined).
        this._boxes.splice(boxIndex, 1);

        if (box.elements && box.elements.$boxAndBg) {
          box.elements.$boxAndBg.remove();
        }

        if (this._boxes.length > 0) {
          if (_isSameId(this.activeBoxId, box.id)) {
            const prevBox = this._boxes[this._boxes.length - 1];
            this.activeBoxId = prevBox.id;
          }
        } else {
          this.activeBoxId = undefined;
        }
        this.syncBoxZIndexes();
      }
    }

    findBoxById(id) {
      const index = this.findBoxIndex(id);
      if (index !== -1) {
        return this._boxes[index];
      }
      return null;
    }

    findBoxIndex(id) {
      let matchedIndex = -1;
      this._boxes.some(function (item, index) {
        if (_isSameId(item.id, id)) {
          matchedIndex = index;
          return true; // выход из цикла
        }
        return false;
      });
      return matchedIndex;
    }

    /**
     * Считает число "используемых" боксов. Бокс считается "используемым", если в нём есть хотя бы одно окно.
     * Если excludeBoxId не пустой, то бокс с таким id исключается из подсчёта.
     *
     * Данная ф-ция используется в обработчике события закрытия окна. Она необходима, чтобы определить
     * следует ли закрывать весь popup.
     *
     * @param  int excludeBoxId [description]
     * @return int             [description]
     */
    countUsableBoxes(excludeBoxId) {
      let n = 0;
      const boxes = this._boxes;
      for (let i = 0; i < boxes.length; i++) {
        const box = boxes[i];
        if (
          typeof excludeBoxId !== "undefined" &&
          _isSameId(box.id, excludeBoxId)
        ) {
          continue;
        }
        if (
          box.status !== "closed" &&
          box.status !== "opening" &&
          box.windows &&
          box.windows.length > 0
        ) {
          n++;
        }
      }
      return n;
    }

    hasOpenBoxes() {
      return this.countUsableBoxes() > 0;
    }

    getWindowIndex(id, boxId) {
      const box = this.getBox(boxId);
      let matchedIndex = -1;

      box.windows.some(function (item, index) {
        if (_isSameId(item.id, id)) {
          matchedIndex = index;
          return true; // выход из цикла
        }
        return false;
      });
      return matchedIndex;
    }

    getBoxWindow(id, boxId) {
      if (id === -1 || id === "-1") {
        const winData = this.getBoxWindow(null, boxId);
        id = winData ? winData.parentId : null;
      } else if (!_hasValue(id)) {
        id = this.getBox(boxId).curWindowId;
      }
      const win = this.findBoxWindows({ id: id }, boxId)[0];
      return win;
    }

    getCurrentWindow(boxId) {
      const boxData = this.getBox(boxId);
      if (boxData.id === undefined) {
        return null;
      }
      const id = boxData.curWindowId;
      const win = this.findBoxWindows({ id: id }, boxData.id)[0];
      return win || null;
    }

    /**
     * Возвращает копию списка окон бокса (по умолчанию активного).
     */
    getWindows(boxId) {
      const box = this.getBox(boxId);
      return (box.windows || []).slice();
    }

    /**
     * Ищет окно по id в указанном боксе, в активном боксе или во всех боксах.
     * Возвращает объект { box, winData, index } либо null.
     */
    findWindow(id, boxId) {
      if (id === null || id === undefined) return null;

      const findInBox = (box) => {
        if (!box || !Array.isArray(box.windows)) return null;
        const index = box.windows.findIndex((item) =>
          _isSameId(item.id, id),
        );
        if (index === -1) return null;
        return { box: box, winData: box.windows[index], index: index };
      };

      if (typeof boxId !== "undefined") {
        return findInBox(this.findBoxById(boxId));
      }

      const activeBox = this.findBoxById(this.activeBoxId);
      const inActive = findInBox(activeBox);
      if (inActive) return inActive;

      for (let i = 0; i < this._boxes.length; i++) {
        const box = this._boxes[i];
        if (box === activeBox) continue;
        const found = findInBox(box);
        if (found) return found;
      }
      return null;
    }

    findBoxWindows(filters, boxId) {
      filters = { ...(filters || {}), boxId: this.getBox(boxId).id };
      return this.findWindows(filters, boxId);
    }

    findWindows(filters, boxId) {
      const box = this.getBox(boxId);
      if (!filters) {
        return box.windows;
      }

      const matched = [];
      box.windows.forEach(function (item) {
        if (_hasValue(filters.id) && !_isSameId(item.id, filters.id)) {
          return;
        }
        if (
          _hasValue(filters.parentId) &&
          !_isSameId(item.parentId, filters.parentId)
        ) {
          return;
        }

        matched.push(item);
      });

      return matched;
    }

    updateWindow(id, newData) {
      const box = this.getBox();
      const index = this.getWindowIndex(id);
      if (index !== -1) {
        const winData = box.windows[index];
        Object.assign(winData, newData);
        return winData;
      }
      return null;
    }

    addWindowToBox(winData, boxId) {
      let targetBoxId = boxId;
      if (!_hasValue(targetBoxId)) {
        if (_hasValue(winData.boxId)) {
          targetBoxId = winData.boxId;
        } else if (_hasValue(this.activeBoxId)) {
          targetBoxId = this.activeBoxId;
        } else {
          targetBoxId = 1;
        }
      }
      const box = this.ensureBox(targetBoxId);
      if (!_hasValue(this.activeBoxId)) {
        this.activeBoxId = box.id;
      }

      //Разберёмся с boxId. Важно, чтобы оно совпадало с box.id.
      if (!_isSameId(winData.boxId, box.id)) {
        if (winData.autoDetectedOptions) {
          winData.autoDetectedOptions.boxId = box.id;
        } else {
          winData.autoDetectedOptions = { boxId: box.id };
        }
      }
      if (!winData.opts) {
        winData.opts = {};
      }
      winData.boxId = winData.opts.boxId = box.id;

      const prevWinData = this.getCurrentWindow(box.id);
      if (prevWinData && prevWinData.opts.canBeParent) {
        winData.parentId = prevWinData.id;
      }

      let index = -1;
      let isPlaceholderReplacement = false;
      if (winData.initialState) {
        //если текущее окно = loading, то найдём его, что произвести заменю на окно с новым состоянием
        index = this.getWindowIndex(winData.initialState.id, box.id);
        isPlaceholderReplacement = index !== -1;
        delete winData.initialState;
      }
      if (index < 0) {
        if (_hasValue(winData.id)) {
          index = this.getWindowIndex(winData.id, box.id);
        }
      }

      if (index === -1) {
        box.windows.push(winData);
      } else if (box.windows[index] === winData || isPlaceholderReplacement) {
        //Замена временного окна loading (или повторное добавление того же объекта)
        winData.id = box.windows[index].id;
        box.windows.splice(index, 1, winData);
      } else {
        //Коллизия id: окно с таким id уже есть в стеке. Простая замена затёрла бы
        //существующее окно — из-за этого дублировались шапки, контент переставал
        //переключаться, а parentId становился равным своему id (ломалась кнопка
        //"Назад"). Переименовываем новое окно, чтобы стек остался целостным.
        if (xpopupApi.isDebug())
          console.debug(
            "XpopupStorage.addWindowToBox: duplicate window id, renaming:",
            winData.id,
          );
        const oldId = winData.id;
        winData.id = oldId + "-d" + ++XpopupStorage._idSeq;
        if (box.newWindowId === oldId) {
          box.newWindowId = winData.id;
        }
        box.windows.push(winData);
      }

      return winData.id;
    }

    removeWindowFromBox(id, boxId) {
      const box = this.getBox(boxId);
      let index = -1;
      if (Array.isArray(box.windows)) {
        index = box.windows.findIndex(function (item) {
          return _isSameId(item.id, id);
        });
      }

      if (index !== -1) {
        const winData = box.windows[index];
        winData.boxId = null;
        box.windows.splice(index, 1);
      }

      if (
        box.windows &&
        box.windows.length === 0 &&
        box.id !== undefined &&
        box.id !== null
      ) {
        this.deleteBox(box.id);
      }
      return index;
    }
  }

  // Сохраняем класс во внутреннем реестре xpopup (без глобальной переменной).
  xpopupApi._XpopupStorage = XpopupStorage;
})(jQuery);
