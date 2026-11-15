import { useState, type ReactNode } from "react";
import { ensureImage } from "../core/images";
import { exportKclip } from "../kclip-actions";
import { useSettings } from "../settings";
import { LogoThumb, pickAndImportLogo } from "./BrandAssets";
import { effectiveRadius, slotPx } from "../core/geometry";
import { newImage, newSlot, newSocial, newText, reorderSlot } from "../core/layout";
import { PLATFORMS } from "../core/social";
import { PlatformIcon } from "./PlatformIcon";
import { FONTS, TEXT_VARS } from "../core/text";
import { isPreset } from "../core/template/library";
import { isCustomized } from "../core/template/memory";
import type { Background, ImageLayer, Slot, SocialLayer, SourceRole, Template, TextLayer } from "../core/template/types";
import { useT, useTDynamic } from "../i18n";
import { useApp, useTemplate } from "../store";

const BORDER_DEFAULT = "#ffffff";

/** Panel de propiedades del modo "Editar diseño". */
export function Inspector() {
  const t = useT();
  const td = useTDynamic();
  const tpl = useTemplate();
  const { selectedLayer, set, updateTemplate, undo, redo, past, future, library, memory, resetTemplate, duplicateTemplate, deleteTemplate } = useApp();
  const slot = tpl.slots.find((s) => s.id === selectedLayer) ?? null;
  const text = tpl.texts.find((x) => x.id === selectedLayer) ?? null;
  const image = tpl.images.find((x) => x.id === selectedLayer) ?? null;
  const social = tpl.socials.find((x) => x.id === selectedLayer) ?? null;
  const brandSocials = useSettings((s) => s.settings.brand.socials);
  const [logoMenu, setLogoMenu] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const logos = useSettings((s) => s.settings.brand.logos);

  const addLogo = async (asset: string) => {
    const img = await ensureImage(asset);
    const layer = newImage(tpl, asset, img?.naturalWidth ?? 1, img?.naturalHeight ?? 1);
    save({ ...tpl, images: [...tpl.images, layer] }, `add:${layer.id}`);
    set({ selectedLayer: layer.id });
    setLogoMenu(false);
  };
  const preset = isPreset(tpl.id);
  const displayName = preset ? td(`templates.${tpl.id}.name`, tpl.name) : tpl.name;
  const canReset = preset && (!!library.overrides[tpl.id] || isCustomized(memory, tpl.id));

  const save = (next: Template, key: string) => updateTemplate(next, key);
  const patchSlot = (patch: Partial<Slot>, key: string) =>
    slot && save({ ...tpl, slots: tpl.slots.map((s) => (s.id === slot.id ? { ...s, ...patch } : s)) }, `${key}:${slot.id}`);
  const setBg = (bg: Background, key: string) => save({ ...tpl, background: bg }, `bg-${key}`);
  const patchImage = (patch: Partial<ImageLayer>, key: string) =>
    image && save({ ...tpl, images: tpl.images.map((x) => (x.id === image.id ? { ...x, ...patch } : x)) }, `${key}:${image.id}`);
  const patchSocial = (patch: Partial<SocialLayer>, key: string) =>
    social && save({ ...tpl, socials: tpl.socials.map((x) => (x.id === social.id ? { ...x, ...patch } : x)) }, `${key}:${social.id}`);
  const patchText = (patch: Partial<TextLayer>, key: string) =>
    text && save({ ...tpl, texts: tpl.texts.map((x) => (x.id === text.id ? { ...x, ...patch } : x)) }, `${key}:${text.id}`);

  return (
    <aside className="inspector">
      <div className="insp-head">
        <button className="small" onClick={undo} disabled={!past.length} title={t("layout.undo")}>↶</button>
        <button className="small" onClick={redo} disabled={!future.length} title={t("layout.redo")}>↷</button>
        <div className="spacer" />
        <button className="small primary" onClick={() => set({ editMode: false, selectedLayer: null })}>{t("layout.done")}</button>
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
          <button
            className="small"
            title={t("kclip.exportTip")}
            onClick={async () => {
              try {
                const path = await exportKclip(tpl, displayName, t("kclip.fileType"));
                if (path) setNotice(t("kclip.exported", { file: path.replace(/^.*[\\/]/, "") }));
              } catch (e) {
                setNotice(t("kclip.exportFailed", { detail: String(e) }));
              }
            }}
          >
            ⇪ {t("kclip.export")}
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

      {notice && <p className="insp-notice" onClick={() => setNotice(null)}>{notice}</p>}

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
          {[...tpl.texts].reverse().map((x) => (
            <button key={x.id} className={`layer ${x.id === selectedLayer ? "on" : ""}`} onClick={() => set({ selectedLayer: x.id })}>
              <i className="dot role-text" />
              <span className="layer-text">{x.text || t("text.layer")}</span>
            </button>
          ))}
          {[...tpl.socials].reverse().map((x) => (
            <button key={x.id} className={`layer ${x.id === selectedLayer ? "on" : ""}`} onClick={() => set({ selectedLayer: x.id })}>
              <span className="layer-icons">{x.platforms.slice(0, 4).map((p) => <PlatformIcon key={p} id={p} size={13} />)}</span>
              {t("social.layer")}
            </button>
          ))}
          {[...tpl.images].reverse().map((x) => (
            <button key={x.id} className={`layer ${x.id === selectedLayer ? "on" : ""}`} onClick={() => set({ selectedLayer: x.id })}>
              <LogoThumb asset={x.asset} size={18} />
              {t("brand.logo")}
            </button>
          ))}
          {[...tpl.slots].reverse().map((s) => (
            <button key={s.id} className={`layer ${s.id === selectedLayer ? "on" : ""}`} onClick={() => set({ selectedLayer: s.id })}>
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
                set({ selectedLayer: s.id });
              }}
            >
              ＋ {t(`roles.${role}`)}
            </button>
          ))}
          <button
            className="small"
            onClick={() => {
              const x = newText(tpl);
              save({ ...tpl, texts: [...tpl.texts, x] }, `add:${x.id}`);
              set({ selectedLayer: x.id });
            }}
          >
            ＋ {t("text.layer")}
          </button>
          <button
            className="small"
            onClick={() => {
              const withHandle = PLATFORMS.filter((p) => (brandSocials[p.id] ?? "").trim()).map((p) => p.id);
              const layer = newSocial(tpl, withHandle);
              save({ ...tpl, socials: [...tpl.socials, layer] }, `add:${layer.id}`);
              set({ selectedLayer: layer.id });
            }}
          >
            ＋ {t("social.layer")}
          </button>
          <div className="menu-anchor">
            <button className="small" onClick={() => setLogoMenu(!logoMenu)}>＋ {t("brand.logo")}</button>
            {logoMenu && (
              <div className="popover logo-menu">
                {logos.length === 0 && <p className="muted">{t("brand.noLogos")}</p>}
                <div className="logo-grid">
                  {logos.map((l) => (
                    <button key={l.asset} className="logo-pick" title={l.name} onClick={() => addLogo(l.asset)}>
                      <LogoThumb asset={l.asset} />
                    </button>
                  ))}
                </div>
                <button
                  className="small"
                  onClick={async () => {
                    const r = await pickAndImportLogo(t("brand.imageFiles")).catch(() => null);
                    if (r) addLogo(r.asset);
                  }}
                >
                  {t("brand.importImage")}
                </button>
              </div>
            )}
          </div>
        </div>
      </Section>

      {slot && <SlotFields tpl={tpl} slot={slot} patchSlot={patchSlot} save={save} />}
      {text && <TextFields tpl={tpl} layer={text} patchText={patchText} save={save} />}
      {image && <ImageFields tpl={tpl} layer={image} patchImage={patchImage} save={save} />}
      {social && <SocialFields tpl={tpl} layer={social} patchSocial={patchSocial} save={save} />}
      {!slot && !text && !image && !social && <p className="muted insp-hint">{t("layout.selectHint")}</p>}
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
      <Field label={t("layout.shadow")}>
        <div className="inline">
          <input
            type="range" min={0} max={80} value={slot.style.shadow?.blur ?? 0}
            onChange={(e) => {
              const blur = Number(e.target.value);
              patchSlot({ style: { ...slot.style, shadow: blur ? { blur, opacity: slot.style.shadow?.opacity ?? 0.6 } : undefined } }, "shadow");
            }}
          />
          <b className="num">{slot.style.shadow?.blur ?? 0}</b>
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
          set({ selectedLayer: null });
        }}
      >
        🗑 {t("layout.deleteSlot")}
      </button>
    </Section>
  );
}

function SocialFields({
  tpl, layer, patchSocial, save,
}: {
  tpl: Template;
  layer: SocialLayer;
  patchSocial: (patch: Partial<SocialLayer>, key: string) => void;
  save: (t: Template, key: string) => void;
}) {
  const t = useT();
  const set = useApp((s) => s.set);
  const handles = useSettings((s) => s.settings.brand.socials);
  const openSettings = useSettings((s) => s.setOpen);
  const toggle = (id: string) => {
    const next = layer.platforms.includes(id) ? layer.platforms.filter((p) => p !== id) : [...layer.platforms, id];
    if (next.length) patchSocial({ platforms: PLATFORMS.map((p) => p.id).filter((p) => next.includes(p)) }, "platforms");
  };
  const missing = layer.platforms.filter((p) => !(handles[p] ?? "").trim());
  return (
    <Section title={t("social.selected")}>
      <Field label={t("social.platforms")}>
        <div className="platform-chips">
          {PLATFORMS.map((p) => (
            <button key={p.id} className={`platform-chip ${layer.platforms.includes(p.id) ? "on" : ""}`} onClick={() => toggle(p.id)} title={p.label}>
              <PlatformIcon id={p.id} size={15} />
            </button>
          ))}
        </div>
      </Field>
      {missing.length > 0 && (
        <p className="insp-hint warn-text">
          {t("social.missing")}{" "}
          <button className="link-btn" onClick={() => openSettings(true)}>{t("social.goSettings")}</button>
        </p>
      )}
      <Field label={t("social.layout")}>
        <Segmented value={layer.layout} options={[["column", t("social.column")], ["row", t("social.row")]]} onChange={(v) => patchSocial({ layout: v as SocialLayer["layout"] }, "layout")} />
      </Field>
      <Field label={t("social.style")}>
        <Segmented
          value={layer.style}
          options={[["pill", t("social.pill")], ["brand", t("social.brand")], ["plain", t("social.plain")]]}
          onChange={(v) => patchSocial({ style: v as SocialLayer["style"] }, "style")}
        />
      </Field>
      <Field label={t("text.size")} hint={t("text.sizeHint")}>
        <div className="inline">
          <input type="range" min={16} max={120} value={layer.size} onChange={(e) => patchSocial({ size: Number(e.target.value) }, "size")} />
          <b className="num">{layer.size}</b>
        </div>
      </Field>
      {layer.style !== "brand" && (
        <Field label={t("social.colors")}>
          <div className="inline wrap">
            <ColorInput value={layer.color} onChange={(c) => patchSocial({ color: c }, "color")} />
            <Segmented value={layer.iconColor} options={[["brand", t("social.iconBrand")], ["text", t("social.iconText")]]} onChange={(v) => patchSocial({ iconColor: v as SocialLayer["iconColor"] }, "icon")} />
          </div>
        </Field>
      )}
      {layer.style === "pill" && (
        <Field label={t("social.background")}>
          <div className="inline">
            <ColorInput value={layer.background} onChange={(c) => patchSocial({ background: c }, "bg")} />
            <input type="range" min={0.1} max={1} step={0.05} value={layer.opacity} onChange={(e) => patchSocial({ opacity: Number(e.target.value) }, "opacity")} />
          </div>
        </Field>
      )}
      <button
        className="small danger-ghost"
        onClick={() => {
          save({ ...tpl, socials: tpl.socials.filter((x) => x.id !== layer.id) }, `delete:${Date.now()}`);
          set({ selectedLayer: null });
        }}
      >
        🗑 {t("social.delete")}
      </button>
    </Section>
  );
}

function ImageFields({
  tpl, layer, patchImage, save,
}: {
  tpl: Template;
  layer: ImageLayer;
  patchImage: (patch: Partial<ImageLayer>, key: string) => void;
  save: (t: Template, key: string) => void;
}) {
  const t = useT();
  const set = useApp((s) => s.set);
  const logos = useSettings((s) => s.settings.brand.logos);
  return (
    <Section title={t("brand.selected")}>
      <div className="inline">
        <LogoThumb asset={layer.asset} size={56} />
        <div className="logo-grid small">
          {logos.filter((l) => l.asset !== layer.asset).map((l) => (
            <button key={l.asset} className="logo-pick" title={t("brand.replace")} onClick={() => patchImage({ asset: l.asset }, "asset")}>
              <LogoThumb asset={l.asset} size={28} />
            </button>
          ))}
        </div>
      </div>
      <Field label={t("brand.opacity")}>
        <div className="inline">
          <input type="range" min={0.05} max={1} step={0.05} value={layer.opacity} onChange={(e) => patchImage({ opacity: Number(e.target.value) }, "opacity")} />
          <b className="num">{Math.round(layer.opacity * 100)}%</b>
        </div>
      </Field>
      <Field label={t("layout.radius")}>
        <input type="range" min={0} max={200} value={layer.radius} onChange={(e) => patchImage({ radius: Number(e.target.value) }, "radius")} />
      </Field>
      <Field label={t("layout.fit")}>
        <Segmented value={layer.fit} options={[["contain", t("layout.contain")], ["cover", t("layout.cover")]]} onChange={(v) => patchImage({ fit: v as ImageLayer["fit"] }, "fit")} />
      </Field>
      <button
        className="small danger-ghost"
        onClick={() => {
          save({ ...tpl, images: tpl.images.filter((x) => x.id !== layer.id) }, `delete:${Date.now()}`);
          set({ selectedLayer: null });
        }}
      >
        🗑 {t("brand.deleteLayer")}
      </button>
    </Section>
  );
}

/** Controles de un texto. `styleOnly` = solo el estilo (para los subtítulos: sin contenido ni borrar). */
export function TextFields({
  tpl, layer, patchText, save, styleOnly = false, title,
}: {
  tpl: Template;
  layer: TextLayer;
  patchText: (patch: Partial<TextLayer>, key: string) => void;
  save: (t: Template, key: string) => void;
  styleOnly?: boolean;
  title?: string;
}) {
  const t = useT();
  const set = useApp((s) => s.set);
  const weights = FONTS.find((f) => f.family === layer.font)?.weights ?? [400, 700, 900];
  return (
    <Section title={title ?? t("text.selected")}>
      {!styleOnly && <Field label={t("text.content")} hint={t("text.contentHint")}>
        <textarea rows={2} value={layer.text} maxLength={500} onChange={(e) => patchText({ text: e.target.value }, "text")} />
        <div className="btn-row">
          {TEXT_VARS.map((v) => (
            <button key={v} className="small ghost" onClick={() => patchText({ text: `${layer.text}{${v}}` }, "text")} title={t("text.insertVar")}>
              {`{${v}}`}
            </button>
          ))}
        </div>
      </Field>}
      <Field label={t("text.font")}>
        <select value={layer.font} onChange={(e) => patchText({ font: e.target.value }, "font")} style={{ fontFamily: layer.font }}>
          {FONTS.map((f) => (
            <option key={f.family} value={f.family} style={{ fontFamily: f.family }}>{f.family}</option>
          ))}
        </select>
      </Field>
      <Field label={t("text.size")} hint={t("text.sizeHint")}>
        <div className="inline">
          <input type="range" min={16} max={220} value={layer.size} onChange={(e) => patchText({ size: Number(e.target.value) }, "size")} />
          <b className="num">{layer.size}</b>
        </div>
      </Field>
      {weights.length > 1 && (
        <Field label={t("text.weight")}>
          <Segmented
            value={String(weights.includes(layer.weight) ? layer.weight : weights[weights.length - 1])}
            options={weights.map((w) => [String(w), t(w >= 900 ? "text.black" : w >= 700 ? "text.bold" : "text.regular")] as [string, string])}
            onChange={(v) => patchText({ weight: Number(v) }, "weight")}
          />
        </Field>
      )}
      <Field label={t("text.style")}>
        <div className="inline wrap">
          <ColorInput value={layer.color} onChange={(c) => patchText({ color: c }, "color")} />
          <Segmented
            value={layer.align}
            options={[["left", "⇤"], ["center", "↔"], ["right", "⇥"]]}
            onChange={(v) => patchText({ align: v as TextLayer["align"] }, "align")}
          />
          <button className={`small ${layer.uppercase ? "on-toggle" : ""}`} onClick={() => patchText({ uppercase: !layer.uppercase }, "upper")} title={t("text.uppercase")}>AA</button>
          <button className={`small ${layer.shadow ? "on-toggle" : ""}`} onClick={() => patchText({ shadow: !layer.shadow }, "shadow")} title={t("text.shadow")}>◐</button>
        </div>
      </Field>
      <Field label={t("text.stroke")}>
        <div className="inline">
          <input
            type="range" min={0} max={30} value={layer.stroke?.width ?? 0}
            onChange={(e) => {
              const width = Number(e.target.value);
              patchText({ stroke: width ? { width, color: layer.stroke?.color ?? "#000000" } : undefined }, "stroke-w");
            }}
          />
          <b className="num">{layer.stroke?.width ?? 0}px</b>
          {layer.stroke && <ColorInput value={layer.stroke.color} onChange={(c) => patchText({ stroke: { width: layer.stroke!.width, color: c } }, "stroke-c")} />}
        </div>
      </Field>
      <Field label={t("text.background")} hint={t("text.backgroundHint")}>
        <div className="inline">
          <input
            type="range" min={0} max={1} step={0.05} value={layer.background?.opacity ?? 0}
            onChange={(e) => {
              const opacity = Number(e.target.value);
              patchText({ background: opacity ? { color: layer.background?.color ?? "#000000", opacity, radius: layer.background?.radius ?? 24 } : undefined }, "bg-o");
            }}
          />
          {layer.background && <ColorInput value={layer.background.color} onChange={(c) => patchText({ background: { ...layer.background!, color: c } }, "bg-c")} />}
        </div>
      </Field>
      {!styleOnly && (
        <button
          className="small danger-ghost"
          onClick={() => {
            save({ ...tpl, texts: tpl.texts.filter((x) => x.id !== layer.id) }, `delete:${Date.now()}`);
            set({ selectedLayer: null });
          }}
        >
          🗑 {t("text.delete")}
        </button>
      )}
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

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="insp-section">
      <h4>{title}</h4>
      {children}
    </section>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="insp-field" title={hint}>
      <span>{label}</span>
      {children}
    </div>
  );
}

export function Segmented({ value, options, onChange }: { value: string; options: [string, string][]; onChange: (v: string) => void }) {
  return (
    <div className="segmented">
      {options.map(([v, label]) => (
        <button key={v} className={value === v ? "on" : ""} onClick={() => value !== v && onChange(v)}>{label}</button>
      ))}
    </div>
  );
}

export function ColorInput({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return <input type="color" className="color" value={value.slice(0, 7)} onChange={(e) => onChange(e.target.value)} />;
}
