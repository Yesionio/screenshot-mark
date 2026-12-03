// SPDX-License-Identifier: GPL-2.0-or-later
// The standalone editor cannot use GNOME Shell's Extension gettext helpers.
import Gettext from 'gettext';
import Gio from 'gi://Gio';
const {vprintf} = imports.format;

const domain = 'screenshot-mark';
const localeDir = Gio.File.new_for_uri(import.meta.url).get_parent().get_child('locale').get_path();
Gettext.bindtextdomain(domain, localeDir);
export const _ = Gettext.domain(domain).gettext;
export const format = (message, ...args) => vprintf(message, args);
