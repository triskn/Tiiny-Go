(() => {
  'use strict';

  // A deliberately small Markdown dialect. Model text never becomes markup,
  // CSS, a class name, or executable content. Only explicit HTTP(S) links
  // can create a URL, and nothing fetches remote content during rendering.
  const heading = /^ {0,3}(#{1,6})[ \t]+(.*)$/;
  const fence = /^ {0,3}(`{3,}|~{3,})[ \t]*(.*)$/;
  const item = /^([ \t]{0,24})([-+*]|\d{1,6}[.)])[ \t]+(\S.*)$/;
  const quote = /^ {0,3}>[ \t]?/;
  const rule = /^ {0,3}(?:-{3,}|\*{3,}|_{3,})\s*$/;
  const keywords = new Set(('as async await break case catch class const continue def do else elif except export ' +
    'extends finally for from func function if import in interface lambda let match new of pass public private ' +
    'raise return static switch this throw try type var void while with yield self and or not is then fi done ' +
    'select where join on union group by order limit insert into values update set create table delete').split(' '));
  const literals = new Set(['true', 'false', 'null', 'none', 'undefined', 'nil', 'nan']);
  const highlightable = /^(?:js|jsx|javascript|ts|tsx|typescript|py|python\d?|sh|bash|zsh|shell|json|jsonc|c|cpp|c\+\+|c#|cs|go|rust|rs|java|swift|sql|ruby|rb|php|yaml|yml|toml|kotlin|kt|dart|css|html|xml)$/i;

  function href(raw) {
    if (!/^https?:\/\//i.test(raw) || /[\s\\\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(raw)) return null;
    try {
      const u = new URL(raw);
      return u.username || u.password ? null : u.href;
    } catch { return null; }
  }

  function copyCode(button, code, label) {
    let timer;
    button.addEventListener('click', async () => {
      clearTimeout(timer);
      try {
        await navigator.clipboard.writeText(code.textContent);
        label.textContent = 'Copied';
      } catch {
        const selection = window.getSelection();
        if (selection && code.isConnected) {
          const range = document.createRange();
          range.selectNodeContents(code);
          selection.removeAllRanges();
          selection.addRange(range);
        }
        label.textContent = 'Copy manually';
      }
      timer = setTimeout(() => { label.textContent = 'Copy'; }, 2100);
    });
  }

  // Only the final, still changing line needs speculative delimiters. Never
  // invent a URL. The definitive pass parses exactly what the model sent.
  function provisional(s) {
    if (!/[\\`*_~[]/.test(s)) return s;
    const open = [];
    const syntax = /\\.?|`{1,2}|\*{1,2}|_{1,2}|~{1,2}|!?\[/g;
    for (let match; (match = syntax.exec(s));) {
      const mark = match[0], i = match.index, end = syntax.lastIndex;
      const top = open[open.length - 1];
      if (top?.startsWith('`')) {
        if (top === mark) open.pop();
        else if (end === s.length && mark === '`') s = s.slice(0, i);
        continue;
      }
      if (mark.startsWith('[') || mark === '![') {
        const rest = s.slice(end, end + 2351);
        const label = /^[^[\]\n]{0,300}/.exec(rest)[0];
        const tail = rest.slice(label.length);
        if (end + rest.length === s.length &&
            (!tail || /^\](?:\([^\s()]{0,2048})?$/.test(tail)) &&
            !(tail === ']' && /^\d+$/.test(label))) {
          s = s.slice(0, i) + label;
          syntax.lastIndex = i;
        } else {
          const closed = /^\]\([^\s()]{1,2048}\)/.exec(tail);
          if (closed) syntax.lastIndex += label.length + closed[0].length;
        }
        continue;
      }
      if (mark[0] === '\\') {
        if (mark.length === 1) s = s.slice(0, i);
        continue;
      }
      if (top === mark && !/\s/.test(s[i - 1])) {
        open.pop();
      } else if (end === s.length) {
        if (mark[0] !== '_' || top?.[0] === '_' || !/[a-z\d]/i.test(s[i - 1] || '')) s = s.slice(0, i);
      } else if (mark !== '~' && !/\s/.test(s[end]) &&
                 !(mark[0] === '_' && /[a-z\d]/i.test(s[i - 1] || '')) && open.length < 4) {
        open.push(mark);
      }
    }
    if (!open.length) return s;
    const body = s.trimEnd();
    return body + open.reverse().join('') + s.slice(body.length);
  }

  // Patch only changed nodes. Appending to an existing Text preserves ranges
  // inside it. Keep scroll containers, focused controls and their listeners.
  const highlights = new WeakMap();
  function patch(parent, next, current = parent.firstChild) {
    if (next.nodeName === 'CODE' && highlights.has(next)) {
      const state = highlights.get(next);
      current = parent.childNodes[state.from] || null;
      highlights.set(parent, state);
    }
    while (next.firstChild) {
      if (!current) { parent.append(...next.childNodes); return; }
      const fresh = next.removeChild(next.firstChild), after = current.nextSibling;
      if (current.nodeName !== fresh.nodeName || current.className !== fresh.className ||
          (fresh.nodeName === 'A' && fresh.href !== current.href)) {
        current.replaceWith(fresh);
      } else if (fresh.nodeType === Node.TEXT_NODE) {
        if (fresh.data !== current.data) {
          if (fresh.data.startsWith(current.data)) current.appendData(fresh.data.slice(current.length));
          else current.data = fresh.data;
        }
      } else if (fresh.nodeName !== 'BUTTON') {
        if (fresh.nodeName === 'OL' && current.start !== fresh.start) current.start = fresh.start;
        patch(current, fresh);
      }
      current = after;
    }
    while (current) {
      const after = current.nextSibling;
      current.remove();
      current = after;
    }
  }

  const streams = new WeakMap();
  function stream(host, text, lang) {
    render(host, text, lang, true);
  }

  function render(host, text, lang = 'en', live = false) {
    const raw = String(text ?? '').replace(/\r\n?/g, '\n');
    const previous = streams.get(host);
    const reuse = previous && previous.lang === lang && previous.first === host.firstChild &&
      previous.last === host.lastChild && raw.startsWith(previous.raw);
    if (live && reuse && previous.raw === raw) return;
    streams.delete(host);
    // Keep a checkpoint after a confirmed block boundary. A single packet may
    // correct or replace prior text, in which case parse the new snapshot.
    const prefix = live && reuse ? previous : {offset: 0, count: 0, budget: 6200};
    const root = document.createDocumentFragment();
    // Limit DOM amplification. Oversized or deeply fragmented replies remain
    // readable in full as plain text, even on low-memory phones.
    let {budget, count, offset} = prefix;
    let lockedLine = 0, lockedCount = count, lockedBudget = budget;
    const overflow = Symbol();
    function el(parent, tag, cls, value) {
      if (--budget < 0) throw overflow;
      if (parent === root) count++;
      const n = document.createElement(tag);
      if (cls) n.className = cls;
      if (value != null) n.textContent = value;
      parent.append(n);
      return n;
    }

    function inline(parent, s, depth = 0, links = true) {
      if (depth === 4 || !/[\\`*_~[]/.test(s)) { parent.append(s); return; }
      const tokens = /\\[\\`*_~[\]|!]|(`{1,2})([^`\n]+)\1|(!?)\[([^\[\]\n]{1,300})\]\(([^\s()]{1,2048})\)|(\*\*?)([^*\n]+)\6|(__?)([^_\n]+)\8|(~~)([^~\n]+)\10/g;
      let pos = 0;
      for (const m of s.matchAll(tokens)) {
        const [token, ticks, code, image, label, url] = m;
        const mark = m[6] || m[8] || m[10];
        const body = m[7] || m[9] || m[11];
        const end = m.index + token.length;
        if (mark && (/^\s|\s$/.test(body) || (mark.includes('_') &&
            (/[a-z\d]/i.test(s[m.index - 1] || '') || /[a-z\d]/i.test(s[end] || ''))))) continue;
        const link = url && links && !image && href(url);
        if (url && !link) continue;
        if (m.index > pos) parent.append(s.slice(pos, m.index));
        if (ticks) el(parent, 'code', '', code);
        else if (url) {
          // Live search answers have not yet been checked against their sources.
          const a = live ? el(parent, 'span', 'stream-link') : el(parent, 'a');
          if (!live) {
            a.href = link;
            a.rel = 'noopener noreferrer';
            a.target = '_blank';
            a.referrerPolicy = 'no-referrer';
          }
          inline(a, label, depth + 1, false);
        } else if (mark) {
          inline(el(parent, mark === '~~' ? 'del' : mark.length === 2 ? 'strong' : 'em'), body, depth + 1, links);
        } else {
          if (--budget < 0) throw overflow;
          parent.append(token.slice(1));
        }
        pos = end;
      }
      if (pos < s.length) parent.append(s.slice(pos));
    }

    function highlight(code, s, language, prior) {
      if (!highlightable.test(language) || s.length > 40000) { code.textContent = s; return; }
      const hashes = /^(py|python\d?|sh|bash|shell|zsh|ruby|rb|yaml|yml|toml)$/i.test(language);
      const sql = /^sql$/i.test(language);
      const tokens = /"(?:[^"\\\n]|\\.)*"?|'(?:[^'\\\n]|\\.)*'?|`(?:[^`\\\n]|\\.)*`?|\/\/|--|#|\b(?:0x[a-f\d]+|\d+(?:\.\d+)?)\b|[a-z_$][\w$]*/gi;
      // Fenced code can stream for thousands of tokens before any outer
      // block is committed. Rescan only from the last complete line's final
      // styled token, keeping earlier Text nodes and syntax spans in place.
      const saved = prior && highlights.get(prior);
      const prev = saved?.kind === language && s.startsWith(saved.source) ? saved : null;
      const from = prev?.children || 0, spent = prev?.spent || 0;
      const boundary = live ? s.lastIndexOf('\n') : -1;
      const startBudget = budget;
      let pos = prev?.pos || 0, children = from;
      const checkpoint = {source: s, kind: language, from, pos, children, spent};
      budget -= spent;
      if (budget < 0) throw overflow;
      tokens.lastIndex = pos;
      let m;
      while ((m = tokens.exec(s))) {
        const t = m[0];
        let cls;
        if ((t === '#' && hashes) || (t === '--' && sql) || (t === '//' && !hashes && !sql)) {
          const newline = s.indexOf('\n', m.index);
          tokens.lastIndex = newline < 0 ? s.length : newline;
          cls = 'comment';
        } else if (/^["'`]/.test(t)) cls = 'string';
        else if (keywords.has(t.toLowerCase())) cls = 'keyword';
        else if (/^\d/.test(t) || literals.has(t.toLowerCase())) cls = 'value';
        else if (s[tokens.lastIndex] === '(') cls = 'fn';
        else continue;
        if (pos < m.index) {
          code.append(s.slice(pos, m.index));
          children++;
        }
        el(code, 'span', 'syntax-' + cls, s.slice(m.index, tokens.lastIndex));
        pos = tokens.lastIndex;
        children++;
        if (pos <= boundary) {
          checkpoint.pos = pos;
          checkpoint.children = children;
          checkpoint.spent = startBudget - budget;
        }
      }
      if (pos < s.length) code.append(s.slice(pos));
      if (live) highlights.set(code, checkpoint);
    }

    function blockCode(parent, info, s) {
      const language = /^[\w.+#-]{1,24}(?:\s|$)/.exec(info)?.[0].trim() || '';
      const box = el(parent, 'div', 'code-box');
      const head = el(box, 'div', 'code-head');
      el(head, 'span', '', language || ('Code'));
      const button = el(head, 'button');
      button.type = 'button';
      button.title = 'Copy code';
      const label = el(button, 'span', '', 'Copy');
      label.setAttribute('aria-live', 'polite');
      const pre = el(box, 'pre');
      pre.tabIndex = 0;
      const code = el(pre, 'code');
      const prior = live && reuse && parent === root && host.children[count - 1];
      highlight(code, s, language, prior && prior.querySelector(':scope > pre > code'));
      copyCode(button, code, label);
    }

    function cells(line, partial = false) {
      if (!line?.includes('|')) return null;
      let s = line.trim();
      if (s.startsWith('|')) s = s.slice(1);
      if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
      const row = [];
      let at = 0, literal = false;
      for (let i = 0; i < s.length; i++) {
        if (s[i] === '\\') { i++; continue; }
        if (s[i] === '`') literal = !literal;
        if (s[i] !== '|' || literal) continue;
        if (row.length >= 15) return null;
        row.push(s.slice(at, i).trim());
        at = i + 1;
      }
      row.push(s.slice(at).trim());
      return row.length > 1 || partial && /^\s*\|/.test(line) ? row : null;
    }

    function list(parent, lines, i, first, tail, depth = 0) {
      const ordered = first[2].length > 1;
      const node = el(parent, ordered ? 'ol' : 'ul');
      if (ordered) node.start = parseInt(first[2], 10);
      let row;
      while (i < lines.length) {
        const entry = item.exec(lines[i]);
        if (!entry) {
          if (!row || !lines[i].trim() || !lines[i].startsWith(first[1] + '  ') || fence.test(lines[i])) break;
          el(row, 'br');
          const content = lines[i].trimStart();
          inline(row, i === tail ? provisional(content) : content);
          i++;
        } else if (entry[1].length > first[1].length) {
          if (!row || depth > 3) break;
          i = list(row, lines, i, entry, tail, depth + 1);
        } else if (entry[1].length < first[1].length || (entry[2].length > 1) !== ordered) break;
        else {
          row = el(node, 'li');
          inline(row, i === tail ? provisional(entry[3]) : entry[3]);
          i++;
        }
      }
      return i;
    }

    function blocks(parent, lines, tail, depth = 0) {
      let p = null;
      for (let i = 0; i < lines.length;) {
        const line = lines[i];
        const open = fence.exec(line);
        const title = heading.exec(line);
        const bullet = item.exec(line);
        const names = cells(line, i === tail);
        const separators = names && cells(lines[i + 1]);
        const partialTable = names && (i === tail ||
          i + 1 === tail && /^[\s:|-]*$/.test(lines[tail]));
        // Wait for a heading, list item or opening fence to become unambiguous.
        if (i === tail && /^\s*(?:#{1,6}|[+*-]|\d{1,6}[.)]|``?|~~?|--|\|)\s*$/.test(line)) break;
        if (!line.trim()) { i++; }
        else if (open) {
          const begin = ++i;
          while (i < lines.length) {
            const closing = fence.exec(lines[i]);
            if (closing && closing[1][0] === open[1][0] && closing[1].length >= open[1].length && !closing[2].trim()) break;
            i++;
          }
          const incomplete = i === tail + 1 && tail >= begin &&
            lines[tail].trim()[0] === open[1][0] && /^ {0,3}(?:`+|~+)\s*$/.test(lines[tail]);
          blockCode(parent, open[2], lines.slice(begin, incomplete ? tail : i).join('\n'));
          i++;
        } else if (title) {
          inline(el(parent, 'h' + title[1].length), i === tail ? provisional(title[2]) : title[2]);
          i++;
        } else if (rule.test(line)) {
          el(parent, 'hr');
          i++;
        } else if (depth < 3 && quote.test(line)) {
          const batch = [];
          while (i < lines.length && quote.test(lines[i])) batch.push(lines[i++].replace(quote, ''));
          blocks(el(parent, 'blockquote'), batch, i === tail + 1 ? batch.length - 1 : -1, depth + 1);
        } else if (bullet) {
          i = list(parent, lines, i, bullet, tail);
        } else if (partialTable || separators && names.length === separators.length && separators.every(v => /^:?-+:?$/.test(v))) {
          const wrap = el(parent, 'div', 'table-wrap');
          wrap.tabIndex = 0;
          const table = el(wrap, 'table');
          const align = (separators || []).map(v => v.endsWith(':') ? (v.startsWith(':') ? 'center' : 'right') : '');
          const row = (body, tag, data) => {
            const tr = el(body, 'tr');
            data.forEach((v, k) => inline(el(tr, tag, align[k]), i === tail ? provisional(v) : v));
          };
          row(el(table, 'thead'), 'th', names);
          i += 2;
          const body = el(table, 'tbody');
          while (i < lines.length) {
            let data = cells(lines[i], i === tail);
            if (i === tail && lines[i].trim() && !fence.test(lines[i])) {
              if (!data && !/^\s*\|/.test(line) && !lines[i].includes('|')) data = [lines[i].trim()];
              if (data && data.length < names.length) data.push(...Array(names.length - data.length).fill(''));
            }
            if (!data || data.length !== names.length || fence.test(lines[i])) break;
            row(body, 'td', data);
            i++;
          }
        } else {
          if (!p) p = el(parent, 'p');
          else el(p, 'br');
          inline(p, i === tail ? provisional(line) : line);
          i++;
          continue;
        }
        p = null;
        // A following complete line rules out continuation of this block.
        if (!depth && i < tail) {
          lockedLine = i;
          lockedCount = count;
          lockedBudget = budget;
        }
      }
    }

    try {
      if (raw.length > 200000) throw overflow;
      const lines = raw.slice(offset).split('\n');
      blocks(root, lines, live ? lines.length - 1 : -1);
      for (let i = 0; i < lockedLine; i++) offset += lines[i].length + 1;
    } catch (error) {
      if (error !== overflow) throw error;
      const plain = document.createElement('p');
      plain.textContent = raw;
      host.replaceChildren(plain);
      return;
    }
    if (reuse) patch(host, root, host.childNodes[prefix.count] || null);
    else host.replaceChildren(root);
    if (live) streams.set(host, {raw, lang, offset, count: lockedCount, budget: lockedBudget,
      first: host.firstChild, last: host.lastChild});
  }

  window.TiinyFormat = Object.freeze({render, stream});
})();
