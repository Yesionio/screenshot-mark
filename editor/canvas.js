import Gtk from 'gi://Gtk?version=4.0';
import Gdk from 'gi://Gdk?version=4.0';
import GObject from 'gi://GObject';
import {renderDocument, textBounds, fitText} from './render.js';

export const AnnotationCanvas = GObject.registerClass(
class AnnotationCanvas extends Gtk.DrawingArea {
    _init(document, callbacks = {}) {
        super._init({halign: Gtk.Align.CENTER, valign: Gtk.Align.CENTER,
            focusable: true, hexpand: false, vexpand: false});
        this.document = document;
        this.callbacks = callbacks;
        this.settings = {type: 'rect', color: '#ff3b30', width: 4, fontSize: 28, blockSize: 16};
        this.scale = 1;
        this.draft = null;
        this.textSession = null;
        this.selectedText = -1;
        this._surface = null;
        this._revision = -1;
        this._end = null;
        this.set_draw_func((_area, cr) => this._draw(cr));
        const drag = new Gtk.GestureDrag({button: Gdk.BUTTON_PRIMARY});
        drag.connect('drag-begin', (gesture, x, y) => this._begin(gesture, x, y));
        drag.connect('drag-update', (gesture, dx, dy) => this._update(gesture, dx, dy));
        drag.connect('drag-end', (gesture, dx, dy) => {
            this._update(gesture, dx, dy);
            this._finish();
        });
        drag.connect('cancel', () => this.cancelDraft());
        this.add_controller(drag);
        const click = new Gtk.GestureClick({button: Gdk.BUTTON_PRIMARY});
        click.connect('released', (_gesture, count, x, y) => {
            if (count === 2 && this.settings.type === 'text') {
                const p = this._point(x, y);
                const index = this.hitText(p);
                if (index >= 0)
                    this.editText(index);
            }
        });
        this.add_controller(click);
        click.group(drag);
        const keys = new Gtk.EventControllerKey();
        keys.connect('key-pressed', (_controller, key) => {
            if (key === Gdk.KEY_Escape) {
                this.cancelDraft();
                return true;
            }
            return false;
        });
        this.add_controller(keys);
        this.setScale(1);
        this.connect('unrealize', () => {
            this._surface?.finish();
            this._surface = null;
        });
    }

    setScale(scale) {
        this.scale = Math.max(0.05, Math.min(8, scale));
        this.set_content_width(Math.ceil(this.document.width * this.scale));
        this.set_content_height(Math.ceil(this.document.height * this.scale));
        this.queue_draw();
        this.callbacks.textState?.();
    }

    setTool(type) {
        if (!this.commitText())
            return false;
        this.cancelDraft();
        // Settings may belong to a tool's saved property panel; never mutate its type.
        this.settings = {...this.settings, type};
        this.set_cursor_from_name(type === 'text' ? 'text' : 'default');
        return true;
    }

    cancelDraft() {
        this.draft = null;
        this._end = null;
        this.textSession = null;
        this.selectedText = -1;
        this.callbacks.textState?.();
        this.queue_draw();
    }

    changed() {
        this.cancelDraft();
        this.queue_draw();
        this.callbacks.changed?.();
    }

    hitText(p) {
        const margin = 4 / this.scale;
        for (let i = this.document.operations.length - 1; i >= 0; i--) {
            const op = this.document.operations[i];
            if (op.type !== 'text')
                continue;
            const b = textBounds(op);
            if (p.x >= b.x - margin && p.x <= b.x + b.width + margin &&
                p.y >= b.y - margin && p.y <= b.y + b.height + margin)
                return i;
        }
        return -1;
    }

    editText(index = -1, point = {x: 0, y: 0}, editing = true) {
        if (index >= 0 && this.textSession?.index === index && editing) {
            this.textSession.editing = true;
            this.callbacks.textState?.();
            return true;
        }
        if (!this.commitText())
            return false;
        const original = index >= 0 ? this.document.operations[index] : null;
        if (index >= 0 && original?.type !== 'text')
            return false;
        const op = original ? {...original} : {...this.settings, type: 'text',
            x1: point.x, y1: point.y, x2: point.x, y2: point.y, points: [], text: ''};
        this.selectedText = index;
        this.textSession = {index, op, editing, moved: false,
            anchor: {x: op.x1, y: op.y1}, overflow: false};
        if (original)
            this.callbacks.textSelected?.(op);
        this._fitText();
        return true;
    }

    _fitText() {
        const session = this.textSession;
        if (!session)
            return;
        const fitted = fitText(session.op, this.document.width, this.document.height);
        session.op = fitted.op;
        session.overflow = fitted.overflow;
        this.queue_draw();
        this.callbacks.textState?.();
    }

    updateText(text) {
        const session = this.textSession;
        if (!session?.editing)
            return;
        session.op = {...session.op, text, x1: session.anchor.x, y1: session.anchor.y};
        this._fitText();
    }

    updateTextStyle(property, value) {
        if (!this.textSession && this.selectedText >= 0)
            this.editText(this.selectedText, undefined, false);
        if (!this.textSession)
            return;
        this.textSession.op[property] = value;
        this._fitText();
        this.callbacks.textSelected?.(this.textSession.op);
    }

    commitText() {
        const session = this.textSession;
        if (!session)
            return true;
        // Whitespace never creates a mark or silently deletes an existing one.
        if (session.op.text.trim() && session.overflow) {
            this.callbacks.textState?.();
            if (session.editing)
                this.callbacks.textFocus?.();
            return false;
        }
        this.textSession = null;
        if (session.op.text.trim()) {
            if (session.index >= 0) {
                this.document.replace(session.index, session.op);
                this.selectedText = session.index;
            } else {
                this.document.add(session.op);
                this.selectedText = this.document.operations.length - 1;
            }
        } else {
            this.selectedText = session.index;
        }
        this.queue_draw();
        this.callbacks.textState?.();
        this.callbacks.changed?.();
        return true;
    }

    _point(x, y) {
        return {
            x: Math.max(0, Math.min(this.document.width, x / this.scale)),
            y: Math.max(0, Math.min(this.document.height, y / this.scale)),
        };
    }

    _begin(_gesture, x, y) {
        this.grab_focus();
        const p = this._point(x, y);
        this._startScreen = {x, y};
        if (this.settings.type === 'text') {
            const wasEditing = this.textSession?.editing;
            if (!this.commitText())
                return;
            const index = this.hitText(p);
            if (index >= 0)
                this.editText(index, p, false);
            else if (!wasEditing)
                this.editText(-1, p);
            else
                this.selectedText = -1;
            return;
        }
        this.draft = {...this.settings, x1: p.x, y1: p.y,
            x2: p.x, y2: p.y, points: [p], text: ''};
        this.queue_draw();
    }

    _update(gesture, dx, dy) {
        if (this.settings.type === 'text') {
            const session = this.textSession;
            if (!session || session.editing)
                return;
            if (!session.moved && Math.hypot(dx, dy) < 3)
                return;
            session.moved = true;
            session.op.x1 = session.anchor.x + dx / this.scale;
            session.op.y1 = session.anchor.y + dy / this.scale;
            this._fitText();
            return;
        }
        if (!this.draft)
            return;
        const p = this._point(this._startScreen.x + dx, this._startScreen.y + dy);
        this._end = p;
        const op = this.draft;
        if (['rect', 'ellipse'].includes(op.type) &&
            (gesture.get_current_event_state() & Gdk.ModifierType.SHIFT_MASK)) {
            // Keep both axes equal, including when the pointer reaches an image edge.
            const sx = p.x < op.x1 ? -1 : 1;
            const sy = p.y < op.y1 ? -1 : 1;
            const size = Math.min(Math.max(Math.abs(p.x - op.x1), Math.abs(p.y - op.y1)),
                sx > 0 ? this.document.width - op.x1 : op.x1,
                sy > 0 ? this.document.height - op.y1 : op.y1);
            op.x2 = op.x1 + sx * size;
            op.y2 = op.y1 + sy * size;
        } else {
            op.x2 = p.x;
            op.y2 = p.y;
        }
        if (['pen', 'mosaic'].includes(op.type)) {
            const last = op.points[op.points.length - 1];
            if (Math.hypot(p.x - last.x, p.y - last.y) >= 0.5)
                op.points.push(p);
        }
        this.queue_draw();
    }

    _finish() {
        if (this.settings.type === 'text') {
            if (this.textSession && !this.textSession.editing)
                this.commitText();
            return;
        }
        if (!this.draft)
            return;
        const op = this.draft;
        this.draft = null;
        // A click is useful for brushes; shapes require a nonzero extent.
        if (['pen', 'mosaic'].includes(op.type) ||
            Math.hypot(op.x2 - op.x1, op.y2 - op.y1) >= 1) {
            this.document.add(op);
            this.callbacks.changed?.();
        }
        this.queue_draw();
    }

    _draw(cr) {
        cr.save();
        cr.scale(this.scale, this.scale);
        // A checkerboard makes transparent pixels distinguishable from white.
        const tile = 16;
        cr.setSourceRGB(1, 1, 1);
        cr.paint();
        cr.setSourceRGB(0.88, 0.88, 0.88);
        for (let y = 0; y < this.document.height; y += tile) {
            for (let x = 0; x < this.document.width; x += tile) {
                if ((Math.floor(x / tile) + Math.floor(y / tile)) % 2 === 0)
                    cr.rectangle(x, y, tile, tile);
            }
        }
        cr.fill();
        try {
            let surface;
            if (this.textSession) {
                // The transparent native entry draws text and IME preedit while typing.
                const op = this.textSession.editing ?
                    {...this.textSession.op, text: ''} : this.textSession.op;
                surface = renderDocument(this.document, op, this.textSession.index);
            } else if (this.draft) {
                surface = renderDocument(this.document, this.draft);
            } else {
                if (!this._surface || this._revision !== this.document.revision) {
                    this._surface?.finish();
                    this._surface = renderDocument(this.document);
                    this._revision = this.document.revision;
                }
                surface = this._surface;
            }
            cr.setSourceSurface(surface, 0, 0);
            cr.paint();
            if (this.draft || this.textSession)
                surface.finish();
            const selected = this.textSession?.op || this.document.operations[this.selectedText];
            if (selected?.type === 'text' && this.settings.type === 'text') {
                const b = textBounds(selected);
                cr.setSourceRGBA(this.textSession?.overflow ? 1 : 0.2, 0.55, 1, 0.95);
                cr.setLineWidth(1 / this.scale);
                cr.rectangle(b.x, b.y, Math.max(12 / this.scale, b.width), b.height);
                cr.stroke();
            }
            this.renderError = null;
        } catch (error) {
            console.error(error);
            this.renderError = error;
        } finally {
            cr.restore();
        }
    }
});
