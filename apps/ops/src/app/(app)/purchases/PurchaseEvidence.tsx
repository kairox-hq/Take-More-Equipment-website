"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { Button, Field, Input, Select } from "@takemore/ui";
import { createBrowserClient } from "@takemore/db";
import {
  DOCUMENT_CATEGORIES, EVIDENCE_BUCKET, FILE_TYPES, MAX_DOCUMENT_BYTES,
  type PurchaseLine,
} from "@/lib/purchase-types";
import { finishDocument, reserveDocument } from "./actions";

type PendingFile = { id: string; file: File; stored?: boolean; error?: string };

export function EvidenceUploader({ purchaseId, lines }: {
  purchaseId: string; lines: Pick<PurchaseLine, "id" | "stock_code" | "description">[];
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement | null>(null);
  const [category, setCategory] = useState("signed_form");
  const [lineId, setLineId] = useState("");
  const [files, setFiles] = useState<PendingFile[]>([]);
  const [busy, setBusy] = useState(false);
  const [completed, setCompleted] = useState(0);

  async function upload(event: FormEvent) {
    event.preventDefault();
    if (busy || !files.length) return;
    setBusy(true);
    let saved = 0;
    const storage = createBrowserClient().storage.from(EVIDENCE_BUCKET);
    try {
      for (const entry of files.filter(file => !file.stored)) {
        let message: string | undefined;
        try {
          const reserve = await reserveDocument(purchaseId, entry.id, {
            category, lineId: category === "item_photo" ? lineId : null,
            name: entry.file.name, contentType: entry.file.type, size: entry.file.size,
          });
          if (!reserve.ok) {
            message = reserve.error;
          } else if (!reserve.data.ready) {
            const uploaded = await storage.upload(reserve.data.path, entry.file, {
              contentType: entry.file.type, cacheControl: "0", upsert: false,
            });
            // A retry may find the object already stored. Finish verifies the
            // bytes and the backup before any document becomes available.
            const finalized = await finishDocument(purchaseId, entry.id);
            if (!finalized.ok) message = uploaded.error ? "Upload could not be completed. Try this file again." : finalized.error;
          }
        } catch {
          message = "Connection interrupted. Try this file again.";
        }
        if (!message) saved++;
        setFiles(current => current.map(file => file.id === entry.id ? { ...file, stored: !message, error: message } : file));
      }
      if (saved) {
        setCompleted(value => value + saved);
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  function clear() {
    setFiles([]);
    setCompleted(0);
    if (input.current) input.current.value = "";
  }

  return (
    <form onSubmit={upload} className="space-y-3">
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="Document type" required>
          <Select disabled={busy} value={category} onChange={event => { clear(); setCategory(event.target.value); }}>
            {Object.entries(DOCUMENT_CATEGORIES).filter(([value]) => value !== "item_photo" || lines.length > 0)
              .map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select>
        </Field>
        {category === "item_photo" && (
          <Field label="Stock item" required>
            <Select disabled={busy} value={lineId} onChange={event => { clear(); setLineId(event.target.value); }} required>
              <option value="">Choose an item</option>
              {lines.map(line => <option key={line.id} value={line.id}>{line.stock_code} · {line.description.slice(0, 65)}</option>)}
            </Select>
          </Field>
        )}
      </div>
      <Field label="Files" hint="PDF, JPEG, PNG or WebP · 25 MB each">
        <Input disabled={busy} type="file" multiple
          accept={FILE_TYPES.filter(type => category !== "item_photo" || type.startsWith("image/")).join(",")}
          onChange={event => {
            input.current = event.currentTarget;
            setCompleted(0);
            setFiles(Array.from(event.target.files ?? []).map(file => ({
              id: crypto.randomUUID(), file,
              error: file.size > MAX_DOCUMENT_BYTES ? "This file exceeds 25 MB." : undefined,
            })));
          }} />
      </Field>
      {files.length > 0 && (
        <ul className="space-y-1 text-xs" aria-live="polite">
          {files.map(entry => (
            <li key={entry.id} className="break-words">
              {entry.file.name}
              {entry.stored && <span className="ml-2 text-accent">Saved and backed up</span>}
              {entry.error && <span className="ml-2 text-status-sold">{entry.error}</span>}
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-center gap-3">
        <Button type="submit" loading={busy} disabled={files.every(file => file.stored) || (category === "item_photo" && !lineId)}>
          {files.some(file => file.error) ? "Upload / retry" : "Upload files"}
        </Button>
        {completed > 0 && <span className="text-xs text-muted" role="status">{completed} saved</span>}
      </div>
    </form>
  );
}

export function RetryDocument({ purchaseId, documentId }: { purchaseId: string; documentId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function retry() {
    setBusy(true);
    setError("");
    try {
      const result = await finishDocument(purchaseId, documentId);
      if (!result.ok) setError(result.error);
      else router.refresh();
    } catch {
      setError("Could not reach OPS. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <Button type="button" variant="secondary" loading={busy} onClick={retry}>Check upload</Button>
      {error && <p className="text-xs text-status-sold mt-1" role="alert">{error}</p>}
    </div>
  );
}
