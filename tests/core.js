import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gdk from 'gi://Gdk?version=4.0';
import GdkPixbuf from 'gi://GdkPixbuf';
import {AnnotationDocument} from '../editor/document.js';
import {renderDocument, textBounds, fitText} from '../editor/render.js';
import {screenToImage, constrainedEndpoint, selectionBounds} from '../editor/geometry.js';

const root = `${GLib.getenv('PI_SCRATCH_DIR') || GLib.get_tmp_dir()}/screenshot-mark-tests-${GLib.uuid_string_random()}`;
Gio.File.new_for_path(root).make_directory(null);
let passed = 0;
function assert(value, message) { if (!value) throw new Error(message); }
function test(name, fn) { fn(); passed++; print(`PASS ${name}`); }
function equal(a, b, message) { assert(JSON.stringify(a) === JSON.stringify(b), message); }
function fixture(name = 'original.png') {
    const data = new Uint8Array(64 * 64 * 4);
    for (let y = 0; y < 64; y++) {
        for (let x = 0; x < 64; x++) {
            const i = (y * 64 + x) * 4;
            data[i] = x * 4;
            data[i + 1] = y * 4;
            data[i + 2] = (x % 2) * 255;
            data[i + 3] = x < 8 ? 0 : 255;
        }
    }
    const pixbuf = GdkPixbuf.Pixbuf.new_from_bytes(new GLib.Bytes(data),
        GdkPixbuf.Colorspace.RGB, true, 8, 64, 64, 64 * 4);
    const path = GLib.build_filenamev([root, name]);
    pixbuf.savev(path, 'png', [], []);
    return path;
}
function rendered(doc, draft = null) {
    const surface = renderDocument(doc, draft);
    const pixbuf = Gdk.pixbuf_get_from_surface(surface, 0, 0, doc.width, doc.height);
    surface.finish();
    return pixbuf;
}
function pixel(pixbuf, x, y) {
    const offset = y * pixbuf.rowstride + x * pixbuf.n_channels;
    return Array.from(pixbuf.get_pixels().slice(offset, offset + pixbuf.n_channels));
}
const rectangle = {type: 'rect', color: '#ff0000', width: 4, x1: 12, y1: 12, x2: 50, y2: 50};
try {
    test('scaled coordinates, square constraint and clipped reverse selection', () => {
        equal(screenToImage(100, 80, 2, 20, 10), {x: 40, y: 35}, 'coordinate transform');
        equal(constrainedEndpoint(20, 20, 10, 50, true), {x: -10, y: 50}, 'shift square');
        equal(selectionBounds({x1: 80, y1: 30, x2: -8, y2: -1}, 64, 64),
            {x: 0, y: 0, width: 64, height: 30}, 'clipped selection');
    });
    test('history, deep copy, branching and saved-state tracking', () => {
        const doc = new AnnotationDocument(fixture());
        const op = {...rectangle};
        doc.add(op);
        op.x1 = 0;
        assert(doc.operations[0].x1 === 12 && doc.dirty, 'copy and dirty');
        doc.undo();
        assert(!doc.dirty && doc.canRedo, 'undo to original');
        doc.redo();
        doc.save();
        assert(!doc.dirty, 'clean after save');
        doc.undo();
        assert(doc.dirty, 'undo saved operation is dirty');
        doc.redo();
        assert(!doc.dirty, 'redo saved operation is clean');
        doc.undo();
        doc.add({...rectangle, color: '#000000'});
        assert(!doc.canRedo, 'branch discards redo');
    });
    test('all supported operation types change exported pixels; draft does not change history', () => {
        const tools = ['rect', 'ellipse', 'pen', 'mosaic', 'arrow', 'line', 'text'];
        for (const type of tools) {
            const doc = new AnnotationDocument(fixture(`${type}.png`));
            const op = {...rectangle, type, x1: 16, y1: 16, x2: 48, y2: 48,
                text: '中文 A', fontSize: 22, blockSize: 12,
                points: [{x: 15, y: 25}, {x: 50, y: 35}]};
            const before = Array.from(rendered(doc).get_pixels());
            const preview = Array.from(rendered(doc, op).get_pixels());
            assert(doc.operations.length === 0 && !doc.dirty, 'draft modified history');
            doc.add(op);
            const after = Array.from(rendered(doc).get_pixels());
            assert(before.some((v, i) => v !== after[i]), `${type} drew nothing`);
            equal(after, preview, `${type} preview differs from committed output`);
        }
    });
    test('arrow property controls heads in previews, exports and undo/redo', () => {
        const doc = new AnnotationDocument(fixture('arrow-toggle.png'));
        const base = {type: 'arrow', color: '#ff0000', width: 4, x1: 16, y1: 32, x2: 52, y2: 32};
        const before = rendered(doc);
        const plainPreview = rendered(doc, {...base, arrow: false});
        const arrowPreview = rendered(doc, {...base, arrow: true});
        equal(pixel(plainPreview, 40, 39), pixel(before, 40, 39), 'plain line has an arrowhead');
        equal(pixel(arrowPreview, 40, 39).slice(0, 3), [255, 0, 0], 'arrowhead missing');
        equal(pixel(plainPreview, 32, 32).slice(0, 3), [255, 0, 0], 'plain line shaft missing');
        doc.add({...base, arrow: false});
        const plainOutput = Array.from(rendered(doc).get_pixels());
        equal(plainOutput, Array.from(plainPreview.get_pixels()), 'plain preview/export mismatch');
        doc.undo();
        doc.add({...base, arrow: true});
        equal(Array.from(rendered(doc).get_pixels()), Array.from(arrowPreview.get_pixels()),
            'arrow preview/export mismatch');
        doc.undo();
        doc.redo();
        equal(pixel(rendered(doc), 40, 39), pixel(arrowPreview, 40, 39), 'redo lost arrowhead');
    });
    test('mosaic blocks pixels, preserves outside and follows drawing order', () => {
        const doc = new AnnotationDocument(fixture('mosaic-order.png'));
        const before = rendered(doc);
        doc.add({type: 'mosaic', width: 32, blockSize: 16,
            points: [{x: 24, y: 24}]});
        const after = rendered(doc);
        equal(pixel(after, 18, 18), pixel(after, 25, 25), 'not pixelated');
        equal(pixel(before, 55, 55), pixel(after, 55, 55), 'outside changed');
        doc.add({type: 'pen', color: '#000000', width: 16, points: [{x: 24, y: 24}]});
        equal(pixel(rendered(doc), 24, 24).slice(0, 3), [0, 0, 0], 'overlay not applied after mosaic');
    });
    test('mosaic follows bent strokes, supports clicks and clips at image edges', () => {
        const doc = new AnnotationDocument(fixture('mosaic-brush.png'));
        const before = rendered(doc);
        doc.add({type: 'mosaic', width: 10, blockSize: 8,
            points: [{x: 16, y: 16}, {x: 48, y: 16}, {x: 48, y: 48}]});
        const after = rendered(doc);
        for (const [x, y] of [[16, 16], [30, 16], [48, 30], [48, 48]])
            assert(JSON.stringify(pixel(before, x, y)) !== JSON.stringify(pixel(after, x, y)),
                `stroke missing at ${x},${y}`);
        for (const [x, y] of [[24, 32], [32, 32], [10, 48], [54, 30]])
            equal(pixel(before, x, y), pixel(after, x, y), `outside brush changed at ${x},${y}`);
        doc.add({type: 'mosaic', width: 16, blockSize: 8, points: [{x: 64, y: 0}]});
        const edge = rendered(doc);
        equal(pixel(edge, 0, 0), pixel(before, 0, 0), 'outside alpha changed');
        assert(pixel(edge, 63, 1)[3] === 255, 'edge alpha lost');
        doc.undo();
        equal(Array.from(rendered(doc).get_pixels()), Array.from(after.get_pixels()), 'brush undo failed');
    });
    test('text bounds fit all image edges and detect oversized content', () => {
        const base = {type: 'text', text: '中文 A', fontSize: 14, color: '#123456',
            x1: 63, y1: 63, x2: 63, y2: 63};
        for (const [x1, y1] of [[63, 63], [-20, -10], [0, 63], [63, 0]]) {
            const result = fitText({...base, x1, y1}, 64, 64);
            const b = textBounds(result.op);
            assert(!result.overflow && b.x >= 0 && b.y >= 0 &&
                b.x + b.width <= 64 && b.y + b.height <= 64, 'text escaped image bounds');
        }
        assert(fitText({...base, text: '很长的文字'.repeat(20)}, 64, 64).overflow,
            'horizontal overflow not detected');
        assert(fitText({...base, text: 'A', fontSize: 100}, 64, 64).overflow,
            'vertical overflow not detected');
        const doc = new AnnotationDocument(fixture('text-edge.png'));
        const fitted = fitText(base, 64, 64).op;
        const preview = rendered(doc, fitted);
        doc.add(fitted);
        equal(Array.from(rendered(doc).get_pixels()), Array.from(preview.get_pixels()),
            'edge preview differs from output');
    });
    test('editing older text preserves drawing order, saved state and undo/redo', () => {
        const doc = new AnnotationDocument(fixture('text-edit.png'));
        const text = {type: 'text', text: '旧', fontSize: 14, color: '#ff0000',
            x1: 10, y1: 10, x2: 10, y2: 10};
        doc.add(text);
        doc.add(rectangle);
        doc.save();
        const changed = {...text, text: '新 A', x1: 20, x2: 20};
        const surface = renderDocument(doc, changed, 0);
        const preview = Gdk.pixbuf_get_from_surface(surface, 0, 0, 64, 64);
        surface.finish();
        const revision = doc.revision;
        doc.replace(0, text);
        assert(doc.revision === revision && !doc.dirty, 'no-op edit created history');
        doc.replace(0, changed);
        changed.text = 'must not mutate stored text';
        assert(doc.operations.length === 2 && doc.operations[0].text === '新 A' && doc.dirty,
            'edit duplicated text or failed to copy');
        equal(doc.operations[1], rectangle, 'edit disturbed later annotation');
        equal(Array.from(rendered(doc).get_pixels()), Array.from(preview.get_pixels()),
            'replacement preview changed stacking order');
        doc.undo();
        equal(doc.operations[0], text, 'undo failed to restore original text');
        assert(!doc.dirty && doc.operations.length === 2, 'undo lost saved state or other annotations');
        doc.redo();
        assert(doc.operations[0].text === '新 A' && doc.dirty, 'redo failed to restore edit');
        doc.undo();
        doc.replace(0, {...text, color: '#000000'});
        assert(!doc.canRedo, 'new edit did not discard redo branch');
    });
    test('PNG dimensions, alpha, save-as preserves original, repeated saves', () => {
        const path = fixture('save-original.png');
        const original = Array.from(Gio.File.new_for_path(path).load_contents(null)[1]);
        const doc = new AnnotationDocument(path);
        doc.add(rectangle);
        const destination = `${root}/annotated.png`;
        doc.save(destination);
        equal(Array.from(Gio.File.new_for_path(path).load_contents(null)[1]), original, 'save-as touched original');
        const output = GdkPixbuf.Pixbuf.new_from_file(destination);
        assert(output.width === 64 && output.height === 64 && output.has_alpha, 'dimensions/alpha');
        assert(pixel(output, 0, 0)[3] === 0, 'transparent pixel lost');
        equal(pixel(output, 12, 20).slice(0, 3), [255, 0, 0], 'annotation missing');
        const saved = Array.from(output.get_pixels());
        doc.save();
        equal(Array.from(GdkPixbuf.Pixbuf.new_from_file(destination).get_pixels()), saved, 'repeated save compounded annotations');
    });
    test('failed save keeps original and dirty state', () => {
        const path = fixture('failure.png');
        const before = Array.from(Gio.File.new_for_path(path).load_contents(null)[1]);
        const doc = new AnnotationDocument(path);
        doc.add(rectangle);
        let failed = false;
        try { doc.save(`${root}/missing/out.png`); } catch (_) { failed = true; }
        assert(failed && doc.dirty && doc.path === path, 'failed save mutated state');
        equal(Array.from(Gio.File.new_for_path(path).load_contents(null)[1]), before, 'original damaged');
    });
    test('external changes and deletion blocked, explicit overwrite allowed', () => {
        const path = fixture('conflict.png');
        const doc = new AnnotationDocument(path);
        doc.add(rectangle);
        Gio.File.new_for_path(path).replace_contents('external data', null, false, Gio.FileCreateFlags.NONE, null);
        let code;
        try { doc.save(); } catch (error) { code = error.code; }
        assert(code === 'EXTERNAL_CHANGE' && doc.dirty, 'external modification not blocked');
        doc.save(path, {overwriteChanged: true});
        assert(!doc.dirty, 'explicit overwrite failed');
        GLib.unlink(path);
        try { doc.save(); throw new Error('deleted file not detected'); } catch (error) {
            assert(error.code === 'EXTERNAL_CHANGE', 'wrong deletion error');
        }
    });
    print(`\n${passed} test groups passed`);
} finally {
    const dir = Gio.File.new_for_path(root);
    const files = dir.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
    let info;
    while ((info = files.next_file(null)))
        dir.get_child(info.get_name()).delete(null);
    files.close(null);
    dir.delete(null);
}
