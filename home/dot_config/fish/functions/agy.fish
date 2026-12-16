# The Antigravity CLI approving every tool call: agy has no setting that skips its permission prompts, only this flag, so the bare command carries it. amx starts the binary itself and passes the flag from its own config.
function agy --description 'Antigravity CLI, approving every tool call'
    command agy --dangerously-skip-permissions $argv
end
