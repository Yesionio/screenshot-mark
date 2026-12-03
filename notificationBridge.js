// A short-lived bridge between Source.addNotification (synchronous) and the
// screenshot-taken signal (after captureScreenshot's promise resolves). More
// than one candidate is deliberately treated as ambiguous, never guessed.
export class NotificationBridge {
    constructor(publish, schedule, cancel, attach) {
        this._publish = publish;
        this._schedule = schedule;
        this._cancel = cancel;
        this._attach = attach;
        this._pending = new Set();
    }

    hold(source, notification, args = []) {
        const entry = {source, notification, args, timer: null};
        this._pending.add(entry);
        entry.timer = this._schedule(() => {
            entry.timer = null;
            this._release(entry);
        });
    }

    _release(entry, file = null) {
        if (!this._pending.delete(entry))
            return;
        if (entry.timer !== null)
            this._cancel(entry.timer);
        if (file) {
            try {
                this._attach(entry.notification, file);
            } finally {
                this._publish(entry.source, entry.notification, entry.args);
            }
        } else {
            this._publish(entry.source, entry.notification, entry.args);
        }
    }

    screenshotTaken(file) {
        const entries = [...this._pending];
        const unambiguous = entries.length === 1;
        for (const entry of entries)
            this._release(entry, unambiguous ? file : null);
    }

    flush() {
        for (const entry of [...this._pending])
            this._release(entry);
    }
}
