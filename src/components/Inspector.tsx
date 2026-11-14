import type { ReactNode } from "react";
import { effectiveRadius, slotPx } from "../core/geometry";
import { newSlot, reorderSlot } from "../core/layout";
import { isPreset } from "../core/template/library";
import { isCustomized } from "../core/template/memory";
import type { Background, Slot, SourceRole, Template } from "../core/template/types";
import { useT, useTDynamic } from "../i18n";
import { useApp, useTemplate } from "../store";

const BORDER_DEFAULT = "#ffffff";

/** Panel de propiedades del modo "Editar diseño". */
export function Inspector() {
  const t = useT();
  const td = useTDynamic();
  const tpl = useTemplate();
  const { selectedSlot, set, updateTemplate, undo, redo, past, future, library, memory, resetTemplate, duplicateTemplate, deleteTemplate } = useApp();
  const slot = tpl.slots.find((s) => s.id === selectedSlot) ?? null;
  const preset = isPreset(tpl.id);
  const displayName = preset ? td(`templates.${tpl.id}.name`, tpl.name) : tpl.name;
  const canReset = preset && (!!library.overrides[tpl.id] || isCustomized(memory, tpl.id));

  const save = (next: Template, key: string) => updateTemplate(next, key);
  const patchSlot = (patch: Partial<Slot>, key: string) =>
    slot && save({ ...tpl, slots: tpl.slots.map((s) => (s.id === slot.id ? { ...s, ...patch } : s)) }, `${key}:${slot.id}`);
  const setBg = (bg: Background, key: string) => save({ ...tpl, background: bg }, `bg-${key}`);

  return (
    <aside className="inspector">
      <div className="insp-head">
        <button className="small" onClick={undo} disabled={!past.length} title={t("layout.undo")}>↶</button>
        <button className="small" onClick={redo} disabled={!future.length} title={t("layout.redo")}>↷</button>
        <div className="spacer" />
        <button className="small primary" onClick={() => set({ editMode: false, selectedSlot: null })}>{t("layout.done")}</button>
      </div>

      <Section title={t("layout.template")}>
        {preset ? (
          <div className="insp-note">
            <b>{displayName}</b>
            <small>{t("layout.presetNote")}</small>
          </div>
        ) : (
          <input
            type="text"
            className="wide"
            value={tpl.name}
            maxLength={40}
            onChange={(e) => save({ ...tpl, name: e.target.value }, "name")}
            placeholder={t("layout.namePlaceholder")}
          />
        )}
        <div className="btn-row">
          <button className="small" onClick={() => duplicateTemplate(tpl.id, t("layout.copyName", { name: displayName }))}>
            ⧉ {t("layout.duplicate")}
          </button>
          {preset ? (
            <button className="small" disabled={!canReset} onClick={() => resetTemplate(tpl.id)} title={t("templates.resetTip")}>
              ↺ {t("templates.reset")}
            </button>
          ) : (
            <button className="small danger-ghost" onClick={() => confirm(t("layout.deleteConfirm", { name: tpl.name })) && deleteTemplate(tpl.id)}>
              🗑 {t("layout.delete")}
            </button>
          )}
        </div>
      </Section>

      <Section title={t("layout.background")}>
        <Segmented
          value={tpl.background.type}
          options={[["color", t("layout.bgColor")], ["blur", t("layout.bgBlur")]]}
          onChange={(v) =>
            setBg(v === "color" ? { type: "color", color: "#0b0b10" } : { type: "blur", role: "gameplay", strength: 60, dim: 0.3 }, "type")
          }
        />
        {tpl.background.type === "color" ? (
          <Field label={t("layout.color")}>
            <ColorInput value={tpl.background.color} onChange={(c) => setBg({ type: "color", color: c }, "color")} />
          </Field>
        ) : (
          <BlurFields bg={tpl.background} onChange={setBg} />
        )}
      </Section>

      <Section title={t("layout.slots")}>
        <div className="layers">
          {[...tpl.slots].reverse().map((s) => (
            <button key={s.id} className={`layer ${s.id === selectedSlot ? "on" : ""}`} onClick={() => set({ selectedSlot: s.id })}>
              <i className={`dot role-${s.role}`} />
              {t(`roles.${s.role}`)}
              <small>{Math.round(s.rect.w * tpl.canvas.w)}×{Math.round(s.rect.h * tpl.canvas.h)}</small>
            </button>
          ))}
        </div>
        <div className="btn-row">
          {(["camera", "gameplay"] as SourceRole[]).map((role) => (
            <button
              key={role}
              className="small"
              onClick={() => {
                const s = newSlot(tpl, role);
                save({ ...tpl, slots: [...tpl.slots, s] }, `add:${s.id}`);
                set({ selectedSlot: s.id });
              }}
            >
              ＋ {t(`roles.${role}`)}
            </button>
          ))}
        </div>
      </Section>

      {slot ? <SlotFields tpl={tpl} slot={slot} patchSlot={patchSlot} save={save} /> : <p className="muted insp-hint">{t("layout.selectHint")}</p>}
    </aside>
  );
}

function SlotFields({
  tpl, slot, patchSlot, save,
}: {
  tpl: Template;
  slot: Slot;
  patchSlot: (patch: Partial<Slot>, key: string) => void;
  save: (t: Template, key: string) => void;
}) {
  const t = useT();
  const set = useApp((s) => s.set);
  const px = slotPx(tpl, slot);
  const maxRadius = Math.floor(Math.min(px.w, px.h) / 2);
  const radius = effectiveRadius(slot.style.radius, px.w, px.h);
  const W = tpl.canvas.w;
  const H = tpl.canvas.h;
  const setRect = (k: "x" | "y" | "w" | "h", v: number) => {
    const total = k === "x" || k === "w" ? W : H;
    const n = Math.min(1, Math.max(k === "w" || k === "h" ? 0.03 : 0, v / total));
    patchSlot({ rect: { ...slot.rect, [k]: n } }, `rect-${k}`);
  };

  return (
    <Section title={t("layout.slot")}>
      <Field label={t("layout.role")}>
        <Segmented value={slot.role} options={[["camera", t("roles.camera")], ["gameplay", t("roles.gameplay")]]} onChange={(v) => patchSlot({ role: v as SourceRole }, "role")} />
      </Field>
      <Field label={t("layout.fit")} hint={t("layout.fitHint")}>
        <Segmented value={slot.fit} options={[["cover", t("layout.cover")], ["contain", t("layout.contain")]]} onChange={(v) => patchSlot({ fit: v as Slot["fit"] }, "fit")} />
      </Field>
      <div className="xywh">
        {(["x", "y", "w", "h"] as const).map((k) => (
          <label key={k}>
            <span>{k.toUpperCase()}</span>
            <input
              type="number"
              value={Math.round(slot.rect[k] * (k === "x" || k === "w" ? W : H))}
              onChange={(e) => setRect(k, Number(e.target.value) || 0)}
            />
          </label>
        ))}
      </div>
      <Field label={t("layout.radius")}>
        <div className="inline">
          <input type="range" min={0} max={maxRadius} value={radius} onChange={(e) => patchSlot({ style: { ...slot.style, radius: Number(e.target.value) } }, "radius")} />
          <button className="small" onClick={() => patchSlot({ style: { ...slot.style, radius: 9999 } }, "radius")}>{t("layout.circle")}</button>
        </div>
      </Field>
      <Field label={t("layout.border")}>
        <div className="inline">
          <input
            type="range" min={0} max={30} value={slot.style.border?.width ?? 0}
            onChange={(e) => {
              const width = Number(e.target.value);
              patchSlot({ style: { ...slot.style, border: width ? { width, color: slot.style.border?.color ?? BORDER_DEFAULT } : undefined } }, "border-w");
            }}
          />
          <b className="num">{slot.style.border?.width ?? 0}px</b>
          {slot.style.border && (
            <ColorInput value={slot.style.border.color} onChange={(c) => patchSlot({ style: { ...slot.style, border: { width: slot.style.border!.width, color: c } } }, "border-c")} />
          )}
        </div>
      </Field>
      <Field label={t("layout.order")}>
        <div className="btn-row">
          <button className="small" onClick={() => save(reorderSlot(tpl, slot.id, "front"), `order:${slot.id}`)} title={t("layout.toFront")}>⇈</button>
          <button className="small" onClick={() => save(reorderSlot(tpl, slot.id, 1), `order:${slot.id}`)} title={t("layout.forward")}>↑</button>
          <button className="small" onClick={() => save(reorderSlot(tpl, slot.id, -1), `order:${slot.id}`)} title={t("layout.backward")}>↓</button>
          <button className="small" onClick={() => save(reorderSlot(tpl, slot.id, "back"), `order:${slot.id}`)} title={t("layout.toBack")}>⇊</button>
        </div>
      </Field>
      <button
        className="small danger-ghost"
        disabled={tpl.slots.length <= 1}
        onClick={() => {
          save({ ...tpl, slots: tpl.slots.filter((s) => s.id !== slot.id) }, `delete:${Date.now()}`);
          set({ selectedSlot: null });
        }}
      >
        🗑 {t("layout.deleteSlot")}
      </button>
    </Section>
  );
}

function BlurFields({ bg, onChange }: { bg: Extract<Background, { type: "blur" }>; onChange: (b: Background, key: string) => void }) {
  const t = useT();
  return (
    <>
      <Field label={t("layout.blurSource")}>
        <Segmented value={bg.role} options={[["camera", t("roles.camera")], ["gameplay", t("roles.gameplay")]]} onChange={(v) => onChange({ ...bg, role: v as SourceRole }, "role")} />
      </Field>
      <Field label={t("layout.blurStrength")}>
        <input type="range" min={8} max={160} value={bg.strength} onChange={(e) => onChange({ ...bg, strength: Number(e.target.value) }, "strength")} />
      </Field>
      <Field label={t("layout.blurDim")}>
        <input type="range" min={0} max={0.9} step={0.05} value={bg.dim} onChange={(e) => onChange({ ...bg, dim: Number(e.target.value) }, "dim")} />
      </Field>
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="insp-section">
      <h4>{title}</h4>
      {children}
    </section>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="insp-field" title={hint}>
      <span>{label}</span>
      {children}
    </div>
  );
}

function Segmented({ value, options, onChange }: { value: string; options: [string, string][]; onChange: (v: string) => void }) {
  return (
    <div className="segmented">
      {options.map(([v, label]) => (
        <button key={v} className={value === v ? "on" : ""} onClick={() => value !== v && onChange(v)}>{label}</button>
      ))}
    </div>
  );
}

function ColorInput({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return <input type="color" className="color" value={value.slice(0, 7)} onChange={(e) => onChange(e.target.value)} />;
}
