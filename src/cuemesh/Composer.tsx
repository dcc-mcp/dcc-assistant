import { useEffect, useId, useLayoutEffect, useRef, useState, type ClipboardEvent, type DragEvent } from 'react';
import { unstable_useTriggerPopoverRootContext } from '@assistant-ui/react';
import { Check, ChevronDown, FilePlus2, ImagePlus, Plus, X } from 'lucide-react';
import {
  acceptFiles, clipboardFiles, ComposerInputError, fileSizeLabel, imageAccept, isReferenceImage,
  maxAttachments, maxReferences, maxTextPreview, prepareTurn, referenceOption, selectionError, textAccept,
  type ComposerSource, type TurnContext,
} from '../composer.js';

export function useComposerContext(source: ComposerSource | undefined) {
  const [files, setFiles] = useState<File[]>([]);
  const [references, setReferences] = useState<string[]>([]);
  const [skill, setSkill] = useState<string>();
  const [error, setError] = useState<string>();
  const [sending, setSending] = useState(false);
  const current = useRef(source);
  useLayoutEffect(() => {
    current.current = source;
    return () => { current.current = undefined; };
  }, [source]);

  function add(incoming: FileList | File[]) {
    if (!source || sending || !incoming.length) return;
    const result = acceptFiles(incoming, files, source.capabilities);
    setFiles(result.files);
    setError(result.error);
  }

  function onPaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const pasted = clipboardFiles(event.clipboardData);
    if (!pasted.length) return;
    event.preventDefault();
    add(pasted);
  }

  function onDrop(event: DragEvent<HTMLFormElement>) {
    add(event.dataTransfer.files);
  }

  function selectReference(id?: string) {
    if (!id || !source?.references.some(item => item.id === id)) return;
    setReferences(ids => ids.length >= maxReferences || ids.includes(id) ? ids : [...ids, id]);
  }

  function selectSkill(id: string) {
    if (source?.capabilities.skills.some(item => item.id === id)) setSkill(id);
  }

  const issue = selectionError(source, {files, references, skill});

  async function send(text: string, submit: (text: string, ctx?: TurnContext) => Promise<void>, requestedSkill = skill) {
    setError(undefined);
    setSending(true);
    try {
      const context = await prepareTurn(text, {files, references, skill: requestedSkill}, () => current.current);
      await submit(text, context);
      setFiles([]);
      setReferences([]);
      setSkill(undefined);
    } catch (cause) {
      setError(cause instanceof ComposerInputError ? cause.message : '未能发送。请检查会话连接后重试。');
      throw cause;
    } finally {
      setSending(false);
    }
  }

  return {
    add, onPaste, onDrop, selectReference, selectSkill, send, files, references, skill, sending, issue, error: issue ?? error,
    removeFile: (index: number) => { setFiles(files.filter((_, i) => i !== index)); setError(undefined); },
    removeReference: (id: string) => { setReferences(references.filter(item => item !== id)); setError(undefined); },
    removeSkill: () => { setSkill(undefined); setError(undefined); },
  };
}

type Draft = ReturnType<typeof useComposerContext>;

function Thumbnail({file}: {file: File}) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const preview = URL.createObjectURL(file);
    setUrl(preview);
    return () => URL.revokeObjectURL(preview);
  }, [file]);
  return url ? <img src={url} alt="" /> : null;
}

type ComposerProps = {source?: ComposerSource; draft: Draft; disabled: boolean};

export function ComposerSelections({source, draft, disabled}: ComposerProps) {
  const alert = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    if (draft.error) alert.current?.scrollIntoView({block: 'nearest'});
  }, [draft.error]);
  return <>
    {(draft.files.length > 0 || draft.references.length > 0) &&
      <div className="cm-composer-selections" aria-label="本轮附件与引用">
        {draft.files.map((file, index) =>
          <span className="cm-composer-chip" key={index}>
            {isReferenceImage(file) && <Thumbnail file={file} />}
            <span title={file.name}>{file.name}</span>
            <small>{fileSizeLabel(file.size)}</small>
            <button type="button" aria-label={`移除 ${file.name}`} disabled={disabled} onClick={() => draft.removeFile(index)}><X size={13} /></button>
          </span>)}
        {draft.references.map(id => {
          const label = source?.references.find(item => item.id === id)?.title || id;
          return <span className="cm-composer-chip" key={id}>
            <span title={label}>@ {label}</span>
            <button type="button" aria-label={`移除引用 ${label}`} disabled={disabled} onClick={() => draft.removeReference(id)}><X size={13} /></button>
          </span>;
        })}
      </div>}
    {draft.error && <p className="cm-composer-error" ref={alert} role="alert">{draft.error}</p>}
  </>;
}

type Menu = 'add' | 'references' | 'skills';

type MenuProps = ComposerProps & {source: ComposerSource};

export function ComposerPicker({menu, source, draft, disabled, finish}: MenuProps & {
  menu: 'references' | 'skills'; finish: () => void;
}) {
  const references = menu === 'references';
  const items = references ? source.references.map(referenceOption) : source.capabilities.skills;
  const full = references && draft.references.length >= maxReferences;

  function toggle(id: string, selected: boolean) {
    if (references) {
      if (selected) draft.removeReference(id);
      else draft.selectReference(id);
    } else if (selected) draft.removeSkill();
    else draft.selectSkill(id);
    finish();
  }

  return <>
    <p>{references
      ? `引用最近两条消息 · 已选 ${draft.references.length}/${maxReferences}`
      : '本轮可选一个 Skill，不会授予工具权限。'}</p>
    {items.map(item => {
      const selected = references ? draft.references.includes(item.id) : draft.skill === item.id;
      return <button type="button" key={item.id} aria-pressed={selected}
        disabled={disabled || (full && !selected)} onClick={() => toggle(item.id, selected)}>
        <span title={item.label}>{item.label}{item.detail && <small>{item.detail}</small>}</span>
        {selected && <Check size={14} />}
      </button>;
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
  const full = draft.files.length >= maxAttachments;
  const fileDisabled = disabled || full || !attachmentBytes;
  const imageDisabled = disabled || full || !imageBytes || draft.files.some(isReferenceImage);
  const referenceDisabled = disabled || !source.references.length;
  const skillDisabled = disabled || !skills.length;
  const imageHint = !imageBytes ? '宿主不支持参考图' : full ? '附件已满'
    : draft.files.some(isReferenceImage) ? '每轮仅一张，请先移除已有参考图'
    : `PNG、JPEG 或 WebP · 最大 ${fileSizeLabel(imageBytes)} · Ctrl+V`;
  const fileHint = !attachmentBytes ? '宿主不支持文件附件' : full ? '附件已满'
    : `UTF-8 · 最大 ${fileSizeLabel(attachmentBytes)} · 最多取 ${maxTextPreview} 个字符`;
  const skillLabel = skills.find(item => item.id === draft.skill)?.label;

  useLayoutEffect(() => {
    if (disabled) setMenu(undefined);
    else if (menu) popup.current?.focus({preventScroll: true});
  }, [menu, disabled]);

  useEffect(() => {
    if (!menu) return;
    const outside = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) setMenu(undefined);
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

  function pick(input: HTMLInputElement | null) {
    setMenu(undefined);
    input?.click();
  }

  function trigger(name: Menu) {
    return {
      'aria-expanded': menu === name,
      'aria-controls': menu === name ? menuId : undefined,
      onClick: (event: React.MouseEvent<HTMLButtonElement>) => toggle(name, event.currentTarget),
    };
  }

  return <div className="cm-composer-add" ref={root} onKeyDown={event => {
    if (menu && event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setMenu(undefined);
      opener.current?.focus({preventScroll: true});
    }
  }}>
    <button type="button" className="av-agent-mention-button" aria-label="添加附件、引用或 Skill" title="添加到本轮"
      disabled={disabled} {...trigger('add')}><Plus size={17} /></button>
    <button type="button" className="av-agent-mention-button" aria-label="引用会话"
      title={source.references.length ? '引用会话 (@)' : '没有其他可引用的会话'}
      disabled={referenceDisabled} {...trigger('references')}>@</button>
    <button type="button" className="av-agent-mention-button cm-skill-trigger" aria-label="选择本轮 Skill"
      title={skillLabel || (skills.length ? '选择本轮 Skill ($)' : '宿主未提供 Skill')}
      disabled={skillDisabled} {...trigger('skills')}>
      <span>$</span><span className="cm-skill-label">Skills</span>
      {skillLabel && <span className="cm-skill-summary">{skillLabel}</span>}
      <ChevronDown size={12} />
    </button>
    <button type="button" className="av-agent-mention-button cm-file-shortcut" aria-label="选择文件"
      title={fileHint} disabled={fileDisabled} onClick={() => pick(files.current)}><FilePlus2 size={16} /></button>
    <button type="button" className="av-agent-mention-button cm-image-shortcut" aria-label="选择参考图"
      title={imageHint} disabled={imageDisabled} onClick={() => pick(images.current)}><ImagePlus size={16} /></button>
    <input type="file" aria-label="添加本地文件" ref={files} hidden multiple accept={textAccept} disabled={fileDisabled} onChange={event => {
      if (event.currentTarget.files) draft.add(event.currentTarget.files);
      event.currentTarget.value = '';
      finish();
    }} />
    <input type="file" aria-label="添加参考图" ref={images} hidden accept={imageAccept} disabled={imageDisabled} onChange={event => {
      if (event.currentTarget.files) draft.add(event.currentTarget.files);
      event.currentTarget.value = '';
      finish();
    }} />
    {menu && <div className="cm-composer-add-menu" id={menuId} key={menu} tabIndex={-1} ref={popup}
      onKeyDown={event => {
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
        event.preventDefault();
        const choices = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled'));
        if (!choices.length) return;
        const index = choices.indexOf(event.target as HTMLButtonElement);
        const next = event.key === 'ArrowDown' ? index + 1 : index <= 0 ? choices.length - 1 : index - 1;
        choices[next % choices.length]?.focus();
      }}
      role="group" aria-label={menu === 'add' ? '添加到本轮' : menu === 'skills' ? '本轮 Skill' : '引用会话'}>
      {menu === 'add' && <>
        <button type="button" disabled={fileDisabled} onClick={() => pick(files.current)}>
          <FilePlus2 size={15} /><span>从本机添加文件<small>{fileHint}</small></span>
        </button>
        <button type="button" disabled={imageDisabled} onClick={() => pick(images.current)}>
          <ImagePlus size={15} /><span>上传参考图<small>{imageHint}</small></span>
        </button>
        <button type="button" disabled={referenceDisabled} onClick={() => setMenu('references')}>
          @ <span>{source.references.length ? '引用会话' : '没有可引用的其他会话'}</span>
        </button>
        <button type="button" disabled={skillDisabled} onClick={() => setMenu('skills')}>
          $ <span>{skills.length ? '选择本轮 Skill' : '宿主未提供 Skill'}</span>
        </button>
      </>}
      {menu !== 'add' && <ComposerPicker menu={menu} source={source} draft={draft} disabled={disabled} finish={finish} />}
    </div>}
  </div>;
}
