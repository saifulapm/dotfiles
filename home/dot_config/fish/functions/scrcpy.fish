# scrcpy opens a phone as tall as the screen allows; given only a height, it sets the width from the phone's shape.
function scrcpy -d "mirror a phone at half the screen's height"
    if not string match -q -- '--window-height*' $argv; and not string match -q -- '--window-width*' $argv
        set -l height (niri msg --json focused-output 2>/dev/null | jq -r '.logical.height / 2 | floor' 2>/dev/null)
        test -n "$height"; and set -p argv --window-height=$height
    end
    command scrcpy $argv
end
