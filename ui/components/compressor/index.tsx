import { useLayoutEffect, useRef, type ChangeEvent, type CSSProperties, type FormEvent, type KeyboardEvent, type MouseEvent, type ReactNode, type Ref } from "react";

type ReferenceImage = { id: string; src: string; label?: string; name?: string };

type Props = {
  expanded: boolean;
  hero: boolean;
  guide: boolean;
  text: string;
  placeholder: string;
  extraHeight: number;
  shellRef: Ref<HTMLDivElement>;
  plusRef: Ref<HTMLButtonElement>;
  modelRef: Ref<HTMLButtonElement>;
  bindEditor: (element: HTMLDivElement | null) => void;
  onBeforeEdit: (event: InputEvent) => void;
  onEditorInput: (event: FormEvent<HTMLDivElement>) => void;
  onKey: (event: KeyboardEvent<HTMLDivElement>) => void;
  setFocused: (focused: boolean) => void;
  add: { enabled: boolean; open: boolean; onToggle: () => void };
  model: { text: string; detail?: string; title: string; open: boolean; onToggle: () => void };
  send: {
    title: string; label: string; disabled: boolean; busy: boolean; onClick?: () => void;
    status?: ReactNode; steer?: { title: string; label: string; onClick: () => void; icon: ReactNode };
  };
  referenceImages: {
    items: ReferenceImage[]; busy: boolean; onAdd?: (event: ChangeEvent<HTMLInputElement>) => void;
    onRemove?: (id: string) => void; onShowOriginal?: () => void; originalAvailable: boolean;
    closeIcon: ReactNode; addIcon: ReactNode;
  };
};

const keepFocus = (event: MouseEvent) => event.preventDefault();

export function Compressor({ expanded, hero, guide, text, placeholder, extraHeight, shellRef,
  plusRef, modelRef, bindEditor, onBeforeEdit, onEditorInput, onKey, setFocused,
  add, model, send, referenceImages }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  // React's synthetic beforeinput does not expose native inputType for mobile Return.
  useLayoutEffect(() => {
    const editor = editorRef.current;
    editor?.addEventListener("beforeinput", onBeforeEdit);
    return () => editor?.removeEventListener("beforeinput", onBeforeEdit);
  }, [onBeforeEdit]);

  const references = referenceImages.items;
  return (
    <div className={`composer composer-next${hero ? " discover-composer" : ""}`}
      ref={shellRef} style={{ "--composer-next-extra-height": `${extraHeight}px` } as CSSProperties}
      data-view-composer="true" data-composer-state={expanded ? "expanded" : "initial"}
      data-guide={guide ? "composer" : undefined} data-has-references={hero && references.length > 0 ? "true" : "false"}>
      <input ref={fileRef} type="file" multiple accept={hero ? "image/*" : "*/*"} hidden
        onChange={(e) => { if (hero) referenceImages.onAdd?.(e); }} />
      {hero && references.length > 0 && <div className="composer-next-refs" aria-label="Reference images">
        {references.map((reference, i) => <div key={reference.id} className="composer-next-ref">
          <img src={reference.src} alt={reference.label || reference.name || "Reference image"} draggable={false} />
          <span aria-hidden="true" className="composer-next-ref-index">{i + 1}</span>
          <button type="button" className="composer-next-ref-remove" aria-label={"Remove " + (reference.name || reference.label || "reference image")}
            onClick={() => referenceImages.onRemove?.(reference.id)}>{referenceImages.closeIcon}</button>
        </div>)}
        {references.length < 6 && <button type="button" className="composer-next-ref-add" disabled={referenceImages.busy}
          aria-label="Add a reference image" onClick={() => fileRef.current?.click()}>{referenceImages.addIcon}</button>}
      </div>}
      <div className="composer-next-edit" data-view-composer-edit-area="true"
        data-compressor-expansion-region="prompt" data-expanded="true" aria-hidden="false">
        <div className="composer-next-edit-shell">
          <div data-view-composer-editor="true" className="composer-next-editor"
            ref={(el) => { editorRef.current = el; bindEditor(el); }}
            contentEditable="plaintext-only" role="textbox" aria-label={expanded ? "Create prompt" : "AI prompt"}
            aria-multiline={expanded} spellCheck translate="no" data-empty={!text?.trim()}
            tabIndex={0} onInput={onEditorInput} onKeyDown={onKey}
            onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} />
          {!text?.trim() && <span className="composer-next-placeholder" data-view-composer-placeholder="true" aria-hidden="true">
            {expanded ? placeholder : <span className="composer-next-example-wrap">
              <span>{"Create\u00a0"}</span><span data-view-composer-example="true">{placeholder.slice(7)}</span>
            </span>}
          </span>}
        </div>
      </div>
      <button type="button" className="composer-next-add" data-view-composer-attach="true"
        data-compressor-expansion-region="actions" data-expanded="true" aria-hidden="false"
        aria-label="Add" aria-haspopup={hero ? undefined : "menu"} aria-expanded={add.open}
        disabled={hero && referenceImages.busy} ref={plusRef}
        onClick={() => { if (hero) fileRef.current?.click(); else if (add.enabled) add.onToggle(); }}>
        <svg viewBox="0 0 24 24" width="24" height="24" fill="none" aria-hidden="true">
          <path d={expanded ? "M12 5.5L12 18.5M5.5 12H18.5" : "M5 12h14M12 5v14"}
            stroke="currentColor" strokeWidth={expanded ? 1.5 : 2} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <div className="composer-next-controls" data-view-composer-expanded-controls="true"
        data-compressor-expansion-region="actions" data-expanded={expanded} aria-hidden={!expanded}>
        {hero && referenceImages.originalAvailable && <button type="button" className="composer-next-original"
          onClick={referenceImages.onShowOriginal} title="Show original">Show original</button>}
        <button type="button" className="composer-next-model" data-view-composer-model="true" ref={modelRef}
          data-guide={guide ? "model" : undefined} aria-label="Select model" title={model.title}
          aria-haspopup="dialog" aria-expanded={model.open} tabIndex={expanded ? 0 : -1} onClick={model.onToggle}>
          <span>{model.text}</span>
          {model.detail && <span className="composer-next-model-detail">{model.detail}</span>}
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor"
            strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>
        <button type="button" className="composer-next-mic" data-view-composer-microphone="true"
          aria-label="Dictate" title="Voice input is not connected" disabled tabIndex={expanded ? 0 : -1}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="9" y="2" width="6" height="13" rx="3" />
            <path d="M5 11a7 7 0 0 0 14 0M12 18v4m-4 0h8" />
          </svg>
        </button>
      </div>
      <div className="composer-next-send-wrap" data-view-composer-send-wrap="true"
        data-compressor-expansion-region="actions" data-expanded="true" aria-hidden="false">
        {send.steer && <button type="button" className="composer-next-steer" title={send.steer.title}
          aria-label={send.steer.label} onMouseDown={keepFocus} onClick={send.steer.onClick}>{send.steer.icon}</button>}
        <button type="button" className="composer-next-send" data-view-composer-send="true"
          aria-label={send.label} title={send.title} disabled={send.disabled} aria-busy={send.busy}
          onMouseDown={keepFocus} onClick={send.onClick}>
          <span className="composer-next-send-circle">
            {send.status ?? <>
              <svg className="composer-next-arrow" viewBox="0 0 24 24" width="24" height="24" fill="none" aria-hidden="true">
                <g transform="translate(4.47485 3.5)"><path d="M7.52515 1V16M7.52515 1L1 7.52515M7.52515 1L14.0503 7.52515"
                  stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></g>
              </svg>
              <svg className="composer-next-spark" viewBox="0 0 24 24" width="18" height="18"
                fill="currentColor" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" aria-hidden="true">
                <path d="M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z" />
              </svg>
            </>}
          </span>
        </button>
      </div>
    </div>
  );
}
