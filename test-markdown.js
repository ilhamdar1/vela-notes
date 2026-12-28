'use strict';
const assert = require('assert');
const MD = require('./app/markdown.js');

let passed = 0;
function ok(name, fn) {
  try { fn(); passed++; } catch (e) { console.error('FAIL:', name, '\n ', e.message); process.exitCode = 1; }
}

ok('headings + paragraph + hr', () => {
  const ast = MD.parse('# H1\n\n## H2\n\n### H3\n\n---\n\ntext');
  const types = ast.children.map(b => b.type);
  assert.deepStrictEqual(types, ['heading', 'heading', 'heading', 'hr', 'paragraph']);
  assert.deepStrictEqual(ast.children.slice(0, 3).map(b => b.level), [1, 2, 3]);
  const html = MD.render(ast);
  assert(/<h1>H1<\/h1>/.test(html) && /<hr>/.test(html));
});

ok('inline formatting', () => {
  const html = MD.render(MD.parse('**b** *i* ~~d~~ `c<` [l](https://a.b) ![alt](https://x/y.png) [[W]] snake_case_var'));
  assert(html.includes('<strong>b</strong>'));
  assert(html.includes('<em>i</em>'));
  assert(html.includes('<del>d</del>'));
  assert(html.includes('<code>c&lt;</code>'));
  assert(html.includes('href="https://a.b"'));
  assert(html.includes('<img class="md-img" src="https://x/y.png" alt="alt"'));
  assert(html.includes('[[W]]'));
  assert(html.includes('snake_case_var'));
});

ok('xss: raw html escaped and javascript: url dropped', () => {
  const html = MD.render(MD.parse('<img src=x onerror=alert(1)>\n\n[x](javascript:alert(1)) [y](data:text/html,hi)'));
  assert(!/<img src=x/.test(html));
  assert(html.includes('&lt;img'));
  assert(!/href="javascript:/.test(html));
  assert(!/href="data:/.test(html));
});

ok('code block + highlighter', () => {
  const src = '```python\ndef f(x):\n    # c\n    return "s" if x else 1\n```\n\n```js\nconst a = `t${x}`; // hi\n```\n\n```unknown\n<b>x</b>\n```';
  const ast = MD.parse(src);
  assert.strictEqual(ast.children[0].type, 'code');
  assert.strictEqual(ast.children[0].lang, 'python');
  assert.strictEqual(ast.children[0].closed, true);
  const html = MD.render(ast, { mode: 'preview' });
  assert(html.includes('class="code-block"'));
  assert(html.includes('code-lang">python<'));
  assert(html.includes('data-code-copy'));
  assert(html.includes('syn-kw">def<'));
  assert(html.includes('syn-com"># c<'));
  assert(html.includes('syn-str">&quot;s&quot;<'));
  assert(html.includes('syn-num">1<'));
  assert(html.includes('syn-kw">const<'));
  assert(html.includes('&lt;b&gt;x&lt;/b&gt;'));
  // unclosed fence must not crash
  assert.strictEqual(MD.parse('```js\nlet x = 1').children[0].closed, false);
});

ok('all highlighters run without throwing', () => {
  const langs = ['python','javascript','typescript','kotlin','java','c','cpp','csharp','html','css','sql','bash','json','xml','yaml','php','rust','go','py','ts','kt','sh','c++','cs','yml','rs','golang'];
  const sample = '"s" \'t\' `u` 12 0xff // c\n# h\n/* b */ <div a="1">&amp;</div> a: b\n$x ${y} true null\n"""doc""" \'\'\'z\'\'\'';
  for (const l of langs) {
    const out = MD.highlight(sample, l);
    assert.strictEqual(typeof out, 'string', l);
    assert(out.length > 0, l);
  }
  // json key vs string, yaml, html tag
  assert(MD.highlight('{"a": 1, "b": "x"}', 'json').includes('syn-key">&quot;a&quot;<'));
  assert(MD.highlight('k: v # c', 'yaml').includes('syn-attr">k<'));
  assert(MD.highlight('<b class="x">', 'html').includes('syn-tag">b<'));
  assert(MD.highlight('a{color:#fff}', 'css').includes('syn-attr">color<'));
  assert(MD.highlight('SELECT 1', 'sql').includes('syn-kw">SELECT<'));
  assert(MD.highlight('true and None', 'sql').includes('syn-kw'));
  assert(MD.highlight('x = "unterminated', 'js').includes('syn-str'));
});

ok('long code collapses with toggle', () => {
  const code = Array.from({ length: 15 }, (_, i) => 'line' + i).join('\n');
  const html = MD.render(MD.parse('```\n' + code + '\n```'), { mode: 'preview' });
  assert(html.includes('code-block collapsed'));
  assert(html.includes('data-code-toggle'));
  assert(html.includes('Perluas'));
  const short = MD.render(MD.parse('```\na\n```'), { mode: 'preview' });
  assert(!short.includes('data-code-toggle'));
});

ok('tables', () => {
  const src = '| Name | Qty | Note |\n|:-----|:---:|-----:|\n| **a** | 2 | |\n| b | | `x` |';
  const ast = MD.parse(src);
  const t = ast.children[0];
  assert.strictEqual(t.type, 'table');
  assert.deepStrictEqual(t.align, ['left', 'center', 'right']);
  assert.strictEqual(t.rows.length, 2);
  assert.strictEqual(t.rows[0][2].length, 0);
  const html = MD.render(ast);
  assert(html.includes('class="table-wrap"'));
  assert(html.includes('data-align="left"'));
  assert(html.includes('text-align:center'));
  assert(html.includes('<strong>a</strong>'));
  assert(html.includes('<code>x</code>'));
  // escaped pipe stays in cell
  const t2 = MD.parse('| A | B |\n|---|---|\n| x \\| y | z |').children[0];
  assert.strictEqual(t2.rows[0][0][0].text, 'x | y');
});

ok('lists nested + ordered + tasks + editor mode', () => {
  const src = '- a\n  - b\n    1. c\n- [x] done\n- [ ] open\n\n1. one\n2. two';
  const ast = MD.parse(src);
  const l1 = ast.children[0];
  assert.strictEqual(l1.type, 'list');
  assert.strictEqual(l1.items.length, 3);
  assert.strictEqual(l1.items[0].children.length, 2);
  assert.strictEqual(l1.items[0].children[1].type, 'list');
  assert.strictEqual(l1.items[0].children[1].items[0].children[1].items[0].type, 'listItem');
  assert.strictEqual(l1.items[1].checked, true);
  assert.strictEqual(l1.items[2].checked, false);
  assert.strictEqual(l1.items[1].line, 4);
  assert.strictEqual(l1.items[2].line, 5);
  assert.strictEqual(ast.children[1].start, 1);
  const html = MD.render(ast, { mode: 'preview', interactive: true });
  assert(html.includes('role="checkbox"'));
  assert(html.includes('data-task-line="4"'));
  assert(html.includes('aria-checked="true"'));
  const ed = MD.render(ast, { mode: 'editor' });
  assert(ed.includes('class="check done"'));
  assert(!ed.includes('role="checkbox"'));
  // ordered start
  assert(MD.render(MD.parse('3. x\n4. y')).includes('start="3"'));
});

ok('blockquote, hr variants', () => {
  const ast = MD.parse('> quote **b**\n> line2\n\n***\n\n___');
  assert.strictEqual(ast.children[0].type, 'blockquote');
  assert.strictEqual(ast.children[0].children.length, 1);
  assert(/quote <strong>b<\/strong><br>line2/.test(MD.render(ast)));
  assert.strictEqual(ast.children[1].type, 'hr');
  assert.strictEqual(ast.children[2].type, 'hr');
});

ok('math block + inline', () => {
  const src = '$$\n\\frac{a}{b} + \\sqrt[3]{x^2} \\le \\sum_{i=1}^{n} x_i\n$$\n\nInline $E = mc^2$ and $x_1 + y^{2}$.';
  const ast = MD.parse(src);
  assert.strictEqual(ast.children[0].type, 'math');
  assert(ast.children[0].tex.includes('\\frac'));
  const html = MD.render(ast);
  assert(html.includes('class="math-display"'));
  assert(html.includes('math-frac'));
  assert(html.includes('math-num'));
  assert(html.includes('math-sqrt'));
  assert(html.includes('math-bigop'));
  assert(html.includes('data-tex="E = mc^2"'));
  assert(MD.render(MD.parse('a $$x^2$$ b')).includes('math-display-inline'));
  assert(html.includes('math-var'));
  // single-line $$...$$
  const one = MD.parse('$$a+b$$').children[0];
  assert.strictEqual(one.type, 'math');
  assert.strictEqual(one.tex, 'a+b');
  // unclosed $$ does not eat the rest and does not crash
  const bad = MD.parse('$$\nx + y\n\nafter');
  assert.strictEqual(bad.children[0].type, 'math');
  // currency stays text
  assert(MD.render(MD.parse('harga $5 dan $10')).includes('$5'));
  // deep nesting guard
  MD.parse('$'.repeat(5) + '\\frac{' + '{'.repeat(100) + 'x' + '}'.repeat(100) + '}' + '$'.repeat(5));
});

ok('task toggle', () => {
  assert.strictEqual(MD.toggleTask('- [ ] a\n- [x] b', 1), '- [x] a\n- [x] b');
  assert.strictEqual(MD.toggleTask('- [ ] a\n- [x] b', 2), '- [ ] a\n- [ ] b');
  assert.strictEqual(MD.toggleTask('1. [ ] a', 1), '1. [x] a');
  assert.strictEqual(MD.toggleTask('- [x] a', 1), '- [ ] a');
  assert.strictEqual(MD.toggleTask('- a', 1), null);
  assert.strictEqual(MD.toggleTask('- [ ] a', 99), null);
  // nested + task line from AST end-to-end
  const src = '- [ ] root\n  - [ ] child';
  const ast = MD.parse(src);
  const line = ast.children[0].items[0].children[1].items[0].line;
  assert.strictEqual(line, 2);
  const toggled = MD.toggleTask(src, line);
  assert.strictEqual(toggled, '- [ ] root\n  - [x] child');
  assert.strictEqual(MD.parse(toggled).children[0].items[0].children[1].items[0].checked, true);
});

ok('plain text + empty + malformed', () => {
  assert.strictEqual(MD.plain(''), '');
  assert.strictEqual(MD.plain('# T\n\n**bold** `code` $x$'), 'T bold code x');
  assert.strictEqual(MD.render(MD.parse('')), '');
  // lots of stars, brackets, backticks, pipes: never throw
  const junk = ['*'.repeat(400), '['.repeat(300) + 'a', '`'.repeat(300), '|'.repeat(300) + '\n' + '|'.repeat(300), '>'.repeat(100) + ' x', '\\'.repeat(300), '~~~'.repeat(10), 'a'.repeat(5000)];
  for (const j of junk) {
    const ast = MD.parse(j);
    const h = MD.render(ast);
    assert.strictEqual(typeof h, 'string');
  }
  // huge list guard
  const many = Array.from({ length: 2000 }, (_, i) => '- item ' + i).join('\n');
  assert.strictEqual(MD.parse(many).children[0].items.length, 2000);
});

ok('suggest + applySuggestions (kv, steps, compare) with blank lines', () => {
  const src = 'Nama: Ilham\nUmur: 20\n\nLangkah 1: buka app\n\nLangkah 2: tulis catatan\n\nKopi vs Teh\nTeh vs Air';
  const s = MD.suggest(src);
  const kinds = s.map(x => x.kind);
  assert.deepStrictEqual(kinds, ['kv', 'steps', 'compare']);
  assert.deepStrictEqual(s[0].lines, ['- **Nama:** Ilham', '- **Umur:** 20']);
  assert.deepStrictEqual(s[1].lines, ['1. **Langkah 1:** buka app', '2. **Langkah 2:** tulis catatan']);
  assert.deepStrictEqual(s[2].lines, ['- **Kopi** vs **Teh**', '- **Teh** vs **Air**']);
  assert.strictEqual(s[0].start, 0); assert.strictEqual(s[0].end, 1);
  // apply single suggestion equals stored single source
  assert.strictEqual(MD.applySuggestions(src, [s[0]]), s[0].source);
  // apply subset and all: blank lines between steps are preserved
  const onlySteps = MD.applySuggestions(src, [s[1]]);
  assert(onlySteps.includes('Nama: Ilham\nUmur: 20\n'));
  assert(onlySteps.includes('1. **Langkah 1:** buka app\n2. **Langkah 2:** tulis catatan\n'));
  const stepAst = MD.parse(onlySteps);
  assert(stepAst.children.some(b => b.type === 'list' && b.ordered && b.items.length === 2));
  const all = MD.applySuggestions(src, s);
  assert(all.includes('- **Nama:** Ilham\n- **Umur:** 20\n'));
  assert(all.includes('Kopi vs Teh\n'.replace('Kopi vs Teh', '')) || all.includes('- **Kopi** vs **Teh**\n- **Teh** vs **Air**'));
  // applied result should not re-suggest the same kinds
  assert.deepStrictEqual(MD.suggest(all).map(x => x.kind), []);
  // md lines and single kv are not suggested; bad inputs safe
  assert.deepStrictEqual(MD.suggest('- item\n- item'), []);
  assert.deepStrictEqual(MD.suggest('Nama: Ilham'), []);
  assert.deepStrictEqual(MD.suggest(''), []);
  assert.deepStrictEqual(MD.suggest(null), []);
  assert.strictEqual(MD.applySuggestions('abc', []), 'abc');
  // applySuggestions accepts arbitrary subset without corrupting untouched lines
  const two = MD.suggest('A: 1\nB: 2\n\nX vs Y\nZ vs W');
  assert.strictEqual(MD.applySuggestions('A: 1\nB: 2\n\nX vs Y\nZ vs W', [two[1]]), 'A: 1\nB: 2\n\n- **X** vs **Y**\n- **Z** vs **W**');
});

ok('crlf and line numbers', () => {
  const ast = MD.parse('# A\r\n\r\n- [ ] t\r\n\r\npara');
  assert.strictEqual(ast.children[1].items[0].line, 3);
  assert.strictEqual(ast.children[2].type, 'paragraph');
});

console.log('markdown tests passed:', passed);
