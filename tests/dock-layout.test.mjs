import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {createElement as h} from 'react';
import {renderToStaticMarkup as render} from 'react-dom/server';
import {workspaceLayout, visiblePanes} from '../.test-build/agent-ui/workspace.js';
import {composerLayout} from '../.test-build/agent-ui/thread.js';
import {optionScroll, readingLayout} from '../.test-build/conversation/reading-layout.js';
import {nativeHostStyle} from '../.test-build/conversation/HostTheme.js';
import {ReadingOptions} from '../.test-build/ReadingOptions.js';
import {HostFields} from '../.test-build/host-fields.js';
import Sidebar from '../.test-build/cuemesh/WorkspaceSidebar.js';
import Preview from '../.test-build/conversation/Preview.js';

// Frozen Qt proposal in DIPs, not a pixel ratio for Web to apply.
// Each row contains width and suggested height for legacy Qt 5, then
// scaled Qt 5 / Qt 6. The latter two bindings share the same coordinates.
const percentages = [100,125,150,175,200,250,300,400];
const sizes = {
  1920: [[404,520,404,520], [356,520,356,520], [324,498.67,324,499], [301.14,416.57,301,416], [284,355,284,355], [260,268.8,260,268], [256,211,256,211], [192,139,192,139]],
  2560: [[480,520,480,520], [420,520,420,520], [377.33,520,377,520], [346.86,520,347,520], [324,499,324,499], [292,384,292,384], [270.67,307,271,307], [256,211,256,211]],
  3840: [[480,520,480,520], [480,520,480,520], [480,520,480,520], [438.29,520,438,520], [404,520,404,520], [356,520,356,520], [324,499,324,499], [284,355,284,355]],
  7680: [[480,520,480,520], [480,520,480,520], [480,520,480,520], [480,520,480,520], [480,520,480,520], [480,520,480,520], [480,520,480,520], [404,520,404,520]],
};

test('96 native dock hints reserve a usable editor at 150% with four context fields and a long alert', () => {
  let count = 0;
  for (const [screen, pairs] of Object.entries(sizes)) {
    assert.equal(pairs.length, percentages.length);
    for (const [index, pair] of pairs.entries()) {
      for (const api of ['Qt5-legacy','Qt5-scaled','Qt6']) {
        const [width, height] = pair.slice(api === 'Qt5-legacy' ? 0 : 2);
        const label = [api, screen, percentages[index], width, height].join('/');
        const room = workspaceLayout(width, height, 760);
        const {slim, depth} = room;
        assert.ok(room.compact, label);
        // Fine pointer dock, 16px root. The context moves into settings on a
        // shallow surface. Include the full notice even on the history tab.
        const header = depth === 'flat' ? 33 : 43;
        const notice = depth === 'flat' ? 24 : depth === 'short' ? 44 : 112;
        const context = depth === 'normal' ? Math.min(128, height * .22) : 0;
        const available = height - header - notice - context;
        const reading = readingLayout(width, available);
        assert.ok(available >= 80, label);
        assert.equal(reading.brief, width < 420 || available < 196);
        assert.equal(reading.inline, available < 196);
        // History, settings and focus remain reachable. New chat moves to history.
        assert.ok(width >= (slim ? 3 : 4) * 44 + (slim ? 26 + 8 : 30 + 16) + 20, label);
        const editor = Math.ceil(reading.size * 1.5 * 1.6);
        if (reading.inline) {
          assert.ok(width - 12 - 2 * 44 - 6 >= 5 * 16, label);
          const reserve = Math.max(34, editor) + 2;
          const boxBottom = available - 2;
          const pop = composerLayout(width - 6, available, reserve + 44, boxBottom, reserve);
          assert.ok(pop.menuHeight >= 40, label);
          assert.ok(pop.bottom >= reserve && pop.bottom + pop.menuHeight <= boxBottom, label);
        } else {
          assert.ok(reading.textHeight >= editor, label);
        }
        count++;
      }
    }
  }
  assert.equal(count, 96);
});

test('pane visibility follows resizing without changing the selected session', () => {
  const seen = [344, 759, 760, 960, 344].map(width => {
    const {compact} = workspaceLayout(width, 420, 760);
    return visiblePanes(compact, 'history');
  });
  assert.deepEqual(seen.map(v => v.conversation), [false, false, true, true, false]);
  assert.ok(seen.every(v => v.history));
  assert.deepEqual(visiblePanes(true, 'conversation'), {conversation:true, history:false});
  assert.equal(workspaceLayout(220, 139, 760).slim, true);
  assert.equal(workspaceLayout(270, 340, 760).slim, false);
  const session = {agent_id:'a',id:'a1',title:'同一会话',updated_at:''};
  const sidebar = showNew => render(h(Sidebar, {
    mainAgent:{id:'a'}, sessions:[session, session], sessionId:session.id,
    locked:false, showNew, onSession:assert.fail, onNew:assert.fail,
  }));
  assert.equal(sidebar(true).match(/aria-current="page"/g)?.length,1);
  assert.equal(sidebar(true).match(/aria-label="新对话"/g)?.length,1);
  assert.doesNotMatch(sidebar(false), /aria-label="新对话"/);
});

test('short editor leaves the measured controls below the picker, even for a constrained footer', () => {
  for (const [pane, bottom, form, editor] of [
    [82,80,62,36], [119,117,88,45], [172,170,94,45],
    [224,215,160,107], [410,401,264,188], [520,511,188,112],
  ]) {
    const {bottom: edge, menuHeight} = composerLayout(204, pane, form, bottom, editor);
    assert.ok(edge >= editor);
    assert.ok(menuHeight > 0 && menuHeight + edge <= bottom);
    if (pane >= 410) assert.ok(edge > form);
  }
  assert.equal(composerLayout(174,82,62,80,36).menuHeight,43);
  assert.equal(composerLayout(174,28,60,28,40).menuHeight,0);
  assert.ok(readingLayout(220, 520).brief);
  assert.ok(readingLayout(600, 154).brief);
  assert.ok(!readingLayout(600, 520).brief);
});

test('keyboard option scrolling stays local, including taller-than-pane descriptions', () => {
  assert.equal(optionScroll(70,80,12,34),70);
  assert.equal(optionScroll(70,80,67,34),91);
  assert.equal(optionScroll(70,80,-26,34),44);
  assert.equal(optionScroll(5,80,-20,34),0);
  assert.equal(optionScroll(200,40,25,90),225);
  assert.equal(optionScroll(200,40,-50,90),150);
});

test('compact settings retain real host fields and scale choices, without approval actions', () => {
  const fields = Array.from({length:4},(_,i)=>({label:'字段'+i, value:'对象'.repeat(36)}));
  const html = render(h(ReadingOptions, {scale:150, mode:'simple', chooseScale:assert.fail, chooseMode:assert.fail},
    h(HostFields, {host:{id:'maya',fields}})));
  assert.match(html, /上下文 · 4/);
  assert.equal(html.match(/<dd /g)?.length,4);
  assert.match(html, /150%/);
  assert.doesNotMatch(html, /批准|允许执行/);
  assert.equal(nativeHostStyle({id:'maya',fontSize:28,fontSizeUnit:'device-px',dpi:192})['--dcc-native-type'],'14px');
});

test('shared reply cascade beats host geometry, and the narrow editor caps autosize without changing text', async () => {
  const css = await readFile(new URL('../src/reading.css',import.meta.url),'utf8');
  assert.match(css,/\.cm-workbench\.dc-reading \.av-agent-thread \.dc-transcript \.dc-prose\s*\{\s*font-size: inherit/);
  assert.match(css,/--dc-reading-size: calc\(var\(--dcc-native-type,[^;]*var\(--cm-reading-scale/);
  assert.match(css,/\[data-inline="true"\][^{]*textarea\s*\{[^}]*max-height: max\(30px, 1.6em\)[^}]*overflow-y: auto/);
  assert.match(css,/\[data-depth="flat"\] \.cm-notice-region \{ max-height: 24px/);
  assert.match(css,/\[data-inline="true"\] \.av-agent-viewport\s*\{[^}]*min-height: 32px/);
});

test('multi-image preview has a separate filename and four reachable controls at 192px', async () => {
  const pictures = ['a','b'].map(src => ({src, alt:'长文件名'.repeat(30)}));
  const html = render(h(Preview,{pictures,index:0,select:assert.fail}));
  assert.match(html,/dc-preview-name[^]*dc-page[^]*1 \/ 2/);
  assert.equal(html.match(/<button /g)?.length,4);
  for (const label of ['上一张','下一张','原始大小','关闭预览']) assert.ok(html.includes(label));
  const css = await readFile(new URL('../src/conversation/transcript.css',import.meta.url),'utf8');
  assert.match(css,/@media \(max-width: 230px\)[^]*width: 100vw[^]*min-width: min\(44px, 25%\)/);
  for(const width of [192,220,230]) assert.ok((width-2-6)/4 >= 44);
});
