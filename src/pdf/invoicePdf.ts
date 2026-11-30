// Real, downloadable invoice PDF (jsPDF, generated in the browser).
// Content comes only from buildInvoiceModel (customer-facing fields). Selected photos go in a
// completion-photo appendix.
//
// Layout rules that keep text from colliding:
// - every string is cleaned (pdfSafe), measured and wrapped to its own column before it's drawn;
// - rows grow to fit their tallest cell, and dividers sit on the row's measured bottom edge;
// - every block checks the room left on the page first and moves to a new page if it won't fit;
// - the font is set right before each piece of text, so nothing inherits a stray size or weight.

import type { jsPDF } from "jspdf";
import type { AppState } from "../domain/state";
import type { ID, LocalDate } from "../domain/types";
import { fmtMoney } from "../domain/money";
import { fmtDate, fmtTime } from "../domain/time";
import { buildInvoiceModel, type InvoiceModel } from "./invoiceModel";
import { pdfSafe } from "./pdfText";
import { photoSrc } from "../data/photoStore";

type RGB = [number, number, number];
const NAVY: RGB = [10, 26, 44];
const EMBER: RGB = [184, 72, 8];
const GREY: RGB = [94, 110, 130];
const RULE: RGB = [222, 216, 205];
const TINT: RGB = [245, 241, 234];
const DEMO_ORANGE: RGB = [242, 106, 27];

/** Line pitch as a multiple of the font size. */
const LH = 1.22;
/** Where a line's baseline sits below the top of its line box (Helvetica, as a multiple of size). */
const BASELINE = 0.86;
/** The built-in fonts' "minus" isn't printable, so negative amounts use an en dash. */
const minus = (c: number) => `–${fmtMoney(c)}`;
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

async function toDataUrl(url: string): Promise<string | undefined> {
  try {
    const res = await fetch(url);
    const blob = await res.blob();
    return await new Promise((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result as string);
      r.onerror = () => resolve(undefined);
      r.readAsDataURL(blob);
    });
  } catch {
    return undefined;
  }
}

const addr = (a: { line1: string; city: string; state: string; zip: string }) => [a.line1, `${a.city}, ${a.state} ${a.zip}`];

/** A piece of text inside a table cell. Runs stack vertically and each wraps on its own. */
interface Run {
  text: string | undefined;
  size?: number;
  bold?: boolean;
  color?: RGB;
  url?: string;
}
interface Column {
  title: string;
  width: number;
  align: "left" | "right";
}

export async function renderInvoicePdf(m: InvoiceModel): Promise<jsPDF> {
  // Loaded on demand so the PDF library doesn't slow down the app's first load.
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const L = 48;
  const R = W - 48;
  const CW = R - L;
  /** Content stops here; the footer sits below. */
  const BOTTOM = H - 60;
  let y = 0;

  // --- primitives ------------------------------------------------------------
  const font = (size: number, bold = false, color: RGB = NAVY) => {
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(size);
    doc.setTextColor(...color);
  };
  /** Wraps text to a width using the current font. */
  const wrap = (text: string | undefined, width: number): string[] => (text ? (doc.splitTextToSize(pdfSafe(text), width) as string[]) : []);
  const blockH = (lines: number, size: number) => lines * size * LH;
  /** Draws already-wrapped lines with the top of the first line box at `top`. Returns the height used. */
  const draw = (lines: string[], x: number, top: number, size: number, align: "left" | "right" | "center" = "left", url?: string) => {
    lines.forEach((ln, i) => {
      const lineTop = top + i * size * LH;
      doc.text(ln, x, lineTop + size * BASELINE, { align });
      if (url) {
        const w = doc.getTextWidth(ln);
        doc.link(align === "right" ? x - w : x, lineTop, w, size * LH, { url });
      }
    });
    return blockH(lines.length, size);
  };
  const rule = (yy: number, x1 = L, x2 = R, color: RGB = RULE, width = 0.6) => {
    doc.setDrawColor(...color);
    doc.setLineWidth(width);
    doc.line(x1, yy, x2, yy);
  };

  const demoBand = () => {
    doc.setFillColor(...NAVY);
    doc.rect(0, 0, W, 18, "F");
    font(8, true, DEMO_ORANGE);
    doc.text(pdfSafe("DEMO — fictional customer, simulated delivery. Not a real invoice."), L, 12);
  };
  const newPage = (heading = `${m.number} (continued)`) => {
    doc.addPage();
    demoBand();
    font(9, true, GREY);
    draw([pdfSafe(heading)], L, 32, 9);
    y = 54;
  };
  /** Starts a new page unless `h` points still fit on this one. */
  const ensure = (h: number) => {
    if (y + h > BOTTOM) newPage();
  };
  const sectionTitle = (title: string, sub?: string) => {
    font(8.5, true, EMBER);
    let h = draw([pdfSafe(title.toUpperCase())], L, y, 8.5);
    if (sub) {
      font(9, false, GREY);
      h += 2 + draw(wrap(sub, CW), L, y + h + 2, 9);
    }
    y += h + 6;
  };

  // --- tables ----------------------------------------------------------------
  const PADX = 6;
  const PADY = 6;
  const HEAD_H = 8.5 * LH + 10;
  const tableHead = (cols: Column[]) => {
    doc.setFillColor(...TINT);
    doc.rect(L, y, CW, HEAD_H, "F");
    font(8.5, true, GREY);
    let x = L;
    for (const c of cols) {
      draw([pdfSafe(c.title.toUpperCase())], c.align === "right" ? x + c.width - PADX : x + PADX, y + 5, 8.5, c.align);
      x += c.width;
    }
    y += HEAD_H;
  };
  const measureRow = (cols: Column[], cells: Run[][]) => {
    const measured = cells.map((runs, ci) =>
      runs
        .filter((r) => r.text)
        .map((r) => {
          const size = r.size ?? 10;
          font(size, r.bold);
          return { ...r, size, lines: wrap(r.text, cols[ci].width - 2 * PADX) };
        })
    );
    const height = Math.max(10 * LH, ...measured.map((runs) => sum(runs.map((r) => blockH(r.lines.length, r.size))))) + 2 * PADY;
    return { measured, height };
  };
  const drawRow = (cols: Column[], row: ReturnType<typeof measureRow>, opts: { fill?: RGB; divider?: boolean } = {}) => {
    if (opts.fill) {
      doc.setFillColor(...opts.fill);
      doc.rect(L, y, CW, row.height, "F");
    }
    let x = L;
    row.measured.forEach((runs, ci) => {
      const c = cols[ci];
      let top = y + PADY;
      for (const r of runs) {
        font(r.size, r.bold, r.color ?? NAVY);
        top += draw(r.lines, c.align === "right" ? x + c.width - PADX : x + PADX, top, r.size, c.align, r.url);
      }
      x += c.width;
    });
    y += row.height;
    if (opts.divider !== false) rule(y);
  };
  /** A table whose header repeats when rows continue on the next page. */
  const table = (cols: Column[], rows: Run[][][], footer?: Run[][]) => {
    const first = rows[0] ? measureRow(cols, rows[0]) : undefined;
    ensure(HEAD_H + (first?.height ?? 0));
    tableHead(cols);
    for (const cells of rows) {
      const row = measureRow(cols, cells);
      if (y + row.height > BOTTOM) {
        newPage();
        tableHead(cols);
      }
      drawRow(cols, row);
    }
    if (footer) {
      const row = measureRow(cols, footer);
      ensure(row.height);
      drawRow(cols, row, { fill: TINT, divider: false });
    }
  };

  // --- header ----------------------------------------------------------------
  demoBand();
  y = 40;
  const logo = await toDataUrl("/brand/hoffman-logo.png");
  if (logo) doc.addImage(logo, "PNG", L - 8, y, 186, 60, undefined, "FAST");
  else {
    font(18, true);
    draw(wrap(m.business.name, 240), L, y + 14, 18);
  }
  const title = m.status === "void" ? "INVOICE (VOID)" : m.draft ? "INVOICE (DRAFT)" : "INVOICE";
  font(24, true);
  draw([title], R, y, 24, "right");

  // Invoice facts: label column on the left of the block, values flush right.
  const META_X = R - 220;
  const meta: { label: string; value: string; strong?: boolean; color?: RGB }[] = [
    { label: "Invoice no.", value: m.number },
    { label: "Issued", value: fmtDate(m.issuedOn, { year: true }) },
    { label: "Due", value: `${fmtDate(m.dueOn, { year: true })} (${m.terms.toLowerCase()})` },
    m.status === "void"
      ? { label: "Status", value: "Void, nothing owed", strong: true }
      : m.balanceCents <= 0 && m.totalCents > 0
        ? { label: "Status", value: "Paid in full", strong: true }
        : { label: "Balance due", value: fmtMoney(Math.max(0, m.balanceCents)), strong: true, color: EMBER },
  ];
  let metaTop = y + 24 * LH + 6;
  for (const row of meta) {
    font(9.5, false, GREY);
    draw([row.label], META_X, metaTop, 9.5);
    font(row.strong ? 11 : 10, !!row.strong, row.color ?? NAVY);
    draw(wrap(row.value, 140), R, metaTop, row.strong ? 11 : 10, "right");
    metaTop += 16;
  }
  y = Math.max(y + 64, metaTop) + 16;
  rule(y - 8);

  // --- from / bill to / service address ----------------------------------------
  const GAP = 18;
  const colW = (CW - 2 * GAP) / 3;
  const parties: [string, string[]][] = [
    ["From", [m.business.name, ...addr(m.business.address), m.business.phone, m.business.email]],
    ["Bill to", [m.customer.name, m.customer.contactName !== m.customer.name ? m.customer.contactName : "", ...addr(m.customer.address), m.customer.phone, m.customer.email]],
    ["Service address", [m.service.label, ...addr(m.service.address)]],
  ];
  let partiesH = 0;
  parties.forEach(([heading, lines], i) => {
    const x = L + i * (colW + GAP);
    font(8.5, true, EMBER);
    let h = draw([pdfSafe(heading.toUpperCase())], x, y, 8.5) + 3;
    font(10);
    h += draw(lines.filter(Boolean).flatMap((l) => wrap(l, colW)), x, y + h, 10);
    partiesH = Math.max(partiesH, h);
  });
  y += partiesH + 20;

  // --- job --------------------------------------------------------------------------
  if (m.workTitle) {
    font(11, true);
    const titleLines = wrap(m.workTitle, CW);
    font(10);
    const descLines = wrap(m.workDescription, CW);
    ensure(blockH(titleLines.length, 11) + blockH(descLines.length, 10) + 4);
    font(11, true);
    y += draw(titleLines, L, y, 11) + 2;
    font(10, false, GREY);
    y += draw(descLines, L, y, 10);
    y += 12;
  }

  // --- line items ------------------------------------------------------------------
  const itemCols: Column[] = [
    { title: "Description", width: CW - 70 - 86 - 86, align: "left" },
    { title: "Qty", width: 70, align: "right" },
    { title: "Unit price", width: 86, align: "right" },
    { title: "Amount", width: 86, align: "right" },
  ];
  table(
    itemCols,
    m.lines.map((l) => [
      [{ text: l.description }],
      [{ text: `${l.quantity} ${l.unit}` }],
      [{ text: fmtMoney(l.unitPriceCents), color: l.included ? GREY : NAVY }],
      [{ text: l.included ? "Included" : fmtMoney(l.amountCents), color: l.included ? GREY : NAVY }],
    ])
  );

  // --- totals, with notes in the space to their left -------------------------------------
  const TOT_W = 250;
  const TOT_X = R - TOT_W;
  const totals: { label: string; value: string; bold?: boolean; size?: number; color?: RGB; ruleAbove?: boolean; fill?: boolean }[] = [
    { label: "Subtotal", value: fmtMoney(m.subtotalCents) },
    ...(m.taxRatePct > 0 || m.taxCents > 0 ? [{ label: `Tax ${m.taxRatePct}% (demo rate)`, value: fmtMoney(m.taxCents) }] : []),
    { label: "Total", value: fmtMoney(m.totalCents), bold: true, size: 12, ruleAbove: true },
    ...(m.payments.length ? [{ label: `Payments received (${m.payments.length})`, value: minus(m.paidCents), color: GREY }] : []),
    m.balanceCents <= 0 && m.totalCents > 0
      ? { label: "Paid in full", value: fmtMoney(0), bold: true, size: 12, fill: true }
      : { label: "Balance due", value: fmtMoney(Math.max(0, m.balanceCents)), bold: true, size: 12, color: EMBER, fill: true },
  ];
  const rowH = (size = 10) => size * LH + 8;
  const totalsH = sum(totals.map((t) => rowH(t.size) + (t.fill ? 2 : 0)));

  // Notes: each paragraph is an optional small heading plus wrapped text.
  const notes: { heading?: string; text: string; size: number; color: RGB; url?: string }[] = [];
  if (m.note) notes.push({ heading: "Note", text: m.note, size: 9.5, color: NAVY });
  if (m.balanceCents > 0 && !m.draft && m.status !== "void") {
    notes.push({ heading: "How to pay", text: "Pay online by card or Cash App Pay, or by Venmo, from your private portal link:", size: 9.5, color: NAVY });
    notes.push({ text: `Demo link: ${m.portalLink}`, size: 8.5, color: GREY });
  }
  if (m.taxRatePct > 0) notes.push({ text: `Tax shown uses a placeholder demo rate. ${m.business.name} will confirm tax handling before production.`, size: 8.5, color: GREY });
  if (m.photos.length) notes.push({ text: `Completion photos: see appendix (${m.photos.length}).`, size: 8.5, color: GREY });
  const measureNotes = (width: number) =>
    notes.map((n) => {
      font(n.size);
      const lines = wrap(n.text, width);
      return { ...n, lines, height: (n.heading ? 8.5 * LH + 2 : 0) + blockH(lines.length, n.size) + 6 };
    });
  const drawNote = (n: ReturnType<typeof measureNotes>[number], x: number) => {
    let top = y;
    if (n.heading) {
      font(8.5, true, EMBER);
      top += draw([pdfSafe(n.heading.toUpperCase())], x, top, 8.5) + 2;
    }
    font(n.size, false, n.color);
    draw(n.lines, x, top, n.size);
    y += n.height;
  };

  y += 10;
  const NOTE_W = TOT_X - L - 28;
  const side = measureNotes(NOTE_W);
  const sideH = sum(side.map((n) => n.height));
  // Side by side when both fit on one page; a very long note goes full width below instead.
  const besideTotals = sideH <= BOTTOM - 54 - 10;
  ensure(Math.max(totalsH, besideTotals ? sideH : 0) + 4);
  const blockTop = y;
  for (const t of totals) {
    const size = t.size ?? 10;
    const h = rowH(size);
    if (t.ruleAbove) rule(y, TOT_X, R, NAVY, 0.8);
    if (t.fill) {
      doc.setFillColor(...TINT);
      doc.rect(TOT_X, y + 2, TOT_W, h, "F");
      y += 2;
    }
    font(size, t.bold, t.color ?? NAVY);
    draw([pdfSafe(t.label)], TOT_X + 8, y + 4, size);
    draw([pdfSafe(t.value)], R - 8, y + 4, size, "right");
    y += h;
  }
  const totalsBottom = y;
  if (besideTotals) {
    y = blockTop + 4;
    for (const n of side) drawNote(n, L);
    y = Math.max(totalsBottom, y);
  } else {
    y += 14;
    for (const n of measureNotes(CW)) {
      ensure(n.height);
      drawNote(n, L);
    }
  }

  // --- payment history -------------------------------------------------------------------
  if (m.payments.length) {
    y += 22;
    const intro = "Every payment applied to this invoice, with the reference numbers to match it to your bank, card or Venmo statement.";
    font(9);
    ensure(8.5 * LH + blockH(wrap(intro, CW).length, 9) + 14 + HEAD_H + 60);
    sectionTitle("Payment history", intro);
    const payCols: Column[] = [
      { title: "Date", width: 76, align: "left" },
      { title: "Payment", width: 148, align: "left" },
      { title: "Reference numbers", width: 150, align: "left" },
      { title: "Amount", width: 68, align: "right" },
      { title: "Remaining", width: CW - 76 - 148 - 150 - 68, align: "right" },
    ];
    const small = 8.5;
    table(
      payCols,
      m.payments.map((p) => [
        [{ text: fmtDate(p.receivedOn, { year: true }) }, { text: p.confirmedTime && fmtTime(p.confirmedTime), size: small, color: GREY }],
        [
          { text: p.method, bold: true },
          { text: p.methodDetail, size: 9 },
          { text: p.appliedAs, size: small, color: GREY },
          { text: p.confirmedBy, size: small, color: GREY },
        ],
        p.references.map((r) => ({ text: r.url ? r.value : `${r.label}: ${r.value}`, size: small, color: r.url ? EMBER : NAVY, url: r.url })),
        [{ text: fmtMoney(p.amountCents) }],
        [{ text: fmtMoney(Math.max(0, p.balanceAfterCents)) }],
      ]),
      [[], [{ text: "Total paid", bold: true }], [], [{ text: fmtMoney(m.paidCents), bold: true }], [{ text: fmtMoney(Math.max(0, m.balanceCents)), bold: true, color: m.balanceCents > 0 ? EMBER : NAVY }]]
    );
  }

  // --- photo appendix ---------------------------------------------------------------------
  if (m.photos.length) {
    const images: { caption: string; stage: string; data?: string; ratio: number }[] = [];
    for (const p of m.photos) images.push({ caption: p.caption, stage: p.stage, data: await photoSrc(p), ratio: p.width && p.height ? p.height / p.width : 0.75 });
    const cw = (CW - 20) / 2;
    const ch = cw * 0.75;
    for (let i = 0; i < images.length; i += 4) {
      newPage(`${m.number} · completion photos`);
      font(14, true);
      y += draw(["Completion photos"], L, y, 14) + 10;
      const gridTop = y;
      images.slice(i, i + 4).forEach((img, j) => {
        const x = L + (j % 2) * (cw + 20);
        const py = gridTop + Math.floor(j / 2) * (ch + 56);
        // Fit inside the cell, keeping the photo's own proportions.
        const fitW = Math.min(cw, ch / img.ratio);
        const fitH = fitW * img.ratio;
        if (img.data) doc.addImage(img.data, img.data.startsWith("data:image/png") ? "PNG" : "JPEG", x + (cw - fitW) / 2, py + (ch - fitH) / 2, fitW, fitH, undefined, "FAST");
        else {
          doc.setDrawColor(200, 200, 200);
          doc.rect(x, py, cw, ch);
          font(10, false, GREY);
          draw(["Image not available in this browser"], x + 10, py + 10, 10);
        }
        font(10, false, GREY);
        draw(wrap(`${img.stage[0].toUpperCase()}${img.stage.slice(1)}: ${img.caption || "Photo"}`, cw).slice(0, 3), x, py + ch + 6, 10);
      });
    }
  }

  // --- footer on every page ---------------------------------------------------------------
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    rule(H - 46);
    font(9, true, EMBER);
    draw([pdfSafe(m.business.tagline)], L, H - 38, 9);
    font(9, false, GREY);
    draw([pdfSafe(m.business.website)], W / 2, H - 38, 9, "center");
    draw([pdfSafe(`${m.number} · page ${i} of ${pages}`)], R, H - 38, 9, "right");
  }
  return doc;
}

export async function downloadInvoicePdf(state: AppState, invoiceId: ID, today: LocalDate) {
  const m = buildInvoiceModel(state, invoiceId, today);
  if (!m) return;
  const doc = await renderInvoicePdf(m);
  doc.save(`${m.number}${m.draft ? "-draft" : ""}.pdf`);
}
