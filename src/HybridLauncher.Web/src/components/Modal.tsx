// A window over the page, asked for by the app (Web/WebDialogs.cs): a name, a question, "Welcome to the new version", the
// app's update. One look for all: title, text, points with an icon, the notes of a release, a link, one text box, the support
// card, buttons. Enter presses the default button, Esc closes.
import { useEffect, useRef, useState } from "react";
import { answerModal, fire, useStore } from "../bridge";
import { Glyph, StoreMark } from "../icons";
import { Combo } from "./Flyout";
import { Meter } from "./bits";
import { fs } from "../scale";
import type { ModalField, ModalSpec, RichLineData, SupportData } from "../types";

export function Modals() {
  const modals = useStore((s) => s.modals);
  const top = modals[modals.length - 1];
  return top ? <Modal key={top.id} spec={top} /> : null;
}

export function SupportCard({ support, where }: { support: SupportData; where: string }) {
  return (
    <div className="support-card">
      <span className="support-ic"><Glyph code="EB51" size={18} /></span>
      <div className="grow">
        <div className="support-title">{support.title}</div>
        <div className="muted">{support.text}</div>
        <button className="btn accent" style={{ marginTop: 6 }} title="ko-fi.com/lorenzoky" onClick={() => fire("support.kofi", { where })}>
          <Glyph code="EB51" size={14} /> {support.button}
        </button>
      </div>
    </div>
  );
}

function Notes({ lines }: { lines: RichLineData[] }) {
  return (
    <div className="modal-notes selectable">
      {lines.map((l, i) => {
        const text = l.runs.map((r) => r.t).join("");
        if (l.heading) return <div key={i} className="gp-rich-h">{text}</div>;
        if (l.level > 0) {
          return (
            <div key={i} style={{ marginLeft: (l.level - 1) * 16 }}>
              • {l.runs.map((r, j) => (r.l ? <a key={j} className="link" onClick={() => fire("game.open", { url: r.l })}>{r.t}</a> : <span key={j}>{r.t}</span>))}
            </div>
          );
        }
        return <p key={i}>{text}</p>;
      })}
    </div>
  );
}

function Modal({ spec }: { spec: ModalSpec }) {
  const [text, setText] = useState(spec.input?.value ?? "");
  const [values, setValues] = useState<Record<string, string | boolean>>(() => Object.fromEntries((spec.fields ?? []).filter((x) => x.kind !== "note").map((x) => [x.id, x.value ?? (x.kind === "toggle" ? false : "")])));
  const input = useRef<HTMLInputElement>(null);
  const press = (id: string, keep?: boolean) => answerModal(spec.id, id, text, keep, values);

  useEffect(() => {
    if (spec.input) {
      input.current?.focus();
      input.current?.select();
    }
  }, [spec.input]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        answerModal(spec.id, "close", text, false, values);
      } else if (e.key === "Enter" && spec.default && !spec.disabled && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        const b = spec.buttons.find((x) => x.id === spec.default);
        if (b && !b.disabled) answerModal(spec.id, b.id, text, b.keep, values);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [spec, text, values]);

  return (
    <div className="modal-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget && !spec.buttons.some((b) => b.keep)) answerModal(spec.id, "close", text); }}>
      <div className={"modal-card" + (spec.wide ? " wide" : "") + (spec.kind ? " kind-" + spec.kind : "")} role="dialog" aria-label={spec.title}>
        {spec.kind === "install" ? <InstallHead spec={spec} /> : spec.kind === "signin" ? <SignInHead spec={spec} /> : <div className="modal-title">{spec.title}</div>}
        <div className="modal-body">
          {spec.head && (
            <div className="row" style={{ gap: 14 }}>
              <span className="modal-head-ic"><Glyph code="E895" size={24} /></span>
              <div>
                <div style={{ fontSize: fs(22), fontWeight: 600 }}>{spec.head.title}</div>
                <div className="muted">{spec.head.sub}</div>
              </div>
            </div>
          )}
          {spec.body?.map((p, i) => <p key={i} className="modal-p">{p}</p>)}
          {spec.items && spec.items.length > 0 && (
            <div className="modal-items">
              {spec.items.map((it, i) => (
                <div key={i} className="modal-item">
                  <span className="modal-item-ic"><Glyph code={it.glyph.codePointAt(0)?.toString(16) ?? "E946"} size={15} /></span>
                  <span>{it.text}</span>
                </div>
              ))}
            </div>
          )}
          {spec.notes && (spec.notes.length > 0 ? <Notes lines={spec.notes} /> : <div className="muted">{spec.notesEmpty}</div>)}
          {spec.input && (
            <>
              <input ref={input} className="modal-input" value={text} maxLength={spec.input.max} placeholder={spec.input.placeholder} onChange={(e) => setText(e.target.value)} />
              {spec.input.hint && <div className="muted small">{spec.input.hint}</div>}
            </>
          )}
          {spec.code && <div className="modal-code selectable">{spec.code}</div>}
          {spec.kind === "install" ? (
            <InstallBody spec={spec} pick={(index) => answerModal(spec.id, "place", undefined, true, { index: String(index) } as never)} />
          ) : spec.kind === "signin" && spec.qrTitle ? (
            <div className="signin-cols">
              <div className="signin-form">
                {spec.fields && <Fields fields={spec.fields} values={values} set={(id, v) => setValues((o) => ({ ...o, [id]: v }))} />}
                {spec.status && <div className={"signin-status" + (spec.busy ? " busy" : "")}>{spec.busy && <span className="spinner" />}{spec.status}</div>}
              </div>
              <div className="signin-qr">
                <div className="signin-qr-title">{spec.qrTitle}</div>
                <div className="signin-qr-box">{spec.qr ? <img src={spec.qr} alt="" draggable={false} /> : <span className="spinner big" />}</div>
                <div className="muted small signin-qr-line">{spec.qrStatus}</div>
              </div>
            </div>
          ) : (
            spec.fields && <Fields fields={spec.fields} values={values} set={(id, v) => setValues((o) => ({ ...o, [id]: v }))} />
          )}
          {spec.error && <div className="modal-error">{spec.error}</div>}
          {spec.foot && <div className="muted small">{spec.foot}</div>}
          {spec.link && <div><a className="link" style={{ padding: 0 }} onClick={() => fire("game.open", { url: spec.link!.url })}>{spec.link.label}</a></div>}
          {spec.support && <SupportCard support={spec.support} where="New version" />}
          {spec.progress !== undefined && <Meter value={spec.progress} tone="accent" height={6} />}
          {spec.status && !(spec.kind === "signin" && spec.qrTitle) && (
            <div className={spec.kind === "signin" ? "signin-status" + (spec.busy ? " busy" : "") : "muted"}>{spec.kind === "signin" && spec.busy && <span className="spinner" />}{spec.status}</div>
          )}
          {spec.note && <div className="muted small">{spec.note}</div>}
        </div>
        <div className="modal-buttons">
          {spec.buttons.map((b) => (
            <button
              key={b.id}
              className={"btn" + (b.style === "accent" ? " accent" : b.style === "danger" ? " danger" : "")}
              disabled={(!!spec.disabled && b.keep) || !!b.disabled}
              onClick={() => press(b.id, b.keep)}
            >
              {b.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/** A form's boxes, one under the other (fields sharing a "row" side by side), as the XAML dialogs lay them out. */
function Fields({ fields, values, set }: { fields: ModalField[]; values: Record<string, string | boolean>; set: (id: string, v: string | boolean) => void }) {
  const groups: ModalField[][] = [];
  for (const x of fields) {
    const last = groups[groups.length - 1];
    if (x.row && last && last[0].row === x.row) last.push(x);
    else groups.push([x]);
  }
  const one = (x: ModalField) => {
    const v = values[x.id];
    const box =
      x.kind === "note" ? <div className="muted small">{x.label}</div>
      : x.kind === "toggle" ? (
        <label className="modal-toggle"><input type="checkbox" checked={!!v} onChange={(e) => set(x.id, e.target.checked)} /> {x.label}</label>
      )
      : x.kind === "select" ? (
        <Combo
          value={String(v ?? "")}
          options={(x.options ?? []).map((o) => ({ value: o, label: o }))}
          onChange={(val) => set(x.id, val)}
        />
      )
      : x.kind === "combo" ? (
        <>
          <input className="modal-input" list={"mf-" + x.id} value={String(v ?? "")} placeholder={x.placeholder} onChange={(e) => set(x.id, e.target.value)} />
          <datalist id={"mf-" + x.id}>{(x.options ?? []).map((o) => <option key={o} value={o} />)}</datalist>
        </>
      )
      : x.kind === "multiline" ? (
        <textarea className="modal-input" rows={4} value={String(v ?? "")} placeholder={x.placeholder} onChange={(e) => set(x.id, e.target.value)} />
      )
      : x.kind === "code" ? (
        <input className="modal-input code" autoFocus maxLength={8} value={String(v ?? "")} placeholder={x.placeholder} onChange={(e) => set(x.id, e.target.value.toUpperCase())} />
      )
      : <input className="modal-input" disabled={x.disabled} type={x.kind === "number" ? "number" : x.kind === "password" ? "password" : "text"} value={String(v ?? "")} placeholder={x.placeholder} onChange={(e) => set(x.id, e.target.value)} />;
    return (
      <div key={x.id} className="modal-field">
        {x.label && x.kind !== "toggle" && x.kind !== "note" && <div className="modal-field-label">{x.label}</div>}
        {box}
        {x.hint && <div className="muted small">{x.hint}</div>}
      </div>
    );
  };
  return (
    <div className="modal-fields">
      {groups.map((g, i) => g.length === 1 ? one(g[0]) : <div key={i} className="modal-field-row">{g.map(one)}</div>)}
    </div>
  );
}

/** A sign-in window's head: the launcher's mark and the title, as the launchers' own sign-in windows. */
function SignInHead({ spec }: { spec: ModalSpec }) {
  const store = spec.brand && ["Steam", "Epic", "Gog", "Xbox"].includes(spec.brand) ? spec.brand : null;
  return (
    <div className="modal-title signin-head">
      {store ? <StoreMark store={store} size={28} /> : <Glyph code="E753" size={24} />}
      <span>{spec.title}</span>
    </div>
  );
}

/** Steam's install window's head: the game's wide art with its name and the launcher over the bottom. */
function InstallHead({ spec }: { spec: ModalSpec }) {
  return (
    <div className="install-banner">
      {spec.art && <img className="install-art" src={spec.art} alt="" draggable={false} onError={(e) => (e.currentTarget.style.display = "none")} />}
      <div className="install-veil" />
      <div className="install-name">
        <div className="install-game">{spec.game}</div>
        <div className="row install-by">
          {spec.brand && <StoreMark store={spec.brand} size={15} />}
          <span>{spec.byLine}</span>
        </div>
      </div>
    </div>
  );
}

/** Where the game goes, the space it needs and the space free there (InstallDialog). */
function InstallBody({ spec, pick }: { spec: ModalSpec; pick: (index: number) => void }) {
  const places = spec.places ?? [];
  return (
    <div className="install-body">
      <div className="install-caption">{spec.captions?.where}</div>
      <Combo
        className="install-place"
        value={spec.selected ?? 0}
        options={[
          ...places.map((p, i) => ({ value: i, label: p.label })),
          { value: -1, label: spec.pickLabel ?? "" },
        ]}
        onChange={(v) => pick(Number(v))}
      />
      <div className="muted small install-folder selectable" title={spec.folder}>{spec.folder}</div>
      <div className="install-figures">
        <div>
          <div className="install-caption">{spec.captions?.needed}</div>
          <div className="install-figure">{spec.reading && <span className="spinner" />}{spec.needed}</div>
        </div>
        <div>
          <div className="install-caption">{spec.captions?.free}</div>
          <div className="install-figure">{spec.free}</div>
        </div>
      </div>
      {spec.meter !== undefined && <Meter value={spec.meter} tone={spec.meterError ? "bad" : "accent"} height={6} />}
      {spec.alert && (
        <div className={"install-alert " + spec.alert.severity}>
          <Glyph code={spec.alert.severity === "error" ? "EA39" : "E7BA"} size={15} />
          <div><div className="install-alert-title">{spec.alert.title}</div><div>{spec.alert.text}</div></div>
        </div>
      )}
    </div>
  );
}
