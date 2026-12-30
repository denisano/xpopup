# XPopup — jQuery-плагин всплывающих окон

Гибкий, производительный и расширяемый плагин для создания попапов, модальных окон, галерей изображений и цепочек окон. Без зависимостей, кроме jQuery.

🌐 **[Документация и примеры](https://xpopup.site)**

---

## ✨ Возможности

### 🎯 Типы контента
- **Изображения** — галерея с предзагрузкой, свайпами (включая горизонтальный жест двумя пальцами на трекпаде и листание при активном зуме после панорамирования до края), зумом (по клику/двойному клику или отключаемый, 2×/3×, кнопка-лупа, колесо/pinch, панорамирование), каруселью и опциональной полосой миниатюр (`imageThumbnails: true`)
- **AJAX** — загрузка контента через AJAX с индикацией и обработкой ошибок
- **Inline** — скрытый HTML на странице
- **Iframe** — внешние страницы, видео, карты

### ♿ Доступность и клавиатура
- **Focus-trap** внутри активного диалога (`Tab`/`Shift+Tab`), `initialFocus`, `restoreFocus`
- **Изоляция фона** через `inert` + `aria-hidden` и осознанный `aria-modal`
- **Мобильный scroll-lock** для iOS Safari и обработка `visualViewport` при открытии клавиатуры
- Поддержка `prefers-contrast` и `forced-colors` для элементов управления

### 🧭 Цепочки окон и навигация
- **Несколько окон в одном боксе** — последовательное открытие
- **Кнопка «Назад»** — возврат к родительскому окну
- **Независимые боксы** — несколько параллельных боксов с разными скинами; `boxId: 'next'` открывает новый бокс поверх всех существующих без знания его id
- **Модальные цепочки** — нельзя закрыть кликом на фон
- **Программное управление** — API доступен как глобальный `XPopup` (`window.XPopup`), алиас `$.xpopup` — deprecated; `open()` возвращает id окна, `update()` обновляет контент и опции текущего окна или по id, `getCurrentWindow()`/`getWindow()`/`getWindows()`, `close()`, `back()`, `isOpen()`

### 🧩 Диалоги и панели
- **`XPopup.confirm()` / `XPopup.alert()`** — встроенные диалоги на Promise
- **Drawer / bottom-sheet** — `position: 'left' | 'right' | 'top' | 'bottom'` для любого типа контента
- **RTL** (`dir: 'auto' | 'ltr' | 'rtl'`) и автоперевод языка интерфейса (`lang: 'auto'`, `XPopup.addLocale()`)

### 🎨 Скины и темы
- **11 светлых скинов**: default, vk, strong, lite, ios, material3, ya, gos, windows, linux-gnome, macos
- **11 тёмных версий**: у каждого скина есть `-dark`-вариант (`default-dark`, `vk-dark`, ...), всего 22 скина
- **Тёмный режим**: строка `darkMode`: `'light'` (по умолчанию), `'dark'` (добавляет суффикс `-dark`
  к имени скина) или `'auto'` — по системной настройке `prefers-color-scheme: dark` с живым
  переключением уже открытых окон в реальном времени (без перезагрузки контента; без `matchMedia` —
  светлая тема)
- **Автовыбор скина под платформу**: `skin: 'auto'` — iOS/iPadOS → `ios`, Android → `material3`,
  Windows → `windows`, Linux → `linux-gnome`, macOS → `macos`, неизвестная платформа → `default`
- **Модификаторы** — гибкая настройка отступов, заголовков, фона (`skinMod`)
- **CSS-переменные** — полная кастомизация без перекомпиляции
- **Своя тема без нового скина** — `extraClass` или `name` на окне + переопределение
  `--xpopup__header_background`, `--xpopup__header_color`, `--xpopup__header_icon_color`
  и `--xpopup__header_subcaption_color`; светлый/тёмный варианты через
  `.b-xpopup_dark-mode_true` работают с `darkMode: 'dark'` и `'auto'`
- **Встроенные иконки** — 40+ SVG-иконок на CSS `mask-image` (`b-xpopup-ico_*`: стрелки, галочки, кружочки, информация, предупреждение, ошибка, корзина, обновление, сообщение, пользователь, группа, сердце, настройки и др.), без внешних шрифтов

### 🎬 Анимации
- **Web Animations API** — плавные анимации открытия/закрытия
- **Готовые эффекты**: fade, slide, zoom
- **Плавное изменение размеров** — `resizeAnimation` для `update()`, смены опций и переходов по цепочке
  (при слишком большой разнице высот — более 10% viewport — или выходе окна за пределы viewport размер применяется сразу)
- **Анимация фона** — отдельный fade для подложки

### 📱 Адаптивность и мобильные устройства
- **Резиновые размеры** — auto, strict, screen (на весь экран без отступов и скруглений)
- **Responsive-режим** — полная высота на телефонах; компактные окна не на всю высоту, упирающиеся в края viewport, получают минимальные боковые отступы (`--xpopup__box_side_padding`, по умолчанию 8px)
- **Свайпы** — жесты для галереи и закрытия
- **Адаптивная кнопка закрытия** — inside/outside/screen/auto

### 🗂 Действия в шапке окна
- **`headerActions`** — выпадающее меню действий: обычные ссылки (`url`), разделители и заголовки групп
- **Автопозиционирование меню** — переворот вверх при нехватке места снизу, горизонтальный сдвиг в пределах viewport, ограничение ширины (до 360px/экрана) и высоты с внутренней прокруткой для длинных списков; пока меню открыто, оно не обрезается по границе окна (`overflow: hidden` контейнера снимается); пересчёт при resize/scroll/`update()`
- **Выравнивание пунктов** — если хотя бы у одного пункта есть иконка, колонка иконки резервируется у всех пунктов, поэтому подписи без иконок выровнены по тексту пунктов с иконками; слоты иконок доступны через встроенный набор `b-xpopup-ico_*`
- **`action(ctx, event)`** — свой onclick-обработчик пункта; возврат `false` отменяет переход
- **AJAX-действия** — `ajax` (настройки `$.ajax()`), состояния загрузки `_loading`/`aria-busy`, колбэки `onSuccess`/`onError`/`onComplete`
- **Программное обновление** — `updateHeaderActions()`, `updateHeaderAction(idOrIndex, patch)` и `ctx.updateAction()` без перерисовки контента; открытое меню и фокус сохраняются

### 🔧 Расширяемость
- **Плагинная система** — свои типы контента и хуки
- **События** — 18+ событий жизненного цикла
- **Глобальные настройки** — `setGlobalSettings()` для всех попапов

### 🌍 Интернационализация
- **Поддержка языков** — русский, английский (добавляются легко)
- **Функция `t()`** — перевод с плейсхолдерами `%variable`, `@variable`, `!variable`

---

## 🚀 Быстрый старт

### Подключение

```html
<!-- jQuery (обязательно) -->
<script src="https://code.jquery.com/jquery-3.7.1.min.js"></script>

<!-- XPopup -->
<link rel="stylesheet" href="xpopup/src/css/xpopup.css">
<link rel="stylesheet" href="xpopup/src/css/xpopup-icons.css">
<link rel="stylesheet" href="xpopup/src/css/xpopup-skins.css">

<!-- Порядок важен: jquery.xpopup.js должен загружаться первым,
     xpopup_utils.js — до xpopup_window_ctrl.js и xpopup_types.js,
     xpopup_window_image.js, xpopup_window_ui.js, xpopup_window_size.js и xpopup_window_anim.js — mixin'ы контроллера окна до xpopup_window_ctrl.js,
     xpopup_gallery.js — между xpopup_window_ctrl.js и xpopup_types.js -->
<script src="xpopup/src/js/jquery.xpopup.js"></script>
<script src="xpopup/src/js/xpopup_utils.js"></script>
<script src="xpopup/src/js/xpopup_storage.js"></script>
<script src="xpopup/src/js/xpopup_window_image.js"></script>
<script src="xpopup/src/js/xpopup_window_ui.js"></script>
<script src="xpopup/src/js/xpopup_window_size.js"></script>
<script src="xpopup/src/js/xpopup_window_anim.js"></script>
<script src="xpopup/src/js/xpopup_window_ctrl.js"></script>
<script src="xpopup/src/js/xpopup_gallery.js"></script>
<script src="xpopup/src/js/xpopup_types.js"></script>
<script src="xpopup/src/js/xpopup_autorun.js"></script><!-- опционально: data-xpopup-open/close/back -->
```

или так:

```html
<!-- jQuery (обязательно) -->
<script src="https://code.jquery.com/jquery-3.7.1.min.js"></script>

<!-- XPopup -->
<link rel="stylesheet" href="xpopup/dist/css/xpopup.min.css">
<script src="xpopup/dist/js/jquery.xpopup.min.js"></script>
```

### Простое использование

```javascript
// Открыть изображение
XPopup.open({
    content: '/path/to/image.jpg'
});

// Открыть изображение с зумом 3× по клику (по умолчанию 2×, запуск — 'click')
XPopup.open({
    type: 'image',
    content: '/path/to/image.jpg',
    imageZoomScale: 3,        // кратность зума; false — отключить
    imageZoomTrigger: 'click' // 'click' (default) | 'dblclick' | 'none'
});

// Открыть скрытый HTML
XPopup.open({
    type: 'inline',
    headerCaption: 'Заголовок окна',
    content: '#my-hidden-content'
});

// Системный скин под платформу и тема по системной настройке
// (живое переключение при смене темы в ОС)
XPopup.open({
    type: 'inline',
    headerCaption: 'Системное окно',
    content: '#my-hidden-content',
    skin: 'auto',
    darkMode: 'auto' // 'light' | 'dark' | 'auto'
});

// Открыть окно с собственным id и получить обновлённые данные окна
const id = XPopup.open({
    id: 'product-window',
    type: 'inline',
    headerCaption: 'Товар',
    content: '#product-content'
});
XPopup.update({ headerCaption: 'Товар — обновлено' });
XPopup.update({ html: '<div>Новый контент</div>' }, id);

// Закрыть
XPopup.close();
```

### Несколько независимых боксов

Опция `boxId` открывает окно в отдельном боксе. Специальное значение
`boxId: 'next'` создаёт новый независимый бокс поверх всех существующих — хранить и
передавать числовой id не нужно:

```javascript
// Обычное окно займёт бокс 1
XPopup.open({
    type: 'inline',
    headerCaption: 'Первое окно',
    content: '#first-content'
});

// Новый бокс поверх всех существующих (id = максимальный числовой + 1, обычно 2)
XPopup.open({
    type: 'inline',
    boxId: 'next',
    headerCaption: 'Второе окно',
    content: '#second-content'
});
```

- Новый `boxId` выбирается как максимум из существующих числовых id (и активного) + 1;
  если боксов ещё нет — `1`. Обычно это `активный + 1`, но бокс всегда оказывается выше
  остальных по `z-index`.
- `'next'` разрешается один раз при открытии и сохраняется в опциях как конкретное число
  (`winData.opts.boxId`). Исходный объект `options` не изменяется, поэтому его можно
  переиспользовать — каждый вызов с `'next'` создаст новый бокс.
- Дочерние окна без `boxId` открываются в том же активном боксе; маркер на них не
  распространяется.
- В HTML тот же эффект даёт `data-xpopup-box-id="next"`.
- В `update()` и методах поиска (`getWindow`, `getCurrentWindow`, `getWindows`,
  `update(..., boxId)`) `boxId` — точный идентификатор; `'next'` там не разрешается.
- Окно однозначно определяется парой `(boxId, id)`: одинаковые `id` в разных боксах не
  конфликтуют. DOM-id пунктов меню действий остаётся
  `xpopup-header-actions-items-<id>`; если `id` уже занят в другом боксе, добавляется
  суффикс с `boxId`.

`update(options, windowId, boxId)` для текущего окна активного бокса применяет изменения сразу.
Для фонового окна (в том числе в неактивном боксе) обновляются данные и опции, а DOM обновится
при следующем показе; активный бокс при этом не переключается.

### События, плагины и контекст

- `XPopup.emit(eventName, data, context)` вызывает хук плагинов и генерирует DOM-событие.
  Обработчик `$(document).on(eventName, function (e, api, data, context) { ... })` получает
  `context` третьим аргументом после `api` и `data` (если он передан). Ядро передаёт контекст
  `{ winData, elements }` для событий, привязанных к окну/боксу; в `context` можно передавать
  и собственные поля (например, `boxId`).
- `XPopup.pluginInvokeAll(hookName, data, context)` передаёт каждому плагину явный объект
  `ctx = { hook, data, options, boxId, winData, elements }`. `context` позволяет указать
  целевой бокс/окно и DOM-элементы явно: `{ boxId, winData, elements, type }`. Это важно для
  фоновых окон и нескольких независимых боксов — хук не зависит от общего активного состояния.
- `XPopup.back(options, triggerEl)` возвращает к родительскому окну. Бокс определяется по
  `options.boxId`, затем по DOM-элементу `triggerEl` (если он внутри бокса), иначе берётся
  активный бокс. Если в выбранном боксе у текущего окна нет родителя, метод возвращает `false`
  и не переключает активный бокс.
- `XPopup.addEventCommands(eventName, commandsData, owner?, scopeBoxId?, scopeWindowId?)` добавляет
  обработчик команд `XSyst.execCommands`, не затирая ранее добавленные, и возвращает функцию
  отписки. Опция `eventsCommands` принадлежит конкретному окну: её обработчики привязаны к
  `boxId` и `id` окна, не срабатывают для чужих окон/боксов и очищаются при закрытии,
  `dispose`, `update()` и переносе окна в другой бокс.

### Своя шапка без нового скина

Переменные скина объявлены на корневом боксе (`.b-xpopup`), поэтому переопределяйте их
на боксе, а не в `:root`. Задайте окну `extraClass` (или `name`) и подключите CSS после
`xpopup-skins.css`:

```css
.b-xpopup.my-header-theme {
    --xpopup__header_background: #eef2ff;
    --xpopup__header_color: #1e1b4b;
    --xpopup__header_icon_color: #4338ca;
    --xpopup__header_subcaption_color: rgba(30, 27, 75, 0.72);
}
/* darkMode: 'dark' или 'auto' в тёмной системной теме */
.b-xpopup.my-header-theme.b-xpopup_dark-mode_true {
    --xpopup__header_background: #1e1b4b;
    --xpopup__header_color: #e0e7ff;
    --xpopup__header_icon_color: #c7d2fe;
    --xpopup__header_subcaption_color: rgba(224, 231, 255, 0.72);
}
```

```javascript
XPopup.open({
    type: 'inline',
    skin: 'vk',
    darkMode: 'auto',
    extraClass: 'my-header-theme',
    headerCaption: 'Своя шапка',
    content: '#my-content'
});
```

### Доступ к API

После загрузки скриптов API доступен как глобальный объект `XPopup` (свойство `window.XPopup` / `globalThis.XPopup`):

```javascript
XPopup.open({ ... });
XPopup.close();
```

Старый алиас `$.xpopup` оставлен для обратной совместимости как **deprecated**: при первом обращении он один раз выводит предупреждение в консоль и возвращает тот же объект `XPopup`. jQuery-плагин `$(el).xpopup()` и `$.fn.xbox()` остаются доступны.

## 🧩 Promise API и встроенные диалоги

```js
// Handle: ready/closed Promise + методы окна
const win = XPopup.openHandle({
    type: "inline",
    html: "<p>Привет</p>",
    position: "right", // drawer: left | right | top | bottom
    width: 360,
});
await win.ready;
win.update({ headerCaption: "Обновлено" });
win.close();
await win.closed;

// Или сразу дождаться готовности:
const win2 = await XPopup.openAsync({ html: "<p>Async</p>" });

// Confirm / alert на Promise
if (await XPopup.confirm({ title: "Удалить?", message: "Файл будет удалён", danger: true })) {
    await XPopup.alert({ message: "Готово" });
}
```

`message` и `title` в confirm/alert по умолчанию экранируются; для сырого HTML
заголовка используйте `titleHtml`, для тела — `html`. `handle.close()` и
`handle.back()` управляют текущим окном своего бокса (для фонового или
родительского окна цепочки они возвращают `false`).

## ♿ Доступность, язык и направление

```js
XPopup.open({
    html: "<button>OK</button>",
    focusTrap: true,          // Tab/Shift+Tab остаются внутри окна
    initialFocus: "button",   // селектор/элемент/false
    restoreFocus: true,       // вернуть фокус на триггер
    lang: "auto",             // по <html lang>/navigator.language
    dir: "auto",              // RTL по document.dir
});

XPopup.addLocale("de", { Label__Close: "Schließen", Label__Cancel: "Abbrechen" });
```

Позиции `'left' | 'right'` создают боковую панель на всю высоту (ширина из `width`
или CSS-переменной `--xpopup_drawer_width`, по умолчанию 360px), `'top' | 'bottom'` —
панель на всю ширину с ограничением высоты (по умолчанию 85vh или `max-height`).
Для drawer-позиций анимация выезда с края включается автоматически (`drawerAnimation`).

## 📖 Документация

Полная документация со всеми примерами доступна на сайте:

👉 https://xpopup.site

Там вы найдёте:

- Примеры для каждого типа контента
- Цепочки окон и кнопка «Назад»
- Галереи изображений со свайпами и зумом
- AJAX-загрузка с лоадерами
- Все скины и тёмные темы
- Действия в шапке: `action`, AJAX и программное обновление пунктов
- Полностью декларативное использование через HTML и `data-xpopup-*` (включая вложенные действия в AJAX-контенте)
- API и события


## 🏗️ Структура проекта

```text
xpopup/
├── src/
│   ├── css/
│   │   ├── xpopup.css          # Основные стили
│   │   ├── xpopup-icons.css    # Встроенные SVG-иконки
│   │   └── xpopup-skins.css    # Скины и темы
│   └── js/
│       ├── jquery.xpopup.js    # Ядро, API, события (загружать первым)
│       ├── xpopup_utils.js     # Утилиты и разбор data-атрибутов
│       ├── xpopup_storage.js   # Управление состоянием
│       ├── xpopup_window_image.js # Mixin: зум изображений и жесты
│       ├── xpopup_window_ui.js # Mixin: шапка и подвал
│       ├── xpopup_window_size.js # Mixin: размеры окна и resize-анимации
│       ├── xpopup_window_anim.js # Mixin: анимации бокса и фона
│       ├── xpopup_window_ctrl.js # Рендеринг, доступность, жизненный цикл окон
│       ├── xpopup_gallery.js  # Карусель галереи изображений и стрелки
│       ├── xpopup_types.js     # Плагины контента
│       └── xpopup_autorun.js   # Автооткрытие по data-атрибутам и хэшу
├── dist/                        # Минифицированные сборки (build_dist.sh)
└── test/                        # Тесты Node.js (node:test + jsdom)
```

## 🛠 Разработка и сборка

Проект использует Node.js (20+), Terser для JS, clean-css для CSS, ESLint и
встроенный тест-раннер Node.js (`node:test` + jsdom).

```bash
npm install        # установка dev-зависимостей
npm run build      # сборка dist/js/jquery.xpopup.min.js и dist/css/xpopup.min.css
npm run lint       # проверка кода ESLint
npm test           # запуск тестов
npm run check      # lint + тесты + сборка
```

Скрипт сборки — `build_dist.sh`; он использует локальные бинарники из
`node_modules/.bin` (Terser и clean-css), поэтому перед сборкой нужен
`npm install`. CI-проверка описана в `.github/workflows/ci.yml`.

## 📄 Лицензия

MIT License. 
