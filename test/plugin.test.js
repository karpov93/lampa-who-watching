'use strict';

/**
 * Тесты плагина без зависимостей: node test/plugin.test.js
 *
 * Плагин грузится в отдельный vm-контекст с заглушкой Lampa. Проверяется
 * то, что легко сломать: условие показа, реверс порядка, пометка «наш вызов»,
 * «назад» через родное окно выхода и отсутствие реакции на программное закрытие.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SOURCE = fs.readFileSync(path.join(__dirname, '..', 'who-watching.js'), 'utf8');
const GATE_DELAY = 1400;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function makeItems(list) {
    list = list || [1, 2];
    const profile = (id, name, extra) => Object.assign({
        id: id,
        name: name,
        icon: '<img src="https://cub.example/img/profiles/l_1.png" class="size-medium" />',
        template: 'selectbox_icon',
        title: name,
        selected: false
    }, extra || {});

    const add = {
        title: 'Добавить профиль',
        template: 'selectbox_icon',
        icon: '<svg class="size-medium"><use xlink:href="#sprite-plus"></use></svg>',
        onSelect() {}
    };

    // Родной порядок: [«Добавить профиль»] + reverse(profiles)
    var items = [add];
    for (var i = list.length - 1; i >= 0; i--) {
        items.push(profile(list[i], 'Профиль ' + list[i], { main: i === 0 }));
    }
    return items;
}

function createHarness(options) {
    const opts = Object.assign({
        version: 348,
        token: 'token',
        profiles: [1, 2],
        loadFails: false,
        launchAge: 5000
    }, options || {});

    const state = {
        shown: [],
        controllers: [],
        activityEvents: [],
        selectListeners: {},
        selectCalls: 0,
        backCalls: 0,
        refreshCalls: 0,
        replaceCalls: 0,
        focusCalls: 0,
        selectCloseCalls: 0,
        toggles: [],
        selectOpen: false,
        lastShown: null,
        enabledName: 'content',
        nativeLeftCalls: 0,
        nativeBackCalls: 0,
        appListeners: [],
        listeners: {}
    };

    const document = {
        head: { appendChild() {} },
        body: { appendChild() {} },
        getElementById: () => null,
        createTextNode: (text) => ({ text: String(text) }),
        createElement: () => ({
            style: {},
            appendChild() {},
            setAttribute() {},
            id: '',
            type: '',
            className: ''
        }),
        getElementsByTagName: () => [{ appendChild() {} }]
    };

    const Lampa = {
        Manifest: { app_digital: opts.version, app_version: '3.4.8-test' },
        Platform: {
            is: (name) => !!(opts.android && name === 'android'),
            tv: () => !!opts.tv,
            desktop: () => false
        },
        Listener: {
            follow(name, fn) {
                if (name === 'app') state.appListeners.push(fn);
                else {
                    state.listeners[name] = state.listeners[name] || [];
                    state.listeners[name].push(fn);
                }
            },
            send(name, payload) {
                (state.listeners[name] || []).forEach((fn) => fn(payload));
            }
        },
        Select: {
            show(object) {
                state.shown.push(object);
                state.lastShown = object;
                state.selectOpen = true;
                state.enabledName = 'select';
                // как настоящий Select.show: в конце регистрирует свой контроллер
                Lampa.Controller.add('select', {
                    left() { state.nativeLeftCalls++; },
                    back() { state.nativeBackCalls++; }
                });
            },
            close() {
                state.selectCloseCalls++;
                state.selectOpen = false;
                // как настоящий close$b: сначала hide, затем close
                (state.selectListeners.hide || []).forEach((fn) => fn({ active: state.lastShown }));
                (state.selectListeners.close || []).forEach((fn) => fn({ active: state.lastShown }));
            },
            opened() {
                return state.selectOpen;
            },
            listener: {
                follow(name, fn) {
                    state.selectListeners[name] = state.selectListeners[name] || [];
                    state.selectListeners[name].push(fn);
                }
            }
        },
        Account: {
            Permit: { token: opts.token, profile: { id: 1 } },
            Api: {
                load() {
                    if (opts.loadFails) return Promise.reject(new Error('network'));
                    return Promise.resolve({ secuses: true, profiles: opts.profiles.map((n) => ({ id: n })) });
                }
            },
            listener: { follow() {} },
            Profile: {
                select(callback) {
                    state.selectCalls++;
                    Lampa.Select.show({
                        title: 'Профили',
                        items: makeItems(opts.profiles),
                        onSelect() {},
                        onBack: callback,
                        onFullDraw() {}
                    });
                }
            }
        },
        Controller: {
            add(name, controller) {
                state.controllers.push({ name, controller });
            },
            collectionFocus() {
                state.focusCalls++;
            },
            enabled() {
                return { name: state.enabledName };
            },
            toggle(name) {
                state.enabledName = name;
                state.toggles.push(name);
            },
            back() {
                state.backCalls++;
            }
        },
        Activity: {
            all() {
                return [{ component: 'main' }];
            },
            listener: {
                send(name, payload) {
                    state.activityEvents.push({ name, payload });
                }
            },
            replace() {
                state.replaceCalls++;
            },
            refresh() {
                state.refreshCalls++;
            }
        }
    };

    const sandbox = {
        window: null,
        document,
        console: { log() {}, warn() {}, error() {} },
        setTimeout,
        clearTimeout,
        Promise,
        Lampa
    };
    sandbox.app_time_launch = Date.now() - (opts.launchAge || 0);
    sandbox.window = sandbox;
    sandbox.jQuery = undefined;
    sandbox.$ = undefined;

    vm.createContext(sandbox);
    vm.runInContext(SOURCE, sandbox);
    return { sandbox, Lampa, state };
}

function boot(harness) {
    harness.state.appListeners.forEach((fn) => fn({ type: 'ready' }));
}

function controller(harness) {
    const selects = harness.state.controllers.filter((c) => c.name === 'select');
    return selects.length ? selects[selects.length - 1].controller : null;
}

const tests = [];
function test(name, fn) {
    tests.push({ name, fn });
}

function assert(condition, message) {
    if (!condition) throw new Error(message);
}

test('2 профиля: гейт открывается, экран fullsize, порядок естественный, «+» в конце', async () => {
    const h = createHarness({ profiles: [1, 2] });
    boot(h);
    await sleep(GATE_DELAY + 200);

    assert(h.state.selectCalls === 1, 'Profile.select должен вызваться один раз');
    assert(h.state.shown.length === 1, 'должен быть показан один селект');

    const object = h.state.shown[0];
    assert(object.fullsize === true, 'панель должна быть fullsize');
    assert(object.items.length === 3, 'два профиля плюс «Добавить профиль»');
    assert(object.items[0].title === 'Профиль 1', 'первым идёт основной профиль');
    assert(object.items[1].title === 'Профиль 2', 'вторым — остальные в естественном порядке');
    assert(object.items[2].title === 'Добавить профиль', '«Добавить профиль» — последним');
});

test('у иконки профиля есть родная заглушка на случай 404', async () => {
    const h = createHarness({ profiles: [1, 2] });
    boot(h);
    await sleep(GATE_DELAY + 200);

    const object = h.state.shown[0];
    assert(object.items[0].icon.indexOf('onerror=') >= 0, 'onerror должен быть у иконки профиля');
    assert(object.items[0].icon.indexOf('img_load.svg') >= 0, 'заглушка — родная img_load.svg');
    assert(object.items[2].icon.indexOf('img_load.svg') < 0, 'у «Добавить профиль» своя иконка');
});

test('один профиль: панель не открывается, хотя выбор профилей запрошен', async () => {
    const h = createHarness({ profiles: [1] });
    boot(h);
    await sleep(GATE_DELAY + 200);
    assert(h.state.selectCalls === 1, 'родной вызов всё равно был — он и грузит список');
    assert(h.state.shown.length === 0, 'панель с одной плиткой не показываем');
});

test('без аккаунта: гейт не показывается', async () => {
    const h = createHarness({ token: '' });
    boot(h);
    await sleep(GATE_DELAY + 200);
    assert(h.state.selectCalls === 0, 'без токена профилей нет');
});

test('старая Lampa: ничего не делаем', async () => {
    const h = createHarness({ version: 300 });
    boot(h);
    await sleep(GATE_DELAY + 200);
    assert(h.state.selectCalls === 0, 'на старом API плагин молчит');
});

test('чужие селекты не трогаем', async () => {
    const h = createHarness({ profiles: [1, 2] });
    boot(h);
    await sleep(GATE_DELAY + 200);
    h.state.shown.length = 0;

    h.Lampa.Select.show({ title: 'Выбор качества', items: [{ title: '1080p' }] });
    assert(h.state.shown[0].fullsize === undefined, 'полноэкранность не навязана');
    assert(h.state.shown[0].items[0].title === '1080p', 'порядок не тронут');
});

test('контроллер подменяется только у нашего селекта', async () => {
    const h = createHarness({ profiles: [1, 2] });
    boot(h);
    await sleep(GATE_DELAY + 200);

    const gateController = controller(h);
    assert(typeof gateController.left === 'function', 'left должен быть нашим');
    const nativeLeft = h.state.nativeLeftCalls;
    gateController.left();
    assert(h.state.nativeLeftCalls === nativeLeft, 'left не должен закрывать панель');

    // следующий селект (например, окно «Выход») не должен получить наш контроллер
    h.Lampa.Select.show({ title: 'Выход', items: [{ title: 'Да, выйти', out: true }, { title: 'Отмена' }] });
    const other = controller(h);
    other.left();
    assert(h.state.nativeLeftCalls === nativeLeft + 1, 'у чужого селекта родной left');
});

test('«назад» на гейте: закрываем панель, возвращаем контроллер и просим окно «Выход»', async () => {
    const h = createHarness({ profiles: [1, 2], launchAge: 5000 });
    boot(h);
    await sleep(GATE_DELAY + 2800);

    controller(h).back();
    await sleep(400);
    assert(h.state.selectCloseCalls === 1, 'панель закрывается родным Select.close');

    assert(h.state.toggles.indexOf('content') >= 0, 'контроллер возвращается в контент');
    assert(h.state.activityEvents.length === 1, 'должно уйти одно событие backward');
    assert(h.state.activityEvents[0].payload.count === 1, 'на корне приложения count = 1');
    assert(h.state.backCalls === 0, 'Controller.back не нужен');
    assert(h.state.nativeBackCalls === 0, 'наш контроллер панель не закрывает повторно');
});

test('отмена в окне «Выход» возвращает выбор профиля', async () => {
    const h = createHarness({ profiles: [1, 2], launchAge: 5000 });
    boot(h);
    await sleep(GATE_DELAY + 2800);

    controller(h).back();
    await sleep(400);

    const exitObject = {
        title: 'Выход',
        items: [{ title: 'Да, выйти', out: true }, { title: 'Отмена' }],
        onSelect() {},
        onBack() {}
    };
    h.Lampa.Select.show(exitObject);
    exitObject.onSelect({ title: 'Отмена' });
    await sleep(350);

    assert(h.state.selectCalls === 2, 'после отмены гейт открывается снова');
});

test('выход из приложения не возвращает гейт', async () => {
    const h = createHarness({ profiles: [1, 2], launchAge: 5000 });
    boot(h);
    await sleep(GATE_DELAY + 2800);

    controller(h).back();
    await sleep(400);

    const exitObject = {
        title: 'Выход',
        items: [{ title: 'Да, выйти', out: true }, { title: 'Отмена' }],
        onSelect() {},
        onBack() {}
    };
    h.Lampa.Select.show(exitObject);
    exitObject.onSelect({ title: 'Да, выйти', out: true });
    await sleep(350);

    assert(h.state.selectCalls === 1, 'после «Да, выйти» гейт не открывается');
});

test('«назад» в первые секунды после запуска ничего не делает', async () => {
    const h = createHarness({ profiles: [1, 2], launchAge: 0 });
    boot(h);
    await sleep(GATE_DELAY + 2800);

    controller(h).back();
    assert(h.state.activityEvents.length === 0, 'рано показывать окно выхода');
    assert(h.state.nativeBackCalls === 0, 'панель остаётся');
});

test('программное закрытие селекта не вызывает окно выхода', async () => {
    const h = createHarness({ profiles: [1, 2] });
    boot(h);
    await sleep(GATE_DELAY + 200);

    (h.state.selectListeners.hide || []).forEach((fn) => fn({ active: {} }));
    (h.state.selectListeners.close || []).forEach((fn) => fn({ active: {} }));

    assert(h.state.activityEvents.length === 0, 'без нажатия «назад» окна выхода быть не должно');
});

test('окно «Выход» до app ready не показывается', async () => {
    const h = createHarness({ profiles: [1, 2], launchAge: 5000 });

    // системный «назад» прилетел, пока Lampa ещё грузится
    h.Lampa.Select.show({
        title: 'Выход',
        items: [{ title: 'Да, выйти', out: true }, { title: 'Отмена' }],
        onSelect() {},
        onBack() {}
    });

    assert(h.state.shown.length === 0, 'окно выхода не показывается до ready');
});

test('раннее окно «Выход» во время загрузки профилей не показывается', async () => {
    const h = createHarness({ profiles: [1, 2], launchAge: 5000 });
    boot(h);

    // система прислала «назад», пока плагин ещё грузит список (видна заставка)
    h.Lampa.Select.show({
        title: 'Выход',
        items: [{ title: 'Да, выйти', out: true }, { title: 'Отмена' }],
        onSelect() {},
        onBack() {}
    });

    assert(h.state.shown.length === 0, 'окно выхода не показывается');
    await sleep(GATE_DELAY + 300);
    assert(h.state.selectCalls === 1, 'гейт после загрузки открывается');
});

test('«назад» сразу после открытия гейта игнорируется на любой платформе', async () => {
    const h = createHarness({ profiles: [1, 2], launchAge: 5000 });
    boot(h);
    await sleep(GATE_DELAY - 300);

    controller(h).back();
    await sleep(300);
    assert(h.state.selectCloseCalls === 0, 'только что открытый гейт не закрываем');
    assert(h.state.activityEvents.length === 0, 'окно выхода не просим');

    await sleep(900);
    controller(h).back();
    await sleep(400);
    assert(h.state.selectCloseCalls === 1, 'позже «назад» работает');
});

test('Android-проектор: «назад» сразу после появления гейта игнорируется', async () => {
    const h = createHarness({ profiles: [1, 2], launchAge: 5000, android: true });
    boot(h);
    await sleep(GATE_DELAY + 200);

    controller(h).back();
    await sleep(400);
    assert(h.state.selectCloseCalls === 0, 'рано выходить не даём');
    assert(h.state.activityEvents.length === 0, 'окно выхода не просим');

    await sleep(2500);
    controller(h).back();
    await sleep(400);
    assert(h.state.selectCloseCalls === 1, 'позже «назад» работает как обычно');
});

test('Lampa сама закрыла гейт при старте активности: гейт возвращается, выхода нет', async () => {
    const h = createHarness({ profiles: [1, 2], launchAge: 5000 });
    boot(h);
    await sleep(GATE_DELAY + 200);

    // Lampa 3.5.3 при старте активности закрывает все селекты
    h.Lampa.Listener.send('activity', { type: 'start' });
    h.Lampa.Select.close();
    await sleep(1200);

    assert(h.state.selectCalls === 2, 'после принудительного закрытия гейт открывается снова');
    assert(h.state.shown.length === 2, 'панель показана повторно');
    assert(h.state.activityEvents.length === 0, 'окно выхода не запрашивается');
});

test('тот же профиль: главную не пересобираем', async () => {
    const h = createHarness({ profiles: [1, 2] });
    boot(h);
    await sleep(GATE_DELAY + 200);

    h.state.shown[0].onSelect({ clone: { id: 1 } });
    await sleep(200);

    assert(h.state.replaceCalls === 0, 'профиль уже загружен — пересборка не нужна');
});

test('другой профиль: пересобираем главную, приложение не перезапускаем', async () => {
    const h = createHarness({ profiles: [1, 2] });
    boot(h);
    await sleep(GATE_DELAY + 200);

    h.state.shown[0].onSelect({ clone: { id: 2 } });
    await sleep(250);

    assert(h.state.replaceCalls === 1, 'главная должна пересобраться один раз');
});

test('«Добавить профиль» не пересобирает главную', async () => {
    const h = createHarness({ profiles: [1, 2] });
    boot(h);
    await sleep(GATE_DELAY + 200);

    h.state.shown[0].onSelect({ title: 'Добавить профиль' });
    await sleep(200);

    assert(h.state.replaceCalls === 0, 'создание профиля — не смена профиля');
});

(async () => {
    let failed = 0;
    const only = process.env.ONLY || '';
    for (const item of tests) {
        if (only && item.name.indexOf(only) < 0) continue;
        try {
            await item.fn();
            console.log('  ok  ' + item.name);
        } catch (e) {
            failed++;
            console.error('FAIL  ' + item.name + ' — ' + e.message);
        }
    }
    console.log('');
    console.log(failed ? failed + ' из ' + tests.length + ' тестов упали' : 'все ' + tests.length + ' тестов прошли');
    process.exit(failed ? 1 : 0);
})();
