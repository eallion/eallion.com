'use strict';

/**
 * 统一 Ghost 历史文章的 Markdown 结构。
 *
 * 只做确定性的、可重复执行的改写，并且只改会影响最终 HTML 的部分：
 *   1. 标题级别：按大纲嵌套深度重排为 h2/h3/h4……（文章标题是 h1）。
 *      行首的 Markdown # 标题和行首的 <h1>~<h6> 标签一起参与计算。
 *   2. 站内绝对链接：https://www.eallion.com/xxx -> /xxx
 *   3. 空图片 / 空链接：![]() 会渲染成 <img src alt>，直接删除
 *
 * 不改正文措辞、不合并段落、不做中英文空格、不转换 HTML 块。
 * 代码块（``` 与 ~~~）内的内容一律跳过；行内代码里的 <h3> 之类不会被当作标题。
 */

const FENCE = /(```[\s\S]*?```|~~~[\s\S]*?~~~)/g;
const MD_HEADING = /^(#{1,6})([ \t]+)/gm;
const HTML_HEADING = /^[ \t]*<h([1-6])([^>]*)>([\s\S]*?)<\/h\1>/gm;

function maskFences(md) {
  const blocks = [];
  const masked = md.replace(FENCE, (m) => {
    blocks.push(m);
    return `\x00FENCE${blocks.length - 1}\x00`;
  });
  return { masked, blocks };
}

function unmaskFences(md, blocks) {
  return md.replace(/\x00FENCE(\d+)\x00/g, (_, i) => blocks[Number(i)]);
}

/**
 * 按嵌套深度重排标题：第一个标题永远是 h2，
 * 更深的标题最多比上一层深一级，同级标题级别一致。
 */
function normalizeHeadings(md) {
  const tokens = [];

  for (const m of md.matchAll(MD_HEADING)) {
    tokens.push({ at: m.index, level: m[1].length, start: m.index, end: m.index + m[1].length });
  }
  for (const m of md.matchAll(HTML_HEADING)) {
    tokens.push({
      at: m.index,
      level: Number(m[1]),
      start: m.index,
      end: m.index + m[0].length,
      attrs: m[2],
      inner: m[3]
    });
  }
  if (!tokens.length) return md;

  tokens.sort((a, b) => a.at - b.at);

  const stack = [];
  const edits = [];
  for (const t of tokens) {
    while (stack.length && stack[stack.length - 1] >= t.level) stack.pop();
    const level = Math.min(6, 2 + Math.min(stack.length, 4));
    stack.push(t.level);
    edits.push({
      start: t.start,
      end: t.end,
      text: t.inner === undefined ? '#'.repeat(level) : `<h${level}${t.attrs}>${t.inner}</h${level}>`
    });
  }

  let out = md;
  edits.sort((a, b) => b.start - a.start);
  for (const e of edits) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  return out;
}

/**
 * 站内链接改根相对路径：避免裸域 301、切换域名时不会断链、HTML 也更短。
 */
function normalizeInternalLinks(md) {
  return md
    .replace(
      /\]\(https?:\/\/(?:www\.)?eallion\.com(\/[^)\s]*)?(\s+"[^"]*")?\)/g,
      (_m, p, title) => `](${p || '/'}${title || ''})`
    )
    .replace(/href="https?:\/\/(?:www\.)?eallion\.com(\/[^"]*)?"/g, (_m, p) => `href="${p || '/'}"`);
}

function removeEmptyMedia(md) {
  return md
    .replace(/!\[\]\(\s*\)[ \t]*/g, '')
    .replace(/^\[\]\(\s*\)[ \t]*$/gm, '');
}

function normalizeMarkdown(md) {
  if (!md) return md;
  const { masked, blocks } = maskFences(md);
  let out = normalizeHeadings(masked);
  out = normalizeInternalLinks(out);
  out = removeEmptyMedia(out);
  return unmaskFences(out, blocks);
}

module.exports = { normalizeMarkdown };
