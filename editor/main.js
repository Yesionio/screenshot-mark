#!/usr/bin/env -S gjs -m
import Adw from 'gi://Adw?version=1';
import Gtk from 'gi://Gtk?version=4.0';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import System from 'system';
import {AnnotationDocument} from './document.js';
import {createEditorWindow} from './window.js';
import {_, format} from '../i18n.js';

GLib.set_prgname('screenshot-mark-editor');
GLib.set_application_name(_('Screenshot Mark'));

const usage = _('Usage: gjs -m editor/main.js [--smoke-test] IMAGE.png');
const files = [];
let smokeTest = false;
let literal = false;
let argumentError = null;
for (const argument of ARGV) {
    if (!literal && argument === '--') {
        literal = true;
    } else if (!literal && argument === '--smoke-test') {
        smokeTest = true;
    } else if (!literal && (argument === '--help' || argument === '-h')) {
        print(usage);
        System.exit(0);
    } else if (!literal && argument.startsWith('-')) {
        argumentError = format(_('Unrecognized option: %s'), argument);
    } else {
        files.push(argument);
    }
}
if (files.length !== 1)
    argumentError = `${_('Please select one PNG image.')}\n${usage}`;

const application = new Adw.Application({
    application_id: 'io.github.screenshot_mark.Editor',
    flags: Gio.ApplicationFlags.NON_UNIQUE,
});
let exitStatus = 0;
let activated = false;
application.connect('activate', () => {
    if (activated) {
        application.active_window?.present();
        return;
    }
    activated = true;
    try {
        if (argumentError)
            throw new Error(argumentError);
        const path = Gio.File.new_for_commandline_arg(files[0]).get_path();
        if (!path)
            throw new Error(_('Please select a local PNG image.'));
        const document = new AnnotationDocument(path);
        const window = createEditorWindow(application, document);
        window.present();
        if (smokeTest) {
            // NON_UNIQUE gives this timer ownership of only this invocation.
            // Exit only a clean document so a person interacting during the test
            // cannot lose edits to the automatic timeout.
            GLib.timeout_add(GLib.PRIORITY_DEFAULT, 700, () => {
                if (!document.dirty && !window.canvas.draft && !window.canvas.textSession &&
                    Gtk.Window.list_toplevels().length === 1 && !window._chooser) {
                    if (window.canvas.renderError)
                        exitStatus = 1;
                    window.destroy();
                    application.quit();
                }
                return GLib.SOURCE_REMOVE;
            });
        }
    } catch (error) {
        exitStatus = 1;
        console.error(error.stack ?? error.message ?? String(error));
        const window = new Adw.ApplicationWindow({application, title: _('Could Not Open Image'),
            default_width: 440, default_height: 180});
        window.set_content(new Gtk.Label({label: _('Screenshot Mark'), margin_top: 24,
            margin_bottom: 24, margin_start: 24, margin_end: 24}));
        const dialog = new Adw.MessageDialog({transient_for: window, modal: true,
            heading: _('Could Not Open Image'), body: error.message ?? String(error)});
        dialog.add_response('close', _('Close'));
        dialog.set_close_response('close');
        dialog.connect('response', () => {
            dialog.destroy();
            window.destroy();
            application.quit();
        });
        window.present();
        dialog.present();
        if (smokeTest) {
            GLib.timeout_add(GLib.PRIORITY_DEFAULT, 700, () => {
                dialog.destroy();
                window.destroy();
                application.quit();
                return GLib.SOURCE_REMOVE;
            });
        }
    }
});
const status = application.run([]);
Gio.Settings.sync();
System.exit(exitStatus || status);
