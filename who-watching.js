/**
 * «Кто смотрит?» — выбор профиля CUB при каждом запуске Lampa.
 *
 * Что делает:
 *   при старте Lampa открывает родной выбор профилей (`Lampa.Account.Profile.select`)
 *   и раскладывает его горизонтальным рядом. Всё остальное — родное: панель
 *   `Select.show`, стили, фокус, подписи, добавление профиля, PIN родительского
 *   контроля.
 *
 * Чего не делает:
 *   не трогает профили, открытые из шапки/настроек (они остаются вертикальным
 *   списком), не ходит в сеть, кроме проверки числа профилей, ничего не хранит.
 *
 * Установка: «Расширения» → «Добавить плагин» → URL файла. Нужен аккаунт CUB
 * с двумя и более профилями, иначе показывать нечего.
 *
 * Лицензия: MIT. Проверено на Lampa 3.4.8 (app_digital 348).
 */
(function () {
    'use strict';

    if (window.who_watching_ready) return;
    window.who_watching_ready = true;

    try {
        window.Lampa.Lang.add({
            who_watching_loading_profiles: { ru: 'Загрузка профилей', en: 'Loading profiles' },
            who_watching_loading_profile: { ru: 'Загрузка профиля', en: 'Loading profile' }
        });
    } catch (e) {}

    var APP_MIN = 348;              // Lampa 3.4.8; на более старых API другой — не лезем
    var STYLE_ID = 'who-watching-style';
    var MARK = 'who-watching';
    var PROFILE_ICON_RE = /\/img\/profiles\//;
    var PENDING_TIMEOUT = 10000;    // маркер «наш вызов» живёт не дольше
    var BUILD = '2026-12-12.2-debug';
var DEBUG = true;                // временная отладка на экране
var TUNE_TIMEOUT = 2000;        // ждём регистрацию контроллера нашего селекта
var ACTIVITY_FALLBACK = 6000;   // если событие старта активности не пришло
var GATE_BACK_GRACE = 2500;     // первые секунды после открытия гейта «назад» игнорируем
var START_QUIET = 700;          // ждём тишину после старта активности перед гейтом
    var EXIT_MIN_AGE = 2500;        // раньше этого Lampa не показывает окно «Выход»

    /* CSS вставляется одной строкой; всё строго под маркером .who-watching,
       чтобы не задеть ни один другой селект Lampa. */
    var CSS = [
        /* заставка на время проверки профилей: главная не мелькает под панелью */
        '.who-watching-cover{position:fixed;top:0;left:0;right:0;bottom:0;' +
            'background:#1d1f20;z-index:49;opacity:1;transition:opacity .2s}',
        '.who-watching-cover--hide{opacity:0}',
        '.who-watching-cover__text{position:absolute;top:50%;left:0;right:0;transform:translateY(-50%);' +
            'text-align:center;font-size:1.4em;color:rgba(255,255,255,.75);pointer-events:none}',
        '.who-watching-cover__dots i{font-style:normal;opacity:0;animation:who-watching-dot 1.2s infinite}',
        '.who-watching-cover__dots i:nth-child(2){animation-delay:.2s}',
        '.who-watching-cover__dots i:nth-child(3){animation-delay:.4s}',
        '@keyframes who-watching-dot{0%,10%{opacity:0}30%,90%{opacity:1}100%{opacity:0}}',
        /* стеклянная тема: та же полупрозрачность и блюр, что у её панелей */
        'body.glass--style .who-watching-cover{background:rgba(38,40,41,.55);' +
            '-webkit-backdrop-filter:blur(1.6em);backdrop-filter:blur(1.6em)}',
        'body.glass--style-opacity--medium .who-watching-cover{background:rgba(38,40,41,.65)}',
        'body.glass--style-opacity--blacked .who-watching-cover{background:rgba(38,40,41,.8)}',
        /* старые ТВ без backdrop-filter: плотнее, чтобы не просвечивала главная */
        '@supports not ((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))){' +
            'body.glass--style .who-watching-cover{background:rgba(29,31,32,.92)}}',
        /* панель занимает весь экран (родной режим fullsize) */
        '.who-watching .selectbox__head{padding:1.5em 2em 0}',
        '.who-watching .selectbox__title{font-size:2em}',
        '.who-watching .selectbox__body{align-items:center}',
        /* ряд шире экрана: центрирование заменяем на прокрутку с начала */
        '.who-watching--overflow .scroll__body{justify-content:flex-start}',
        /* вертикальную прокрутку родного Scroll гасим — ряд горизонтальный */
        '.who-watching .scroll{width:100%;height:auto!important;max-height:none!important}',
        '.who-watching .scroll--horizontal .scroll__content{padding:1.5em 1.5em 2em}',
        '.who-watching .scroll__body{display:flex;align-items:stretch;justify-content:center;' +
            'height:auto!important;max-height:none!important;overflow-x:auto;overflow-y:hidden;' +
            'padding:.4em 0;transform:none!important;-webkit-transform:none!important;' +
            'scrollbar-width:none;-ms-overflow-style:none}',
        '.who-watching .scroll__body::-webkit-scrollbar{width:0;height:0}',
        /* плитка */
        '.who-watching .selectbox-item{flex:0 0 auto;width:11em;margin:0 .7em;padding:1.4em 1em 1.2em;' +
            'flex-direction:column;align-items:center;justify-content:flex-start;text-align:center;' +
            'border-radius:1em;transition:transform .15s ease;will-change:transform}',
        '.who-watching .selectbox-item.focus{background-color:#353535;transform:scale(1.05)}',
        '.who-watching .selectbox-item__icon{width:6em;height:6em;margin:0 auto .9em;flex:0 0 auto}',
        '.who-watching .selectbox-item__icon>*{width:100%!important;height:100%!important}',
        '.who-watching .selectbox-item>div:last-child{width:100%}',
        '.who-watching .selectbox-item__title{font-size:1.2em;line-height:1.2;white-space:normal;' +
            'overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}',
        '.who-watching .selectbox-item__subtitle{font-size:.95em;margin-top:.45em;min-height:1.3em}',
        /* родная галочка выбранного — в угол плитки */
        '.who-watching .selectbox-item.selected:not(.nomark){padding-right:1em}',
        '.who-watching .selectbox-item.selected:not(.nomark)::after{top:.9em;right:.9em;' +
            'width:.45em;height:.9em;border-width:0 .15em .15em 0}',
        /* пояснение приходит из родного onFullDraw — ставим под ряд */
        '.who-watching .selectbox__content>.selectbox__text{flex:0 0 auto;padding:0 2em 1.6em;' +
            'text-align:center;font-size:.95em;opacity:.6}',
        '.who-watching .selectbox__content>.selectbox__text>div{font-size:1em}'
    ].join('\n');

    /* Состояние гейта:
       pending       — «следующий Select.show наш»;
       expectingTune — следующий зарегистрированный контроллер селекта наш;
       opened        — гейт в этом запуске уже был. */
    var gate = {
        pending: false,
        pendingTimer: 0,
        expectingTune: false,
        tuneTimer: 0,
        opened: false,
        /* ждём родное окно «Выход»: если отмена — вернуть гейт */
        awaitExit: false,
        awaitTimer: 0,
        profileId: null,
        object: null,
        panel: null,
        focused: null,
        cover: null,
        hideTimer: 0,
        refreshSeq: 0,
        lastStartAt: 0,      // когда Lampa стартовала активность
        openedAt: 0,
        closedAt: 0,
        closingByUs: false,  // гейт закрываем сами (нажали «назад»)
        reopenPending: false,
        selecting: false,
        exitSeq: 0,
        lastBackAt: 0,
        hideHadSelect: false,
        readyDone: false   // Lampa уже дошла до app ready
    };

    var trace = [];
    function dbg(tag) {
        if (!DEBUG) return;
        try {
            if (!document.body) return;
            var el = document.getElementById('who-watching-debug');
            if (!el) {
                el = document.createElement('div');
                el.id = 'who-watching-debug';
                el.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:200;' +
                    'padding:.4em .6em;font:12px monospace;line-height:1.35;color:#fff;' +
                    'background:rgba(0,0,0,.65);white-space:pre-wrap;pointer-events:none';
                document.body.appendChild(el);
            }
            var t = ((Date.now() - (window.app_time_launch || Date.now())) / 1000).toFixed(1);
            trace.push(t + ' ' + tag);
            if (trace.length > 8) trace.shift();
            el.textContent = trace.join('\n');
        } catch (e) {}
    }

    /* Последний зарегистрированный контроллер селекта: нужен, чтобы вернуть
       нашу навигацию после возврата из вложенного окна («Выход»). */
    var lastController = null;

    function log() {
        try {
            var args = ['[who-watching]'];
            for (var i = 0; i < arguments.length; i++) args.push(arguments[i]);
            console.log.apply(console, args);
        } catch (e) {}
    }

    function supported() {
        try {
            return !!(window.Lampa &&
                Lampa.Manifest && (Lampa.Manifest.app_digital || 0) >= APP_MIN &&
                Lampa.Select && typeof Lampa.Select.show === 'function' &&
                Lampa.Account && Lampa.Account.Profile && typeof Lampa.Account.Profile.select === 'function' &&
                Lampa.Account.Permit && Lampa.Account.Api && typeof Lampa.Account.Api.load === 'function' &&
                Lampa.Controller && Lampa.Activity && Lampa.Activity.listener);
        } catch (e) {
            return false;
        }
    }

    function injectStyle() {
        try {
            if (document.getElementById(STYLE_ID)) return;
            var style = document.createElement('style');
            style.id = STYLE_ID;
            style.type = 'text/css';
            style.appendChild(document.createTextNode(CSS));
            var head = document.head || document.getElementsByTagName('head')[0] || document.body;
            if (head) head.appendChild(style);
        } catch (e) {
            log('style', e);
        }
    }

    /* Заставка: от загрузки плагина до первого кадра выбора профиля за app не
       видно главной. Если профилей меньше двух — заставка уходит, Lampa как обычно. */
    function loadingLabel(kind) {
        var key = kind === 'profile' ? 'who_watching_loading_profile' : 'who_watching_loading_profiles';
        try {
            var text = window.Lampa.Lang.translate(key);
            if (text && text !== key) return text;
        } catch (e) {}
        return kind === 'profile' ? 'Загрузка профиля' : 'Загрузка профилей';
    }

    /* kind: 'profiles' — пока грузится список (старт), 'profile' — после выбора */
    function showCover(kind) {
        kind = kind === 'profile' ? 'profile' : 'profiles';
        dbg('cover ' + kind);
        try {
            if (gate.cover) {
                if (gate.cover.__label !== kind) {
                    gate.cover.__label = kind;
                    if (gate.cover.__text) gate.cover.__text.nodeValue = loadingLabel(kind);
                }
                return;
            }
            if (!document.body) return;

            var el = document.createElement('div');
            el.className = 'who-watching-cover';
            el.__label = kind;

            var text = document.createElement('div');
            text.className = 'who-watching-cover__text';
            var caption = document.createTextNode(loadingLabel(kind));
            el.__text = caption;
            text.appendChild(caption);

            var dots = document.createElement('span');
            dots.className = 'who-watching-cover__dots';
            for (var i = 0; i < 3; i++) {
                var dot = document.createElement('i');
                dot.appendChild(document.createTextNode('.'));
                dots.appendChild(dot);
            }
            text.appendChild(dots);

            el.appendChild(text);
            document.body.appendChild(el);
            gate.cover = el;
        } catch (e) {
            log('cover', e);
        }
    }

    function hideCoverIf(el) {
        if (el && gate.cover === el) hideCover();
    }

    function hideCover() {
        var el = gate.cover;
        gate.cover = null;
        if (!el) return;
        try {
            el.className = el.className + ' who-watching-cover--hide';
            setTimeout(function () {
                if (el.parentNode) el.parentNode.removeChild(el);
            }, 250);
        } catch (e) {}
    }

    function isProfiles(items) {
        for (var i = 0; i < items.length; i++) {
            if (items[i] && typeof items[i].icon === 'string' && PROFILE_ICON_RE.test(items[i].icon)) return true;
        }
        return false;
    }

    function isExitPrompt(items) {
        for (var i = 0; i < items.length; i++) {
            if (items[i] && items[i].out === true) return true;
        }
        return false;
    }

    /* Если у профиля в CUB нет картинки (или файл не открылся), родной список
       Lampa показывает «битую» картинку. В нашем ряду подставляем родную
       заглушку Lampa — ту же, что она ставит иконке профиля в шапке. */
    function withIconFallback(item) {
        if (item && typeof item.icon === 'string' && PROFILE_ICON_RE.test(item.icon)) {
            item.icon = item.icon.replace('<img ',
                '<img onerror="this.onerror=null;this.src=\'./img/img_load.svg\'" ');
        }
        return item;
    }

    /* Наш вызов профилей: экран на весь экран, профили в естественном порядке,
       «Добавить профиль» — последней плиткой. */
    function prepareGate(object) {
        log('gate open');
        dbg('gate open');
        gate.openedAt = Date.now();
        gate.selecting = false;
        gate.object = object;
        object.fullsize = true;
        object.items = object.items.slice().reverse().map(withIconFallback);

        var draw = object.onFullDraw;
        object.onFullDraw = function (scroll) {
            try {
                if (draw) draw.apply(this, arguments);
            } catch (e) {
                log('onFullDraw', e);
            }
            try {
                decorate(scroll);
            } catch (e) {
                log('decorate', e);
            }
        };

        gate.profileId = currentProfileId();

        var select = object.onSelect;
        object.onSelect = function (item) {
            var chosen = item && item.clone;
            var changed = chosen && String(chosen.id) !== String(gate.profileId);

            var result = select && select.apply(this, arguments);

            clearTimeout(gate.hideTimer);
            restoreContent();
            gate.selecting = false;
            gate.hideHadSelect = true;

            if (changed) refreshMain();

            // заставка ждёт пересборку в любом случае: Lampa обновляет главную
            // и после выбора того же профиля
            awaitRefresh(true);

            return result;
        };

        gate.expectingTune = true;
        clearTimeout(gate.tuneTimer);
        gate.tuneTimer = setTimeout(function () {
            gate.expectingTune = false;
        }, TUNE_TIMEOUT);
    }

    function decorate(scroll) {
        var $el = window.jQuery || window.$;
        if (!$el || !scroll) return;
        var panel = $el(scroll.render()).closest('.selectbox');
        if (!panel.length) return;

        panel.addClass(MARK);
        panel.find('.scroll').addClass('scroll--horizontal');

        // родное пояснение из onFullDraw уходит из ряда под него
        var text = panel.find('.selectbox__text');
        if (text.length) text.appendTo(panel.find('.selectbox__content'));

        gate.panel = panel;
        panel.on('hover:focus', '.selectbox-item', function () {
            gate.focused = this;
            follow(panel, this);
        });
        updateMask(panel);

        // после возврата из вложенного окна Lampa оставляет контроллер окна —
        // возвращаем ему нашу горизонтальную навигацию
        if (lastController) tune(lastController);

        // панель выезжает 0.2 с: заставку убираем, когда она уже на месте.
        // Таймер привязан к конкретной заставке: если пользователь успел выбрать
        // профиль и показалась новая, эта её не тронет.
        var drawnCover = gate.cover;
        if (drawnCover) setTimeout(function () { hideCoverIf(drawnCover); }, 260);

        setTimeout(function () {
            follow(panel, panel.find('.selectbox-item.focus')[0] || panel.find('.selectbox-item')[0]);
        }, 60);
    }

    /* Горизонтальная прокрутка под фокусом (родной Scroll умеет только вертикаль). */
    function follow(panel, item) {
        if (!item) return;
        var body = panel.find('.scroll__body')[0];
        if (!body) return;
        var br = body.getBoundingClientRect();
        var ir = item.getBoundingClientRect();
        var pad = 24;
        var left = ir.left - br.left + body.scrollLeft;
        var right = left + ir.width;
        if (left - pad < body.scrollLeft) body.scrollLeft = Math.max(0, left - pad);
        else if (right + pad > body.scrollLeft + body.clientWidth) body.scrollLeft = right + pad - body.clientWidth;
    }

    /* Маски по краям и режим прокрутки — только когда ряд реально не влезает. */
    function updateMask(panel) {
        var body = panel.find('.scroll__body')[0];
        if (!body) return;
        var overflow = body.scrollWidth > body.clientWidth + 4;
        panel.toggleClass('who-watching--overflow', overflow);
        panel.find('.scroll').toggleClass('scroll--mask', overflow);
    }

    function focusStep(step) {
        try {
            var panel = gate.panel;
            if (!panel || typeof panel.find !== 'function') return;
            var items = panel.find('.selectbox-item.selector');
            if (!items.length) return;
            var current = gate.focused ? items.index(gate.focused) : -1;
            if (current < 0) current = items.index(items.filter('.focus'));
            if (current < 0) current = 0;
            var next = Math.min(items.length - 1, Math.max(0, current + step));
            if (next === current) return;
            Lampa.Controller.collectionFocus(items.eq(next), panel);
        } catch (e) {
            log('focus', e);
        }
    }

    /* Родной контроллер селекта умеет «вверх/вниз», а «влево» закрывает панель:
       для горизонтального ряда это неверно. Подменяем навигацию на нашей панели:
       влево/вправо — соседняя плитка, вверх/вниз — ничего (ряд один).

       «Назад» не закрывает панель и не дергает Controller.back() (это ломало
       состояние, когда селект закрывался не пользователем). Вместо этого просим
       Lampa показать её родное окно «Выход» поверх гейта — отмена возвращает
       к выбору профиля сама, без повторного открытия. */
    function tune(controller) {
        controller.left = function () { focusStep(-1); };
        controller.right = function () { focusStep(1); };
        controller.up = function () {};
        controller.down = function () {};
        controller.back = function () { requestExit(); };
    }

    function exitReady() {
        var launched = window.app_time_launch || 0;
        return !launched || Date.now() > launched + EXIT_MIN_AGE;
    }

    /* После закрытия селекта контроллер надо вернуть в контент: иначе «назад»
       остаётся на невидимом select и пульт перестаёт работать. Родные вызовы
       делают это через свой onBack, у нашего такого колбэка нет. */
    function restoreContent() {
        try {
            if (Lampa.Select.opened && Lampa.Select.opened()) return;
            var enabled = Lampa.Controller.enabled && Lampa.Controller.enabled();
            if (enabled && enabled.name === 'select') Lampa.Controller.toggle('content');
        } catch (e) {
            log('restore', e);
        }
    }

    /* Окно «Выход» Lampa показывает только из контента: сначала закрываем гейт
       (иначе его пункт «Отмена» прячет всю ветку и оставляет «мёртвый» select),
       затем просим родной обработчик показать окно. При отмене вернём гейт. */
    function requestExit() {
        try {
            if (!exitReady()) return; // раньше Lampa окно «Выход» не показывает

            // Lampa 3.5.3 при старте активности в цикле зовёт back открытого
            // окна (toContent), причём может сделать это несколько раз подряд.
            // Это не пользователь. И сразу после открытия гейта не выходим.
            if (gate.openedAt && Date.now() - gate.openedAt < 800) {
                log('back skipped, gate fresh');
                dbg('back skipped, gate fresh');
                return;
            }
            if (gate.lastBackAt && Date.now() - gate.lastBackAt < 400) {
                gate.lastBackAt = Date.now();
                log('back skipped, burst');
                dbg('back skipped, burst');
                return;
            }
            gate.lastBackAt = Date.now();

            // На Android-проекторе система присылает «назад» почти сразу после
            // запуска, уже когда гейт на экране. Это не пользователь: даём панели
            // побыть на экране и не показываем выход. На ТВ так не делаем:
            // там кнопка «назад» работает штатно.
            var androidNonTv = false;
            try {
                androidNonTv = Lampa.Platform.is('android') && !Lampa.Platform.tv();
            } catch (e) {}
            if (androidNonTv && gate.openedAt &&
                Date.now() - gate.openedAt < GATE_BACK_GRACE) {
                log('back ignored, gate just opened');
                return;
            }
            log('back');
            dbg('requestExit');
            var seq = ++gate.exitSeq;

            // Lampa 3.5.3 при старте активности сама закрывает все окна и зовёт
            // back контроллера. Если это произошло, выходить не надо: пусть
            // старт активности спокойно закончится, гейт вернётся сам.
            setTimeout(function () {
                if (seq !== gate.exitSeq) return;
                if (gate.lastStartAt && Date.now() - gate.lastStartAt < 500) {
                    log('back skipped, activity start');
                    return;
                }

                var platform = Lampa.Platform;
                var browser = platform && (platform.is('browser') || platform.desktop());
                gate.closingByUs = true;
                Lampa.Select.close();
                setTimeout(function () {
                    gate.closingByUs = false;
                    restoreContent();
                    if (browser) return; // на браузере окна выхода нет — панель просто закрылась
                    gate.awaitExit = true;
                    clearTimeout(gate.awaitTimer);
                    gate.awaitTimer = setTimeout(function () {
                        if (!gate.awaitExit) return;
                        gate.awaitExit = false;
                        openGate(); // окно не появилось — возвращаем выбор профиля
                    }, 800);
                    Lampa.Activity.listener.send('backward', { count: Lampa.Activity.all().length });
                }, 40);
            }, 150);
        } catch (e) {
            log('exit', e);
        }
    }

    /* Селектбокс в Lampa один на всё приложение: если наши классы остались
       на нём после закрытия гейта, они перекрашивают и окно «Выход», и
       профили из шапки. Поэтому перед каждым новым селектом снимаем маркеры;
       для своего вызова decorate поставит их снова. */
    function stripMarkers() {
        try {
            var $el = window.jQuery || window.$;
            if (!$el) return;
            $el('.selectbox.' + MARK).removeClass(MARK + ' who-watching--overflow');
            $el('.selectbox .scroll.scroll--horizontal').removeClass('scroll--horizontal');
            // пояснение профилей, перенесённое под ряд, в чужих селектах лишнее
            $el('.selectbox__content > .selectbox__text').remove();
        } catch (e) {
            log('strip', e);
        }
    }

    /* Отмена в окне «Выход» возвращает гейт: остаться в приложении под прошлым
       профилем нельзя, иначе «спрашивать каждый запуск» обходится нажатием. */
    function wrapExit(object) {
        var select = object.onSelect;
        var back = object.onBack;
        var done = false;

        function reopen() {
            if (done) return;
            done = true;
            setTimeout(openGate, 150);
        }

        object.onSelect = function (item) {
            var result = select && select.apply(this, arguments);
            if (!item || !item.out) reopen();
            return result;
        };

        object.onBack = function () {
            var result = back && back.apply(this, arguments);
            reopen();
            return result;
        };
    }

    /* Возвращает false, если панель показывать не нужно (например, профиль один:
       родной список в этом случае — одна плитка и «Добавить профиль»). */
    function inspect(object) {
        var items = object && object.items;

        // На Android окно «Выход» иногда приходит само, из системного «назад»
        // сразу после запуска. Пока гейт только открылся, такое окно не нужно.
        // Маркеры при этом не снимаем: гейт остаётся на экране и должен
        // сохранить свою раскладку.
        var gateFresh = gate.openedAt && Date.now() - gate.openedAt < 4000;
        // Либо ещё грузится список профилей (панели нет, видна заставка),
        // либо гейт только что открылся. В обоих случаях это не осознанный
        // выход пользователя, а системный «назад» при запуске Android.
        var stillStarting = (!!gate.cover && !gate.panel && !gate.openedAt) || !gate.readyDone;
        if (items && items.length && !gate.awaitExit && isExitPrompt(items) &&
            (stillStarting || (gate.panel && gateFresh))) {
            log('exit prompt suppressed');
        dbg('prompt suppressed');
            return false;
        }

        stripMarkers();
        if (!items || !items.length) return true;

        if (gate.awaitExit && isExitPrompt(items)) {
            dbg('our exit prompt shown');
            gate.awaitExit = false;
            clearTimeout(gate.awaitTimer);
            wrapExit(object);
            return true;
        }

        if (gate.pending && isProfiles(items)) {
            gate.pending = false;
            clearTimeout(gate.pendingTimer);
            if (items.length < 3) { // профиль один (плюс «Добавить профиль»)
                hideCover();
                return false;
            }
            prepareGate(object);
        }
        return true;
    }

    function wrapSelect() {
        if (!Lampa.Select || typeof Lampa.Select.show !== 'function') return;
        if (Lampa.Select.show.__who_watching) return;

        var original = Lampa.Select.show;
        var wrapped = function (object) {
            try {
                if (inspect(object) === false) return;
            } catch (e) {
                gate.pending = false;
                log('inspect', e);
            }
            return original.apply(this, arguments);
        };
        wrapped.__who_watching = true;
        Lampa.Select.show = wrapped;
    }

    function patchController() {
        try {
            if (!Lampa.Controller || typeof Lampa.Controller.add !== 'function') return;
            if (Lampa.Controller.add.__who_watching) return;
            var add = Lampa.Controller.add;
            var wrapped = function (name, controller) {
                try {
                    if (name === 'select') lastController = controller;
                    if (name === 'select' && gate.expectingTune && controller) {
                        gate.expectingTune = false;
                        clearTimeout(gate.tuneTimer);
                        tune(controller);
                    }
                } catch (e) {
                    log('controller', e);
                }
                return add.apply(this, arguments);
            };
            wrapped.__who_watching = true;
            Lampa.Controller.add = wrapped;
        } catch (e) {
            log('patch controller', e);
        }
    }

    function openGate() {
        if (!supported()) return;
        gate.pending = true;
        clearTimeout(gate.pendingTimer);
        gate.pendingTimer = setTimeout(function () {
            gate.pending = false;
        }, PENDING_TIMEOUT);
        try {
            Lampa.Account.Profile.select(function () {
                gate.pending = false;
                if (!gate.panel) hideCover();
            });
        } catch (e) {
            gate.pending = false;
            hideCover();
            log('select', e);
        }
        // страховка: CUB может не ответить вовсе
        var openCover = gate.cover;
        setTimeout(function () {
            if (!gate.panel) hideCoverIf(openCover);
        }, 12000);
    }

    /* Профиль, под которым Lampa работает сейчас (его и показывает главная). */
    function currentProfileId() {
        try {
            return Lampa.Account.Permit.profile.id;
        } catch (e) {
            return null;
        }
    }

    /* Смена профиля: главную пересобираем под новый профиль, приложение не
       перезагружаем. Activity.replace пересоздаёт активность без загрузчика,
       который показывает refresh(). */
    /* Родной индикатор загрузки: у активности это класс activity--load
       (колесо по центру), плюс глобальные загрузчики Lampa. */
    function loaderVisible() {
        var $el = window.jQuery || window.$;
        if (!$el) return false;
        if ($el('.activity--load').length) return true;
        var layer = $el('.loading-layer, .media-loading');
        return !!(layer && layer.length && layer.filter(':visible').length);
    }

    /* Ждём настоящую пересборку главной: пока идёт загрузчик, держим заставку.
       Для смены профиля пересборку запускаем сами; для того же профиля её
       запускает Lampa (обновление закладок), поэтому просто ждём загрузчик. */
    function awaitRefresh() {
        var seq = ++gate.refreshSeq;
        var coverEl = null;
        var started = Date.now();
        var saw = false;

        showCover('profile');
        coverEl = gate.cover;

        function done() {
            if (seq !== gate.refreshSeq) return;
            if (coverEl) hideCoverIf(coverEl);
            else hideCover();
        }

        function tick() {
            if (seq !== gate.refreshSeq) return;

            if (loaderVisible()) {
                saw = true;
                if (!coverEl) {
                    showCover('profile');
                    coverEl = gate.cover;
                }
                if (Date.now() - started > 30000) {
                    done();
                    return;
                }
                setTimeout(tick, 200);
                return;
            }

            if (saw) {
                done();
                return;
            }

            // Пересборка всегда начинается с загрузчика. Ждём его появления,
            // а не прячем заставку по таймеру: иначе она уходит раньше колеса.
            // Страховка на случай, если пересборка почему-то не случилась.
            if (Date.now() - started > 12000) {
                done();
                return;
            }
            setTimeout(tick, 200);
        }

        tick();
    }

    /* Пересборка главной под выбранный профиль: приложение не перезапускаем. */
    function refreshMain() {
        setTimeout(function () {
            try {
                if (Lampa.Activity && typeof Lampa.Activity.replace === 'function') {
                    Lampa.Activity.replace();
                } else {
                    Lampa.Activity.refresh();
                }
            } catch (e) {
                hideCover();
                log('refresh', e);
            }
        }, 60);
    }
    function subscribe() {
        try {
            Lampa.Listener.follow('resize_end', function () {
                if (gate.panel) updateMask(gate.panel);
            });
        } catch (e) {}

        try {
            Lampa.Listener.follow('activity', function (e) {
                if (!e || e.type !== 'start') return;
                gate.lastStartAt = Date.now();
                log('activity start');
                dbg('activity start');
                if (gate.reopenPending) {
                    gate.reopenPending = false;
                    setTimeout(function () {
                        if (!gate.panel && !gate.pending && !gate.selecting) openGate();
                    }, 300);
                }
            });
        } catch (e) {}

        try {
            Lampa.Activity.listener.follow('popstate', function (e) {
                dbg('popstate ' + (e && e.count));
            });
            Lampa.Activity.listener.follow('backward', function (e) {
                dbg('backward ' + (e && e.count));
            });
        } catch (e) {}

        try {
            Lampa.Select.listener.follow('hide', function (event) {
                // закрылся именно наш селект, а не окно поверх него
                if (!event || !event.active || event.active !== gate.object) return;
                gate.selecting = true;
                gate.hideHadSelect = false; // true, если реально выбрали пункт
                dbg('hide');
                // gate.object не сбрасываем: сразу за hide может прийти close
                // (Select.close()), и обработчик close должен узнать свой селект
                gate.panel = null;
                gate.focused = null;
                hideCover();
            });
            Lampa.Select.listener.follow('close', function (event) {
                if (!event || !event.active || event.active !== gate.object) return;
                gate.object = null;
                gate.panel = null;
                gate.focused = null;
                hideCover();
                gate.closedAt = Date.now();
                dbg('close forced=' + (!gate.closingByUs && !gate.awaitExit && !gate.hideHadSelect));

                // Lampa 3.5.3 закрывает окна при старте активности. Это не выбор
                // профиля и не нажатие «назад», поэтому гейт надо открыть снова.
                if (!gate.closingByUs && !gate.awaitExit && !gate.hideHadSelect) {
                    gate.reopenPending = true;
                    showCover('profiles'); // чтобы не мелькала главная, пока гейт возвращается
                    setTimeout(function () {
                        if (!gate.reopenPending) return;
                        if (gate.panel || gate.pending || gate.selecting) {
                            gate.reopenPending = false;
                            hideCover();
                            return;
                        }
                        gate.reopenPending = false;
                        log('reopen gate after forced close');
                        openGate();
                    }, 700);
                }
                gate.selecting = false;
            });
        } catch (e) {
            log('subscribe select', e);
        }
    }

    /* Гейт открываем после старта первой активности: иначе старт главной
       перехватывает контроллер и кнопки пульта «не работают». */
    function whenStarted(callback) {
        var done = false;
        function finish() {
            if (done) return;
            done = true;
            callback();
        }
        try {
            if (Lampa.Activity.all && Lampa.Activity.all().length) {
                setTimeout(finish, 60);
                return;
            }
            Lampa.Listener.follow('activity', function (e) {
                if (e && e.type === 'start') setTimeout(finish, 60);
            });
        } catch (e) {}
        setTimeout(finish, ACTIVITY_FALLBACK);
    }

    /* Lampa 3.5.3 может стартовать активность повторно почти сразу после
       первого старта, и каждый старт закрывает открытые окна. Ждём, пока
       старты утихнут, иначе гейт открывается и тут же закрывается — видно
       двойное появление панели. */
    function whenQuiet(callback) {
        var done = false;
        var timer = 0;
        function finish() {
            if (done) return;
            done = true;
            callback();
        }
        function reset() {
            clearTimeout(timer);
            timer = setTimeout(finish, START_QUIET);
        }
        try {
            if (Lampa.Activity.all && Lampa.Activity.all().length) reset();
            Lampa.Listener.follow('activity', function (e) {
                if (e && e.type === 'start') reset();
            });
        } catch (e) {}
        setTimeout(finish, ACTIVITY_FALLBACK);
    }

    /* Lampa 3.5.3 при старте активности закрывает все открытые окна
       (Controller.toggle('content', true) -> toContent()). Поэтому ждём, пока
       активность действительно станет текущей, и только потом открываем гейт. */
    function openWhenReady(callback) {
        var tries = 0;
        (function check() {
            var ready = false;
            try {
                ready = Lampa.Activity.all().length > 0 &&
                    Lampa.Controller.enabled().name === 'content';
            } catch (e) {}
            if (ready || tries++ > 10) {
                callback();
                return;
            }
            setTimeout(check, 200);
        })();
    }

    function maybeGate() {
        if (gate.opened) return;

        var ready = false;
        try {
            ready = supported() &&
                !(window.lampa_settings && window.lampa_settings.account_use === false) &&
                !!Lampa.Account.Permit.token; // без аккаунта профилей нет
        } catch (e) {}

        if (!ready) {
            hideCover();
            return;
        }

        showCover('profiles');
        whenStarted(function () {
            whenQuiet(function () {
                openWhenReady(function () {
                    if (gate.opened) return;
                    gate.opened = true;
                    dbg('open gate after quiet');
                    openGate();
                });
            });
        });
    }

    function init() {
        injectStyle();
        try {
            patchController();
            wrapSelect();
        } catch (e) {
            log('wrap', e);
        }
        subscribe();
        gate.readyDone = true;
        dbg('app ready');
        log('init', Lampa.Manifest ? Lampa.Manifest.app_version : '?', 'build', BUILD);
        setTimeout(maybeGate, 0);
    }

    /* Заставку ставим сразу при загрузке плагина, ещё до Render.app: главная
       успевает отрисоваться раньше события ready, и на телевизоре её видно
       через полупрозрачный экран загрузки. */
    try {
        log('boot', BUILD);
        dbg('boot ' + BUILD);
        injectStyle(); // заставке нужен CSS до события ready
        wrapSelect();  // окно «Выход» может прийти ещё до app ready
        if (window.Lampa && Lampa.Account && Lampa.Account.Permit && Lampa.Account.Permit.token) showCover('profiles');
    } catch (e) {}

    try {
        if (window.appready) init();
        else {
            Lampa.Listener.follow('app', function (e) {
                if (e.type === 'ready') init();
            });
        }
    } catch (e) {
        log('boot', e);
    }
})();
