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
        const directory = Gio.File.new_for_uri(import.meta.url).get_parent().get_parent()
            .get_child('schemas').get_path();
        const source = Gio.SettingsSchemaSource.new_from_directory(directory,
            Gio.SettingsSchemaSource.get_default(), false);
        this.settings = new Gio.Settings({settings_schema: source.lookup('io.github.screenshot_mark.Editor', false)});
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
