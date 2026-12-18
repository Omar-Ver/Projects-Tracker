// Copies each column's header text onto its cells (data-label) in tables marked .table-stack, so on phones,
// where those tables show one card per row, every value carries its column name (see .table-stack in index.css).
function label() {
  for (const table of document.querySelectorAll('table.table-stack')) {
    const heads = [...table.querySelectorAll(':scope > thead th')].map((th) => th.textContent.trim())
    for (const tr of table.querySelectorAll(':scope > tbody > tr')) {
      let col = 0
      for (const td of tr.children) {
        // the first column is the row's title; a cell spanning columns (an empty state, a detail row) gets no name
        const name = col === 0 || td.colSpan > 1 ? '' : heads[col] || ''
        if (td.dataset.label !== name) td.dataset.label = name
        col += td.colSpan || 1
      }
    }
  }
}

let queued = false
export function startTableStack() {
  label()
  new MutationObserver(() => {
    if (queued) return
    queued = true
    requestAnimationFrame(() => { queued = false; label() })
  }).observe(document.body, { childList: true, subtree: true })
}
