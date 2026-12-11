import QtQuick
import Quickshell.Io

// A watched file, read whole and at once on every change. With FileView's background reads, reload() joins a read already running, so a write landing mid-read is lost until the next one (omarchy d9cc361cd). Without preload, reload() watches the file again before text() reads it, so a change after the read always reaches a live watch.
FileView {
    id: file

    property bool ready: false

    preload: false
    blockAllReads: true
    watchChanges: true
    // Without preload reload() only forgets the contents, so a reader that wants it again calls read().
    function read() {
        reload();
        text();
    }
    onFileChanged: read()
    // Before completion the user's onLoaded may not be connected yet, so the first read waits for it.
    onPathChanged: {
        if (ready)
            text();
    }
    Component.onCompleted: {
        ready = true;
        text();
    }
}
