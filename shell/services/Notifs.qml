import Quickshell
import Quickshell.Io
import Quickshell.Services.Notifications
import QtQuick
import ".." as Root
import "../lib/notifs.mjs" as N
import "../lib/island-wait.mjs" as W

// The shell owns org.freedesktop.Notifications; the newest notification takes the island from any older one.
Scope {
    id: notifs

    // The island's notification slot, null while none shows; it holds for its app's rule or timeout, 5 s by default.
    property var current: null
    // Undismissed criticals a newer notification took the island from, newest first; each comes back once the island is free.
    property var waiting: []
    // While the island holds arrivals, a surface being open, each waits here in arrival order with its expiry; they show one at a time once it lets go, and one that ran out meanwhile stays in the history only (3WG2NHE3).
    property bool held: false
    property var queue: []
    // While the notification centre is open, an arrival that keeps a history entry joins its list there at once, so it neither shows nor waits; a transient one, kept nowhere, waits as it would behind any surface.
    property bool seen: false
    onHeldChanged: if (!held && !current)
        release()
    // Newest first, at most 200, kept in the state dir across restarts.
    property var history: []
    // While on, a notification goes to the history only, and the island stays at rest; a critical one, or one from an app let through, still shows.
    property bool dnd: false
    // Per-app rules by exact app name, set from Mod+A and kept in the state dir beside dnd: a muted app's notifications go to the history only, though its criticals still show; dnd lets an app through Do Not Disturb; stays holds it 3 s, 10 s or until dismissed (0), over its own timeout.
    property var rules: ({})
    // The live Notification behind each history key, for its actions; dropped with its entry.
    property var live: ({})
    // While the pointer is on the island, Mod+I focuses it or a drag holds it, the hold waits with the ms it has left; 0 is until dismissed.
    property bool paused: false
    property real left: 0
    property real holdUntil: 0

    function entry(n) {
        return {
            key: Date.now() + "-" + n.id,
            id: n.id,
            app: n.appName,
            desktopEntry: n.desktopEntry,
            icon: notifs.iconOf(N.iconName(n.appIcon, n.hints["image-path"] || "", Quickshell.env("HOME")) || N.entryIcon(DesktopEntries.applications.values, n.desktopEntry, n.appName)),
            picture: N.pictureOf(n.image, n.appIcon, Quickshell.env("HOME")),
            progress: N.progressOf(n.hints),
            stack: N.stackOf(n.hints),
            mailThread: N.mailThread(n.hints),
            summary: n.summary,
            body: n.body,
            files: N.filesOf(n.hints, Quickshell.env("HOME")),
            critical: n.urgency === NotificationUrgency.Critical,
            timeout: Number(n.expireTimeout),
            time: Date.now(),
            actions: n.actions.map(a => ({
                        identifier: a.identifier,
                        text: a.text
                    }))
        };
    }

    // An app's icon as an image url, "" when it sends none and has no desktop entry, or the theme lacks it; a path stays a path.
    function iconOf(name) {
        return name.startsWith("/") ? "file://" + name : name.startsWith("file://") ? name : name ? Quickshell.iconPath(name, true) : "";
    }

    function setDnd(on) {
        dnd = on;
        save();
    }

    function toggleRule(app, field) {
        rules = N.toggle(rules, app, field);
        save();
    }

    function cycleStay(app) {
        rules = N.cycleStay(rules, app);
        save();
    }

    function setStays(app, ms) {
        rules = N.setStays(rules, app, ms);
        save();
    }

    function stepStay(app, dir) {
        rules = N.stepStays(rules, app, dir);
        save();
    }

    function remember(e, n) {
        history = N.addEntry(history, e);
        const kept = {};
        for (const h of history) {
            if (live[h.key])
                kept[h.key] = live[h.key];
        }
        for (const k in live) {
            if (!kept[k] && live[k])
                live[k].tracked = false;
        }
        kept[e.key] = n;
        live = kept;
        save();
    }

    // A notification that arrives while the centre is open joins its list there at once, so it neither shows nor waits; a critical still waits, as it stays until dismissed, and a replace of the one the island holds still updates it there.
    function arrive(e) {
        if (seen && !e.critical && current?.key !== e.key)
            return;
        show(e);
    }

    // The island is cleared here, not by the closed signal, since after a restart no live object is left.
    function show(e) {
        if (!N.shows(e, N.ruleOf(rules, e.app), dnd))
            return;
        // A replace of the one showing updates it in place, held or not, so it never waits as a second copy.
        if (current?.key !== e.key && (held || queue.length)) {
            const at = Date.now();
            queue = W.arrive(queue, { kind: "notification", key: e.key, at, expires: W.expiry(at, N.holdMs(e, N.ruleOf(rules, e.app))), entry: e });
            return;
        }
        present(e);
    }

    function present(e) {
        waiting = N.setAside(waiting, current, e.key, rules);
        current = e;
        hold.stop();
        left = N.holdMs(e, N.ruleOf(rules, e.app));
        run();
    }

    function run() {
        if (paused || left <= 0)
            return;
        hold.interval = left;
        holdUntil = Date.now() + left;
        hold.start();
    }

    // The island pauses the hold for the pointer, Mod+I and a drag: Drag.Automatic runs its own event loop, where the hold would still fire.
    function pause(on) {
        if (on === paused)
            return;
        paused = on;
        if (on && hold.running) {
            hold.stop();
            left = holdUntil - Date.now();
        } else if (!on && current) {
            left = N.resumeMs(current, left, N.ruleOf(rules, current.app));
            run();
        }
    }

    // Closed by its app, or dismissed here: it never comes back, and the island goes to the next waiting critical or rests.
    function gone(key) {
        waiting = waiting.filter(e => e.key !== key);
        queue = W.drop(queue, key);
        if (current?.key === key)
            next();
    }

    // Its app closed it, or an action dismissed it: Quickshell deletes the object, which still reads truthy, so its entry has no live one left to act on.
    function closed(key) {
        gone(key);
        const kept = {};
        for (const k in live) {
            if (k !== key)
                kept[k] = live[k];
        }
        live = kept;
    }

    // The next that waited and has not run out, or nothing; the queue goes before the criticals set aside. An empty queue is left as it is, so the island's hold, which reads it, is not re-run by its own write.
    function release() {
        if (held || !queue.length)
            return false;
        // Do Not Disturb or a mute set while it waited still keeps it off the island.
        let r = W.take(queue, Date.now());
        while (r.next && !N.shows(r.next.entry, N.ruleOf(rules, r.next.entry.app), dnd))
            r = W.take(r.rest, Date.now());
        queue = r.rest;
        if (!r.next)
            return false;
        present(r.next.entry);
        return true;
    }

    function next() {
        current = null;
        hold.stop();
        if (release())
            return;
        const e = waiting.find(w => N.shows(w, N.ruleOf(rules, w.app), dnd));
        if (e)
            show(e);
    }

    // A Notify that replaces an earlier one updates that object in place, so its entry is rebuilt under the same key.
    function replaced(n, key) {
        const e = entry(n);
        e.key = key;
        history = [e].concat(history.filter(h => h.key !== key));
        save();
        arrive(e);
    }

    // A newer notification in an older one's stack takes its key, as a replace does, and the older one's app hears it expired.
    function restack(n, key) {
        const older = live[key];
        const kept = {};
        for (const k in live) {
            if (k !== key)
                kept[k] = live[k];
        }
        kept[key] = n;
        live = kept;
        older?.expire();
        replaced(n, key);
    }

    function remove(key) {
        gone(key);
        const kept = {};
        for (const k in live) {
            if (k === key)
                live[k]?.dismiss();
            else
                kept[k] = live[k];
        }
        live = kept;
        history = history.filter(e => e.key !== key);
        save();
    }

    function clear() {
        current = null;
        waiting = [];
        queue = [];
        hold.stop();
        for (const k in live)
            live[k]?.dismiss();
        live = {};
        history = [];
        save();
    }

    // True when the click was taken: the entry's default action ran, Mail opened, or its app's window is asked to take the focus. Mail sends none, so its notification opens the thread it names, or the Imbox (VCZKSEDV).
    function act(key) {
        if (runAction(key, "default"))
            return true;
        const e = history.find(h => h.key === key) ?? (current?.key === key ? current : null);
        if (e?.app === "Mail" && (e.actions ?? []).length === 0) {
            Quickshell.execDetached([Quickshell.env("DOTS_MAIL_OPEN") || Quickshell.shellDir + "/bin/mail-open", e.mailThread ? "thread:" + e.mailThread : "Imbox"]);
            return true;
        }
        // A sender that is gone (a restored entry, or one it closed) or that offers no action cannot take the click, so its window takes the focus, if one is open; one offering buttons leaves them to the caller.
        if (!e || (live[key]?.actions.length ?? 0) > 0)
            return false;
        raising.entry = e;
        raising.running = true;
        return true;
    }

    // What the island shows as one stack: the notification it holds, the criticals set aside under it and those waiting behind it.
    readonly property var pile: W.pile(current, waiting, queue)

    // Esc on the island clears the whole stack from it at once; each stays in the history, and a waiting question shows next (NQJ87M6W).
    function putAwayAll() {
        waiting = [];
        queue = queue.filter(q => q.kind !== "notification");
        next();
    }

    function runAction(key, identifier) {
        const action = live[key]?.actions.find(a => a.identifier === identifier);
        if (!action)
            return false;
        raising.entry = history.find(e => e.key === key);
        action.invoke();
        raising.running = true;
        return true;
    }

    function save() {
        store.setText(N.storeText({
            dnd,
            rules,
            history
        }));
    }

    FileView {
        id: store
        path: (Quickshell.env("XDG_STATE_HOME") || Quickshell.env("HOME") + "/.local/state") + "/dots/notifications.json"
        blockLoading: true
        atomicWrites: true
        printErrors: false
        onLoaded: {
            const s = N.parseStore(text());
            notifs.dnd = s.dnd;
            notifs.rules = s.rules;
            notifs.history = s.history;
        }
    }

    NotificationServer {
        bodySupported: true
        actionsSupported: true
        imageSupported: true
        keepOnReload: false
        onNotification: n => {
            // A transient one, such as an agent's ping, shows and is let go: no history, so no actions from Mod+A either.
            if (n.transient) {
                notifs.show(notifs.entry(n));
                return;
            }
            n.tracked = true;
            const e = notifs.entry(n);
            const older = N.stacked(notifs.history, e);
            if (older) {
                e.key = older;
                notifs.restack(n, older);
            } else {
                notifs.remember(e, n);
                notifs.arrive(e);
            }
            // Once a newer one in its stack holds its key, its close is not that key's.
            n.closed.connect(() => {
                if (notifs.live[e.key] === n)
                    notifs.closed(e.key);
            });
            // A replace sets each field in turn within one call, so the entry is rebuilt once, after the last.
            let pending = false;
            const changed = () => {
                if (pending)
                    return;
                pending = true;
                Qt.callLater(() => {
                    pending = false;
                    notifs.replaced(n, e.key);
                });
            };
            n.summaryChanged.connect(changed);
            n.bodyChanged.connect(changed);
            n.urgencyChanged.connect(changed);
            n.expireTimeoutChanged.connect(changed);
            n.appIconChanged.connect(changed);
            n.imageChanged.connect(changed);
            n.hintsChanged.connect(changed);
        }
    }

    // An action lands in the app: niri's windows are read when it runs, and the app's last focused one takes focus.
    Process {
        id: raising
        property var entry: null
        command: ["niri", "msg", "-j", "windows"]
        stdout: StdioCollector {
            onStreamFinished: {
                let windows = [];
                try {
                    windows = JSON.parse(text);
                } catch (e) {
                    return;
                }
                const id = N.raiseTarget(windows, raising.entry);
                if (id !== null)
                    Quickshell.execDetached(["niri", "msg", "action", "focus-window", "--id", String(id)]);
            }
        }
    }

    Root.Tick {
        id: hold
        onTriggered: notifs.next()
    }
}
