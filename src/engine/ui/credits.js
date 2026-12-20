// FRONT END: CREDITS.md turned into blocks for the Credits screen (pure,
// tested in node). frontend.js bundles CREDITS.md as text at build time
// (esbuild: import ... with { type: 'text' }), so the screen always shows the
// file as it is: nothing to keep in step by hand.
//
// Blocks: { t: 'h1' | 'h2' | 'h3' | 'p' | 'li' | 'row' | 'head', text } with
// markdown marks (**bold**, `code`, [text](url)) taken out; table rows become
// 'row' blocks with the cells joined by an em dash, the table's header 'head'.

export function plainInline(s) {
  return String(s)
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/(^|\s)\*([^*\s][^*]*)\*(?=\s|$|[.,;:])/g, '$1$2')
    .trim();
}

export function parseCredits(md) {
  const out = [];
  const lines = String(md || '').replace(/\r\n?/g, '\n').split('\n');
  let para = [];
  let tableRow = 0;
  const flush = () => { if (para.length) { out.push({ t: 'p', text: plainInline(para.join(' ')) }); para = []; } };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { flush(); tableRow = 0; continue; }
    let m;
    if ((m = /^(#{1,3})\s+(.*)$/.exec(line))) { flush(); tableRow = 0; out.push({ t: 'h' + m[1].length, text: plainInline(m[2]) }); continue; }
    if (line.startsWith('|')) {
      flush();
      const cells = line.replace(/^\||\|$/g, '').split('|').map((c) => plainInline(c));
      if (cells.every((c) => /^:?-{2,}:?$/.test(c) || c === '')) continue;   // the separator line
      out.push({ t: tableRow === 0 ? 'head' : 'row', text: cells.filter(Boolean).join(' — ') });
      tableRow++;
      continue;
    }
    if ((m = /^[-*+]\s+(.*)$/.exec(line))) { flush(); out.push({ t: 'li', text: plainInline(m[1]) }); continue; }
    para.push(line);
  }
  flush();
  return out.filter((b) => b.text);
}
