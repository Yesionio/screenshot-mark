import {NotificationBridge} from '../notificationBridge.js';

function assert(value, message) { if (!value) throw new Error(message); }
function fixture() {
    const published = [];
    const actions = [];
    const callbacks = new Map();
    let id = 0;
    const bridge = new NotificationBridge(
        (source, notification, args) => published.push({source, notification, args}),
        callback => { callbacks.set(++id, callback); return id; },
        timer => callbacks.delete(timer),
        (notification, file) => actions.push({notification, file}));
    return {bridge, published, actions, callbacks};
}
{
    const {bridge, published, actions, callbacks} = fixture();
    const one = {}, two = {}, source = {};
    bridge.hold(source, one);
    assert(!published.length, 'notification published too soon');
    bridge.screenshotTaken('/first.png');
    bridge.hold(source, two);
    bridge.screenshotTaken('/second.png');
    assert(actions[0].notification === one && actions[0].file === '/first.png', 'first path mismatch');
    assert(actions[1].notification === two && actions[1].file === '/second.png', 'second path mismatch');
    assert(published.length === 2 && callbacks.size === 0, 'not published or timer leaked');
    print('PASS consecutive notifications preserve independent file bindings');
}
{
    const {bridge, published, actions, callbacks} = fixture();
    bridge.hold({}, {});
    bridge.hold({}, {});
    bridge.screenshotTaken('/ambiguous.png');
    assert(actions.length === 0 && published.length === 2 && !callbacks.size, 'ambiguous match guessed');
    print('PASS ambiguous notification candidates never bind a guessed file');
}
{
    const {bridge, published, actions, callbacks} = fixture();
    bridge.hold({}, {});
    const callback = [...callbacks.values()][0];
    callback();
    bridge.screenshotTaken('/late.png');
    assert(!actions.length && published.length === 1, 'late signal rebound expired notification');
    print('PASS unmatched notification falls back to original and ignores late signal');
}
{
    const {bridge, published, actions, callbacks} = fixture();
    bridge.hold({}, {});
    bridge.flush();
    bridge.flush();
    assert(!actions.length && published.length === 1 && !callbacks.size, 'disable flush leaked/doubled');
    print('PASS disable flushes pending notifications and cancels timers once');
}
{
    let published = false;
    const bridge = new NotificationBridge(() => { published = true; }, () => 1, () => {}, () => { throw new Error('attach failed'); });
    bridge.hold({}, {});
    try { bridge.screenshotTaken('/image.png'); } catch (_) { /* original still must be published */ }
    assert(published, 'extension error swallowed original notification');
    print('PASS action failure still publishes original notification');
}
