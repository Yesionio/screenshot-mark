// SPDX-License-Identifier: GPL-2.0-or-later
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';
import {Extension, InjectionManager, gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';
import {NotificationBridge} from './notificationBridge.js';

export default class ScreenshotMark extends Extension {
    enable() {
        this._actions = new Map();
        this._editorWaits = new Set();
        this._injections = new InjectionManager();
        const extension = this;
        this._bridge = null;
        this._injections.overrideMethod(MessageTray.Source.prototype, 'addNotification', original => {
            this._bridge = new NotificationBridge(
                (source, notification, args) => original.call(source, notification, ...args),
                callback => GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
                    callback();
                    return GLib.SOURCE_REMOVE;
                }),
                id => GLib.source_remove(id),
                (notification, file) => this._attachAction(notification, file));
            return function (notification, ...args) {
                // The screen recording notification uses the source icon instead
                // of a screenshot's St.ImageContent thumbnail. Never match titles.
                if (this.icon instanceof Gio.ThemedIcon &&
                    this.icon.get_names().includes('screenshooter-symbolic') &&
                    notification.gicon instanceof St.ImageContent && extension._bridge) {
                    extension._bridge.hold(this, notification, args);
                    return;
                }
                return original.call(this, notification, ...args);
            };
        });
        this._screenshotId = Main.screenshotUI.connect('screenshot-taken', (_ui, file) => {
            this._bridge.screenshotTaken(file);
        });
    }

    disable() {
        for (const cancellable of this._editorWaits)
            cancellable.cancel();
        this._editorWaits.clear();
        this._editorWaits = null;
        if (this._screenshotId) {
            Main.screenshotUI.disconnect(this._screenshotId);
            this._screenshotId = 0;
        }
        this._bridge?.flush();
        this._bridge = null;
        this._injections?.clear();
        this._injections = null;
        for (const [notification, {action, destroyId}] of this._actions ?? []) {
            notification.disconnect(destroyId);
            if (notification.actions.includes(action))
                notification.removeAction(action);
        }
        this._actions?.clear();
        this._actions = null;
    }

    _attachAction(notification, file) {
        const path = file?.get_path();
        if (!path || this._actions.has(notification))
            return;
        const action = notification.addAction(_('Annotate'), () => {
            try {
                const launcher = new Gio.SubprocessLauncher({flags: Gio.SubprocessFlags.NONE});
                launcher.setenv('GJS_DEBUG_OUTPUT', 'stderr', true);
                const subprocess = launcher.spawnv([
                    'gjs', '-m', GLib.build_filenamev([this.path, 'editor', 'main.js']), path,
                ]);
                const cancellable = new Gio.Cancellable();
                const waits = this._editorWaits;
                waits.add(cancellable);
                // Cancelling the wait leaves the independent editor running.
                subprocess.wait_check_async(cancellable, (process, result) => {
                    waits.delete(cancellable);
                    try {
                        process.wait_check_finish(result);
                    } catch (error) {
                        if (!error.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                            console.error(`[Screenshot Mark] ${error.message}`);
                    }
                });
                Main.overview.hide();
                Main.panel.closeCalendar();
            } catch (error) {
                console.error(`[Screenshot Mark] ${error.message}`);
                Main.notifyError(_('Could Not Open Screenshot Mark'), error.message);
            }
        });
        const destroyId = notification.connect('destroy', () => {
            this._actions.delete(notification);
        });
        this._actions.set(notification, {action, destroyId});
    }
}
