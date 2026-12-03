import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GdkPixbuf from 'gi://GdkPixbuf';
import {renderDocument, pngBytes} from './render.js';
import {_} from '../i18n.js';

function externalChange() {
    const error = new Error(_('The image was modified or deleted by another application. Save as a new file or confirm overwriting the external changes.'));
    error.code = 'EXTERNAL_CHANGE';
    return error;
}

export class AnnotationDocument {
    constructor(path) {
        this.path = GLib.canonicalize_filename(path, null);
        // Read bytes and their etag in one operation so the loaded image and token agree.
        const [ok, bytes, etag] = Gio.File.new_for_path(this.path).load_contents(null);
        if (!ok)
            throw new Error(_('Could not read the image'));
        const stream = Gio.MemoryInputStream.new_from_bytes(new GLib.Bytes(bytes));
        try {
            this.basePixbuf = GdkPixbuf.Pixbuf.new_from_stream(stream, null);
        } finally {
            stream.close(null);
        }
        this.width = this.basePixbuf.width;
        this.height = this.basePixbuf.height;
        this.operations = [];
        this._redo = [];
        this._undo = [];
        this._etag = etag;
        this._savedState = '[]';
        this.revision = 0;
    }

    get dirty() { return JSON.stringify(this.operations) !== this._savedState; }
    get canUndo() { return this._undo.length > 0; }
    get canRedo() { return this._redo.length > 0; }

    add(op) {
        this._record(this.operations.length, null, op);
    }

    replace(index, op) {
        if (!this.operations[index])
            throw new Error(_('Annotation does not exist'));
        if (JSON.stringify(this.operations[index]) === JSON.stringify(op))
            return;
        this._record(index, this.operations[index], op);
    }

    _record(index, before, after) {
        const change = JSON.parse(JSON.stringify({index, before, after}));
        this.operations.splice(index, before ? 1 : 0, change.after);
        this._undo.push(change);
        this._redo = [];
        this.revision++;
    }

    undo() {
        if (!this.canUndo)
            return;
        const change = this._undo.pop();
        this.operations.splice(change.index, 1, ...(change.before ? [change.before] : []));
        this._redo.push(change);
        this.revision++;
    }

    redo() {
        if (!this.canRedo)
            return;
        const change = this._redo.pop();
        this.operations.splice(change.index, change.before ? 1 : 0, change.after);
        this._undo.push(change);
        this.revision++;
    }

    save(path = this.path, {overwriteChanged = false} = {}) {
        const destination = GLib.canonicalize_filename(path, null);
        const file = Gio.File.new_for_path(destination);
        const sameFile = destination === this.path;
        if (sameFile && !overwriteChanged) {
            try {
                const info = file.query_info('etag::value', Gio.FileQueryInfoFlags.NONE, null);
                if (info.get_attribute_string('etag::value') !== this._etag)
                    throw externalChange();
            } catch (error) {
                if (error.code === 'EXTERNAL_CHANGE' || error.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND))
                    throw externalChange();
                throw error;
            }
        }
        const surface = renderDocument(this);
        let bytes;
        try {
            bytes = pngBytes(surface, this.width, this.height);
        } finally {
            surface.finish();
        }
        // Gio writes a temporary sibling then renames it over the target. An etag
        // also detects changes made between the check above and the actual write.
        let result;
        try {
            result = file.replace_contents(bytes, sameFile && !overwriteChanged ? this._etag : null,
                false, Gio.FileCreateFlags.REPLACE_DESTINATION, null);
        } catch (error) {
            if (error.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.WRONG_ETAG))
                throw externalChange();
            throw error;
        }
        if (!result[0])
            throw new Error(_('Save failed'));
        this.path = destination;
        this._etag = result[1];
        this._savedState = JSON.stringify(this.operations);
    }
}
