# aria2c seeds until a 1.0 ratio by default; --seed-time=0 stops it once the download is done.
function torrent -d "download a magnet link or .torrent into ~/Downloads"
    if test (count $argv) -eq 0
        echo "Usage: torrent <magnet-link|file.torrent> ..."
        return 1
    end
    aria2c --seed-time=0 -d ~/Downloads $argv
end
