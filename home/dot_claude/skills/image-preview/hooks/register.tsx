import type { EngineInterface, Register } from 'claude-code'
import { fitBox, route, type Cell } from './sizing'

// Each image Claude reads gets a row under its Read line: the picture itself where Claude Code can draw it
// (Ghostty, kitty), or, for a foot client of tmux, a line that opens it in a sixel pane beside Claude when clicked.
const MAX_COLUMNS = 60
const MAX_ROWS = 20
// The cell when nobody says: Claude Code learns it from the terminal, but not through tmux, and tmux before a client reports.
const FALLBACK_CELL: Cell = { width: 10, height: 20 }

// The rows start under the R of the Read line, which Claude Code indents two columns.
const INDENT = 2

type Row = { label: string; png?: string; columns: number; rows: number; pane?: { claude: string; path: string } }

const rows = new Map<string, Row>()
let count = 0

type ReadImage = { base64: string; type?: string; dimensions?: Record<string, number> }

async function tmuxClient($: EngineInterface, pane: string): Promise<{ termname: string; features: string; cell?: Cell }> {
  const ran = await $.process.run(['tmux', 'display', '-p', '-t', pane, '#{client_termname}\t#{client_termfeatures}\t#{client_cell_width}\t#{client_cell_height}'])
  const [termname = '', features = '', width = '0', height = '0'] = ran.stdout.trim().split('\t')
  const cell = Number(width) > 0 && Number(height) > 0 ? { width: Number(width), height: Number(height) } : undefined
  return { termname, features, cell }
}

// The picture as PNG at the box's pixel size, since Image takes PNG only and holds 2 MiB at most; undefined when magick fails.
async function scaledPng($: EngineInterface, file: ReadImage, width: number, height: number): Promise<string | undefined> {
  // Fedora's ImageMagick policy refuses inline:- as input, so sh decodes the base64 and magick reads the bytes; [0] is a GIF's first frame.
  const ran = await $.process.run(['sh', '-c', 'base64 -d | magick "-[0]" -resize "$1" inline:png:-', 'sh', `${width}x${height}`], {
    stdin: file.base64,
  })
  const prefix = 'data:image/png;base64,'
  if (ran.exitCode !== 0 || !ran.stdout.startsWith(prefix)) return file.type === 'image/png' ? file.base64 : undefined
  return ran.stdout.slice(prefix.length).trim()
}

async function show($: EngineInterface, id: string, path: string, file: ReadImage): Promise<void> {
  const env = await $.process.hookEnv()
  // A claude -p run or an agent nobody watches has no screen to show it on, and must not split the person's window.
  if (env.CLAUDE_CODE_SESSION_ATTENDED === '0') return
  const name = path.split('/').pop() ?? path
  const label = `image ${++count} · ${name}`
  const pane = (await $.env.get('TMUX')) ? await $.env.get('TMUX_PANE') : undefined
  const client = pane ? await tmuxClient($, pane) : undefined

  if (pane && client && route({ tmux: true, termname: client.termname, features: client.features }) === 'pane') {
    // Only a click opens the pane, so a read never moves the person's layout under them.
    rows.set(id, { label, columns: 0, rows: 0, pane: { claude: pane, path } })
  } else {
    const cell = client?.cell ?? (await $.state.get({ plugin: 'engine', key: 'cellPixels' })).value ?? FALLBACK_CELL
    const width = file.dimensions?.originalWidth ?? file.dimensions?.displayWidth ?? 800
    const height = file.dimensions?.originalHeight ?? file.dimensions?.displayHeight ?? 600
    const box = fitBox(width, height, cell, MAX_COLUMNS, MAX_ROWS)
    rows.set(id, { label, png: await scaledPng($, file, box.width, box.height), columns: box.columns, rows: box.rows })
  }
  await $.ui.place({ id })
}

async function openPane($: EngineInterface, row: Row): Promise<void> {
  if (!row.pane) return
  await $.process.run([`${$.plugin.root}/scripts/image-preview-pane`, row.pane.claude, row.pane.path, row.label])
}

export const register: Register = on => {
  on('tool.call', async ($, e, next) => {
    const result = await next(e)
    const read = (result as any)?.result
    if (e.tool !== 'Read' || read?.type !== 'image' || !read.file?.base64) return result
    try {
      await show($, String((e as any).tool_use_id), String((e as any).file_path), read.file)
    } catch (error) {
      $.ui.log(`image-preview: ${error}`, { to: 'debug' })
    }
    return result
  })

  on('ui.render', { component: 'Placed' }, async ($, e, next) => {
    const row = rows.get(String((e as any).props?.id))
    if (!row) return next(e)
    const { Box, Text, Image, Button } = $.ui.resolve(e) as any
    if (row.pane) {
      return (
        <Box paddingLeft={INDENT}>
          <Button key={String((e as any).props?.id)} plain dimColor label={`${row.label} · click to open`} onPress={() => openPane($, row)} />
        </Box>
      )
    }
    return (
      <Box flexDirection="column" paddingLeft={INDENT}>
        {row.png ? <Image source={{ png: row.png }} columns={row.columns} rows={row.rows} alt={`[${row.label}]`} /> : null}
        <Text dimColor>{row.label}</Text>
      </Box>
    )
  })
}
