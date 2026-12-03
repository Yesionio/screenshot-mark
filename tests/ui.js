import Graphene from 'gi://Graphene';
// Runs against a real GTK display; all images stay in a temporary directory.
import Adw from 'gi://Adw?version=1';
import Gtk from 'gi://Gtk?version=4.0';
import Gdk from 'gi://Gdk?version=4.0';
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import System from 'system';
import {AnnotationDocument} from '../editor/document.js';
import {createEditorWindow} from '../editor/window.js';
import {textBounds, renderDocument} from '../editor/render.js';
import {_, format} from '../i18n.js';

// Keep UI tests from reading or overwriting the user's remembered tool settings.
GLib.setenv('GSETTINGS_BACKEND', 'memory', true);

const tempParent = GLib.getenv('PI_SCRATCH_DIR') || GLib.get_tmp_dir();
const root = `${tempParent}/screenshot-mark-ui-${GLib.uuid_string_random()}`;
Gio.File.new_for_path(root).make_directory(null);
const path = `${root}/界面测试.png`;
const pixbuf = GdkPixbuf.Pixbuf.new(GdkPixbuf.Colorspace.RGB, true, 8, 640, 480);
pixbuf.fill(0xf2f4f8ff);
pixbuf.savev(path, 'png', [], []);
const application = new Adw.Application({application_id: 'io.github.screenshot_mark.UiTest',
    flags: Gio.ApplicationFlags.NON_UNIQUE});
const delay = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
    resolve(); return GLib.SOURCE_REMOVE;
}));
const assert = (value, message) => { if (!value) throw new Error(message); };
let exitStatus = 0;
let window;
function dialog() {
    return Gtk.Window.list_toplevels().find(w => w instanceof Adw.MessageDialog);
}
application.connect('activate', () => {
    (async () => {
        const doc = new AnnotationDocument(path);
        window = createEditorWindow(application, doc);
        window.present();
        await delay(250);
        assert(window.get_mapped() && !window.canvas.renderError, 'window failed to draw');
        assert(window._toolButtons.size === 6 && !window._toolButtons.has('line'), 'unexpected tool count');
        print('PASS GTK window, toolbar and first canvas render');
        assert(!window.decorated, 'window still has decorations');
        assert(window.scroller.get_width() === window._viewport.get_width() &&
            window.scroller.get_height() === window._viewport.get_height(), 'toolbar consumes image space');
        assert(Math.abs(window.scroller.get_width() / window.scroller.get_height() - 640 / 480) < 0.02,
            'initial window does not follow image aspect ratio');
        assert(window._scrims.length === 2 && window._scrims.every(scrim =>
            !scrim.can_target && !window._viewport.get_measure_overlay(scrim)),
        'gradient overlays intercept input or consume image space');
        assert(window._titleLabel.label === '界面测试.png', 'filename missing from title row');
        assert(window.title === format(_('%s — Screenshot Mark'), '界面测试.png'), 'window title was not translated');
        assert(window._toolButtons.get('text').tooltip_text === format(_('%s (%s)'), _('Text'), 'T'),
            'tool tooltip was not translated');
        assert(window._textEntry.placeholder_text === _('Enter text'), 'text placeholder was not translated');
        const preview = new Gtk.Snapshot();
        const previewWidth = window._viewport.get_width();
        const previewHeight = window._viewport.get_height();
        Gtk.WidgetPaintable.new(window._viewport).snapshot(preview, previewWidth, previewHeight);
        const previewBounds = new Graphene.Rect();
        previewBounds.init(0, 0, previewWidth, previewHeight);
        const previewTexture = window.get_renderer().render_texture(preview.to_node(), previewBounds);
        const previewPixels = Gdk.pixbuf_get_from_texture(previewTexture);
        const pixels = previewPixels.get_pixels();
        const red = y => pixels[Math.floor(y) * previewPixels.rowstride + 2 * previewPixels.n_channels];
        const centerRed = red(previewHeight / 2);
        assert(centerRed > 230 && red(2) < centerRed - 50 &&
            red(previewHeight - 3) < centerRed - 50,
        'gradient scrims did not render or darkened the image center');
        print('PASS rendered edge gradients preserve image center');
        const theme = Gtk.IconTheme.get_for_display(window.get_display());
        assert([...window._toolButtons.keys()].join(',') === 'rect,ellipse,pen,mosaic,arrow,text',
            'toolbar should contain the six supported tools');
        for (const [type, button] of window._toolButtons) {
            assert(button instanceof Gtk.Button && button.icon_name,
                `${type} is not an icon-only button`);
            assert(theme.has_icon(button.icon_name), `missing icon: ${button.icon_name}`);
            assert(button.icon_name === `mark-${type}-symbolic`, `${type} uses an unrelated icon`);
            const icon = theme.lookup_icon(button.icon_name, [], 16, 1, Gtk.TextDirection.NONE, 0);
            assert(icon.get_file()?.get_basename() === `${button.icon_name}.svg` &&
                icon.get_file().query_exists(null), `${type} SVG did not load`);
            const snapshot = new Gtk.Snapshot();
            icon.snapshot(snapshot, 16, 16);
            const bounds = new Graphene.Rect();
            bounds.init(0, 0, 16, 16);
            const texture = window.get_renderer().render_texture(snapshot.to_node(), bounds);
            const raster = Gdk.pixbuf_get_from_texture(texture);
            const data = raster.get_pixels();
            const alpha = (x, y) => data[y * raster.rowstride + x * raster.n_channels + 3];
            assert(raster.width === 16 && raster.height === 16, `${type} icon was clipped`);
            if (type === 'rect' || type === 'ellipse') {
                assert(alpha(8, 8) === 0 && alpha(8, 2) > 100,
                    `${type} icon is not hollow`);
            }
            if (type === 'pen')
                assert(alpha(7, 8) < 100 && alpha(5, 6) > 100, 'pen outline did not render');
            if (type === 'arrow' || type === 'line')
                assert(alpha(3, 12) > 100 && alpha(12, 3) > 100, `${type} line is incomplete`);
            if (type === 'text')
                assert(alpha(3, 2) > 100 && alpha(8, 8) > 100 && alpha(6, 13) > 100,
                    'text icon is incomplete');
            button.emit('clicked');
            assert(window.canvas.settings.type === type && button.has_css_class('selected'), 'tool selection');
            assert(window._properties.get_visible_child_name() === type,
                `${type} property panel did not switch`);
            const panel = window._properties.get_visible_child();
            assert(panel.get_first_child().get_first_child().label ===
                (type === 'mosaic' ? _('Brush Size') : _('Color')), `${type} property controls are incorrect`);
        }
        const penBox = window._properties.get_child_by_name('pen');
        let row = penBox.get_first_child();
        let widthControl;
        while (row) {
            if (row instanceof Gtk.Box && row.get_last_child() instanceof Gtk.SpinButton)
                widthControl = row.get_last_child();
            row = row.get_next_sibling();
        }
        widthControl.value = 19;
        window.selectTool('rect');
        assert(window.canvas.settings.width === 4, 'pen width leaked into rectangle');
        window.selectTool('pen');
        assert(window.canvas.settings.width === 19, 'pen properties did not persist');
        window.selectTool('mosaic');
        const mosaicBox = window._properties.get_visible_child();
        mosaicBox.get_last_child().get_last_child().value = 32;
        window.selectTool('text');
        const textBox = window._properties.get_visible_child();
        textBox.get_last_child().get_last_child().value = 42;
        const color = textBox.get_first_child().get_last_child();
        const rgba = new Gdk.RGBA();
        rgba.parse('#123456');
        color.set_rgba(rgba);
        color.emit('color-set');
        window.selectTool('mosaic');
        assert(window.canvas.settings.blockSize === 32, 'mosaic block size did not persist');
        window.selectTool('text');
        assert(window.canvas.settings.fontSize === 42 && window.canvas.settings.color === '#123456',
            'text properties did not persist');
        await delay(35);
        const [, toolsBounds] = window._toolsContainer.get_parent().compute_bounds(window._viewport);
        const [, propertiesBounds] = window._properties.get_parent().compute_bounds(window._viewport);
        assert(propertiesBounds.get_x() >= toolsBounds.get_x() + toolsBounds.get_width() + 10,
            'properties are not separated to the right of tools');
        print('PASS icon buttons, separate right property panel, color and independent tool settings');
        window.setZoom(0.5);
        const canvas = window.canvas;
        const gesture = {get_current_event_state: () => 0};
        for (const type of ['ellipse', 'rect', 'ellipse', 'rect', 'ellipse', 'rect']) {
            window._toolButtons.get(type).emit('clicked');
            canvas._begin(gesture, 30, 30);
            canvas._update(gesture, 60, 50);
            canvas._finish();
            assert(doc.operations.at(-1).type === type,
                `switching to ${type} drew ${doc.operations.at(-1).type}`);
            assert([...window._toolSettings].every(([name, settings]) => settings.type === name),
                'switching tools mutated another tool’s saved type');
        }
        print('PASS repeated circle/rectangle button switches draw the selected shape');
        for (const type of ['rect', 'ellipse', 'pen', 'mosaic', 'arrow']) {
            window._toolButtons.get(type).emit('clicked');
            canvas._begin(gesture, 30, 30);
            canvas._update(gesture, 60, 50);
            canvas._finish();
            const op = doc.operations.at(-1);
            assert(op.type === type && op.x1 === 60 && op.y1 === 60 && op.x2 === 180,
                `${type} canvas coordinate mapping`);
            if (type === 'mosaic')
                assert(op.points.length === 2 && op.points[1].x === 180,
                    'mosaic did not record brush points');
            await delay(20);
        }
        assert(!canvas.renderError, 'drawing failed');
        window._toolButtons.get('arrow').emit('clicked');
        const arrowToggle = window._properties.get_visible_child().get_last_child().get_last_child();
        assert(arrowToggle instanceof Gtk.Switch && arrowToggle.active && canvas.settings.arrow,
            'arrow property is not enabled by default');
        assert(doc.operations.at(-1).arrow === true, 'default stroke did not retain arrow property');
        arrowToggle.active = false;
        window.selectTool('rect');
        window.selectTool('arrow');
        assert(!arrowToggle.active && canvas.settings.arrow === false,
            'arrow property did not persist across tool switches');
        const restoredWindow = createEditorWindow(application, new AnnotationDocument(path));
        restoredWindow.present();
        await delay(50);
        assert(restoredWindow._toolSettings.get('pen').width === 19 &&
            restoredWindow._toolSettings.get('rect').width === 4 &&
            restoredWindow._toolSettings.get('mosaic').blockSize === 32 &&
            restoredWindow._toolSettings.get('text').fontSize === 42 &&
            restoredWindow._toolSettings.get('text').color === '#123456' &&
            restoredWindow._toolSettings.get('arrow').arrow === false,
        'new window did not restore independent tool settings');
        const rememberedText = window._settingsStore.read('text');
        window._selectTextProperties({color: '#abcdef', fontSize: 17});
        assert(JSON.stringify(window._settingsStore.read('text')) === JSON.stringify(rememberedText),
            'selecting existing text overwrote remembered defaults');
        window._selectTextProperties(rememberedText);
        restoredWindow.destroy();
        print('PASS new windows restore tool settings; selecting old text preserves defaults');
        canvas._begin(gesture, 30, 30);
        canvas._update(gesture, 60, 50);
        canvas._finish();
        const plainLine = doc.operations.at(-1);
        assert(plainLine.type === 'arrow' && plainLine.arrow === false,
            'disabling arrows did not produce a plain line');
        arrowToggle.active = true;
        canvas._begin(gesture, 30, 30);
        canvas._update(gesture, 60, 50);
        canvas._finish();
        assert(doc.operations.at(-1).arrow === true && plainLine.arrow === false,
            'toggling arrows changed an existing stroke or failed to restore arrows');
        print('PASS merged line tool defaults to arrows and retains the toggle independently of old strokes');
        canvas.setTool('mosaic');
        const brushCount = doc.operations.length;
        canvas._begin(gesture, 40, 40);
        canvas._update(gesture, 20, 0);
        canvas._update(gesture, 20, 30);
        canvas._finish();
        assert(doc.operations.at(-1).points.length === 3, 'mosaic lost bent stroke');
        canvas._begin(gesture, 40, 40);
        canvas._finish();
        assert(doc.operations.length === brushCount + 2 && doc.operations.at(-1).points.length === 1,
            'mosaic single click was discarded');
        canvas.setTool('ellipse');
        const shift = {get_current_event_state: () => Gdk.ModifierType.SHIFT_MASK};
        canvas._begin(shift, 25, 25);
        canvas._update(shift, 80, 30);
        canvas._finish();
        const circle = doc.operations.at(-1);
        assert(circle.x2 - circle.x1 === circle.y2 - circle.y1, 'Shift constraint failed');
        print('PASS five drag tools, zoom coordinates and Shift circle constraint');
        window.selectTool('text');
        const beforeText = doc.operations.length;
        canvas._begin(gesture, 20, 20);
        assert(window._textEntry.visible && !dialog(), 'inline input missing or modal dialog opened');
        assert(canvas.textSession?.editing, 'text did not enter editing state');
        window._textEntry.text = '中文标注测试';
        assert(canvas.textSession.op.text === '中文标注测试' && doc.operations.length === beforeText,
            'live preview missing or typing committed history');
        const textDraft = {...canvas.textSession.op};
        const previewSurface = renderDocument(doc, textDraft);
        const draftPixels = Gdk.pixbuf_get_from_surface(previewSurface, 0, 0, 640, 480).get_pixels();
        const draftCopy = Array.from(draftPixels);
        previewSurface.finish();
        await delay(50);
        assert(!canvas.renderError && window._textEntry.get_mapped(), 'inline text preview failed');
        const [, entryBounds] = window._textEntry.compute_bounds(canvas);
        assert(Math.abs(entryBounds.get_x() - textDraft.x1 * canvas.scale) < 1 &&
            Math.abs(entryBounds.get_y() - textDraft.y1 * canvas.scale) < 1,
            'inline input is not anchored to image coordinates');
        window._textEntry.emit('activate');
        assert(doc.operations.at(-1).text === '中文标注测试' && !window._textEntry.visible,
            'Chinese text not committed or editor remained visible');
        const committedSurface = renderDocument(doc);
        assert(JSON.stringify(Array.from(Gdk.pixbuf_get_from_surface(committedSurface, 0, 0, 640, 480)
            .get_pixels())) === JSON.stringify(draftCopy), 'preview/export mismatch');
        committedSurface.finish();
        const textIndex = doc.operations.length - 1;
        const originalText = {...doc.operations[textIndex]};
        const dragX = (originalText.x1 + 4) * canvas.scale;
        const dragY = (originalText.y1 + 4) * canvas.scale;
        canvas._begin(gesture, dragX, dragY);
        canvas._update(gesture, 30, 25);
        assert(doc.operations[textIndex].x1 === originalText.x1, 'drag mutated committed history');
        canvas._finish();
        assert(doc.operations.length === beforeText + 1 &&
            doc.operations[textIndex].x1 === originalText.x1 + 60 &&
            doc.operations[textIndex].y1 === originalText.y1 + 50, 'scaled text movement failed');
        window.lookup_action('undo').activate(null);
        assert(doc.operations[textIndex].x1 === originalText.x1, 'move undo failed');
        window.lookup_action('redo').activate(null);
        assert(doc.operations[textIndex].x1 === originalText.x1 + 60, 'move redo failed');
        canvas.editText(textIndex);
        assert(window._textEntry.text === originalText.text, 'reediting did not restore content');
        window._textEntry.text = '修改后的中文';
        const fontControl = textBox.get_last_child().get_last_child();
        fontControl.value = 30;
        assert(canvas.textSession.op.fontSize === 30, 'font change did not update live text');
        window._textEntry.emit('activate');
        assert(doc.operations[textIndex].text === '修改后的中文' &&
            doc.operations[textIndex].fontSize === 30 && doc.operations.length === beforeText + 1,
            'edit duplicated text or lost properties');
        window.lookup_action('undo').activate(null);
        assert(doc.operations[textIndex].text === originalText.text &&
            doc.operations[textIndex].fontSize === originalText.fontSize, 'edit did not undo in one step');
        window.lookup_action('redo').activate(null);
        canvas.editText(textIndex);
        window._textEntry.text = '取消的修改';
        const nativeText = window._textEntry.get_first_child();
        nativeText.emit('insert-at-cursor', '尾');
        const typedText = window._textEntry.text;
        const typingRevision = doc.revision;
        window.lookup_action('undo').activate(null);
        assert(canvas.textSession?.editing && window._textEntry.text !== typedText &&
            doc.revision === typingRevision, 'text undo changed document or left edit mode');
        window.lookup_action('redo').activate(null);
        assert(window._textEntry.text === typedText && doc.revision === typingRevision,
            'text redo did not stay inside input');
        canvas.cancelDraft();
        assert(doc.operations[textIndex].text === '修改后的中文' && !window._textEntry.visible,
            'cancelled edit changed original text');
        print('PASS inline Chinese preview, scaled text movement, reediting and undo/redo');

        const emptyRevision = doc.revision;
        canvas.editText(-1, {x: 400, y: 300});
        window._textEntry.emit('activate');
        canvas.editText(-1, {x: 400, y: 300});
        window._textEntry.text = '   \t ';
        window._textEntry.emit('activate');
        canvas.editText(textIndex);
        window._textEntry.text = '   ';
        window._textEntry.emit('activate');
        assert(doc.revision === emptyRevision && doc.operations.length === beforeText + 1 &&
            doc.operations[textIndex].text === '修改后的中文', 'empty input changed document/history');
        print('PASS empty and whitespace input create no history and preserve existing text');

        canvas.editText(-1, {x: 639, y: 479});
        window._textEntry.text = '边缘文字';
        const edge = textBounds(canvas.textSession.op);
        assert(edge.x >= 0 && edge.y >= 0 && edge.x + edge.width <= 640 &&
            edge.y + edge.height <= 480 && !canvas.textSession.overflow, 'edge text was clipped');
        window._textEntry.emit('activate');
        const edgeIndex = doc.operations.length - 1;
        const edgeOp = {...doc.operations[edgeIndex]};
        canvas._begin(gesture, (edgeOp.x1 + 3) * canvas.scale, (edgeOp.y1 + 3) * canvas.scale);
        canvas._update(gesture, 400, 400);
        canvas._finish();
        const movedEdge = textBounds(doc.operations[edgeIndex]);
        assert(movedEdge.x + movedEdge.width <= 640 && movedEdge.y + movedEdge.height <= 480,
            'drag allowed text outside image');
        canvas.editText(edgeIndex);
        window._textEntry.text = '超长文字'.repeat(40);
        const overflowRevision = doc.revision;
        window._textEntry.emit('activate');
        assert(canvas.textSession?.overflow && window._textEntry.visible &&
            window._textHint.label === _('Text exceeds the image; use a smaller font or less text') && doc.revision === overflowRevision,
            'oversized text was silently committed');
        canvas._begin(gesture, 200, 150);
        assert(window.get_focus() === window._textEntry.get_first_child(),
            'failed overflowing commit lost input focus');
        let overflowSaved = true;
        window.save(false, success => { overflowSaved = success; });
        window.selectTool('pen');
        assert(!overflowSaved && canvas.settings.type === 'text' && canvas.textSession?.overflow,
            'save/tool switch discarded overflowing text');
        window._textEntry.text = 'A';
        fontControl.value = 256;
        window._textEntry.text = '多行\n高度\n测试';
        assert(canvas.textSession.overflow, 'vertical overflow not detected');
        fontControl.value = 24;
        window._textEntry.text = '修正';
        assert(!canvas.textSession.overflow, 'overflow warning did not clear');
        window._textEntry.emit('activate');
        assert(doc.operations[edgeIndex].text === '修正', 'corrected overflow could not commit');
        canvas.editText(textIndex);
        window._textEntry.text = '缩放保留输入';
        window.setZoom(0.75);
        assert(canvas.textSession?.op.text === '缩放保留输入' && window._textEntry.visible,
            'zoom discarded active text');
        canvas.cancelDraft();
        canvas.editText(textIndex);
        window._textEntry.text = '切换工具提交';
        window.selectTool('rect');
        assert(!canvas.textSession && doc.operations[textIndex].text === '切换工具提交',
            'tool switch lost active text');
        print('PASS edge fitting, drag bounds, overflow blocking/recovery and zoom/tool transitions');
        window.selectTool('text');
        canvas.editText(textIndex, undefined, false);
        canvas.commitText();
        fontControl.value = 256;
        assert(canvas.textSession?.overflow && !canvas.textSession.editing,
            'selected text style did not preview overflow');
        assert(canvas.editText(textIndex) && canvas.textSession.editing && window._textEntry.visible,
            'overflowing style could not reopen inline input');
        window._textEntry.text = '短';
        fontControl.value = 24;
        assert(canvas.commitText(), 'shortening overflowing styled text did not recover');
        print('PASS native text undo/redo and focus/reediting after overflow');
        const beforeUndo = JSON.stringify(doc.operations);
        window.lookup_action('undo').activate(null);
        assert(JSON.stringify(doc.operations) !== beforeUndo, 'undo action failed');
        window.lookup_action('redo').activate(null);
        assert(JSON.stringify(doc.operations) === beforeUndo, 'redo action failed');
        window.save();
        assert(!doc.dirty && !dialog(), 'save action failed');
        window.selectTool('text');
        const cleanRevision = doc.revision;
        canvas.editText(-1, {x: 400, y: 200});
        window._textEntry.text = '  ';
        window._textEntry.emit('activate');
        assert(!doc.dirty && doc.revision === cleanRevision, 'empty input dirtied a saved document');
        canvas.editText(textIndex);
        window._textEntry.text = '保存当前输入';
        window.save();
        assert(!doc.dirty && !canvas.textSession && doc.operations[textIndex].text === '保存当前输入',
            'save lost active inline text');
        const output = GdkPixbuf.Pixbuf.new_from_file(path);
        assert(output.width === 640 && output.height === 480, 'saved image size changed');
        print('PASS window undo/redo and overwrite save');
        window.save(true);
        // Let the native chooser finish exporting its Wayland parent handle
        // before simulating a response (a real user cannot click it earlier).
        await delay(350);
        assert(window._chooser instanceof Gtk.FileChooserNative, 'save-as chooser missing');
        assert(window._chooser.get_current_name() === format(_('%s-annotated.png'), '界面测试'),
            'save-as filename was not translated');
        window._chooser.emit('response', Gtk.ResponseType.CANCEL);
        assert(!window._chooser && doc.path === path, 'save-as cancellation changed target');
        await delay(100);
        print('PASS Save As chooser opens and cancels without changing document');
        doc.add({type: 'line', x1: 1, y1: 1, x2: 100, y2: 100, width: 3, color: '#ff0000'});
        canvas.changed();
        assert(window._titleLabel.label.startsWith('● '), 'title does not reflect unsaved edits');
        window._closeButton.emit('clicked');
        assert(window._closeDialog, 'dirty close did not prompt');
        window._closeDialog.response('cancel');
        assert(!window._closeDialog && window.get_visible() && doc.dirty, 'cancel close lost edits');
        print('PASS dirty-close cancellation preserves edits');
        Gio.File.new_for_path(path).replace_contents('external change', null, false, Gio.FileCreateFlags.NONE, null);
        window.save();
        assert(dialog()?.heading === _('The Original File Was Modified by Another Application'), 'external conflict dialog missing');
        dialog().response('cancel');
        assert(doc.dirty, 'cancel overwrite cleared edits');
        window.save();
        dialog().response('overwrite');
        assert(!doc.dirty && !dialog(), 'explicit conflict overwrite failed');
        print('PASS external change warning, cancellation and explicit overwrite');
        window.fit();
        await delay(60);
        assert(!canvas.renderError && canvas.scale > 0, 'fit render failed');
        for (const [width, height] of [[200, 120], [2400, 1600], [400, 900]]) {
            const imagePath = `${root}/${width}x${height}.png`;
            const image = GdkPixbuf.Pixbuf.new(GdkPixbuf.Colorspace.RGB, false, 8, width, height);
            image.fill(0xeeeeeeff);
            image.savev(imagePath, 'png', [], []);
            const sample = createEditorWindow(application, new AnnotationDocument(imagePath));
            sample.present();
            await delay(180);
            const w = sample.scroller.get_width();
            const h = sample.scroller.get_height();
            assert(Math.abs(w / h - width / height) < 0.025,
                `${width}x${height} window aspect changed: ${w}x${h}`);
            assert(sample._toolbar.get_width() <= w && sample._footer.get_parent().get_width() <= w,
                `${width}x${height} floating controls overflow`);
            const [, toolbarBounds] = sample._toolbar.compute_bounds(sample._viewport);
            const [, closeBounds] = sample._closeButton.compute_bounds(sample._viewport);
            const [, titleBounds] = sample._titleHandle.compute_bounds(sample._viewport);
            const [, footerBounds] = sample._footer.compute_bounds(sample._viewport);
            assert(sample._closeButton.get_mapped() &&
                titleBounds.get_x() + titleBounds.get_width() <= closeBounds.get_x() &&
                toolbarBounds.get_y() >= closeBounds.get_y() + closeBounds.get_height(),
                `${width}x${height} close button overlaps title or tools`);
            assert(toolbarBounds.get_y() + toolbarBounds.get_height() <= footerBounds.get_y(),
                `${width}x${height} top and bottom controls overlap`);
            const toolsScroll = sample._toolsContainer.get_parent();
            const propertiesScroll = sample._properties.get_parent();
            const [, left] = toolsScroll.compute_bounds(sample._viewport);
            const [, right] = propertiesScroll.compute_bounds(sample._viewport);
            assert(toolsScroll.get_width() > 0 && propertiesScroll.get_width() > 0 &&
                right.get_x() >= left.get_x() + left.get_width() + 10 &&
                right.get_x() + right.get_width() <= w,
                `${width}x${height} tool and property containers overlap or overflow`);
            sample.selectTool('text');
            sample.canvas.editText(-1, {x: width / 2, y: height / 2});
            sample._textEntry.text = 'A';
            sample.canvas.updateTextStyle('color', '#00ff00');
            canvas.editText(textIndex);
            canvas.updateTextStyle('color', '#ff0000');
            await delay(35);
            const sampleColor = sample._textEntry.get_first_child().get_style_context().get_color();
            const mainColor = window._textEntry.get_first_child().get_style_context().get_color();
            assert(sampleColor.green > 0.9 && sampleColor.red < 0.1 &&
                mainColor.red > 0.9 && mainColor.green < 0.1, 'inline styles leaked across windows');
            sample.canvas.cancelDraft();
            canvas.cancelDraft();
            if (width === 200) {
                for (const scroll of [toolsScroll, propertiesScroll]) {
                    const adjustment = scroll.get_hadjustment();
                    assert(adjustment.upper > adjustment.page_size, 'narrow container cannot scroll');
                    adjustment.value = adjustment.upper - adjustment.page_size;
                    assert(adjustment.value > 0, 'horizontal scrolling failed');
                }
            }
            if (width === 2400) {
                const widths = {};
                for (const type of ['rect', 'mosaic', 'text', 'pen', 'rect']) {
                    sample.selectTool(type);
                    await delay(60);
                    const [, natural] = sample._properties.measure(Gtk.Orientation.HORIZONTAL, -1);
                    const allocated = propertiesScroll.get_width();
                    assert(Math.abs(allocated - natural) <= 1,
                        `${type} properties retain empty space: ${allocated} vs ${natural}`);
                    widths[type] = allocated;
                }
                assert(new Set(Object.values(widths)).size > 1,
                    'properties do not resize for the active tool');
                const spin = sample._properties.get_visible_child().get_last_child().get_last_child();
                const padding = spin.get_first_child().get_style_context().get_padding();
                assert(padding.left >= 8 && padding.right >= 8, 'numeric input padding missing');
                print('PASS properties grow and shrink with active tool and numeric inputs have padding');
            }
            assert(!sample.canvas.renderError, 'sample render failed');
            sample.close();
        }
        print('PASS small, large and portrait images preserve window ratio and constrain floating controls');
        const deletePath = `${root}/待删除.png`;
        pixbuf.savev(deletePath, 'png', [], []);
        const deleteDoc = new AnnotationDocument(deletePath);
        const deleteWindow = createEditorWindow(application, deleteDoc);
        deleteWindow.present();
        await delay(100);
        deleteDoc.add({type: 'line', x1: 1, y1: 1, x2: 100, y2: 100, width: 3, color: '#ff0000'});
        deleteWindow.selectTool('text');
        deleteWindow.canvas.editText(-1, {x: 630, y: 470});
        deleteWindow._textEntry.text = '越界的文字草稿';
        const textSession = deleteWindow.canvas.textSession;
        const deleteFile = Gio.File.new_for_path(deletePath);
        const movedFile = Gio.File.new_for_path(`${root}/暂存.png`);
        deleteFile.move(movedFile, Gio.FileCopyFlags.NONE, null, null);
        const deleteButton = deleteWindow._footer.get_last_child();
        assert(deleteButton.icon_name === 'user-trash-symbolic' &&
            deleteButton.action_name === 'win.delete', 'footer delete button missing');
        deleteButton.emit('clicked');
        assert(dialog()?.heading === _('Delete Failed') && deleteWindow.get_visible() &&
            deleteDoc.dirty && deleteWindow.canvas.textSession === textSession &&
            deleteWindow._textEntry.text === '越界的文字草稿' && !deleteWindow._allowClose,
        'failed deletion lost the window, edits or text draft');
        dialog().response('ok');
        movedFile.move(deleteFile, Gio.FileCopyFlags.NONE, null, null);
        const trashName = `待删除-${GLib.uuid_string_random()}.png`;
        const savedAsPath = `${root}/${trashName}`;
        deleteDoc.save(savedAsPath);
        deleteDoc.add({type: 'line', x1: 2, y1: 2, x2: 50, y2: 50, width: 3, color: '#00ff00'});
        deleteButton.emit('clicked');
        assert(!deleteWindow.get_visible() && !deleteWindow._closeDialog && !dialog(),
            'successful deletion did not close directly with unsaved edits and overflowing text');
        assert(!Gio.File.new_for_path(savedAsPath).query_exists(null) && deleteFile.query_exists(null),
            'deletion after save-as removed the wrong image');
        const trashedFile = Gio.File.new_for_path(`${GLib.get_user_data_dir()}/Trash/files/${trashName}`);
        assert(trashedFile.query_exists(null), 'deleted screenshot was not moved to the trash');
        trashedFile.delete(null);
        Gio.File.new_for_path(`${GLib.get_user_data_dir()}/Trash/info/${trashName}.trashinfo`).delete(null);
        print('PASS footer deletion, failure preserves drafts, save-as target goes to trash and closes without prompting');
        window.close();
        application.quit();
    })().catch(error => {
        exitStatus = 1;
        console.error(`${error.message}\n${error.stack || error}`);
        for (const w of Gtk.Window.list_toplevels())
            w.destroy();
        application.quit();
    });
});
application.run([]);
const directory = Gio.File.new_for_path(root);
const children = directory.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
let child;
while ((child = children.next_file(null)))
    directory.get_child(child.get_name()).delete(null);
children.close(null);
directory.delete(null);
System.exit(exitStatus);
