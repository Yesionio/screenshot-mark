// SPDX-License-Identifier: GPL-2.0-or-later
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const PROPERTIES = {
    rect: ['color', 'width'],
    ellipse: ['color', 'width'],
    pen: ['color', 'width'],
    mosaic: ['width', 'blockSize'],
    arrow: ['color', 'width', 'arrow'],
    text: ['color', 'fontSize'],
};
const SUFFIXES = {color: 'color', width: 'width', blockSize: 'block-size', fontSize: 'font-size', arrow: 'heads'};
const colorIsValid = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);

export class ToolSettings {
    constructor() {
        const root = Gio.File.new_for_uri(import.meta.url).get_parent().get_parent();
        const [, metadataBytes] = root.get_child('metadata.json').load_contents(null);
        const metadata = JSON.parse(new TextDecoder().decode(metadataBytes));
        const directory = root.get_child('schemas').get_path();
        const source = Gio.SettingsSchemaSource.new_from_directory(directory,
            Gio.SettingsSchemaSource.get_default(), false);
        this.settings = new Gio.Settings({settings_schema: source.lookup(metadata['settings-schema'], false)});
        this._migrateLegacySettings();
    }

    _migrateLegacySettings() {
        if (this.settings.get_boolean('legacy-settings-migrated'))
            return;
        const legacy = new GLib.KeyFile();
        let group;
        try {
            const backend = GLib.getenv('GSETTINGS_BACKEND');
            if (backend === 'keyfile') {
                const path = GLib.build_filenamev([GLib.get_user_config_dir(), 'glib-2.0', 'settings', 'keyfile']);
                if (Gio.File.new_for_path(path).query_exists(null))
                    legacy.load_from_file(path, GLib.KeyFileFlags.NONE);
                group = 'io/github/screenshot_mark/editor';
            } else if (backend !== 'memory') {
                // The old fixed-path schema cannot read a different path. Read
                // its raw values once without shipping the noncompliant schema.
                const process = Gio.Subprocess.new(['dconf', 'dump', '/io/github/screenshot_mark/editor/'],
                    Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE);
                const [, output, stderr] = process.communicate_utf8(null, null);
                if (!process.get_successful())
                    throw new Error(stderr.trim() || 'Could not read legacy tool settings');
                if (output.trim())
                    legacy.load_from_data(output, new TextEncoder().encode(output).length, GLib.KeyFileFlags.NONE);
                group = '/';
            }
        } catch (error) {
            console.warn(`Screenshot Mark settings migration: ${error.message}`);
            return;
        }
        const schema = this.settings.settings_schema;
        if (group && legacy.has_group(group)) {
            const [keys] = legacy.get_keys(group);
            for (const [type, properties] of Object.entries(PROPERTIES)) {
                for (const property of properties) {
                    const key = `${type}-${SUFFIXES[property]}`;
                    if (!keys.includes(key) || this.settings.get_user_value(key) !== null)
                        continue;
                    let value;
                    try {
                        value = GLib.Variant.parse(schema.get_key(key).get_value_type(),
                            legacy.get_value(group, key), null, null);
                    } catch {
                        continue;
                    }
                    if (!schema.get_key(key).range_check(value) ||
                        (property === 'color' && !colorIsValid(value.deep_unpack())))
                        continue;
                    if (!this.settings.set_value(key, value))
                        return;
                }
            }
        }
        this.settings.set_boolean('legacy-settings-migrated', true);
    }

    read(type) {
        const values = {type};
        for (const property of PROPERTIES[type]) {
            const key = `${type}-${SUFFIXES[property]}`;
            const value = this.settings.get_value(key).deep_unpack();
            values[property] = property === 'color' && !colorIsValid(value) ?
                this.settings.get_default_value(key).deep_unpack() : value;
        }
        return values;
    }

    write(type, property, value) {
        if (!PROPERTIES[type]?.includes(property))
            throw new Error(`Unsupported tool setting: ${type}.${property}`);
        if (property === 'color' && !colorIsValid(value))
            throw new Error(`Invalid tool color: ${value}`);
        const key = `${type}-${SUFFIXES[property]}`;
        // Each property has its own key, so another editor's changes to other
        // tools or properties are preserved even when this window is older.
        const variantType = this.settings.get_default_value(key).get_type_string();
        return this.settings.set_value(key, new GLib.Variant(variantType, value));
    }
}
