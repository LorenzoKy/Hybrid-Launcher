import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { call, setEditProfileOpen, useStore } from "../bridge";
import { t } from "../strings";
import { fs, toPage } from "../scale";

export function EditProfileModal({ mode }: { mode: "create" | "edit" | null }) {
  const open = useStore((s) => s.editProfileOpen);
  const active = useStore((s) => s.profile?.profile);
  const savedColor = useStore((s) => s.profile?.titleColor ?? "#FFFFFF");
  const accent = useStore((s) => s.shell?.sidebar.profile.accent ?? "var(--accent)");
  const editing = mode === "create" ? null : active;

  const [name, setName] = useState("");
  const [titleColor, setTitleColor] = useState("#FFFFFF");
  const [picSrc, setPicSrc] = useState<string | null>(null);
  const [changedPic, setChangedPic] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [saving, setSaving] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(editing?.name ?? "");
    setTitleColor(savedColor || "#FFFFFF");
    setPicSrc(editing?.avatar ?? null);
    setChangedPic(false);
    setZoom(1);
    setOffset({ x: 0, y: 0 });
  }, [open, editing?.id, editing?.name, editing?.avatar, savedColor]);

  useEffect(() => {
    if (!picSrc) { imgRef.current = null; return; }
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      imgRef.current = img;
      draw();
    };
    img.src = picSrc;
  }, [picSrc]);

  const draw = () => {
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const size = canvas.width;
    ctx.clearRect(0, 0, size, size);
    const baseScale = Math.max(size / img.naturalWidth, size / img.naturalHeight);
    const scale = baseScale * zoom;
    const w = img.naturalWidth * scale;
    const h = img.naturalHeight * scale;
    const x = (size - w) / 2 + offset.x;
    const y = (size - h) / 2 + offset.y;
    ctx.drawImage(img, x, y, w, h);
  };

  const dragCleanupRef = useRef<(() => void) | null>(null);
  useEffect(() => () => { dragCleanupRef.current?.(); }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setEditProfileOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  useEffect(draw, [zoom, offset]);

  const onDragStart = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    dragCleanupRef.current?.();
    const startX = e.clientX;
    const startY = e.clientY;
    const base = { ...offset };
    const onMove = (ev: PointerEvent) => {
      setChangedPic(true);
      setOffset({ x: base.x + toPage(ev.clientX - startX), y: base.y + toPage(ev.clientY - startY) });
    };
    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", cleanup);
      window.removeEventListener("pointercancel", cleanup);
      dragCleanupRef.current = null;
    };
    dragCleanupRef.current = cleanup;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", cleanup);
    window.addEventListener("pointercancel", cleanup);
  };

  const pickFile = async () => {
    const res = await call<{ dataUrl?: string } | null>("profile.pickPicture");
    if (res?.dataUrl) {
      setPicSrc(res.dataUrl);
      setChangedPic(true);
      setZoom(1);
      setOffset({ x: 0, y: 0 });
    }
  };

  const save = async () => {
    const trimmed = name.trim();
    if (!trimmed || saving) return;
    setSaving(true);
    try {
      let croppedDataUrl: string | null = null;
      if (picSrc && changedPic && canvasRef.current) {
        croppedDataUrl = canvasRef.current.toDataURL("image/png");
      }
      await call("profile.save", { id: editing?.id ?? "", name: trimmed, titleColor, croppedDataUrl });
      setEditProfileOpen(false);
    } finally {
      setSaving(false);
    }
  };

  if (!open) return null;

  const initials = name.trim()
    ? name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("")
    : "+";

  return createPortal(
    <div className="modal-scrim" onClick={(e) => { if (e.target === e.currentTarget) setEditProfileOpen(false); }}>
      <div className="modal-card" role="dialog" aria-modal="true" aria-label={editing ? t("editProfile") : t("createYourProfile")} style={{ width: 420 }}>
        <h3 style={{ margin: "0 0 16px", fontSize: fs(19) }}>{editing ? t("editProfile") : t("createYourProfile")}</h3>

        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}>
          {picSrc ? (
            <>
              <div
                className="crop-stage"
                onWheel={(e) => {
                  e.preventDefault();
                  setChangedPic(true);
                  setZoom((z) => Math.min(4, Math.max(1, z * (e.deltaY < 0 ? 1.1 : 0.91))));
                }}
                onDoubleClick={() => { setChangedPic(true); setZoom(1); setOffset({ x: 0, y: 0 }); }}
              >
                <canvas ref={canvasRef} width={220} height={220} onPointerDown={onDragStart} />
                <div className="crop-mask" />
              </div>
              <input
                type="range"
                min={1}
                max={4}
                step={0.02}
                value={zoom}
                style={{ width: 200, accentColor: "var(--accent)" }}
                onChange={(e) => { setChangedPic(true); setZoom(Number(e.target.value)); }}
              />
            </>
          ) : (
            <span
              className="avatar-ring"
              style={{
                width: 112,
                height: 112,
                background: `linear-gradient(135deg, ${accent}, color-mix(in srgb, ${accent} 38%, transparent) 55%, #ffffff)`,
              }}
            >
              <span className="avatar-face">
                <span
                  className="avatar-initials"
                  style={{
                    fontSize: fs(42),
                    background: `linear-gradient(135deg, color-mix(in srgb, ${accent} 75%, #000), color-mix(in srgb, ${accent} 35%, #000))`,
                  }}
                >
                  {initials}
                </span>
              </span>
            </span>
          )}

          <button className="btn accent" onClick={pickFile}>{t("choosePicture")}</button>
          <div className="muted small" style={{ textAlign: "center" }}>
            {picSrc ? t("cropHint") : t("pickPicHint")}
          </div>
        </div>

        <label style={{ display: "block", marginTop: 16 }}>
          <div style={{ fontSize: fs(13), fontWeight: 600, marginBottom: 6 }}>{t("nameLabel")}</div>
          <input
            type="text"
            className="modal-input"
            maxLength={32}
            value={name}
            placeholder={t("namePlaceholder")}
            autoFocus
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") save(); }}
          />
        </label>

        <div style={{ marginTop: 14 }}>
          <div style={{ fontSize: fs(13), fontWeight: 600, marginBottom: 8 }}>{t("textColour")}</div>
          <div className="row wrap" style={{ gap: 8, alignItems: "center" }}>
            {["#FFFFFF", "#E8234A", "#5AB8FF", "#5EE0A0", "#F2B82E", "#C084FC"].map((hex) => (
              <button
                key={hex}
                type="button"
                aria-label={hex}
                onClick={() => setTitleColor(hex)}
                style={{
                  width: 26,
                  height: 26,
                  borderRadius: 999,
                  background: hex,
                  border: titleColor.toUpperCase() === hex ? "2px solid var(--accentText)" : "1px solid rgba(255,255,255,0.22)",
                  boxShadow: titleColor.toUpperCase() === hex ? "0 0 0 2px rgba(0,0,0,0.65) inset" : undefined,
                  cursor: "pointer",
                }}
              />
            ))}
            <label
              className="btn small"
              style={{ cursor: "pointer", position: "relative", overflow: "hidden" }}
            >
              <span style={{ width: 12, height: 12, borderRadius: 6, background: titleColor, border: "1px solid rgba(255,255,255,0.35)" }} />
              <span>{titleColor.toUpperCase()}</span>
              <input
                type="color"
                value={/^#[0-9a-fA-F]{6}$/.test(titleColor) ? titleColor : "#FFFFFF"}
                onChange={(e) => setTitleColor(e.target.value)}
                style={{ position: "absolute", inset: 0, opacity: 0, cursor: "pointer" }}
              />
            </label>
          </div>
        </div>

        <div className="row" style={{ justifyContent: "flex-end", gap: 8, marginTop: 18 }}>
          <button className="btn accent" disabled={!name.trim() || saving} onClick={save}>
            {editing ? t("save") : t("create")}
          </button>
          <button className="btn" onClick={() => setEditProfileOpen(false)}>{t("cancel")}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
