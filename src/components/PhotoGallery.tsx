// Job/property photos: upload throughout the job, internal by default; owners choose what the
// customer sees and what goes on the invoice. The same upload is reused everywhere.

import { useEffect, useRef, useState } from "react";
import { faCamera, faImages, faTrash, faEye, faFileInvoice, faLock } from "@fortawesome/free-solid-svg-icons";
import { useDemo } from "../data/DemoProvider";
import * as A from "../data/actions";
import type { ID, Photo, PhotoStage } from "../domain/types";
import { can } from "../domain/permissions";
import { fmtInstant } from "../domain/time";
import { compressImage, deletePhotoData, photoSrc, savePhotoData } from "../data/photoStore";
import { Button, Chip, Icon, Modal } from "../ui/components";
import { useToast } from "../ui/Toast";

export function usePhotoSrc(p: Pick<Photo, "id" | "sample" | "caption"> | undefined): string | undefined {
  const [src, setSrc] = useState<string | undefined>();
  useEffect(() => {
    let alive = true;
    setSrc(undefined);
    if (p) photoSrc(p).then((s) => alive && setSrc(s)).catch(() => alive && setSrc(undefined));
    return () => {
      alive = false;
    };
  }, [p?.id, p?.sample, p?.caption]); // eslint-disable-line react-hooks/exhaustive-deps
  return src;
}

export function PhotoThumb({ photo, onOpen }: { photo: Pick<Photo, "id" | "sample" | "caption">; onOpen?: () => void }) {
  const src = usePhotoSrc(photo);
  return (
    <button type="button" className="photo-thumb" onClick={onOpen} aria-label={`Open photo: ${photo.caption || "untitled"}`}>
      {src ? <img src={src} alt={photo.caption} loading="lazy" /> : <span className="muted small" style={{ display: "grid", placeItems: "center", height: "100%" }}>{photo.sample ? "…" : "Image not in this browser"}</span>}
    </button>
  );
}

export const STAGE_LABEL: Record<PhotoStage, string> = { before: "Before", during: "During", after: "After", other: "Other" };

export function PhotoGallery({ photos, propertyId, jobId, defaultStage = "during", allowUpload = true }: { photos: Photo[]; propertyId: ID; jobId?: ID; defaultStage?: PhotoStage; allowUpload?: boolean }) {
  const { state, run, runOrThrow, me } = useDemo();
  const toast = useToast();
  const [stage, setStage] = useState<PhotoStage>(defaultStage);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<Photo | undefined>();
  const camRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const owner = can(me, "share-photos");
  const canUpload = allowUpload && can(me, "upload-photos");

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    let ok = 0;
    for (const file of Array.from(files)) {
      const id = `ph-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      try {
        const img = await compressImage(file);
        await savePhotoData(id, img.dataUrl);
        runOrThrow(A.addPhoto, { id, propertyId, jobId, caption: "", stage, width: img.width, height: img.height, bytes: img.bytes });
        ok++;
      } catch (e) {
        await deletePhotoData(id);
        toast(`Couldn't save ${file.name}`, { tone: "error", sub: e instanceof Error ? `${e.message} If browser storage is full, Reset demo frees space.` : undefined });
      }
    }
    setBusy(false);
    if (ok) toast(`${ok} photo${ok === 1 ? "" : "s"} added`, { sub: "Internal until an owner shares them." });
    if (camRef.current) camRef.current.value = "";
    if (fileRef.current) fileRef.current.value = "";
  };

  return (
    <div className="stack-sm">
      {canUpload && (
        <div className="row wrap">
          <div className="segmented" role="group" aria-label="Photo stage">
            {(["before", "during", "after"] as PhotoStage[]).map((s) => (
              <button key={s} type="button" aria-pressed={stage === s} onClick={() => setStage(s)}>
                {STAGE_LABEL[s]}
              </button>
            ))}
          </div>
          <Button icon={faCamera} variant="dark" disabled={busy} onClick={() => camRef.current?.click()}>Take photo</Button>
          <Button icon={faImages} disabled={busy} onClick={() => fileRef.current?.click()}>{busy ? "Saving…" : "Upload"}</Button>
          <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => upload(e.target.files)} />
          <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => upload(e.target.files)} />
        </div>
      )}
      {photos.length === 0 ? (
        <p className="muted small">No photos yet.</p>
      ) : (
        <div className="photo-grid">
          {photos.map((p) => (
            <div key={p.id} className="photo-card">
              <PhotoThumb photo={p} onOpen={() => setOpen(p)} />
              <div className="photo-meta">
                <input
                  className="input input-sm"
                  defaultValue={p.caption}
                  placeholder="Add a caption"
                  aria-label="Caption"
                  disabled={!can(me, "upload-photos")}
                  onBlur={(e) => e.target.value !== p.caption && run(A.updatePhoto, { photoId: p.id, caption: e.target.value })}
                />
                <div className="row wrap">
                  <select className="select input-sm" style={{ width: "auto" }} value={p.stage} disabled={!can(me, "upload-photos")} onChange={(e) => run(A.updatePhoto, { photoId: p.id, stage: e.target.value as PhotoStage })} aria-label="Stage">
                    {(Object.keys(STAGE_LABEL) as PhotoStage[]).map((s) => (
                      <option key={s} value={s}>{STAGE_LABEL[s]}</option>
                    ))}
                  </select>
                  {!p.shared && !p.onInvoice && (
                    <Chip>
                      <Icon icon={faLock} /> Internal
                    </Chip>
                  )}
                </div>
                {owner ? (
                  <div className="photo-flags">
                    <label className="check-inline small">
                      <input type="checkbox" checked={p.shared} onChange={(e) => run(A.setPhotoVisibility, { photoId: p.id, shared: e.target.checked })} /> <Icon icon={faEye} /> Show in portal
                    </label>
                    {p.jobId && (
                      <label className="check-inline small">
                        <input type="checkbox" checked={p.onInvoice} onChange={(e) => run(A.setPhotoVisibility, { photoId: p.id, onInvoice: e.target.checked })} /> <Icon icon={faFileInvoice} /> On invoice
                      </label>
                    )}
                  </div>
                ) : (
                  (p.shared || p.onInvoice) && <span className="muted small">{p.shared ? "Shared with customer" : "On invoice"}</span>
                )}
                <div className="row-between">
                  <span className="muted small">{state.users.find((u) => u.id === p.uploadedBy)?.name} · {fmtInstant(p.uploadedAt)}</span>
                  {(owner || p.uploadedBy === me?.id) && (
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={faTrash}
                      aria-label="Delete photo"
                      onClick={async () => {
                        if (!window.confirm("Delete this photo?")) return;
                        if (await run(A.deletePhoto, { photoId: p.id })) deletePhotoData(p.id);
                      }}
                    />
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      <Modal open={!!open} onClose={() => setOpen(undefined)} wide title={open?.caption || "Photo"} sub={open ? `${STAGE_LABEL[open.stage]} · ${fmtInstant(open.uploadedAt)}${open.sample ? " · sample image" : ""}` : undefined}>
        {open && <Lightbox photo={open} />}
      </Modal>
    </div>
  );
}

function Lightbox({ photo }: { photo: Photo }) {
  const src = usePhotoSrc(photo);
  return <div className="lightbox">{src ? <img src={src} alt={photo.caption} /> : <p className="muted">Loading…</p>}</div>;
}
