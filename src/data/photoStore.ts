// Photo images for the demo, kept in this browser's IndexedDB (records hold only metadata).
// Built-in sample photos are drawn on demand, so they cost no storage.

import type { Photo } from "../domain/types";

const DB = "hoffman-hvac-demo-photos";
const STORE = "photos";
const cache = new Map<string, string>();

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("This browser has no IndexedDB, so photos can't be saved."));
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Couldn't open photo storage."));
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(req.result);
    t.onerror = () => reject(t.error ?? new Error("Photo storage error."));
    t.onabort = () => reject(t.error ?? new Error("Photo storage is full."));
  });
}

export async function savePhotoData(id: string, dataUrl: string): Promise<void> {
  await tx("readwrite", (s) => s.put(dataUrl, id));
  cache.set(id, dataUrl);
}

export async function loadPhotoData(id: string): Promise<string | undefined> {
  if (cache.has(id)) return cache.get(id);
  const v = await tx<string | undefined>("readonly", (s) => s.get(id) as IDBRequest<string | undefined>);
  if (v) cache.set(id, v);
  return v;
}

export async function deletePhotoData(id: string): Promise<void> {
  cache.delete(id);
  await tx("readwrite", (s) => s.delete(id)).catch(() => undefined);
}

export async function clearPhotoData(): Promise<void> {
  cache.clear();
  await tx("readwrite", (s) => s.clear()).catch(() => undefined);
}

/** Shrink a camera photo to a sensible size before storing (max 1600 px, JPEG). */
export async function compressImage(file: File): Promise<{ dataUrl: string; width: number; height: number; bytes: number }> {
  if (!file.type.startsWith("image/")) throw new Error(`${file.name} isn't an image.`);
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error(`Couldn't read ${file.name}.`));
      i.src = url;
    });
    const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.78);
    return { dataUrl, width: canvas.width, height: canvas.height, bytes: Math.round((dataUrl.length * 3) / 4) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ---------------------------------------------------------------------------
// Sample photos: simple drawn illustrations, clearly marked "SAMPLE PHOTO".
// ---------------------------------------------------------------------------
const TONES = [
  ["#c9d3dd", "#8fa1b3"],
  ["#d8cfc1", "#a8977f"],
  ["#cdd8cf", "#8ea597"],
  ["#d6c9c4", "#a58c84"],
];

export function drawSamplePhoto(sample: NonNullable<Photo["sample"]>, caption: string): string {
  const w = 960;
  const h = 720;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  const [light, dark] = TONES[sample.tone % TONES.length];
  const bg = g.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, light);
  bg.addColorStop(1, dark);
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.fillStyle = "rgba(0,0,0,0.08)";
  g.fillRect(0, h * 0.72, w, h * 0.28);

  g.lineWidth = 6;
  g.strokeStyle = "#2b3a4a";
  const box = (x: number, y: number, bw: number, bh: number, fill = "#e9edf1") => {
    g.fillStyle = fill;
    g.fillRect(x, y, bw, bh);
    g.strokeRect(x, y, bw, bh);
  };
  switch (sample.scene) {
    case "condenser":
    case "rooftop": {
      box(260, 230, 440, 360);
      g.beginPath();
      g.arc(480, 410, 140, 0, Math.PI * 2);
      g.fillStyle = "#4a5a6b";
      g.fill();
      g.stroke();
      for (let i = 0; i < 4; i++) {
        g.save();
        g.translate(480, 410);
        g.rotate((i * Math.PI) / 2 + 0.4);
        g.fillStyle = "#9fb0c0";
        g.fillRect(-14, -120, 28, 110);
        g.restore();
      }
      for (let y = 250; y < 580; y += 22) {
        g.beginPath();
        g.moveTo(270, y);
        g.lineTo(330, y);
        g.moveTo(630, y);
        g.lineTo(690, y);
        g.stroke();
      }
      break;
    }
    case "furnace": {
      box(330, 130, 300, 470);
      box(360, 170, 240, 160, "#d5dbe1");
      box(360, 360, 240, 200, "#cfd6dd");
      g.fillStyle = "#f26a1b";
      g.beginPath();
      g.ellipse(480, 470, 30, 50, 0, 0, Math.PI * 2);
      g.fill();
      break;
    }
    case "minisplit": {
      box(200, 220, 560, 170, "#f4f6f8");
      g.fillStyle = "#c4ccd4";
      g.fillRect(230, 350, 500, 18);
      g.fillStyle = "#3aa36a";
      g.beginPath();
      g.arc(720, 260, 9, 0, Math.PI * 2);
      g.fill();
      break;
    }
    case "thermostat": {
      g.fillStyle = "#f4f6f8";
      g.beginPath();
      g.roundRect(360, 220, 240, 300, 26);
      g.fill();
      g.stroke();
      g.fillStyle = "#2b3a4a";
      g.font = "bold 110px sans-serif";
      g.textAlign = "center";
      g.fillText("68°", 480, 400);
      break;
    }
    case "capacitor": {
      g.fillStyle = "#b9c2cb";
      g.fillRect(380, 200, 200, 360);
      g.strokeRect(380, 200, 200, 360);
      g.fillStyle = sample.tone === 0 ? "#8d6e5a" : "#9aa5b1";
      g.beginPath();
      g.ellipse(480, 200, 100, sample.tone === 0 ? 46 : 22, 0, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      for (const x of [440, 480, 520]) {
        g.fillStyle = "#d9b44a";
        g.fillRect(x - 10, 160, 20, 26);
      }
      break;
    }
    case "ductwork": {
      g.fillStyle = "#b8c1ca";
      g.beginPath();
      g.moveTo(120, 300);
      g.lineTo(760, 300);
      g.lineTo(840, 380);
      g.lineTo(200, 380);
      g.closePath();
      g.fill();
      g.stroke();
      box(200, 380, 640, 180, "#aab4be");
      break;
    }
    case "filter": {
      box(290, 190, 380, 380, "#f1ede4");
      for (let x = 310; x < 660; x += 26) {
        g.beginPath();
        g.moveTo(x, 200);
        g.lineTo(x, 560);
        g.stroke();
      }
      break;
    }
  }
  g.fillStyle = "rgba(7,18,31,0.78)";
  g.fillRect(0, h - 92, w, 92);
  g.fillStyle = "#f26a1b";
  g.font = "bold 26px sans-serif";
  g.textAlign = "left";
  g.fillText("SAMPLE PHOTO", 28, h - 54);
  g.fillStyle = "#ffffff";
  g.font = "24px sans-serif";
  g.fillText(caption.slice(0, 60), 28, h - 22);
  return c.toDataURL("image/jpeg", 0.8);
}

export async function photoSrc(p: Pick<Photo, "id" | "sample" | "caption">): Promise<string | undefined> {
  if (p.sample) {
    const key = `sample:${p.id}`;
    if (!cache.has(key)) cache.set(key, drawSamplePhoto(p.sample, p.caption));
    return cache.get(key);
  }
  return loadPhotoData(p.id);
}
