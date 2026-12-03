import {_, format} from '../i18n.js';
import Cairo from 'cairo';
import Gdk from 'gi://Gdk?version=4.0';
import GdkPixbuf from 'gi://GdkPixbuf';
import Pango from 'gi://Pango';
import PangoCairo from 'gi://PangoCairo';

function setColor(cr, color = '#e01b24') {
    const rgba = new Gdk.RGBA();
    if (!rgba.parse(color))
        rgba.parse('#e01b24');
    cr.setSourceRGBA(rgba.red, rgba.green, rgba.blue, 1);
}

function mosaic(cr, surface, op, width, height) {
    const points = op.points || [];
    if (!points.length)
        return;
    const radius = Math.max(1, op.width || 24) / 2;
    const block = Math.max(2, Math.round(op.blockSize || 16));
    let left = width, top = height, right = 0, bottom = 0;
    for (const point of points) {
        left = Math.min(left, point.x - radius);
        top = Math.min(top, point.y - radius);
        right = Math.max(right, point.x + radius);
        bottom = Math.max(bottom, point.y + radius);
    }
    // Align the sampling grid so it stays stable as a stroke grows.
    const x = Math.max(0, Math.floor(left / block) * block);
    const y = Math.max(0, Math.floor(top / block) * block);
    const bounds = {x, y,
        width: Math.min(width, Math.ceil(right / block) * block) - x,
        height: Math.min(height, Math.ceil(bottom / block) * block) - y};
    if (bounds.width <= 0 || bounds.height <= 0)
        return;
    surface.flush();
    const snapshot = Gdk.pixbuf_get_from_surface(surface,
        bounds.x, bounds.y, bounds.width, bounds.height);
    const reduced = snapshot.scale_simple(
        Math.max(1, Math.ceil(bounds.width / block)),
        Math.max(1, Math.ceil(bounds.height / block)), GdkPixbuf.InterpType.BILINEAR);
    const pixels = reduced.scale_simple(bounds.width, bounds.height, GdkPixbuf.InterpType.NEAREST);
    cr.save();
    // Clip to the union of round brush dabs and connecting segments.
    cr.newPath();
    for (let i = 0; i < points.length; i++) {
        const p = points[i];
        cr.newSubPath();
        cr.arc(p.x, p.y, radius, 0, Math.PI * 2);
        const next = points[i + 1];
        if (!next)
            continue;
        const length = Math.hypot(next.x - p.x, next.y - p.y);
        if (!length)
            continue;
        const nx = -(next.y - p.y) / length * radius;
        const ny = (next.x - p.x) / length * radius;
        cr.moveTo(p.x + nx, p.y + ny);
        cr.lineTo(p.x - nx, p.y - ny);
        cr.lineTo(next.x - nx, next.y - ny);
        cr.lineTo(next.x + nx, next.y + ny);
        cr.closePath();
    }
    cr.clip();
    // SOURCE preserves alpha rather than compositing the same translucent image twice.
    cr.setOperator(Cairo.Operator.SOURCE);
    Gdk.cairo_set_source_pixbuf(cr, pixels, bounds.x, bounds.y);
    cr.paint();
    cr.restore();
}

function textLayout(cr, op) {
    const layout = PangoCairo.create_layout(cr);
    const font = Pango.FontDescription.from_string('Sans');
    font.set_absolute_size(Math.max(1, op.fontSize || 24) * Pango.SCALE);
    layout.set_font_description(font);
    layout.set_text(op.text || '', -1);
    return layout;
}

export function textBounds(op) {
    const surface = new Cairo.ImageSurface(Cairo.Format.ARGB32, 1, 1);
    const cr = new Cairo.Context(surface);
    const [ink, logical] = textLayout(cr, op).get_pixel_extents();
    const left = Math.min(0, ink.x);
    const top = Math.min(0, ink.y);
    const width = Math.max(logical.width, ink.x + ink.width) - left;
    const height = Math.max(logical.height, ink.y + ink.height) - top;
    cr.$dispose();
    surface.finish();
    return {x: op.x1 + left, y: op.y1 + top, width, height, left, top};
}

export function fitText(op, width, height) {
    const bounds = textBounds(op);
    const x = Math.max(0, Math.min(Math.max(0, width - bounds.width), bounds.x));
    const y = Math.max(0, Math.min(Math.max(0, height - bounds.height), bounds.y));
    const fitted = {...op, x1: x - bounds.left, y1: y - bounds.top,
        x2: x - bounds.left, y2: y - bounds.top};
    return {op: fitted, bounds: {...bounds, x, y},
        overflow: bounds.width > width || bounds.height > height};
}

function drawOperation(cr, surface, op, width, height) {
    if (op.type === 'mosaic') {
        mosaic(cr, surface, op, width, height);
        return;
    }
    cr.save();
    cr.setOperator(Cairo.Operator.OVER);
    cr.setLineWidth(Math.max(1, op.width || 3));
    cr.setLineCap(Cairo.LineCap.ROUND);
    cr.setLineJoin(Cairo.LineJoin.ROUND);
    setColor(cr, op.color);
    const dx = op.x2 - op.x1;
    const dy = op.y2 - op.y1;
    switch (op.type) {
    case 'rect':
        cr.rectangle(Math.min(op.x1, op.x2), Math.min(op.y1, op.y2), Math.abs(dx), Math.abs(dy));
        cr.stroke();
        break;
    case 'ellipse':
        if (Math.abs(dx) > 0 && Math.abs(dy) > 0) {
            cr.save();
            cr.translate((op.x1 + op.x2) / 2, (op.y1 + op.y2) / 2);
            cr.scale(Math.abs(dx) / 2, Math.abs(dy) / 2);
            cr.arc(0, 0, 1, 0, 2 * Math.PI);
            cr.restore();
            cr.stroke();
        }
        break;
    case 'line':
    case 'arrow': {
        cr.moveTo(op.x1, op.y1);
        cr.lineTo(op.x2, op.y2);
        cr.stroke();
        if (op.type === 'arrow' && op.arrow !== false && Math.hypot(dx, dy) > 0) {
            const angle = Math.atan2(dy, dx);
            const head = Math.min(Math.hypot(dx, dy), Math.max(12, (op.width || 3) * 4));
            cr.moveTo(op.x2 - head * Math.cos(angle - Math.PI / 6),
                op.y2 - head * Math.sin(angle - Math.PI / 6));
            cr.lineTo(op.x2, op.y2);
            cr.lineTo(op.x2 - head * Math.cos(angle + Math.PI / 6),
                op.y2 - head * Math.sin(angle + Math.PI / 6));
            cr.stroke();
        }
        break;
    }
    case 'pen': {
        const points = op.points || [];
        if (points.length) {
            // A single click is a visible round dot.
            cr.arc(points[0].x, points[0].y, Math.max(1, op.width || 3) / 2, 0, Math.PI * 2);
            cr.fill();
            cr.moveTo(points[0].x, points[0].y);
            for (const point of points.slice(1))
                cr.lineTo(point.x, point.y);
            cr.stroke();
        }
        break;
    }
    case 'text': {
        const layout = textLayout(cr, op);
        cr.moveTo(op.x1, op.y1);
        PangoCairo.show_layout(cr, layout);
        break;
    }
    default:
        cr.restore();
        throw new Error(format(_('Unknown annotation tool: %s'), op.type));
    }
    cr.restore();
}

export function renderDocument(document, draft = null, replaceIndex = -1) {
    const surface = new Cairo.ImageSurface(Cairo.Format.ARGB32, document.width, document.height);
    const cr = new Cairo.Context(surface);
    cr.setOperator(Cairo.Operator.SOURCE);
    Gdk.cairo_set_source_pixbuf(cr, document.basePixbuf, 0, 0);
    cr.paint();
    cr.setOperator(Cairo.Operator.OVER);
    for (let i = 0; i < document.operations.length; i++)
        drawOperation(cr, surface, i === replaceIndex ? draft : document.operations[i],
            document.width, document.height);
    if (draft && replaceIndex < 0)
        drawOperation(cr, surface, draft, document.width, document.height);
    cr.$dispose();
    return surface;
}

export function pngBytes(surface, width, height) {
    const pixbuf = Gdk.pixbuf_get_from_surface(surface, 0, 0, width, height);
    const [ok, buffer] = pixbuf.save_to_bufferv('png', [], []);
    if (!ok)
        throw new Error(_('Could not encode the PNG image'));
    return buffer;
}
