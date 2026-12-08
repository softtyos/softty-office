import JSZip from 'jszip'

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
}

function wrapHtml(title: string, body: string, isDark: boolean): string {
  const bg = isDark ? '#0f172a' : '#f8fafc'
  const cardBg = isDark ? '#1e293b' : '#ffffff'
  const text = isDark ? '#f1f5f9' : '#0f172a'
  const muted = isDark ? '#94a3b8' : '#64748b'
  const border = isDark ? '#334155' : '#e2e8f0'
  const accent = '#2563eb'
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=4.0, user-scalable=yes" />
<title>${escapeHtml(title)}</title>
<style>
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 14px 12px 40px;
    background: ${bg};
    color: ${text};
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    font-size: 15px;
    line-height: 1.65;
    word-wrap: break-word;
  }
  .doc-paper {
    background: ${cardBg};
    border: 1px solid ${border};
    border-radius: 12px;
    padding: 18px 16px;
    max-width: 820px;
    margin: 0 auto;
  }
  h1, h2, h3 { margin: 14px 0 8px; line-height: 1.35; }
  h1 { font-size: 20px; }
  h2 { font-size: 17px; }
  h3 { font-size: 15.5px; }
  p { margin: 0 0 10px; }
  table {
    width: 100%;
    border-collapse: collapse;
    margin: 12px 0;
    font-size: 13px;
  }
  th, td {
    border: 1px solid ${border};
    padding: 7px 9px;
    text-align: left;
    vertical-align: top;
    white-space: nowrap;
  }
  th {
    background: ${isDark ? '#0f172a' : '#f1f5f9'};
    font-weight: 600;
  }
  .table-wrap {
    overflow-x: auto;
    -webkit-overflow-scrolling: touch;
    margin: 10px 0;
  }
  .sheet-tabs {
    display: flex;
    gap: 8px;
    overflow-x: auto;
    padding-bottom: 10px;
    margin-bottom: 10px;
    border-bottom: 1px solid ${border};
  }
  .sheet-tab {
    padding: 6px 12px;
    border-radius: 8px;
    border: 1px solid ${border};
    background: ${cardBg};
    color: ${text};
    font-size: 13px;
    font-weight: 600;
    white-space: nowrap;
    cursor: pointer;
  }
  .sheet-tab.active {
    background: ${accent};
    border-color: ${accent};
    color: #fff;
  }
  .sheet-pane { display: none; }
  .sheet-pane.active { display: block; }
  .slide-card {
    background: ${cardBg};
    border: 1px solid ${border};
    border-radius: 12px;
    padding: 18px 16px;
    margin: 0 auto 14px;
    max-width: 820px;
  }
  .slide-num {
    font-size: 11px;
    font-weight: 700;
    color: ${accent};
    text-transform: uppercase;
    letter-spacing: 0.06em;
    margin-bottom: 8px;
  }
  .empty { color: ${muted}; text-align: center; padding: 24px 12px; }
</style>
</head>
<body>${body}</body>
</html>`
}

/** Parse real .docx binary (base64) into clean readable HTML */
export async function renderDocxToHtml(base64: string, title: string, isDark: boolean): Promise<string> {
  const zip = await JSZip.loadAsync(base64, { base64: true })
  const docXml = await zip.file('word/document.xml')?.async('string')
  if (!docXml) {
    return wrapHtml(title, `<div class="doc-paper"><p class="empty">Không tìm thấy nội dung trong tệp DOCX.</p></div>`, isDark)
  }

  const parts: string[] = []
  // Extract paragraphs (<w:p>...</w:p>)
  const paraMatches = docXml.match(/<w:p[\s>][\s\S]*?<\/w:p>/g) || []
  for (const pXml of paraMatches) {
    const texts: string[] = []
    const tMatches = pXml.match(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g) || []
    for (const t of tMatches) {
      const inner = t.replace(/^<w:t[^>]*>/, '').replace(/<\/w:t>$/, '')
      texts.push(decodeXmlEntities(inner))
    }
    const line = texts.join('').trim()
    if (!line) continue
    const isHeading1 = /w:val="Heading1"|w:val="Title"/i.test(pXml)
    const isHeading2 = /w:val="Heading2"|w:val="Subtitle"/i.test(pXml)
    const isBold = /<w:b(?:\s|\/|>)/.test(pXml) && line.length < 90
    if (isHeading1) parts.push(`<h1>${escapeHtml(line)}</h1>`)
    else if (isHeading2) parts.push(`<h2>${escapeHtml(line)}</h2>`)
    else if (isBold) parts.push(`<p><strong>${escapeHtml(line)}</strong></p>`)
    else parts.push(`<p>${escapeHtml(line)}</p>`)
  }

  const body =
    parts.length > 0
      ? `<div class="doc-paper">${parts.join('\n')}</div>`
      : `<div class="doc-paper"><p class="empty">Tệp Word trống hoặc chỉ chứa hình ảnh/đối tượng đồ họa.</p></div>`
  return wrapHtml(title, body, isDark)
}

function colRefToIndex(ref: string): number {
  const letters = ref.replace(/[0-9]/g, '').toUpperCase()
  let idx = 0
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64)
  }
  return Math.max(0, idx - 1)
}

/** Parse real .xlsx binary (base64) into interactive tabbed HTML tables */
export async function renderXlsxToHtml(base64: string, title: string, isDark: boolean): Promise<string> {
  const zip = await JSZip.loadAsync(base64, { base64: true })

  // Shared strings
  const sharedStrings: string[] = []
  const ssXml = await zip.file('xl/sharedStrings.xml')?.async('string')
  if (ssXml) {
    const siMatches = ssXml.match(/<si[\s>][\s\S]*?<\/si>/g) || []
    for (const si of siMatches) {
      const tMatches = si.match(/<t[^>]*>([\s\S]*?)<\/t>/g) || []
      const text = tMatches
        .map((t) => decodeXmlEntities(t.replace(/^<t[^>]*>/, '').replace(/<\/t>$/, '')))
        .join('')
      sharedStrings.push(text)
    }
  }

  // Sheet names from workbook.xml
  const sheetNames: string[] = []
  const wbXml = await zip.file('xl/workbook.xml')?.async('string')
  if (wbXml) {
    const sheetMatches = wbXml.match(/<sheet\b[^>]*>/g) || []
    for (const s of sheetMatches) {
      const m = s.match(/name="([^"]+)"/)
      if (m) sheetNames.push(decodeXmlEntities(m[1]))
    }
  }

  // Find worksheet files
  const sheetFiles = Object.keys(zip.files)
    .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
    .sort((a, b) => {
      const na = parseInt(a.match(/(\d+)\.xml$/)?.[1] || '0', 10)
      const nb = parseInt(b.match(/(\d+)\.xml$/)?.[1] || '0', 10)
      return na - nb
    })

  if (sheetFiles.length === 0) {
    return wrapHtml(title, `<div class="doc-paper"><p class="empty">Không tìm thấy trang tính trong tệp XLSX.</p></div>`, isDark)
  }

  const tabsHtml: string[] = []
  const panesHtml: string[] = []

  for (let sIdx = 0; sIdx < sheetFiles.length; sIdx++) {
    const name = sheetNames[sIdx] || `Sheet ${sIdx + 1}`
    tabsHtml.push(
      `<button class="sheet-tab${sIdx === 0 ? ' active' : ''}" onclick="showSheet(${sIdx})">${escapeHtml(name)}</button>`,
    )

    const xml = await zip.file(sheetFiles[sIdx])?.async('string')
    const rowMatches = (xml?.match(/<row[\s>][\s\S]*?<\/row>/g) || []).slice(0, 300)
    const rows: string[][] = []
    let maxCols = 0

    for (const rXml of rowMatches) {
      const rowCells: string[] = []
      const cMatches = rXml.match(/<c\b[^>]*>[\s\S]*?<\/c>/g) || []
      for (const cXml of cMatches) {
        const refMatch = cXml.match(/\br="([A-Z]+\d+)"/i)
        const colIdx = refMatch ? colRefToIndex(refMatch[1]) : rowCells.length
        const typeMatch = cXml.match(/\bt="([^"]+)"/)
        const cellType = typeMatch ? typeMatch[1] : ''
        let val = ''
        if (cellType === 'inlineStr') {
          const tM = cXml.match(/<t[^>]*>([\s\S]*?)<\/t>/)
          val = tM ? decodeXmlEntities(tM[1]) : ''
        } else {
          const vM = cXml.match(/<v[^>]*>([\s\S]*?)<\/v>/)
          if (vM) {
            const raw = decodeXmlEntities(vM[1])
            val = cellType === 's' ? sharedStrings[Number(raw)] ?? raw : raw
          }
        }
        rowCells[colIdx] = val
        if (colIdx + 1 > maxCols) maxCols = colIdx + 1
      }
      if (rowCells.some((v) => v && v.trim() !== '')) {
        rows.push(rowCells)
      }
    }

    const colLimit = Math.min(maxCols, 40)
    let tableHtml = '<p class="empty">Trang tính trống.</p>'
    if (rows.length > 0 && colLimit > 0) {
      const trs = rows
        .map((r, rIdx) => {
          const tag = rIdx === 0 ? 'th' : 'td'
          const tds = Array.from({ length: colLimit })
            .map((_, cIdx) => `<${tag}>${escapeHtml(r[cIdx] ?? '')}</${tag}>`)
            .join('')
          return `<tr>${tds}</tr>`
        })
        .join('')
      tableHtml = `<div class="table-wrap"><table>${trs}</table></div>`
    }

    panesHtml.push(`<div id="sheet-${sIdx}" class="sheet-pane${sIdx === 0 ? ' active' : ''}">${tableHtml}</div>`)
  }

  const script = `<script>
    function showSheet(idx) {
      document.querySelectorAll('.sheet-tab').forEach((el, i) => el.classList.toggle('active', i === idx));
      document.querySelectorAll('.sheet-pane').forEach((el, i) => el.classList.toggle('active', i === idx));
    }
  </script>`

  const body = `<div class="doc-paper"><div class="sheet-tabs">${tabsHtml.join('')}</div>${panesHtml.join('')}</div>${script}`
  return wrapHtml(title, body, isDark)
}

/** Parse real .pptx binary (base64) into slide cards HTML */
export async function renderPptxToHtml(base64: string, title: string, isDark: boolean): Promise<string> {
  const zip = await JSZip.loadAsync(base64, { base64: true })
  const slideFiles = Object.keys(zip.files)
    .filter((k) => /^ppt\/slides\/slide\d+\.xml$/i.test(k))
    .sort((a, b) => {
      const na = parseInt(a.match(/(\d+)\.xml$/)?.[1] || '0', 10)
      const nb = parseInt(b.match(/(\d+)\.xml$/)?.[1] || '0', 10)
      return na - nb
    })

  if (slideFiles.length === 0) {
    return wrapHtml(title, `<div class="doc-paper"><p class="empty">Không tìm thấy slide trong tệp PPTX.</p></div>`, isDark)
  }

  const cards: string[] = []
  for (let i = 0; i < slideFiles.length; i++) {
    const xml = await zip.file(slideFiles[i])?.async('string')
    const pMatches = xml?.match(/<a:p[\s>][\s\S]*?<\/a:p>/g) || []
    const lines: string[] = []
    for (const p of pMatches) {
      const tMatches = p.match(/<a:t[^>]*>([\s\S]*?)<\/a:t>/g) || []
      const line = tMatches
        .map((t) => decodeXmlEntities(t.replace(/^<a:t[^>]*>/, '').replace(/<\/a:t>$/, '')))
        .join('')
        .trim()
      if (line) lines.push(line)
    }
    const heading = lines[0] ? `<h2>${escapeHtml(lines[0])}</h2>` : ''
    const rest = lines
      .slice(1)
      .map((l) => `<p>• ${escapeHtml(l)}</p>`)
      .join('')
    cards.push(
      `<div class="slide-card"><div class="slide-num">Slide ${i + 1} / ${slideFiles.length}</div>${heading}${rest || '<p class="empty">(Slide hình ảnh / không có văn bản)</p>'}</div>`,
    )
  }

  return wrapHtml(title, cards.join('\n'), isDark)
}
