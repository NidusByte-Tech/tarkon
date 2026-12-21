import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { ipcClient } from "@/lib/ipc/client";

interface Point {
  x: number;
  y: number;
}

interface SelectionRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const MIN_SELECTION_PX = 8;

function rectFromPoints(a: Point, b: Point): SelectionRect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  const w = Math.abs(b.x - a.x);
  const h = Math.abs(b.y - a.y);
  return { x, y, w, h };
}

export function ScreenshotOverlayApp() {
  const { t, i18n } = useTranslation();
  const [imageSrc, setImageSrc] = useState<string | null>(null);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null);
  const [startPoint, setStartPoint] = useState<Point | null>(null);
  const [currentPoint, setCurrentPoint] = useState<Point | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const imgRef = useRef<HTMLImageElement | null>(null);

  const handleCancel = useCallback(() => {
    if (submitting) return;
    setSubmitting(true);
    void ipcClient.widgetScreenshotCancel().catch(() => {});
  }, [submitting]);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [settings, pending] = await Promise.all([
          ipcClient.settingsGet().catch(() => null),
          ipcClient.widgetScreenshotGetPending(),
        ]);
        if (!active) return;
        if (settings) {
          document.documentElement.lang = settings.language;
          void i18n.changeLanguage(settings.language);
        }
        if (pending) {
          setImageSrc(pending);
        } else {
          handleCancel();
        }
      } catch {
        if (active) handleCancel();
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [handleCancel, i18n]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        handleCancel();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleCancel]);

  const selection =
    startPoint && currentPoint ? rectFromPoints(startPoint, currentPoint) : null;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (submitting || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = { x: e.clientX, y: e.clientY };
    setStartPoint(pt);
    setCurrentPoint(pt);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!startPoint || submitting) return;
    setCurrentPoint({ x: e.clientX, y: e.clientY });
  };

  const handlePointerUp = async (e: React.PointerEvent<HTMLDivElement>) => {
    if (!startPoint || submitting) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    const rect = rectFromPoints(startPoint, { x: e.clientX, y: e.clientY });
    if (rect.w < MIN_SELECTION_PX || rect.h < MIN_SELECTION_PX) {
      setStartPoint(null);
      setCurrentPoint(null);
      return;
    }

    const img = imgRef.current;
    if (!img || !img.naturalWidth || !img.naturalHeight) {
      handleCancel();
      return;
    }

    setSubmitting(true);
    try {
      const viewW = Math.max(1, window.innerWidth);
      const viewH = Math.max(1, window.innerHeight);
      const scaleX = img.naturalWidth / viewW;
      const scaleY = img.naturalHeight / viewH;

      const sx = Math.max(0, Math.round(rect.x * scaleX));
      const sy = Math.max(0, Math.round(rect.y * scaleY));
      const sw = Math.max(
        1,
        Math.min(img.naturalWidth - sx, Math.round(rect.w * scaleX)),
      );
      const sh = Math.max(
        1,
        Math.min(img.naturalHeight - sy, Math.round(rect.h * scaleY)),
      );

      const MAX_EDGE_PX = 1280;
      const longest = Math.max(sw, sh);
      const downscale = longest > MAX_EDGE_PX ? MAX_EDGE_PX / longest : 1;
      const outW = Math.max(1, Math.round(sw * downscale));
      const outH = Math.max(1, Math.round(sh * downscale));

      const canvas = document.createElement("canvas");
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        handleCancel();
        return;
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);
      const croppedDataUrl = canvas.toDataURL("image/png");
      await ipcClient.widgetScreenshotComplete(croppedDataUrl);
    } catch {
      await ipcClient.widgetScreenshotCancel().catch(() => {});
    }
  };

  const pixelSizeLabel = (() => {
    if (!selection || !naturalSize || !window.innerWidth) {
      return null;
    }
    const scaleX = naturalSize.w / window.innerWidth;
    const scaleY = naturalSize.h / window.innerHeight;
    const pw = Math.max(1, Math.round(selection.w * scaleX));
    const ph = Math.max(1, Math.round(selection.h * scaleY));
    return `${pw} × ${ph}`;
  })();

  return (
    <div
      role="application"
      aria-label={t("widget.screenshotOverlayLabel")}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => void handlePointerUp(e)}
      onContextMenu={(e) => {
        e.preventDefault();
        handleCancel();
      }}
      className="fixed inset-0 h-screen w-screen cursor-crosshair overflow-hidden bg-black select-none"
    >
      {imageSrc ? (
        <img
          ref={imgRef}
          src={imageSrc}
          alt=""
          draggable={false}
          onLoad={(e) => {
            const el = e.currentTarget;
            if (el.naturalWidth && el.naturalHeight) {
              setNaturalSize({ w: el.naturalWidth, h: el.naturalHeight });
            }
          }}
          className="pointer-events-none h-full w-full object-fill"
        />
      ) : null}

      {/* Full dim mask when no active drag yet */}
      {!selection ? (
        <div className="pointer-events-none fixed inset-0 bg-black/45" />
      ) : null}

      {/* Selection cutout with surrounding dim shadow */}
      {selection ? (
        <div
          className="pointer-events-none fixed border-2 border-[var(--accent-primary,#2dd4bf)]"
          style={{
            left: selection.x,
            top: selection.y,
            width: selection.w,
            height: selection.h,
            boxShadow: "0 0 0 9999px rgba(0, 0, 0, 0.48)",
          }}
        >
          {pixelSizeLabel ? (
            <span
              className="absolute left-0 rounded bg-black/80 px-1.5 py-0.5 font-mono text-[11px] font-medium whitespace-nowrap text-white shadow"
              style={{
                top: selection.y > 28 ? -26 : 6,
              }}
            >
              {pixelSizeLabel}
            </span>
          ) : null}
        </div>
      ) : null}

      {/* Top instruction pill */}
      {!startPoint ? (
        <div className="pointer-events-none fixed top-5 left-1/2 -translate-x-1/2">
          <div className="rounded-full border border-white/15 bg-black/75 px-4 py-1.5 text-xs font-medium text-white shadow-lg backdrop-blur-md">
            {t("widget.screenshotHint")}
          </div>
        </div>
      ) : null}
    </div>
  );
}
