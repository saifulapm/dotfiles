---
name: mobile
description: "Run Saiful's iPhone and Android apps on an iOS simulator, an Android emulator or a cabled phone: install a build, launch it, read its screen as text, tap through it, screenshot it, audit its accessibility, measure its performance. Use when a task says iPhone, iOS, Android, simulator, emulator or phone, or asks to run, test or look at an app on a device."
---

# mobile: iPhone and Android apps on a device

Four kinds of device, and not every machine has all four:

| Device | Where | Tools |
|---|---|---|
| iPhone simulator, Apple's own iOS runtime | x86_64 machines with x86sim: the NUC | `x86sim` |
| Android emulator | x86_64 machines with Google's emulator: the NUC | `dots-emulator`, `adb` |
| Cabled iPhone | every machine | `xtool`, `pymobiledevice3` |
| Cabled Android phone | every machine | `adb`, `scrcpy` |

## 1. Find the devices

    command -v x86sim; ls ~/Android/Sdk/emulator/emulator; adb devices; pymobiledevice3 usbmux list

`pymobiledevice3 usbmux list` failing with "Failed to connect to usbmuxd socket" means no iPhone is cabled: usbmuxd starts when one is plugged in.

Where `command -v x86sim` finds nothing, as on the Asahi Macs (arm64 Linux, which neither x86sim nor Google's emulator runs on), use the NUC's devices over ssh. The NUC's user manager lingers, so a device started over ssh keeps running after the ssh ends. Every machine's login shell is fish, which refuses bash lines, so send anything past one plain command through bash:

    ssh nuc bash -s <<'EOF'
    x86sim --phone qa wait-for icon:Settings --timeout 300
    x86sim --phone qa snapshot
    EOF

Copy a build there with `rsync -a App.app nuc:/tmp/<task>/` and install it from that path; copy a screenshot back with `scp nuc:<path> .`. adb's binary output streams over ssh as it is: `ssh nuc adb -s emulator-5554 exec-out screencap -p > shot.png`.

## 2. iPhone simulator: x86sim

x86sim runs Apple's iOS 27.2 simulator runtime on Linux by translating its arm64 code. `x86sim help` lists every command; these are the ones the loop needs.

    x86sim aot sim status                                  # every device and its state; reuse one before making one
    x86sim device create --model "iPhone 18 Pro" qa        # x86sim device models lists the models
    x86sim aot --device qa sim start                       # returns at once; the boot takes about 2.25 minutes
    x86sim --phone qa wait-for icon:Settings --timeout 300 # booted: the home screen has its icons
    x86sim aot --device qa sim stop

Boot once and keep the device running while you work: a boot costs about 2.25 minutes, and a running device about 2.5 GB and 2 to 4 CPU cores. Stop it when the task is done. Wait for an element: a snapshot taken right after `x86sim wait home` can come back without the home screen's icons.

Apps:

    x86sim --phone qa install App.app        # a simulator build, or a device build: .app, .ipa, .xcarchive
    x86sim --phone qa launch <bundle id>
    x86sim --phone qa logs <bundle id> --relaunch   # restarts it with its os_log recorded, then follows it; without --relaunch, its last crash only

Build with xtool: `xtool dev build`, in the folder with `Package.swift` and `xtool.yml`, writes a device build to `xtool/<App>.app`, and `x86sim install` converts a device build for the simulator. A project with its own build script lays out a work folder first: PalmShop's `scripts/ios-linux.sh` builds the Rust libraries and stages the package in `~/.cache/palmshop/ios-linux`, then installs on a cabled iPhone, and stops without one or without the store password. Once that folder exists, `PATH=~/Codes/palmshop/shell-ios/Linux/tools:$PATH xtool dev build` there rebuilds `xtool/PalmShop.app` from the repository's Swift in seconds, no phone needed.

Drive the screen by reference:

    x86sim --phone qa snapshot                     # one element per line: @e12 button "General" id=... (x,y)
    x86sim --phone qa tap @e12                     # or icon:Settings, button:Allow, "label text"; answers with the next screen
    x86sim --phone qa type 'text' --into @e5 --submit   # @e5 must be a text field; a search button that opens a search page takes a tap first
    x86sim --phone qa wait-for button:Shop --timeout 60
    x86sim --phone qa expect "Cart, empty"         # PASS, or FAIL with what is there instead
    x86sim --phone qa screenshot shot.png          # full resolution: 1206x2622 on an iPhone 18 Pro
    x86sim --phone qa ax-audit                     # labels, 44 pt touch targets, contrast, Dynamic Type

Act on the snapshot; take a screenshot when the look matters: layout, colour, images. A system alert, such as a permission prompt, is listed above the app's elements, and its buttons take a tap like any other.

The dotfiles pin x86sim in versions.toml and install it from the mobile script, which keeps its setup as follows:

- Leave the hub's Update button to Saiful. It renames a newer release over the pinned AppImage; a new version comes through versions.toml.
- Apple's simulator parts come from `x86sim ctl xip applesim <Xcode .xip>`, which writes only into x86sim's own folder. `x86sim dev setup` installs a second Swift and xtool and registers an iPhone SDK of its own, so run it only when Saiful asks for it.
- `x86sim check` warns when the pre-translated image is out of date after a few runs; `x86sim aot update` refreshes it in under a minute.

## 3. Android emulator

    dots-emulator lareys          # boots that AVD headless and prints its serial; with no AVD it lists them
    dots-emulator stop lareys

Then adb, with that serial in every call:

    adb -s emulator-5554 install -r app.apk
    adb -s emulator-5554 shell monkey -p <package> 1           # launch an app
    adb -s emulator-5554 exec-out uiautomator dump /dev/tty    # the screen as XML: text, content-desc, clickable, bounds="[x1,y1][x2,y2]"
    adb -s emulator-5554 shell input tap 663 1555              # pixels: the centre of the element's bounds
    adb -s emulator-5554 shell input text 'hello'              # %s for a space
    adb -s emulator-5554 shell input keyevent KEYCODE_BACK     # or KEYCODE_HOME, KEYCODE_ENTER
    adb -s emulator-5554 exec-out screencap -p > shot.png
    adb -s emulator-5554 shell dumpsys window | grep mCurrentFocus   # the app in front
    adb -s emulator-5554 logcat -d -t 200

Right after a boot `uiautomator dump` can answer "null root node"; dump again a few seconds later. In a script fed through `ssh nuc bash -s`, give every adb call `</dev/null`: adb shell reads its stdin to the end and would eat the rest of the script.

## 4. Cabled phones

An iPhone reaches Linux through usbmuxd:

    xtool dev run                                        # build, sign for development, install
    pymobiledevice3 apps list -t User                    # the installed id: xtool puts its own prefix before the bundle id
    pymobiledevice3 mounter auto-mount                   # the developer image launch and screenshot need
    pymobiledevice3 developer dvt launch --kill-existing <id>
    pymobiledevice3 developer dvt screenshot shot.png

An Android phone takes the adb commands of section 3 with its serial from `adb devices`; `scrcpy` shows its screen to Saiful on the desktop.

The iPhone commands above are the ones PalmShop's `scripts/ios-linux.sh` runs. The iPhone performance commands below come from `--help` and have not run on this setup yet: say so when you report from them.

## 5. Performance

Performance numbers come from a cabled phone. The simulator translates arm64 to x86_64 and the emulator runs an x86_64 image, so their timings say how the NUC performs, not how a phone does. Use them for layout, flows and accessibility, and name the device beside every number you report.

iPhone, each streaming until Ctrl-C, so run it under `timeout 20`:

    pymobiledevice3 developer dvt fps                    # Core Animation frames per second
    pymobiledevice3 developer dvt sysmon process single --human   # per-process CPU and memory; --filter key=value
    pymobiledevice3 developer dvt graphics
    pymobiledevice3 developer dvt energy <pid>
    pymobiledevice3 developer dvt dyld-metrics --at-main <pid>    # launch time of a development-signed app

Android:

    adb -s <serial> shell dumpsys gfxinfo <package> reset   # before the run
    adb -s <serial> shell dumpsys gfxinfo <package>         # frames, janky %, 50th, 90th and 99th percentile frame times
    adb -s <serial> shell dumpsys meminfo <package>

Apple's Instruments and Xcode run only on macOS. Both Macs still have macOS beside Linux, and booting into it is Saiful's call: name it when a task needs those tools.
