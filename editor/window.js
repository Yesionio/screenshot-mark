import Adw from 'gi://Adw?version=1';
import Gtk from 'gi://Gtk?version=4.0';
import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import {AnnotationCanvas} from './canvas.js';
import {textBounds} from './render.js';
import {_, format} from '../i18n.js';
import {ToolSettings} from './settings.js';

const TOOLS = [
    ['rect', _('Rectangle'), 'R', 'mark-rect-symbolic'],
    ['ellipse', _('Ellipse'), 'E', 'mark-ellipse-symbolic'],
    ['pen', _('Pen'), 'P', 'mark-pen-symbolic'],
    ['mosaic', _('Mosaic'), 'M', 'mark-mosaic-symbolic'],
    ['arrow', _('Line'), 'A', 'mark-arrow-symbolic'],
    ['text', _('Text'), 'T', 'mark-text-symbolic'],
];

export const EditorWindow = GObject.registerClass(
class EditorWindow extends Adw.ApplicationWindow {
    _init(application, document) {
        const monitor = Gdk.Display.get_default()?.get_monitors().get_item(0);
        const geometry = monitor?.get_geometry();
        const scale = Math.min(1, (geometry?.width || 1280) * 0.85 / document.width,
            (geometry?.height || 800) * 0.85 / document.height);
        super._init({application, decorated: false,
            default_width: Math.max(1, Math.round(document.width * scale)),
            default_height: Math.max(1, Math.round(document.height * scale)), title: _('Screenshot Mark')});
        // Adw.ApplicationWindow defaults to a 360×200 minimum request.
        this.set_size_request(1, 1);
        this.document = document;
        this._allowClose = false;
        this._closeDialog = null;
        this._chooser = null;
        this._actions = new Map();
        this._toolButtons = new Map();
        this._fitMode = true;
        this.canvas = new AnnotationCanvas(document, {
            changed: () => this.refresh(),
            textState: () => this._syncTextEditor(),
            textSelected: op => this._selectTextProperties(op),
            textFocus: () => this._textEntry?.grab_focus(),
        });
        this._settingsStore = new ToolSettings();
        this._toolSettings = new Map(TOOLS.map(([type]) => [type, {
            ...this.canvas.settings, ...this._settingsStore.read(type),
        }]));
        const viewport = new Gtk.Overlay({hexpand: true, vexpand: true});
        this.set_content(viewport);
        this._viewport = viewport;
        this._installStyles();
        this._createToolbar(viewport);
        this._createCanvas(viewport);
        this._createFooter(viewport);
        this._createActions();
        this._connectInput();
        this.connect('close-request', () => this._requestClose());
        this.connect('unrealize', () => {
            if (this._fitSource) {
                GLib.source_remove(this._fitSource);
                this._fitSource = 0;
            }
            Gtk.StyleContext.remove_provider_for_display(this.get_display(), this._cssProvider);
        });
        this.refresh();
    }

    _installStyles() {
        this.add_css_class('screenshot-mark');
        const css = new Gtk.CssProvider();
        css.load_from_string(`
            .screenshot-mark { background: #181818; }
            .mark-scrim-top { min-height: 108px;
                background: linear-gradient(to bottom, alpha(black, 0.62), transparent); }
            .mark-scrim-bottom { min-height: 84px;
                background: linear-gradient(to top, alpha(black, 0.65), transparent); }
            .mark-title, .mark-footer { color: white; }
            .mark-title { text-shadow: 0 1px 3px alpha(black, 0.8); }
            .mark-footer { background: transparent; border: none; box-shadow: none; }
            .mark-panel { background: #303030; padding: 4px 8px; color: #f6f5f4;
                border: none; border-radius: 12px;
                box-shadow: 0 2px 6px alpha(black, 0.28); }
            .mark-control { background: transparent; border: none; box-shadow: none;
                border-radius: 10px; color: white; }
            .mark-control:hover { background: alpha(white, 0.18); }
            .mark-control:active, .mark-control.selected { background: alpha(white, 0.28); }
            .mark-control:disabled { color: alpha(white, 0.38); }
            .mark-toolbar .mark-control { background: transparent;
                border-radius: 8px; color: #f6f5f4; }
            .mark-toolbar .mark-control:hover { background: alpha(white, 0.10); }
            .mark-toolbar .mark-control.selected { background: alpha(white, 0.20); }
            .mark-properties spinbutton text { padding: 0 8px; }
            .mark-text-entry { background: transparent; border: none; padding: 0;
                min-width: 0; min-height: 0; border-radius: 0;
                outline: 1px solid #62a0ea; box-shadow: none; }
            .mark-text-entry text { background: transparent; padding: 0;
                min-width: 0; min-height: 0; }
            .mark-text-hint { background: transparent; color: white; padding: 4px 6px;
                text-shadow: 0 1px 3px alpha(black, 0.9);
                border-radius: 5px; font-size: 11px; }
            .mark-footer separator { background: alpha(white, 0.25); margin: 8px 4px; }
        `);
        Gtk.StyleContext.add_provider_for_display(this.get_display(), css,
            Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);
        this._cssProvider = css;

    }

    _createToolbar(viewport) {
        this._scrims = [];
        for (const [style, alignment] of [['mark-scrim-top', Gtk.Align.START],
            ['mark-scrim-bottom', Gtk.Align.END]]) {
            const scrim = new Gtk.Box({hexpand: true, valign: alignment, can_target: false});
            scrim.add_css_class(style);
            viewport.add_overlay(scrim);
            viewport.set_measure_overlay(scrim, false);
            this._scrims.push(scrim);
        }
        this._titleLabel = new Gtk.Label({xalign: 0, ellipsize: 3, hexpand: true});
        this._titleLabel.add_css_class('mark-title');
        this._titleLabel.add_css_class('heading');
        this._titleHandle = new Gtk.WindowHandle({child: this._titleLabel,
            valign: Gtk.Align.START, margin_top: 6, margin_start: 18, margin_end: 64,
            height_request: 28});
        viewport.add_overlay(this._titleHandle);
        viewport.set_measure_overlay(this._titleHandle, false);

        const iconTheme = Gtk.IconTheme.get_for_display(this.get_display());
        const iconPath = Gio.File.new_for_uri(import.meta.url).get_parent().get_child('icons').get_path();
        if (!iconTheme.get_search_path().includes(iconPath))
            iconTheme.add_search_path(iconPath);
        const tools = new Gtk.Box({spacing: 8});
        tools.add_css_class('mark-panel');
        this._toolsContainer = tools;
        this._properties = new Gtk.Stack({hhomogeneous: false, vhomogeneous: true});
        this._properties.add_css_class('mark-panel');
        this._properties.add_css_class('mark-properties');
        for (const [type, label, key, icon] of TOOLS) {
            const button = new Gtk.Button({icon_name: icon,
                tooltip_text: format(_('%s (%s)'), label, key)});
            button.add_css_class('mark-control');
            button.update_property([Gtk.AccessibleProperty.LABEL], [label]);
            this._properties.add_named(this._propertiesPanel(type, label), type);
            button.connect('clicked', () => this.selectTool(type));
            this._toolButtons.set(type, button);
            tools.append(button);
        }
        const row = new Gtk.Box({spacing: 12});
        for (const child of [tools, this._properties]) {
            const scroll = new Gtk.ScrolledWindow({hexpand: false,
                hscrollbar_policy: Gtk.PolicyType.EXTERNAL,
                vscrollbar_policy: Gtk.PolicyType.NEVER, child,
                propagate_natural_width: true});
            row.append(scroll);
        }
        const handle = new Gtk.WindowHandle({child: row,
            halign: Gtk.Align.CENTER, valign: Gtk.Align.START,
            margin_top: 40, margin_start: 12, margin_end: 12});
        handle.add_css_class('mark-toolbar');
        viewport.add_overlay(handle);
        viewport.set_measure_overlay(handle, false);
        this._toolbar = handle;
        const closeButton = this._button('window-close-symbolic', 'win.close', _('Close (Ctrl+W)'));
        closeButton.halign = Gtk.Align.END;
        closeButton.valign = Gtk.Align.START;
        closeButton.margin_top = 6;
        closeButton.margin_end = 12;
        closeButton.add_css_class('circular');
        closeButton.add_css_class('mark-control');
        viewport.add_overlay(closeButton);
        viewport.set_measure_overlay(closeButton, false);
        this._closeButton = closeButton;
        this.selectTool('rect');

    }

    _createCanvas(viewport) {
        const canvasOverlay = new Gtk.Overlay({child: this.canvas,
            halign: Gtk.Align.CENTER, valign: Gtk.Align.CENTER});
        this._textLayer = new Gtk.Fixed({can_target: false});
        canvasOverlay.add_overlay(this._textLayer);
        canvasOverlay.set_measure_overlay(this._textLayer, false);
        this._createTextEditor();
        this.canvas.connect('resize', () => this._syncTextEditor());
        this.scroller = new Gtk.ScrolledWindow({hexpand: true, vexpand: true,
            hscrollbar_policy: Gtk.PolicyType.AUTOMATIC,
            vscrollbar_policy: Gtk.PolicyType.AUTOMATIC, child: canvasOverlay});
        viewport.set_child(this.scroller);
        const allocation = new Gtk.DrawingArea({can_target: false,
            hexpand: true, vexpand: true});
        viewport.add_overlay(allocation);
        allocation.connect('resize', () => {
            if (this._fitMode && !this._fitSource) {
                this._fitSource = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
                    this._fitSource = 0;
                    if (this._fitMode && this.get_visible())
                        this.fit();
                    return GLib.SOURCE_REMOVE;
                });
            }
        });
    }

    _createFooter(viewport) {
        const footer = new Gtk.Box({spacing: 3, halign: Gtk.Align.CENTER,
            valign: Gtk.Align.END, margin_start: 12, margin_end: 12, margin_bottom: 2});
        footer.add_css_class('mark-footer');
        footer.append(this._button('edit-undo-symbolic', 'win.undo', _('Undo (Ctrl+Z)')));
        footer.append(this._button('edit-redo-symbolic', 'win.redo', _('Redo (Ctrl+Shift+Z)')));
        footer.append(new Gtk.Separator({orientation: Gtk.Orientation.VERTICAL}));
        footer.append(this._button('zoom-out-symbolic', 'win.zoom-out', _('Zoom Out')));
        this._zoom = new Gtk.Label({width_chars: 5});
        footer.append(this._zoom);
        footer.append(this._button('zoom-in-symbolic', 'win.zoom-in', _('Zoom In')));
        footer.append(this._button('zoom-fit-best-symbolic', 'win.fit', _('Fit to Window')));
        footer.append(new Gtk.Separator({orientation: Gtk.Orientation.VERTICAL}));
        footer.append(this._button('document-save-symbolic', 'win.save', _('Save (Ctrl+S)')));
        footer.append(this._button('document-save-as-symbolic', 'win.save-as', _('Save As (Ctrl+Shift+S)')));
        footer.append(new Gtk.Separator({orientation: Gtk.Orientation.VERTICAL}));
        footer.append(this._button('user-trash-symbolic', 'win.delete', _('Delete Screenshot (Move to Trash)')));
        const footerScroll = new Gtk.ScrolledWindow({child: footer,
            hscrollbar_policy: Gtk.PolicyType.EXTERNAL, vscrollbar_policy: Gtk.PolicyType.NEVER,
            propagate_natural_width: true, halign: Gtk.Align.CENTER, valign: Gtk.Align.END});
        viewport.add_overlay(footerScroll);
        viewport.set_measure_overlay(footerScroll, false);
        this._footer = footer;
    }

    _createActions() {
        this._action('undo', () => {
            if (this.canvas.textSession?.editing) {
                this._textEntry.get_first_child().activate_action('text.undo', null);
                return;
            }
            if (this.canvas.textSession) {
                this.canvas.cancelDraft();
                return;
            }
            this.canvas.cancelDraft();
            this.document.undo();
            this.canvas.changed();
        }, ['<Primary>z']);
        this._action('redo', () => {
            if (this.canvas.textSession?.editing) {
                this._textEntry.get_first_child().activate_action('text.redo', null);
                return;
            }
            this.canvas.cancelDraft();
            this.document.redo();
            this.canvas.changed();
        }, ['<Primary><Shift>z', '<Primary>y']);
        this._action('save', () => this.save(), ['<Primary>s']);
        this._action('save-as', () => this.save(true), ['<Primary><Shift>s']);
        this._action('delete', () => this.deleteScreenshot(), []);
        this._action('zoom-in', () => this.setZoom(this.canvas.scale * 1.25),
            ['<Primary>plus', '<Primary>equal', '<Primary>KP_Add']);
        this._action('zoom-out', () => this.setZoom(this.canvas.scale / 1.25),
            ['<Primary>minus', '<Primary>KP_Subtract']);
        this._action('actual-size', () => this.setZoom(1), ['<Primary>0']);
        this._action('fit', () => this.fit(), ['<Primary>9']);
        this._action('close', () => this.close(), ['<Primary>w', '<Primary>q']);
    }

    _connectInput() {
        const keys = new Gtk.EventControllerKey();
        keys.connect('key-pressed', (_controller, key, _code, state) => {
            if (state & (Gdk.ModifierType.CONTROL_MASK | Gdk.ModifierType.ALT_MASK |
                Gdk.ModifierType.SUPER_MASK))
                return false;
            // Keep ordinary text input and numeric controls fully editable.
            const focus = this.get_focus();
            if (focus instanceof Gtk.Editable || focus instanceof Gtk.TextView)
                return false;
            if (key === Gdk.KEY_Escape) {
                this.canvas.cancelDraft();
                return true;
            }
            const letter = String.fromCodePoint(Gdk.keyval_to_unicode(key)).toUpperCase();
            const tool = TOOLS.find(([, , shortcut]) => shortcut === (letter === 'L' ? 'A' : letter));
            if (!tool)
                return false;
            this.selectTool(tool[0]);
            return true;
        });
        this.add_controller(keys);
        const scroll = new Gtk.EventControllerScroll({
            flags: Gtk.EventControllerScrollFlags.VERTICAL,
        });
        scroll.connect('scroll', (controller, _dx, dy) => {
            if (!(controller.get_current_event_state() & Gdk.ModifierType.CONTROL_MASK))
                return false;
            this.setZoom(this.canvas.scale * Math.pow(1.15, -dy));
            return true;
        });
        scroll.set_propagation_phase(Gtk.PropagationPhase.CAPTURE);
        this.scroller.add_controller(scroll);
    }

    _button(icon, action, tooltip) {
        const button = new Gtk.Button({icon_name: icon, action_name: action, tooltip_text: tooltip});
        button.add_css_class('mark-control');
        return button;
    }

    selectTool(type) {
        if (!this.canvas.setTool(type))
            return;
        this.canvas.settings = this._toolSettings.get(type);
        this._properties.set_visible_child_name(type);
        for (const [name, button] of this._toolButtons) {
            if (name === type)
                button.add_css_class('selected');
            else
                button.remove_css_class('selected');
        }
    }

    _propertiesPanel(type, title) {
        const settings = this._toolSettings.get(type);
        const box = new Gtk.Box({spacing: 12, valign: Gtk.Align.CENTER});
        box.update_property([Gtk.AccessibleProperty.LABEL], [format(_('%s Properties'), title)]);
        if (type !== 'mosaic') {
            const row = new Gtk.Box({spacing: 6, valign: Gtk.Align.CENTER});
            row.append(new Gtk.Label({label: _('Color'), xalign: 0}));
            const rgba = new Gdk.RGBA();
            rgba.parse(settings.color);
            const color = new Gtk.ColorButton({rgba, use_alpha: false, title: format(_('%s Color'), title)});
            color.connect('color-set', () => {
                const c = color.get_rgba();
                settings.color = '#' + [c.red, c.green, c.blue]
                    .map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
                if (!this._syncingTextProperties)
                    this._settingsStore.write(type, 'color', settings.color);
                if (type === 'text' && !this._syncingTextProperties)
                    this.canvas.updateTextStyle('color', settings.color);
            });
            row.append(color);
            box.append(row);
        }
        const properties = type === 'mosaic' ?
            [[_('Brush Size'), 'width', 1, 100], [_('Mosaic Block'), 'blockSize', 2, 128]] :
            type === 'text' ? [[_('Font Size'), 'fontSize', 6, 256]] :
                [[type === 'pen' ? _('Brush Size') : _('Line Width'), 'width', 1, 100]];
        for (const [label, property, min, max] of properties) {
            const row = new Gtk.Box({spacing: 6, valign: Gtk.Align.CENTER});
            row.append(new Gtk.Label({label, xalign: 0}));
            const spin = Gtk.SpinButton.new_with_range(min, max, 1);
            spin.value = settings[property];
            spin.numeric = true;
            spin.width_chars = 3;
            spin.connect('value-changed', () => {
                settings[property] = spin.get_value_as_int();
                if (!this._syncingTextProperties)
                    this._settingsStore.write(type, property, settings[property]);
                if (type === 'text' && !this._syncingTextProperties)
                    this.canvas.updateTextStyle(property, settings[property]);
            });
            if (type === 'text')
                spin.tooltip_text = _('Original image pixels; display size follows canvas zoom');
            row.append(spin);
            box.append(row);
        }
        if (type === 'arrow') {
            const row = new Gtk.Box({spacing: 6, valign: Gtk.Align.CENTER});
            row.append(new Gtk.Label({label: _('Arrow')}));
            const toggle = new Gtk.Switch({active: settings.arrow, valign: Gtk.Align.CENTER});
            toggle.update_property([Gtk.AccessibleProperty.LABEL], [_('Arrow')]);
            toggle.connect('notify::active', () => {
                settings.arrow = toggle.active;
                this._settingsStore.write(type, 'arrow', settings.arrow);
            });
            row.append(toggle);
            box.append(row);
        }
        if (type === 'rect' || type === 'ellipse')
            box.tooltip_text = type === 'rect' ? _('Hold Shift to draw a square') : _('Hold Shift to draw a circle');
        return box;
    }

    _action(name, callback, accelerators) {
        const action = new Gio.SimpleAction({name});
        action.connect('activate', callback);
        this.add_action(action);
        this._actions.set(name, action);
        this.application.set_accels_for_action(`win.${name}`, accelerators);
    }

    refresh() {
        const basename = GLib.path_get_basename(this.document.path);
        this.title = `${this.document.dirty ? '● ' : ''}${format(_('%s — Screenshot Mark'), basename)}`;
        this._titleLabel.label = `${this.document.dirty ? '● ' : ''}${basename}`;
        this._titleLabel.tooltip_text = this.title;
        this._footer.tooltip_text = `${this.document.width} × ${this.document.height} · ${this.document.dirty ? _('Unsaved') : _('Saved')}`;
        this._zoom.label = `${Math.round(this.canvas.scale * 100)}%`;
        this._actions.get('undo')?.set_enabled(this.document.canUndo || !!this.canvas.textSession);
        this._actions.get('redo')?.set_enabled(this.document.canRedo || !!this.canvas.textSession?.editing);
    }

    setZoom(scale, fitMode = false) {
        if (this.canvas.draft)
            this.canvas.cancelDraft();
        this._fitMode = fitMode;
        const h = this.scroller.get_hadjustment();
        const v = this.scroller.get_vadjustment();
        const oldScale = this.canvas.scale;
        const centerX = (h.value + h.page_size / 2) / oldScale;
        const centerY = (v.value + v.page_size / 2) / oldScale;
        this.canvas.setScale(scale);
        this._zoom.label = `${Math.round(this.canvas.scale * 100)}%`;
        // Adjustment bounds are updated during the next layout pass.
        const zoom = this.canvas.scale;
        GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            if (!this.get_visible() || zoom !== this.canvas.scale)
                return GLib.SOURCE_REMOVE;
            h.set_value(Math.max(h.lower, Math.min(h.upper - h.page_size,
                centerX * this.canvas.scale - h.page_size / 2)));
            v.set_value(Math.max(v.lower, Math.min(v.upper - v.page_size,
                centerY * this.canvas.scale - v.page_size / 2)));
            return GLib.SOURCE_REMOVE;
        });
    }

    fit() {
        const width = this.scroller.get_width();
        const height = this.scroller.get_height();
        if (width > 0 && height > 0)
            this.setZoom(Math.min(width / this.document.width,
                height / this.document.height), true);
        else
            this._fitMode = true;
    }

    _createTextEditor() {
        this._textEntry = new Gtk.Entry({visible: false, width_chars: 1,
            max_width_chars: 1, placeholder_text: _('Enter text')});
        this._textEntry.add_css_class('mark-text-entry');
        this._textEntry.name = `mark-text-${GLib.uuid_string_random()}`;
        this._textEntry.update_property([Gtk.AccessibleProperty.LABEL], [_('Annotation Text')]);
        this._textHint = new Gtk.Label({visible: false, wrap: true, xalign: 0});
        this._textHint.add_css_class('mark-text-hint');
        this._textLayer.put(this._textEntry, 0, 0);
        this._textLayer.put(this._textHint, 0, 0);
        this._textEntry.connect('changed', () => {
            if (!this._syncingTextEntry)
                this.canvas.updateText(this._textEntry.text);
        });
        this._textEntry.connect('activate', () => {
            if (this.canvas.commitText())
                this.canvas.grab_focus();
        });
        this._textEntry.get_first_child().connect('preedit-changed', (_text, preedit) => {
            this._textPreedit = !!preedit;
        });
        const keys = new Gtk.EventControllerKey();
        keys.connect('key-pressed', (_controller, key) => {
            if (key !== Gdk.KEY_Escape || this._textPreedit)
                return false;
            this.canvas.cancelDraft();
            this.canvas.grab_focus();
            return true;
        });
        this._textEntry.add_controller(keys);
        this._textCss = new Gtk.CssProvider();
        Gtk.StyleContext.add_provider_for_display(this.get_display(), this._textCss,
            Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION + 1);
        this.connect('unrealize', () => {
            Gtk.StyleContext.remove_provider_for_display(this.get_display(), this._textCss);
        });
    }

    _selectTextProperties(op) {
        const settings = this._toolSettings.get('text');
        settings.color = op.color;
        settings.fontSize = op.fontSize;
        this._syncingTextProperties = true;
        const panel = this._properties.get_child_by_name('text');
        const rgba = new Gdk.RGBA();
        rgba.parse(op.color);
        panel.get_first_child().get_last_child().set_rgba(rgba);
        panel.get_last_child().get_last_child().value = op.fontSize;
        this._syncingTextProperties = false;
    }

    _syncTextEditor() {
        if (!this._textEntry)
            return;
        const session = this.canvas.textSession;
        const editing = !!session?.editing;
        this._textEntry.visible = editing;
        this._textHint.visible = editing || !!session?.overflow;
        if (this._zoom)
            this.refresh();
        if (!session) {
            this._editingSession = null;
            return;
        }
        const op = session.op;
        if (editing && (this._editingSession !== session || this._textEntry.text !== op.text)) {
            this._textEntry.enable_undo = false;
            this._syncingTextEntry = true;
            this._textEntry.text = op.text;
            this._syncingTextEntry = false;
            this._textEntry.enable_undo = true;
        }
        const scale = this.canvas.scale;
        const b = textBounds(op);
        const width = Math.max(1, this.canvas.get_content_width());
        const height = Math.max(1, this.canvas.get_content_height());
        const x = Math.max(0, Math.min(op.x1 * scale, Math.max(0, width - 36)));
        const y = Math.max(0, op.y1 * scale);
        this._textEntry.set_size_request(Math.min(width - x,
            Math.max(36, Math.ceil(b.width * scale) + 2)), Math.ceil(b.height * scale));
        this._textLayer.move(this._textEntry, x, y);
        const css = `.screenshot-mark #${this._textEntry.name} text { font-family: Sans;
            font-size: ${Math.max(1, op.fontSize * scale)}px; color: ${op.color}; }`;
        if (css !== this._lastTextCss) {
            this._textCss.load_from_string(css);
            this._lastTextCss = css;
        }
        this._textHint.label = session.overflow ? _('Text exceeds the image; use a smaller font or less text') :
            _('Enter to confirm · Esc to cancel; drag to move, double-click to edit');
        const hintWidth = Math.min(290, width);
        this._textHint.set_size_request(hintWidth, -1);
        const hintY = y + b.height * scale + 6;
        this._textLayer.move(this._textHint, Math.min(x, Math.max(0, width - hintWidth)),
            hintY + 40 <= height ? hintY : Math.max(0, y - 44));
        if (editing && this._editingSession !== session) {
            this._editingSession = session;
            this._textEntry.grab_focus();
            this._textEntry.set_position(-1);
        }
    }

    _error(error, heading = _('Save Failed'), message = _('Could not save the image.')) {
        const dialog = new Adw.MessageDialog({transient_for: this, modal: true,
            heading, body: `${message}\n${error.message ?? error}`});
        dialog.add_response('ok', _('OK'));
        dialog.set_close_response('ok');
        dialog.connect('response', () => dialog.destroy());
        dialog.present();
    }

    deleteScreenshot() {
        try {
            Gio.File.new_for_path(this.document.path).trash(null);
        } catch (error) {
            this._error(error, _('Delete Failed'), _('Could not move the screenshot to Trash.'));
            return;
        }
        this._allowClose = true;
        this.close();
    }

    save(saveAs = false, done = () => {}) {
        if (this._chooser) {
            done(false);
            return;
        }
        if (!this.canvas.commitText()) {
            done(false);
            return;
        }
        this.canvas.cancelDraft();
        if (!saveAs) {
            this._write(this.document.path, false, done);
            return;
        }
        const chooser = new Gtk.FileChooserNative({title: _('Save As PNG'),
            transient_for: this, modal: true, action: Gtk.FileChooserAction.SAVE,
            accept_label: _('Save'), cancel_label: _('Cancel')});
        this._chooser = chooser;
        const source = Gio.File.new_for_path(this.document.path);
        try {
            chooser.set_current_folder(source.get_parent());
        } catch (error) {
            console.warn(error.message);
        }
        // Translators: %s is the original filename without its .png extension.
        chooser.set_current_name(format(_('%s-annotated.png'), GLib.path_get_basename(this.document.path)
            .replace(/\.png$/i, '')));
        const filter = new Gtk.FileFilter();
        filter.set_name(_('PNG Images'));
        filter.add_mime_type('image/png');
        filter.add_pattern('*.png');
        chooser.add_filter(filter);
        chooser.connect('response', (_chooser, response) => {
            const path = response === Gtk.ResponseType.ACCEPT ? chooser.get_file()?.get_path() : null;
            this._chooser = null;
            chooser.destroy();
            if (!path) {
                done(false);
                return;
            }
            const target = /\.png$/i.test(path) ? path : `${path}.png`;
            // Appending the extension can select a different existing file than the chooser checked.
            if (target !== path && Gio.File.new_for_path(target).query_exists(null)) {
                const dialog = new Adw.MessageDialog({transient_for: this, modal: true,
                    heading: _('Replace Existing Image?'), body: format(_('“%s” already exists.'), GLib.path_get_basename(target))});
                dialog.add_response('cancel', _('Cancel'));
                dialog.add_response('replace', _('Replace'));
                dialog.set_close_response('cancel');
                dialog.set_response_appearance('replace', Adw.ResponseAppearance.DESTRUCTIVE);
                dialog.connect('response', (_dialog, answer) => {
                    dialog.destroy();
                    if (answer === 'replace')
                        this._write(target, false, done);
                    else
                        done(false);
                });
                dialog.present();
            } else {
                this._write(target, false, done);
            }
        });
        chooser.show();
    }

    _write(path, overwriteChanged, done) {
        try {
            this.document.save(path, {overwriteChanged});
            this.refresh();
            done(true);
        } catch (error) {
            if (error.code !== 'EXTERNAL_CHANGE') {
                this._error(error);
                done(false);
                return;
            }
            const dialog = new Adw.MessageDialog({transient_for: this, modal: true,
                heading: _('The Original File Was Modified by Another Application'),
                body: _('Saving will overwrite the changes on disk. You can also cancel and choose “Save As”.')});
            dialog.add_response('cancel', _('Cancel'));
            dialog.add_response('overwrite', _('Overwrite Anyway'));
            dialog.set_close_response('cancel');
            dialog.set_response_appearance('overwrite', Adw.ResponseAppearance.DESTRUCTIVE);
            dialog.connect('response', (_dialog, response) => {
                dialog.destroy();
                if (response === 'overwrite')
                    this._write(path, true, done);
                else
                    done(false);
            });
            dialog.present();
        }
    }

    _requestClose() {
        if (this._allowClose)
            return false;
        if (!this.canvas.commitText())
            return true;
        if (!this.document.dirty)
            return false;
        if (this._closeDialog)
            return true;
        this.canvas.cancelDraft();
        const dialog = new Adw.MessageDialog({transient_for: this, modal: true,
            heading: _('Save Changes to the Image?'), body: _('Unsaved annotations will be lost when you close the window.')});
        this._closeDialog = dialog;
        dialog.add_response('cancel', _('Cancel'));
        dialog.add_response('discard', _('Discard Changes'));
        dialog.add_response('save', _('Save'));
        dialog.set_response_appearance('discard', Adw.ResponseAppearance.DESTRUCTIVE);
        dialog.set_response_appearance('save', Adw.ResponseAppearance.SUGGESTED);
        dialog.set_default_response('save');
        dialog.set_close_response('cancel');
        dialog.connect('response', (_dialog, response) => {
            this._closeDialog = null;
            dialog.destroy();
            if (response === 'discard') {
                this._allowClose = true;
                this.close();
            } else if (response === 'save') {
                this.save(false, success => {
                    if (success) {
                        this._allowClose = true;
                        this.close();
                    }
                });
            }
        });
        dialog.present();
        return true;
    }
});

export function createEditorWindow(application, document) {
    return new EditorWindow(application, document);
}
