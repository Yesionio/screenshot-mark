// SPDX-License-Identifier: GPL-2.0-or-later
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {ToolSettings} from '../editor/settings.js';

const assert = (value, message) => { if (!value) throw new Error(message); };
const expected = {
    rect: {color: '#112233', width: 7},
    ellipse: {color: '#445566', width: 9},
    pen: {color: '#778899', width: 37},
    mosaic: {width: 51, blockSize: 23},
    arrow: {color: '#aabbcc', width: 11, arrow: false},
    text: {color: '#123456', fontSize: 53},
};

if (ARGV.length === 0) {
    // Each stage is a new process; no test touches the user's dconf database.
    const root = `${GLib.getenv('PI_SCRATCH_DIR') || GLib.get_tmp_dir()}/settings-${GLib.uuid_string_random()}`;
    GLib.mkdir_with_parents(root, 0o700);
    for (const stage of ['defaults', 'write', 'read', 'validate', 'migrate', 'migration-once']) {
        const launcher = new Gio.SubprocessLauncher({flags: Gio.SubprocessFlags.NONE});
        launcher.setenv('GSETTINGS_BACKEND', 'keyfile', true);
        launcher.setenv('XDG_CONFIG_HOME', stage.startsWith('migra') ? `${root}/migration` : root, true);
        const child = launcher.spawnv(['gjs', '-m', Gio.File.new_for_uri(import.meta.url).get_path(), stage]);
        child.wait_check(null);
    }
    print('PASS tool settings survive process restarts with isolated storage');
} else {
    if (ARGV[0] === 'migrate') {
        const directory = `${GLib.get_user_config_dir()}/glib-2.0/settings`;
        GLib.mkdir_with_parents(directory, 0o700);
        GLib.file_set_contents(`${directory}/keyfile`,
            "[io/github/screenshot_mark/editor]\npen-width=37\npen-color='#778899'\narrow-heads=false\n" +
            "rect-color='invalid'\ntext-font-size=999\nellipse-width='wrong-type'\n" +
            "[org/gnome/shell/extensions/screenshot-mark/editor]\npen-color='#abcdef'\n");
    }
    const store = new ToolSettings();
    if (ARGV[0] === 'defaults') {
        assert(store.read('rect').width === 4 && store.read('pen').width === 4, 'default widths changed');
        assert(store.read('mosaic').width === 24 && store.read('mosaic').blockSize === 16, 'mosaic defaults changed');
        assert(store.read('arrow').arrow === true && store.read('text').fontSize === 28, 'arrow/text defaults changed');
        for (const type of ['rect', 'ellipse', 'pen', 'arrow', 'text'])
            assert(store.read(type).color === '#ff3b30', `${type} default color changed`);
    } else if (ARGV[0] === 'write') {
        for (const [type, properties] of Object.entries(expected)) {
            for (const [property, value] of Object.entries(properties))
                assert(store.write(type, property, value), `failed to save ${type}.${property}`);
        }
        Gio.Settings.sync();
    } else if (ARGV[0] === 'read') {
        for (const [type, properties] of Object.entries(expected)) {
            const restored = store.read(type);
            for (const [property, value] of Object.entries(properties))
                assert(restored[property] === value, `${type}.${property} was not restored`);
        }
        // An older window changes one property after another window changes a
        // different one. Neither update should replace the other window's value.
        const other = new ToolSettings();
        store.read('pen');
        other.write('pen', 'color', '#abcdef');
        store.write('pen', 'width', 42);
        assert(new ToolSettings().read('pen').color === '#abcdef', 'older window overwrote another property');
        assert(new ToolSettings().read('pen').width === 42, 'width update lost');
    } else if (ARGV[0] === 'validate') {
        store.settings.set_string('rect-color', 'invalid-color');
        assert(store.read('rect').color === '#ff3b30', 'invalid stored color did not fall back');
        let rejected = false;
        try { store.write('rect', 'color', 'invalid-color'); } catch { rejected = true; }
        assert(rejected, 'invalid color was accepted');
        for (const [key, value] of [['rect-width', 0], ['mosaic-block-size', 129], ['text-font-size', 257]])
            assert(!store.settings.settings_schema.get_key(key).range_check(new GLib.Variant('i', value)),
                `${key} does not enforce its range`);
    } else if (ARGV[0] === 'migrate') {
        assert(store.read('pen').width === 37, 'legacy width was not migrated');
        assert(store.read('pen').color === '#abcdef', 'migration overwrote a new setting');
        assert(store.read('arrow').arrow === false, 'legacy boolean was not migrated');
        assert(store.read('rect').color === '#ff3b30', 'invalid legacy color was migrated');
        assert(store.read('text').fontSize === 28, 'out-of-range legacy size was migrated');
        assert(store.read('ellipse').width === 4, 'wrong-type legacy value was migrated');
        assert(store.settings.get_boolean('legacy-settings-migrated'), 'migration marker was not set');
        store.settings.reset('pen-width');
        Gio.Settings.sync();
    } else if (ARGV[0] === 'migration-once') {
        assert(store.read('pen').width === 4, 'legacy value was imported again after reset');
        assert(store.read('pen').color === '#abcdef', 'new value did not persist after migration');
        assert(store.read('arrow').arrow === false, 'migrated value did not persist');
    }
    print(`PASS tool settings ${ARGV[0]}`);
}
