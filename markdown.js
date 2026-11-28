/* Small, safe Markdown renderer. All text is HTML-escaped before any markup is added,
   and links are limited to http(s)/mailto, so untrusted content cannot inject HTML. */
(function (AG) {
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

  function safeUrl(raw) {
    try { const u = new URL(raw.trim()); return ["http:", "https:", "mailto:"].includes(u.protocol) ? u.href : null; }
    catch (e) { return null; }
  }
  const anchor = (href, label) => '<a href="' + esc(href) + '" target="_blank" rel="noopener noreferrer">' + label + "</a>";

  function emphasis(s) {
    return s
      .replace(/\*\*([^*\n]+?)\*\*|__([^_\n]+?)__/g, (m, a, b) => "<strong>" + (a || b) + "</strong>")
      .replace(/(^|[^*\w])\*([^*\n]+?)\*(?!\*)/g, "$1<em>$2</em>")
      .replace(/(^|[^_\w])_([^_\n]+?)_(?![_\w])/g, "$1<em>$2</em>")
      .replace(/~~([^~\n]+?)~~/g, "<del>$1</del>");
  }

  function inline(src) {
    const stash = [];
    const keep = (html) => "\u0000" + (stash.push(html) - 1) + "\u0000";
    let s = src.replace(/`([^`\n]+)`/g, (m, c) => keep("<code>" + esc(c) + "</code>"));
    s = s.replace(/\[([^\]\n]+)\]\((\S+?)\)/g, (m, label, url) => {
      const href = safeUrl(url);
      return href ? keep(anchor(href, emphasis(esc(label)))) : m;
    });
    s = s.replace(/https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"\]]/g, (url) => {
      const href = safeUrl(url);
      return href ? keep(anchor(href, esc(url))) : url;
    });
    s = emphasis(esc(s));
    for (let i = 0; i < 3 && /\u0000\d+\u0000/.test(s); i++) s = s.replace(/\u0000(\d+)\u0000/g, (m, n) => stash[+n]);
    return s;
  }

  /* ---- syntax highlighting (lightweight, language-agnostic) ---- */
  const KEYWORDS = new Set(("as async await break case catch class const continue def default del delete do elif else enum except export extends false finally fn for from function if impl import in interface is lambda let match new nil none None null of pass pub raise return self static struct super switch this throw true True False try type typeof undefined use var void while with yield and or not echo fi then done select where").split(" "));
  const HASH_LANGS = new Set(["py", "python", "sh", "bash", "shell", "zsh", "yaml", "yml", "rb", "ruby", "toml", "ini", "dockerfile", "r", "pl", "perl"]);

  function highlight(code, lang) {
    lang = (lang || "").toLowerCase();
    const comment = ["html", "xml", "svg"].includes(lang) ? "<!--[\\s\\S]*?-->"
      : HASH_LANGS.has(lang) ? "#[^\\n]*"
      : lang === "sql" ? "--[^\\n]*|/\\*[\\s\\S]*?\\*/"
      : "//[^\\n]*|/\\*[\\s\\S]*?\\*/";
    const re = new RegExp("(?<c>" + comment + ")|(?<s>\"(?:\\\\.|[^\"\\\\\\n])*\"|'(?:\\\\.|[^'\\\\\\n])*'|`(?:\\\\.|[^`\\\\])*`)|(?<n>\\b\\d+(?:\\.\\d+)?\\b)|(?<k>\\b[A-Za-z_][A-Za-z0-9_]*\\b)", "g");
    let out = "", last = 0, m;
    while ((m = re.exec(code))) {
      out += esc(code.slice(last, m.index));
      const g = m.groups;
      const cls = g.c ? "c" : g.s ? "s" : g.n ? "n" : KEYWORDS.has(g.k) ? "k" : null;
      out += cls ? '<span class="tk-' + cls + '">' + esc(m[0]) + "</span>" : esc(m[0]);
      last = re.lastIndex;
    }
    return out + esc(code.slice(last));
  }

  function codeBlock(code, lang) {
    const label = esc(lang || "code");
    return '<div class="codeblock"><div class="codebar"><span>' + label +
      '</span><button type="button" class="copy-code" aria-label="Copy code"><svg class="i"><use href="#i-copy"/></svg><span>Copy</span></button></div>' +
      "<pre><code>" + highlight(code, lang) + "</code></pre></div>";
  }

  /* ---- block parsing ---- */
  const LIST_RE = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
  const TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
  const splitRow = (row) => row.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());

  function buildList(items) {
    let pos = 0;
    function level(indent) {
      const tag = items[pos].ordered ? "ol" : "ul";
      let html = "<" + tag + ">";
      while (pos < items.length && items[pos].indent >= indent) {
        if (items[pos].indent > indent) { html += level(items[pos].indent); continue; }
        html += "<li>" + inline(items[pos].text);
        pos++;
        if (pos < items.length && items[pos].indent > indent) html += level(items[pos].indent);
        html += "</li>";
      }
      return html + "</" + tag + ">";
    }
    let html = "";
    while (pos < items.length) html += level(items[pos].indent);
    return html;
  }

  function startsBlock(line, next) {
    return /^\s*(```|~~~)/.test(line) || /^#{1,6}\s/.test(line) || /^\s*>/.test(line) || LIST_RE.test(line) ||
      /^\s*([-*_])(\s*\1){2,}\s*$/.test(line) || (line.includes("|") && next !== undefined && TABLE_SEP.test(next));
  }

  function render(text) {
    const lines = String(text || "").replace(/\r\n?/g, "\n").replace(/\u0000/g, "").split("\n");
    const out = [];
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      let m = line.match(/^\s*(```|~~~)\s*([\w+#.-]*)/);
      if (m) {
        const buf = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith(m[1])) buf.push(lines[i++]);
        i++;
        out.push(codeBlock(buf.join("\n"), m[2]));
        continue;
      }
      if (!line.trim()) { i++; continue; }
      if ((m = line.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/))) { const n = Math.min(m[1].length + 1, 6); out.push("<h" + n + ">" + inline(m[2]) + "</h" + n + ">"); i++; continue; }
      if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { out.push("<hr>"); i++; continue; }
      if (line.includes("|") && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1])) {
        const head = splitRow(line);
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].trim() && lines[i].includes("|")) rows.push(splitRow(lines[i++]));
        out.push('<div class="table-wrap"><table><thead><tr>' + head.map((c) => "<th>" + inline(c) + "</th>").join("") +
          "</tr></thead><tbody>" + rows.map((r) => "<tr>" + head.map((_, k) => "<td>" + inline(r[k] || "") + "</td>").join("") + "</tr>").join("") + "</tbody></table></div>");
        continue;
      }
      if (/^\s*>/.test(line)) {
        const buf = [];
        while (i < lines.length && /^\s*>/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ""));
        out.push("<blockquote>" + render(buf.join("\n")) + "</blockquote>");
        continue;
      }
      if (LIST_RE.test(line)) {
        const items = [];
        while (i < lines.length) {
          const lm = lines[i].match(LIST_RE);
          if (lm) { items.push({ indent: lm[1].replace(/\t/g, "    ").length, ordered: /\d/.test(lm[2]), text: lm[3] }); i++; }
          else if (items.length && /^\s{2,}\S/.test(lines[i])) { items[items.length - 1].text += " " + lines[i].trim(); i++; }
          else break;
        }
        out.push(buildList(items));
        continue;
      }
      const buf = [];
      while (i < lines.length && lines[i].trim() && (buf.length === 0 || !startsBlock(lines[i], lines[i + 1]))) buf.push(lines[i++]);
      out.push("<p>" + buf.map(inline).join("<br>") + "</p>");
    }
    return out.join("\n");
  }

  AG.markdown = { render, esc };
})(window.AG);
