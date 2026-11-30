// Small HTTP helpers for the integration server (plain Node http, no framework).

import type { IncomingMessage, ServerResponse } from "node:http";

export class HttpError extends Error {
  status: number;
  transient: boolean;
  constructor(message: string, status: number, transient = false) {
    super(message);
    this.status = status;
    this.transient = transient;
  }
}

export function json(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("cache-control", "no-store");
  res.end(JSON.stringify(body));
}

export function redirect(res: ServerResponse, location: string) {
  res.statusCode = 302;
  res.setHeader("location", location);
  res.setHeader("cache-control", "no-store");
  res.end();
}

export async function readJson<T>(req: IncomingMessage, limitBytes = 256 * 1024): Promise<T> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limitBytes) throw new HttpError("Request too large.", 413);
    chunks.push(chunk as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as T;
  } catch {
    throw new HttpError("Request body isn't valid JSON.", 400);
  }
}

/** True when the request comes from this computer. */
export function isLoopback(address: string | undefined): boolean {
  return address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1";
}
