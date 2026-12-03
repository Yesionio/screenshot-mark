// SPDX-License-Identifier: GPL-2.0-or-later
// Run in separate processes with LANGUAGE/LC_ALL to exercise gettext selection.
import {_, format} from '../i18n.js';

const chinese = ARGV[0] === 'zh_CN';
const assert = (actual, expected) => {
    if (actual !== expected)
        throw new Error(`Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
};
assert(_('Annotate'), chinese ? '标注' : 'Annotate');
assert(_('Rectangle'), chinese ? '矩形' : 'Rectangle');
assert(_('Cancel'), chinese ? '取消' : 'Cancel');
assert(_('Could Not Open Image'), chinese ? '无法打开图片' : 'Could Not Open Image');
assert(format(_('%s (%s)'), _('Text'), 'T'), chinese ? '文字（T）' : 'Text (T)');
// User filenames can contain non-ASCII characters, spaces and printf tokens.
assert(format(_('%s-annotated.png'), '截图 100%s'),
    chinese ? '截图 100%s-标注.png' : '截图 100%s-annotated.png');
assert(_('Untranslated message'), 'Untranslated message');
print(`PASS gettext ${chinese ? 'Simplified Chinese' : 'English fallback'} and formatted messages`);
