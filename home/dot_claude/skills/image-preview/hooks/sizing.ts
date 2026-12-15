// The two choices the mod makes about an image Claude read: where to show it, and how many cells it takes.

export type Cell = { width: number; height: number }

export type Box = { columns: number; rows: number; width: number; height: number }

// A box of cells in the image's proportions, at most maxColumns by maxRows; a small image keeps its own size.
// Ghostty stretches a picture to fill its box, so the box must carry the cell's own shape (11x36 px under foot's font).
export function fitBox(width: number, height: number, cell: Cell, maxColumns: number, maxRows: number): Box {
  let columns = Math.max(1, Math.min(maxColumns, Math.ceil(width / cell.width)))
  let rows = Math.max(1, Math.round((columns * cell.width * height) / (width * cell.height)))
  if (rows > maxRows) {
    rows = maxRows
    columns = Math.max(1, Math.round((rows * cell.height * width) / (height * cell.width)))
  }
  return { columns, rows, width: columns * cell.width, height: rows * cell.height }
}

export type Terminal = { tmux: boolean; termname: string; features: string }

// inline: the picture under the Read line, where Claude Code can draw it (Ghostty, kitty) or its alt elsewhere.
// pane: a tmux client that draws sixel but not kitty graphics, as foot does, gets the picture in a pane beside Claude.
export function route(t: Terminal): 'inline' | 'pane' {
  if (!t.tmux || /ghostty|kitty/.test(t.termname)) return 'inline'
  return t.features.split(',').includes('sixel') ? 'pane' : 'inline'
}
