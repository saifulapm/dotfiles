function zd -d "cd wrapper: real dirs directly, zoxide for the rest"
    test (count $argv) -eq 0; and set argv ~
    if test -d "$argv[1]"; or not functions -q __zoxide_z
        # zoxide's copy of fish's cd records dirprev, so cd - can go back; builtin cd does not.
        if functions -q __zoxide_cd_internal
            __zoxide_cd_internal "$argv[1]"
        else
            builtin cd "$argv[1]"
        end
    else
        __zoxide_z $argv; and begin
            printf "\U000F17A9 "
            pwd
        end; or echo "Error: Directory not found"
    end
end
