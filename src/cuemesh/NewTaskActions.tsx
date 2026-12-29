import { useAui } from '@assistant-ui/react';
import { useId, useRef, useState } from 'react';
import { FocusShortcuts, type FocusAction } from '../conversation/FocusChat.js';
import { maxDraftChars } from '../session-drafts.js';

const examples = [
  ['场景整理', '请先查看场景结构，列出命名、层级与组织方面的改进建议，暂不修改。'],
  ['制作工具', '帮我设计一个小工具，先说明需要确认的输入、输出和验证步骤。'],
] as const;

/** Local prompts edit the active draft only. The read shortcut is an explicit scoped send. */
export function NewTaskActions({disabled, inspectDisabled, onInspect, inspectLabel, acceptsImages}: {
  disabled: boolean; inspectDisabled?: boolean; onInspect?: () => void; inspectLabel?: string; acceptsImages: boolean;
}) {
  const {composer} = useAui();
  const [expanded, setExpanded] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const regionId = useId();
  const prepare = (suggestion: string) => {
    if (disabled) return;
    const before = composer.getState().text;
    if (!before.includes(suggestion)) {
      const next = before.trim() ? before + '\n\n' + suggestion : suggestion;
      if (next.length > maxDraftChars) return;
      composer.setText(next, {origin:'user'});
    }
    setExpanded(false);
    const root = toggle.current?.closest('.av-agent-thread');
    root?.querySelector<HTMLTextAreaElement>('textarea')?.focus({preventScroll: true});
  };
  const actions: FocusAction[] = [];
  if (acceptsImages) actions.push({
    id:'reference', label:'参考图建模', disabled,
    onChoose:() => prepare('请根据我添加的参考图分析主要形体和比例，先给出建模方案与多视角检查步骤。'),
  });
  if (onInspect && inspectLabel) actions.push({id:'inspect', label:inspectLabel, disabled: disabled || !!inspectDisabled, onChoose:onInspect});
  actions.push({id:'plan', label:'规划项目', disabled,
    onChoose:() => prepare('先帮我规划制作步骤，列出每一步的依赖、验收方式和撤销方案。')});
  return <div className="dcc-home-actions" onKeyDown={event => {
    if (!expanded || event.key !== 'Escape' || event.defaultPrevented ||
      event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    event.preventDefault();
    event.stopPropagation();
    setExpanded(false);
    toggle.current?.focus({preventScroll:true});
  }}>
    <FocusShortcuts label="快速开始" actions={actions} inspiration={{
      label:'灵感', title:'浏览提示词', expanded, regionId, button:toggle,
      onToggle:() => setExpanded(value => !value),
    }} />
    {expanded && <section id={regionId} aria-label="灵感" className="dc-idea-list">
      {examples.map(([label, prompt]) => <button type="button" disabled={disabled}
        key={label} title={prompt} onClick={() => prepare(prompt)}>{label}</button>)}
    </section>}
  </div>;
}
