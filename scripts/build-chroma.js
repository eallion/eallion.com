#!/usr/bin/env node
'use strict';

// Generate Chroma CSS for GitHub Light and GitHub Dark Dimmed.
// Colors follow GitHub's Primer PrettyLights tokens.

const fs = require('node:fs');
const path = require('node:path');

const outFile = path.join(__dirname, '..', 'themes', 'pehe', 'assets', 'css', 'chroma.css');

const light = {
  scope: 'html:not(.dark)',
  bg: '#f6f8fa',
  fg: '#1f2328',
  comment: '#59636e',
  keyword: '#cf222e',
  constant: '#0550ae',
  entity: '#6639ba',
  entityTag: '#0550ae',
  storage: '#1f2328',
  string: '#0a3069',
  variable: '#953800',
  invalidText: '#d1242f',
  invalidBg: '#ffebe9',
  deletedText: '#82071e',
  deletedBg: '#ffebe9',
  insertedText: '#116329',
  insertedBg: '#dafbe1',
  markupBold: '#1f2328',
  heading: '#0550ae',
  lineHighlight: '#818b981f',
  lineNumber: '#59636e',
};

const dimmed = {
  scope: 'html.dark',
  bg: '#262c36',
  fg: '#d1d7e0',
  comment: '#9198a1',
  keyword: '#f47067',
  constant: '#6cb6ff',
  entity: '#dcbdfb',
  entityTag: '#8ddb8c',
  storage: '#f0f6fc',
  string: '#96d0ff',
  variable: '#f69d50',
  invalidText: '#e5534b',
  invalidBg: '#e5534b1a',
  deletedText: '#ffd8d3',
  deletedBg: '#78191b',
  insertedText: '#b4f1b4',
  insertedBg: '#1b4721',
  markupBold: '#f0f6fc',
  heading: '#316dca',
  lineHighlight: '#656c7633',
  lineNumber: '#9198a1',
};

const rules = [
  ['Background', ['.bg'], (p) => `background-color:${p.bg}`],
  ['PreWrapper', ['.chroma'], (p) => `color:${p.fg};background-color:${p.bg};-webkit-text-size-adjust:none`],
  ['Error', ['.chroma .err'], (p) => `color:${p.invalidText};background-color:${p.invalidBg}`],
  ['LineLink', ['.chroma .lnlinks'], () => 'outline:none;text-decoration:none;color:inherit'],
  ['LineTableTD', ['.chroma .lntd'], () => 'vertical-align:top;padding:0;margin:0;border:0'],
  ['LineTable', ['.chroma .lntable'], () => 'border-spacing:0;padding:0;margin:0;border:0'],
  ['LineHighlight', ['.chroma .hl'], (p) => `display:flex;background-color:${p.lineHighlight}`],
  ['LineNumbersTable', ['.chroma .lnt'], (p) => `display:flex;white-space:pre;-webkit-user-select:none;user-select:none;margin-right:0.4em;padding:0 0.4em 0 0.4em;color:${p.lineNumber}`],
  ['LineNumbers', ['.chroma .ln'], (p) => `white-space:pre;-webkit-user-select:none;user-select:none;margin-right:0.4em;padding:0 0.4em 0 0.4em;color:${p.lineNumber}`],
  ['Line', ['.chroma .line'], () => 'display:flex'],
  ['Keyword', ['.chroma .k', '.chroma .kd', '.chroma .kn', '.chroma .kr', '.chroma .kt'], (p) => `color:${p.keyword}`],
  ['KeywordConstant', ['.chroma .kc', '.chroma .kp'], (p) => `color:${p.constant}`],
  ['NameAttribute', ['.chroma .na'], (p) => `color:${p.storage}`],
  ['NameClass', ['.chroma .nc'], (p) => `color:${p.entity}`],
  ['NameConstant', ['.chroma .no'], (p) => `color:${p.constant}`],
  ['NameDecorator', ['.chroma .nd'], (p) => `color:${p.entity}`],
  ['NameEntity', ['.chroma .ni'], (p) => `color:${p.entity}`],
  ['NameException', ['.chroma .ne'], (p) => `color:${p.entity}`],
  ['NameLabel', ['.chroma .nl'], (p) => `color:${p.constant}`],
  ['NameNamespace', ['.chroma .nn'], (p) => `color:${p.fg}`],
  ['NameOther', ['.chroma .nx'], (p) => `color:${p.fg}`],
  ['NameProperty', ['.chroma .py'], (p) => `color:${p.constant}`],
  ['NameTag', ['.chroma .nt'], (p) => `color:${p.entityTag}`],
  ['NameBuiltin', ['.chroma .nb'], (p) => `color:${p.entity}`],
  ['NameBuiltinPseudo', ['.chroma .bp'], (p) => `color:${p.storage}`],
  ['NameVariable', ['.chroma .nv', '.chroma .vc', '.chroma .vg', '.chroma .vi', '.chroma .vm'], (p) => `color:${p.variable}`],
  ['NameFunction', ['.chroma .nf', '.chroma .fm'], (p) => `color:${p.entity}`],
  ['Literal', ['.chroma .l'], (p) => `color:${p.string}`],
  ['LiteralDate', ['.chroma .ld'], (p) => `color:${p.constant}`],
  ['LiteralString', ['.chroma .s', '.chroma .sa', '.chroma .sb', '.chroma .sc', '.chroma .dl', '.chroma .sd', '.chroma .s2', '.chroma .se', '.chroma .sh', '.chroma .si', '.chroma .sx', '.chroma .sr', '.chroma .s1', '.chroma .ss'], (p) => `color:${p.string}`],
  ['LiteralNumber', ['.chroma .m', '.chroma .mb', '.chroma .mf', '.chroma .mh', '.chroma .mi', '.chroma .il', '.chroma .mo'], (p) => `color:${p.constant}`],
  ['Operator', ['.chroma .o', '.chroma .ow', '.chroma .or'], (p) => `color:${p.constant}`],
  ['Punctuation', ['.chroma .p'], (p) => `color:${p.fg}`],
  ['Comment', ['.chroma .c', '.chroma .ch', '.chroma .cm', '.chroma .c1', '.chroma .cs', '.chroma .cp', '.chroma .cpf'], (p) => `color:${p.comment}`],
  ['GenericDeleted', ['.chroma .gd'], (p) => `color:${p.deletedText};background-color:${p.deletedBg}`],
  ['GenericEmph', ['.chroma .ge'], (p) => `color:${p.markupBold};font-style:italic`],
  ['GenericError', ['.chroma .gr'], (p) => `color:${p.invalidText}`],
  ['GenericHeading', ['.chroma .gh'], (p) => `color:${p.heading};font-weight:bold`],
  ['GenericInserted', ['.chroma .gi'], (p) => `color:${p.insertedText};background-color:${p.insertedBg}`],
  ['GenericOutput', ['.chroma .go'], (p) => `color:${p.fg}`],
  ['GenericPrompt', ['.chroma .gp'], (p) => `color:${p.comment}`],
  ['GenericStrong', ['.chroma .gs'], (p) => `color:${p.markupBold};font-weight:bold`],
  ['GenericSubheading', ['.chroma .gu'], (p) => `color:${p.heading};font-weight:bold`],
  ['GenericTraceback', ['.chroma .gt'], (p) => `color:${p.invalidText}`],
  ['GenericUnderline', ['.chroma .gl'], () => 'text-decoration:underline'],
  ['TextWhitespace', ['.chroma .w'], () => 'color:transparent'],
];

function renderPalette(name, p) {
  const lines = [`/* ${name} */`];
  for (const [label, selectors, decl] of rules) {
    const declaration = decl(p);
    const scopedSelectors = selectors.map((selector) => `${p.scope} ${selector}`).join(', ');
    lines.push(`/* ${label} */ ${scopedSelectors} { ${declaration} }`);
  }
  return lines.join('\n');
}

const output = [
  '/* Generated by scripts/build-chroma.js — GitHub Light + GitHub Dark Dimmed */',
  '',
  renderPalette('GitHub Light', light),
  '',
  renderPalette('GitHub Dark Dimmed', dimmed),
  '',
].join('\n');

fs.writeFileSync(outFile, output, 'utf8');
console.log(`Wrote ${outFile}`);
