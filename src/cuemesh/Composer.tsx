import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState, type ClipboardEvent } from 'react';
import { unstable_useTriggerPopoverRootContext } from '@assistant-ui/react';
import { Check, ChevronDown, FilePlus2, ImagePlus, Plus, X } from 'lucide-react';
import {
  acceptFiles, ComposerInputError, fileSizeLabel, imageAccept, isReferenceImage,
  composerMenuKey, shouldCapturePaste, inspectionKind, inspectionLabels,
  attachmentLimits, maxReferences, maxTextPreview, prepareTurn,
  selectionError, textAccept, type ComposerSource, type TurnInspection, type TurnContext,
} from '../composer.js';
import {
  expiredHandoff, findHandoff, handoffConflict, handoffIds, incomingScope, sameHandoff, targetScope,
  type HandoffChoice, type HandoffReceipt,
} from '../handoff.js';
import { choiceLabel, hasExchanges, mentionOptions, type MentionOption } from '../mentions.js';
import { optionScroll } from '../conversation/reading-layout.js';
import { attachmentBatch, type AttachmentBatch } from '../conversation/attachment-files.js';
import { composingKey } from '@auroraview/agent-ui/composer-targets';
import { skillOptions } from '../skill-catalog.js';

export function useComposerContext(source: ComposerSource | undefined, sessionId?: string) {
  const [files, setFiles] = useState<File[]>([]);
  const [references, setReferences] = useState<string[]>([]);
  const [skill, setSkill] = useState<string>();
  const [inspection, setInspection] = useState<TurnInspection>({});
  const [choice, setChoice] = useState<HandoffChoice>();
  const [expired, setExpired] = useState(false);
  const [delivery, setDelivery] = useState<{label: string; previousId?: string}>();
  const receiptId = source?.capabilities.lastHandoff?.id;
  useEffect(() => {
    if (delivery && receiptId && receiptId !== delivery.previousId) setDelivery(undefined);
  }, [delivery, receiptId]);
  const [error, setError] = useState<string>();
  const [sending, setSending] = useState(false);
  const current = useRef(source);
  const scope = useRef(sessionId);
  const submitting = useRef(false);
  const revoked = useRef(false);
  useLayoutEffect(() => {
    current.current = source;
    if (scope.current !== sessionId) {
      scope.current = sessionId;
      setInspection({});
    }
    // Once withdrawn, a selection must be explicitly replaced or removed.
    if (choice && !sameHandoff(choice, findHandoff(source?.capabilities, handoffIds(choice)))) {
      revoked.current = true;
      setExpired(true);
    }
    return () => { current.current = undefined; };
  }, [source, choice, sessionId]);

  function add(incoming: FileList | File[]) {
    if (!source || sending || !incoming.length) return;
    const conflict = choice && handoffConflict(choice.kind, 0, 0, incoming.length, Array.from(incoming).some(isReferenceImage));
    if (conflict) {
      setError(conflict);
      return;
    }
    const result = acceptFiles(incoming, files, source.capabilities);
    setFiles(result.files);
    setError(result.error);
  }

  const pasteGeneration = useRef(0);
  const latestAdd = useRef(add);
  useLayoutEffect(() => { latestAdd.current = add; });
  useLayoutEffect(() => () => { pasteGeneration.current++; }, [sessionId, sending, !!source]);

  function unavailable() {
    setError('部分文件无法读取，请将文件拖到对话中，或通过 + 重新选择。');
  }

  function onPaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    if (event.defaultPrevented || !source || sending || !shouldCapturePaste(event.clipboardData)) return;
    const pasted = attachmentBatch(event.clipboardData);
    event.preventDefault();
    event.stopPropagation?.();
    if (!(pasted instanceof Promise)) {
      if (pasted.files.length) add(pasted.files);
      if (pasted.unavailable) unavailable();
      return;
    }
    const generation = pasteGeneration.current;
    void pasted.then((batch: AttachmentBatch) => {
      if (generation !== pasteGeneration.current || submitting.current || !current.current) return;
      if (batch.files.length) latestAdd.current(batch.files);
      if (batch.unavailable) unavailable();
    });
  }

  function removeHandoff() {
    revoked.current = false;
    setChoice(undefined);
    setExpired(false);
    setError(undefined);
  }

  function selectMention(option?: MentionOption) {
    if (sending) return;
    if (!option || option.blocked) {
      // A keyboard action can race a new snapshot after its @ text was removed.
      setExpired(true);
      return;
    }
    setError(undefined);
    const next = option.choice;
    if (next.kind === 'reference') {
      setReferences(ids => option.selected ? ids.filter(id => id !== next.id)
        : ids.length >= maxReferences || ids.includes(next.id) ? ids : [...ids, next.id]);
    } else if (option.selected) removeHandoff();
    else {
      revoked.current = false;
      setChoice(next);
      setExpired(false);
    }
  }

  function selectSkill(id: string) {
    if (!sending && choice?.kind !== 'target' && source?.capabilities.skills.some(item => item.id === id)) {
      setSkill(previous => {
        if (previous !== id) setInspection({});
        return id;
      });
    }
  }

  const activeInspection = inspectionKind(source?.capabilities.skills.find(item => item.id === skill));
  const inspectionValue = Object.fromEntries(Object.entries(inspection).filter(([, value]) => typeof value === 'string' && value.trim()));
  const imageAttached = files.some(isReferenceImage);
  const inspectionIssue = activeInspection === 'modelViews' && imageAttached
    ? '模型多视图与参考图不能在同一轮使用。' : undefined;
  const selection = {files, references, skill,
    ...(activeInspection && Object.keys(inspectionValue).length ? {inspection: inspectionValue} : {}),
    ...handoffIds(choice)};
  const issue = expired ? expiredHandoff : selectionError(source, selection);

  async function send(text: string, submit: (text: string, ctx?: TurnContext) => Promise<void>, requestedSkill = skill) {
    if (submitting.current) throw new ComposerInputError('正在发送，请稍候。');
    submitting.current = true;
    setError(undefined);
    setSending(true);
    try {
      if (issue) throw new ComposerInputError(issue);
      if (inspectionIssue) throw new ComposerInputError(inspectionIssue);
      const context = await prepareTurn(text, {...selection, skill: requestedSkill,
        ...(requestedSkill === skill && Object.keys(inspectionValue).length ? {inspection: inspectionValue} : {})},
      () => revoked.current ? undefined : current.current, choice);
      await submit(text, context);
      if (choice?.kind === 'target') {
        setDelivery({label: choiceLabel(choice), previousId: receiptId});
      }
      removeHandoff();
      setFiles([]);
      setReferences([]);
      setSkill(undefined);
      setInspection({});
    } catch (cause) {
      setError(cause instanceof ComposerInputError ? cause.message : choice?.kind === 'target'
        ? '未确认投递。请核对目标和最近的交接回执后重试。' : '未能发送。请检查会话连接后重试。');
      throw cause;
    } finally {
      submitting.current = false;
      setSending(false);
    }
  }

  return {
    add, onPaste, unavailable, selectMention, selectSkill, send, files, references, skill, sending, issue, error: issue ?? error,
    choice, expired, delivery, removeHandoff,
    removeFile: (index: number) => { setFiles(files.filter((_, i) => i !== index)); setError(undefined); },
    removeReference: (id: string) => { setReferences(references.filter(item => item !== id)); setError(undefined); },
    removeSkill: () => { setSkill(undefined); setError(undefined); },
    inspection, inspectionKind: activeInspection, inspectionIssue,
    setInspectionValue: (field: 'nodeName' | 'attribute', value: string) => {
      if (sending || !activeInspection || (field === 'attribute' && activeInspection !== 'structure')) return;
      setInspection(previous => ({...previous, [field]: value}));
    },
  };
}

type Draft = ReturnType<typeof useComposerContext>;

function Thumbnail({file}: {file: File}) {
  const [preview, setPreview] = useState<{file:File; url:string}>();
  useEffect(() => {
    const url = URL.createObjectURL(file);
    setPreview({file, url});
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return preview?.file === file ? <img src={preview.url} alt="" /> : null;
}

type ComposerProps = {source?: ComposerSource; draft: Draft; disabled: boolean};

export function HandoffResult({receipt, delivery}: {receipt?: HandoffReceipt; delivery?: Draft['delivery']}) {
  if (delivery && (!receipt || receipt.id === delivery.previousId)) {
    return <p className="cm-handoff-info" role="status">目标为 {delivery.label}，等待交接回执。</p>;
  }
  if (!receipt) return null;
  return <details className="cm-handoff-info">
    <summary><span role="status">最近交接已投递给 {receipt.label}</span></summary>
    <div>{receipt.detail}</div>
    <div>对方可按权限主动引用只读摘要和本轮说明，投递不会自动运行工具。</div>
  </details>;
}

export function ComposerSelections({source, draft, disabled, removalDisabled = disabled}: ComposerProps & {removalDisabled?: boolean}) {
  const alert = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const message = alert.current;
    const list = message?.closest<HTMLElement>('.av-agent-context');
    if (draft.error && list && message) {
      list.scrollTop += message.getBoundingClientRect().top - list.getBoundingClientRect().top;
    }
  }, [draft.error]);
  const choice = draft.choice;
  return <>
    {(draft.files.length > 0 || draft.references.length > 0 || choice || draft.expired) &&
      <div className="av-agent-skill-selections cm-composer-selections" aria-label="本轮附件与引用">
        {(choice || draft.expired) && <span className="av-agent-mention-chip cm-composer-chip cm-handoff-chip">
          <span title={choice && (choice.kind === 'target' ? choice.item.instanceId : choice.item.source.instanceId)}>
            {choice ? (choice.kind === 'target' ? '发给 ' : '引用交接摘要 · ') + choiceLabel(choice) : '交接已失效'}
          </span>
          <button type="button" aria-label="移除交接" disabled={removalDisabled} onClick={draft.removeHandoff}><X size={13} /></button>
        </span>}
        {draft.files.map((file, index) =>
          <span className="av-agent-mention-chip cm-composer-chip" key={index}>
            {isReferenceImage(file) && <Thumbnail file={file} />}
            <span title={file.name}>{file.name}</span>
            <small>{fileSizeLabel(file.size)}</small>
            <button type="button" aria-label={`移除 ${file.name}`} disabled={removalDisabled} onClick={() => draft.removeFile(index)}><X size={13} /></button>
          </span>)}
        {draft.references.map(id => {
          const label = source?.references.find(item => item.id === id)?.title || id;
          return <span className="av-agent-mention-chip cm-composer-chip" key={id}>
            <span title={label}>@ {label}</span>
            <button type="button" aria-label={`移除引用 ${label}`} disabled={removalDisabled} onClick={() => draft.removeReference(id)}><X size={13} /></button>
          </span>;
        })}
      </div>}
    {draft.inspectionKind && <div className="cm-inspection" aria-label="场景证据">
      <p role="status">{inspectionLabels[draft.inspectionKind]}</p>
      <label>节点名（可选）<input aria-label="场景节点名" maxLength={512} disabled={disabled || !!draft.choice}
        value={draft.inspection.nodeName ?? ''} placeholder="留空表示当前选中对象"
        onChange={event => draft.setInspectionValue('nodeName', event.target.value)} /></label>
      {draft.inspectionKind === 'structure' && <label>属性（可选）<input aria-label="场景属性" maxLength={512}
        disabled={disabled || !!draft.choice} value={draft.inspection.attribute ?? ''}
        placeholder="留空表示只取结构"
        onChange={event => draft.setInspectionValue('attribute', event.target.value)} /></label>}
    </div>}
    {draft.inspectionIssue && <p className="cm-composer-error" role="alert">{draft.inspectionIssue}</p>}
    {draft.error && <p className="cm-composer-error" ref={alert} role="alert">{draft.error}</p>}
    {choice && !draft.expired && <div className="cm-handoff-info" role="status">
      {choice.kind === 'handoff' && choice.item.detail && <div>{choice.item.detail}</div>}
      {choice.kind === 'target' ? targetScope : incomingScope}
    </div>}
    <HandoffResult receipt={source?.capabilities.lastHandoff} delivery={draft.delivery} />
  </>;
}

type Menu = 'add' | 'references' | 'skills';

type MenuProps = ComposerProps & {source: ComposerSource};

export function ComposerPicker({menu, source, draft, disabled, finish}: MenuProps & {
  menu: 'references' | 'skills'; finish: () => void;
}) {
  const [query, setQuery] = useState('');
  if (menu === 'references') {
    const options = mentionOptions(source, draft);
    return <>
      {source.references.length > 0 && <p>引用会话 · 最近两条消息 · 已选 {draft.references.length}/{maxReferences}</p>}
      {options.map((item, index) => <Fragment key={item.id}>
        {item.groupHint && options[index - 1]?.group !== item.group &&
          <p><strong>{item.group}</strong><small>{item.blocked || item.groupHint}</small></p>}
        <button type="button" aria-pressed={item.selected} disabled={disabled || !!item.blocked}
          className={item.groupHint ? 'cm-handoff-option' : undefined}
          title={item.blocked ?? item.title}
          onClick={() => { draft.selectMention(item); finish(); }}>
          <span title={item.blocked ?? item.title ?? item.label}>{item.label}
            {item.detail && <small>{item.detail}</small>}
          </span>
          {item.selected && <Check size={14} />}
        </button>
      </Fragment>)}
    </>;
  }

  const {skills, dccSkills} = source.capabilities;
  const searchable = !!dccSkills?.length;
  const items = skillOptions(skills, searchable ? dccSkills : [], searchable ? query : '');
  return <>
    <p>本轮可选一个 Skill，不会授予工具权限。</p>
    {searchable && <input className="cm-skill-search" type="search" aria-label="搜索当前实例技能"
      placeholder="搜索当前实例技能" value={query} onChange={event => setQuery(event.currentTarget.value)}
      onKeyDown={event => {
        if (composingKey(event.nativeEvent)) { event.stopPropagation(); return; }
        if (event.key === 'Enter') event.preventDefault();
        if (!['Escape', 'Tab', 'ArrowDown', 'ArrowUp'].includes(event.key)) event.stopPropagation();
        if (event.key === 'Tab') {
          event.preventDefault();
          event.stopPropagation();
          const buttons = Array.from(event.currentTarget.closest('.cm-composer-add-menu')
            ?.querySelectorAll<HTMLButtonElement>('button:enabled') ?? []);
          const index = event.shiftKey ? buttons.length - 1 : 0;
          buttons[index]?.focus({preventScroll: true});
        }
      }} />}
    {!items.length && <p role="status">没有匹配的技能</p>}
    {items.map((item, index) => {
      const selected = draft.skill === item.id;
      return <Fragment key={item.id}>
        {item.group && item.group !== items[index - 1]?.group && <p><strong>{item.group}</strong></p>}
        <button type="button" aria-pressed={selected}
        disabled={!item.enabled || disabled || draft.choice?.kind === 'target'} onClick={() => {
          if (selected) draft.removeSkill();
          else draft.selectSkill(item.id);
          finish();
        }}>
        <span title={item.label}>{item.label}{item.detail && <small>{item.detail}</small>}</span>
        {selected && <Check size={14} />}
        </button>
      </Fragment>;
    })}
  </>;
}

export function ComposerAddMenu({source, draft, disabled}: MenuProps) {
  const files = useRef<HTMLInputElement>(null);
  const images = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const triggers = unstable_useTriggerPopoverRootContext();
  const menuId = useId();
  const [menu, setMenu] = useState<Menu>();
  const {attachmentBytes, imageBytes, skills} = source.capabilities;
  const limits = attachmentLimits(source.capabilities);
  const count = draft.files.length;
  const imageCount = draft.files.filter(isReferenceImage).length;
  const used = draft.files.reduce((bytes, file) => bytes + file.size, 0);
  const remaining = Math.max(0, limits.maxAttachments - count);
  const remainingImages = Math.max(0, Math.min(limits.maxImages - imageCount, remaining));
  const full = remaining === 0 || (limits.totalAttachmentBytes !== undefined && used >= limits.totalAttachmentBytes);
  const outgoing = draft.choice?.kind === 'target';
  const exchanges = hasExchanges(source);
  const referenceLabel = exchanges ? '引用会话或交接' : '引用会话';
  const fileDisabled = disabled || full || !attachmentBytes || outgoing;
  const imageDisabled = disabled || full || !imageBytes || !!draft.choice || !remainingImages;
  const referenceDisabled = disabled || (!source.references.length && !exchanges);
  const hasSkills = !!(skills.length || source.capabilities.dccSkills?.length);
  const skillDisabled = disabled || !hasSkills || outgoing;
  const imageHint = draft.choice ? '交接不能搭配参考图' : !imageBytes || !limits.maxImages ? '宿主不支持参考图' : full ? '附件已满'
    : !remainingImages ? `已达本轮 ${limits.maxImages} 张上限`
    : `还可添加 ${remainingImages} 张 · 单张 ${fileSizeLabel(imageBytes)} · Ctrl+V`;
  const fileHint = outgoing ? '投递交接不能搭配文件' : !attachmentBytes ? '宿主不支持文件附件' : full ? '附件已满'
    : `UTF-8 · 单个 ${fileSizeLabel(attachmentBytes)} · 最多取 ${maxTextPreview} 个字符`;
  const skillLabel = skills.find(item => item.id === draft.skill)?.label;

  useLayoutEffect(() => {
    if (disabled) setMenu(undefined);
    else if (menu) {
      popup.current?.focus({preventScroll: true});
      popup.current?.querySelector<HTMLElement>('.cm-skill-search, button:enabled')?.focus({preventScroll: true});
    }
  }, [menu, disabled]);

  useEffect(() => {
    if (!menu) return;
    const outside = (event: Event) => {
      if (root.current?.contains(event.target as Node)) return;
      setMenu(undefined);
      if (event.type === 'pointerdown') opener.current?.focus({preventScroll: true});
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
    };
  }, [menu]);

  function toggle(next: Menu, button: HTMLButtonElement) {
    for (const {resource} of triggers.getTriggers().values()) {
      resource.close();
    }
    opener.current = button;
    setMenu(menu === next ? undefined : next);
  }

  function finish() {
    setMenu(undefined);
    root.current?.closest('form')?.querySelector('textarea')?.focus({preventScroll: true});
  }

  useEffect(() => {
    const targets = [files.current, images.current];
    const restore = () => root.current?.closest('form')?.querySelector('textarea')?.focus({preventScroll:true});
    for (const target of targets) target?.addEventListener('cancel', restore);
    return () => {
      for (const target of targets) target?.removeEventListener('cancel', restore);
    };
  }, []);

  function pick(input: HTMLInputElement | null) {
    setMenu(undefined);
    if (!input) return;
    // Set focus before opening the native picker. Even older CEF builds that
    // omit the cancel event return to the draft. No transient listeners leak.
    finish();
    input.click();
  }

  function focusChoice(event: React.KeyboardEvent<HTMLElement>, choice: 'first'|'last'|'next',
    reverse = false) {
    const list = popup.current;
    if (!list) return;
    const choices = Array.from(list.querySelectorAll<HTMLButtonElement>('button:enabled'));
    if (!choices.length) return;
    const current = choices.indexOf(event.target as HTMLButtonElement);
    const index = choice === 'first' ? 0 : choice === 'last' ? choices.length - 1
      : current < 0 ? 0 : (current + (reverse ? -1 : 1) + choices.length) % choices.length;
    event.preventDefault();
    const item = choices[index];
    if (item) {
      event.stopPropagation();
      item.focus({preventScroll:true});
      const row = item.getBoundingClientRect();
      const offset = row.top - list.getBoundingClientRect().top - list.clientTop;
      list.scrollTop = optionScroll(list.scrollTop, list.clientHeight, offset, row.height);
    }
  }

  function onMenuKey(event: React.KeyboardEvent<HTMLElement>) {
    const action = composerMenuKey(event.key, !!menu, composingKey(event.nativeEvent));
    if (action.kind === 'none') return;
    if (action.kind === 'escape') {
      event.preventDefault();
      event.stopPropagation();
      setMenu(undefined);
      const origin = opener.current?.getClientRects().length
        ? opener.current : root.current?.querySelector<HTMLButtonElement>('button');
      origin?.focus({preventScroll: true});
      return;
    }
    if (action.kind === 'first' || action.kind === 'last' || action.kind === 'next') {
      if (event.key === 'Tab' && event.target instanceof HTMLInputElement &&
        event.target.classList.contains('cm-skill-search')) return;
      if (event.key === 'Tab' && event.shiftKey) {
        const search = popup.current?.querySelector<HTMLInputElement>('.cm-skill-search');
        const choices = Array.from(popup.current?.querySelectorAll<HTMLButtonElement>('button:enabled') ?? []);
        if (search && event.target === choices[0]) {
          event.preventDefault();
          event.stopPropagation();
          search.focus({preventScroll: true});
          return;
        }
      }
      focusChoice(event, action.kind, action.kind === 'next' ? (event.key === 'Tab' ? event.shiftKey : action.reverse) : false);
      return;
    }
    if (action.kind === 'select') {
      if (!popup.current?.contains(event.target as Node)) return;
      event.preventDefault();
      event.stopPropagation();
      const target = (event.target as HTMLElement).closest<HTMLButtonElement>('button');
      if (target && popup.current?.contains(target)) target.click();
      else popup.current?.querySelector<HTMLButtonElement>('button:enabled')?.click();
      return;
    }
    if (action.kind === 'open') {
      const target = event.target as HTMLElement;
      if (!root.current?.contains(target) || target.tagName === 'TEXTAREA') return;
      const button = target.closest<HTMLButtonElement>('button[aria-label]');
      if (button && !button.disabled) toggle(action.menu, button);
    }
  }

  function trigger(name: Menu) {
    return {
      'aria-expanded': menu === name,
      'aria-controls': menu === name ? menuId : undefined,
      onClick: (event: React.MouseEvent<HTMLButtonElement>) => toggle(name, event.currentTarget),
    };
  }

  return <div className="cm-composer-add" ref={root} onKeyDown={onMenuKey}>
    <button type="button" className="av-agent-mention-button" aria-label="添加附件、引用或 Skill" title="添加到本轮"
      disabled={disabled} {...trigger('add')}><Plus size={17} /></button>
    <button type="button" className="av-agent-mention-button" aria-label={referenceLabel}
      title={exchanges || source.references.length ? referenceLabel + ' (@)' : '没有其他可引用的会话'}
      disabled={referenceDisabled} {...trigger('references')}>@</button>
    <button type="button" className="av-agent-mention-button cm-skill-trigger" aria-label="选择本轮 Skill"
          title={outgoing ? '投递交接不能搭配 Skill' : skillLabel || (hasSkills ? '选择本轮 Skill ($)' : '宿主未提供 Skill')}
      disabled={skillDisabled} {...trigger('skills')}>
      <span>$</span><span className="cm-skill-label">Skills</span>
      <ChevronDown size={12} />
    </button>
    <button type="button" className="av-agent-mention-button cm-file-shortcut" aria-label="选择文件"
      title={fileHint} disabled={fileDisabled} onClick={() => pick(files.current)}><FilePlus2 size={16} /></button>
    <button type="button" className="av-agent-mention-button cm-image-shortcut" aria-label="选择参考图"
      title={imageHint} disabled={imageDisabled} onClick={() => pick(images.current)}><ImagePlus size={16} /></button>
    <input type="file" aria-label="添加本地文件" ref={files} hidden multiple={remaining > 1} accept={textAccept} disabled={fileDisabled} onChange={event => {
      if (event.currentTarget.files) draft.add(event.currentTarget.files);
      event.currentTarget.value = '';
      finish();
    }} />
    <input type="file" aria-label="添加参考图" ref={images} hidden multiple={remainingImages > 1} accept={imageAccept} disabled={imageDisabled} onChange={event => {
      if (event.currentTarget.files) draft.add(event.currentTarget.files);
      event.currentTarget.value = '';
      finish();
    }} />
    {menu && <div className="av-agent-mention-menu cm-composer-add-menu" id={menuId} key={menu} tabIndex={-1} ref={popup}
      role="group" aria-label={menu === 'add' ? '添加到本轮' : menu === 'skills' ? '本轮 Skill' : referenceLabel}>
      {menu === 'add' && <>
        {outgoing && <p>填写交接说明，最多 2048 字节。</p>}
        {!outgoing && <small className="dc-attachment-quota">
          附件 {count}/{limits.maxAttachments}{limits.totalAttachmentBytes !== undefined
            ? ` · ${fileSizeLabel(used)} / ${fileSizeLabel(limits.totalAttachmentBytes)}`
            : used > 0 ? ` · ${fileSizeLabel(used)}` : ''}
        </small>}
        <button type="button" disabled={fileDisabled} onClick={() => pick(files.current)}>
          <FilePlus2 size={15} /><span>从本机添加文件<small>{fileHint}</small></span>
        </button>
        <button type="button" disabled={imageDisabled} onClick={() => pick(images.current)}>
          <ImagePlus size={15} /><span>上传参考图<small>{imageHint}</small></span>
        </button>
        <button type="button" disabled={referenceDisabled} onClick={() => setMenu('references')}>
          <kbd>@</kbd><span>{exchanges || source.references.length ? referenceLabel : '没有可引用的其他会话'}
            {!referenceDisabled && <small>输入 @ 搜索会话</small>}
          </span>
        </button>
        <button type="button" disabled={skillDisabled} onClick={() => setMenu('skills')}>
          <kbd>$</kbd><span>{hasSkills ? '选择本轮 Skill' : '宿主未提供 Skill'}
            {!skillDisabled && <small>输入 $ 搜索 Skill</small>}
          </span>
        </button>
      </>}
      {menu !== 'add' && <ComposerPicker menu={menu} source={source} draft={draft} disabled={disabled} finish={finish} />}
    </div>}
  </div>;
}
