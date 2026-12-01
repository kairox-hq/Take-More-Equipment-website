"use client";

import { useEffect, useRef, useState } from "react";
import { Button, Field } from "@takemore/ui";

const RATIO = 4 / 3;

function drawCrop(canvas: HTMLCanvasElement, image: HTMLImageElement, zoom: number, x: number, y: number, card = false) {
  const sourceWidth = Math.min(image.naturalWidth, image.naturalHeight * RATIO) / zoom;
  const sourceHeight = sourceWidth / RATIO;
  const left = (image.naturalWidth - sourceWidth) * x / 100;
  const top = (image.naturalHeight - sourceHeight) * y / 100;
  const width = card ? sourceHeight * canvas.width / canvas.height : sourceWidth;
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) return;
  context.drawImage(image, left + (sourceWidth - width) / 2, top, width, sourceHeight, 0, 0, canvas.width, canvas.height);
}

export default function PhotoCrop({ file, index, total, onNext, onCancel }: {
  file: File;
  index: number;
  total: number;
  onNext: (file: File) => void;
  onCancel: () => void;
}) {
  const detail = useRef<HTMLCanvasElement>(null);
  const card = useRef<HTMLCanvasElement>(null);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [x, setX] = useState(50);
  const [y, setY] = useState(50);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const url = URL.createObjectURL(file);
    const decoded = new Image();
    let active = true;
    decoded.src = url;
    void decoded.decode().then(() => {
      if (active) setImage(decoded);
    }).catch(() => {
      if (active) setError("Preview unavailable for this file. You can upload the original.");
    });
    return () => {
      active = false;
      URL.revokeObjectURL(url);
    };
  }, [file]);

  useEffect(() => {
    if (!image || !detail.current || !card.current) return;
    drawCrop(detail.current, image, zoom, x, y);
    drawCrop(card.current, image, zoom, x, y, true);
  }, [image, zoom, x, y]);

  const apply = () => {
    if (!image || saving) return;
    setSaving(true);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(4, Math.floor(Math.min(2000, image.naturalWidth, image.naturalHeight * RATIO) / zoom / 4) * 4);
    canvas.height = canvas.width * 3 / 4;
    drawCrop(canvas, image, zoom, x, y);
    canvas.toBlob(blob => {
      setSaving(false);
      if (blob) onNext(new File([blob], "photo.webp", { type: blob.type }));
      else setError("Could not save the crop. You can upload the original.");
    }, "image/webp", 0.9);
  };

  return <section className="mb-4 rounded-xl border border-border p-3 space-y-3" aria-label="Crop photo">
    <p className="text-sm font-medium">Crop photo {index} of {total}</p>
    <p className="text-xs text-muted break-all">{file.name}</p>
    {error && <p role="alert" className="text-xs text-status-sold">{error}</p>}
    {image && <>
      <div className="grid grid-cols-[2fr_1fr] gap-3 items-start">
        <figure><canvas ref={detail} width={480} height={360} className="w-full rounded-lg" role="img" aria-label="Product page crop" />
          <figcaption className="mt-1 text-xs text-muted">Product page</figcaption>
        </figure>
        <figure><canvas ref={card} width={200} height={260} className="w-full rounded-lg" role="img" aria-label="Catalogue card crop" />
          <figcaption className="mt-1 text-xs text-muted">Catalogue card</figcaption>
        </figure>
      </div>
      <div className="grid sm:grid-cols-3 gap-3">
        <Field label="Zoom"><input type="range" min={1} max={3} step={0.05} value={zoom} onChange={e => setZoom(Number(e.target.value))} className="w-full accent-accent" /></Field>
        <Field label="Horizontal position"><input type="range" min={0} max={100} value={x} onChange={e => setX(Number(e.target.value))} className="w-full accent-accent" /></Field>
        <Field label="Vertical position"><input type="range" min={0} max={100} value={y} onChange={e => setY(Number(e.target.value))} className="w-full accent-accent" /></Field>
      </div>
    </>}
    <div className="flex flex-wrap gap-2">
      <Button type="button" disabled={!image} loading={saving} onClick={apply}>Use crop</Button>
      <Button type="button" variant="secondary" disabled={saving} onClick={() => onNext(file)}>Keep original</Button>
      <Button type="button" variant="ghost" disabled={saving} onClick={onCancel}>Cancel upload</Button>
    </div>
  </section>;
}
