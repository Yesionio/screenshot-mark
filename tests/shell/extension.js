// Test-only extension. Never included in the product package.
import GLib from 'gi://GLib';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';

const delay = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
    resolve(); return GLib.SOURCE_REMOVE;
}));
function assert(value, message) { if (!value) throw new Error(message); }

export default class IntegrationTest extends Extension {
    enable() {
        const root = GLib.getenv('SCREENSHOT_MARK_TEST_ROOT');
        if (!root)
            throw new Error('Only run with scripts/test-shell.sh');
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1500, () => {
            this.run(root).catch(error => {
                GLib.file_set_contents(`${root}/result.txt`, `FAIL ${error.message}\n${error.stack}`);
            });
            return GLib.SOURCE_REMOVE;
        });
    }

    disable() {}

    async run(root) {
        const lines = [];
        const extension = Main.extensionManager.lookup('screenshot-mark@Yesionio.github.com');
        assert(extension?.stateObj?._bridge, 'product extension not enabled');
        const instance = extension.stateObj;
        const wrapped = MessageTray.Source.prototype.addNotification;
        lines.push('PASS extension enabled in GNOME Shell 51');
        Main.overview.hide();
        const ui = Main.screenshotUI;
        const paths = [];
        const signal = ui.connect('screenshot-taken', (_ui, file) => paths.push(file.get_path()));
        const verifyNotification = mode => {
            const entries = [...instance._actions.entries()];
            assert(entries.length, `no annotate action for ${mode}`);
            const [notification, {action}] = entries.at(-1);
            assert(notification.actions.length === 2 && notification.actions.includes(action),
                `${mode}: expected Show in Files and Annotate`);
            assert(action.label === instance.gettext('Annotate'), `${mode}: action was not translated`);
            assert(paths.at(-1)?.startsWith(`${root}/pictures/`), 'screenshot escaped test directory');
            lines.push(`PASS ${mode} screenshot has both actions and a concrete file`);
            return {notification, action};
        };
        for (const mode of ['screen', 'selection']) {
            await ui.open();
            assert(ui._stageScreenshot.get_content(), 'stage capture missing');
            ui._screenButton.checked = mode === 'screen';
            ui._selectionButton.checked = mode === 'selection';
            await ui._saveScreenshot();
            ui.close(true);
            verifyNotification(mode);
        }
        assert(paths.length === 2 && paths[0] !== paths[1], 'consecutive files not independent');
        const {action} = verifyLast(instance);
        action.activate();
        let editor;
        for (let attempt = 0; !editor && attempt < 30; attempt++) {
            await delay(100);
            editor = global.get_window_actors().map(a => a.meta_window)
                .find(w => w.get_title()?.includes(GLib.path_get_basename(paths.at(-1))));
        }
        assert(editor, 'Annotate did not launch an editor for the matching image');
        lines.push('PASS Annotate launches independent GJS editor with correct file');
        await delay(300);
        await ui.open();
        ui._windowButton.checked = true;
        const windows = ui._windowSelectors.flatMap(selector => selector.windows());
        assert(windows.length, 'editor window unavailable to screenshot selector');
        const windowState = JSON.stringify({window: ui._windowButton.checked,
            selection: ui._selectionButton.checked, screen: ui._screenButton.checked,
            windows: windows.map(w => ({checked: w.checked, content: Boolean(w.child && w.windowContent)}))});
        windows[0].checked = true;
        await ui._saveScreenshot();
        ui.close(true);
        verifyNotification('window');
        assert(paths.length === 3 && new Set(paths).size === 3, `capture paths: ${JSON.stringify(paths)}; ${windowState}`);
        editor.delete(global.get_current_time());
        for (let attempt = 0; instance._editorWaits.size && attempt < 30; attempt++)
            await delay(100);
        assert(instance._editorWaits.size === 0, 'completed editor wait retained');
        lines.push('PASS normal editor exit releases its wait');
        verifyLast(instance).action.activate();
        editor = null;
        for (let attempt = 0; !editor && attempt < 30; attempt++) {
            await delay(100);
            editor = global.get_window_actors().map(a => a.meta_window)
                .find(w => w.get_title()?.includes(GLib.path_get_basename(paths.at(-1))));
        }
        assert(editor, 'second editor did not open');
        const waits = instance._editorWaits;
        const cancellables = [...waits];
        assert(cancellables.length === 1 && !cancellables[0].is_cancelled(), 'missing active editor wait');
        ui._screencastPath = null;
        ui._showNotification('TEST recording ended');
        const recording = Main.messageTray.getSources().flatMap(s => s.notifications)
            .find(n => n.title === 'TEST recording ended');
        assert(recording && !recording.actions.some(a => a.label === instance.gettext('Annotate')), 'recording matched screenshot');
        lines.push('PASS recording notification excluded');
        const remaining = [...instance._actions.entries()];
        assert(remaining.length, 'missing notifications for cleanup check');
        ui.disconnect(signal);
        Main.extensionManager.disableExtension('screenshot-mark@Yesionio.github.com');
        for (let attempt = 0; instance._bridge && attempt < 20; attempt++)
            await delay(100);
        assert(instance._bridge === null, 'bridge survived disable');
        assert(MessageTray.Source.prototype.addNotification !== wrapped, 'wrapper survived disable');
        for (const [notification, {action: added}] of remaining)
            assert(!notification.actions.includes(added), 'action survived disable');
        lines.push('PASS disabling restores method and removes actions');
        assert(instance._editorWaits === null && waits.size === 0, 'editor waits survived disable');
        assert(cancellables.every(cancellable => cancellable.is_cancelled()), 'editor wait not cancelled');
        await delay(200);
        assert(global.get_window_actors().some(actor => actor.meta_window === editor),
            'disabling terminated the independent editor');
        lines.push('PASS disabling cancels editor waits and preserves the open editor');
        editor.delete(global.get_current_time());
        GLib.file_set_contents(`${root}/result.txt`, lines.join('\n') + '\n');
    }
}

function verifyLast(instance) {
    const [notification, {action}] = [...instance._actions.entries()].at(-1);
    return {notification, action};
}
