import logoUrl from "@/assets/team-performance-logo.png";
import { findUsageReport, usageDownload } from "./usage-client";
import type { ReportContext } from "./usage-schema";
import { parsePaeBlock, type PaeInstance } from "@/lib/pae";
import { expandEgoStateAbbreviations } from "@/lib/ego-states";
import { cleanLatex, isDiagramLine, normalizeReportHeadings, parseExchanges, readDiagram } from "@/lib/report-cleanup";

export type CatKey = "PNr" | "PNf" | "A" | "EL" | "EAS" | "EAR";
export type ReportScores = Record<CatKey, number>;

export const REPORT_CATEGORIES: { key: CatKey; label: string; short: string; color: string }[] = [
  { key: "PNr", label: "Parent Nourricier", short: "PNr", color: "#e2825a" },
  { key: "PNf", label: "Parent Normatif", short: "PNf", color: "#c98a2e" },
  { key: "A", label: "Adulte", short: "A", color: "#4a6fd0" },
  { key: "EL", label: "Enfant Libre", short: "EL", color: "#3fa863" },
  { key: "EAS", label: "Enfant Adapté Soumis", short: "EAS", color: "#8f68c2" },
  { key: "EAR", label: "Enfant Adapté Rebelle", short: "EAR", color: "#d5503f" },
];

export type ReportMember = { name: string; date: string; scores: ReportScores };
export type TeamReportInput = {
  teamName: string;
  average: ReportScores;
  members: ReportMember[];
  analysis: string;
};

const W = 794;
const H = 1123;
const M = 56;
const INK = "#0f172a";
const MUTED = "#5b6478";
const NAVY = "#123a66";
const LINE = "#dfe4ec";
const SCALE = 2;

type Block =
  | { type: "h1" | "h2" | "h3" | "p" | "li" | "small" | "quote"; text: string }
  | { type: "space"; h: number }
  | { type: "rule" }
  | { type: "bars"; scores: ReportScores; title: string; maxLabel?: string }
  | { type: "members"; members: ReportMember[] }
  | { type: "table"; headers: string[]; rows: string[][] }
  | { type: "pae"; groups: PaeInstance[] }
  | { type: "karpman"; persecuteur: string; sauveur: string; victime: string };

function loadLogo(): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = logoUrl;
  });
}

function font(ctx: CanvasRenderingContext2D, size: number, weight = "400") {
  ctx.font = `${weight} ${size}px "Helvetica Neue", Helvetica, Arial, sans-serif`;
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  if (text.includes("\n")) {
    return text.split("\n").flatMap((part) => wrap(ctx, part, maxW));
  }
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const test = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(test).width > maxW && cur) {
      lines.push(cur);
      cur = w;
    } else cur = test;
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [""];
}

function stripMd(s: string) {
  // Même garde-fou que sur l'écran : pas d'abréviation d'état du moi dans le texte.
  return expandEgoStateAbbreviations(cleanLatex(s))
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\*\*/g, "")
    .replace(/\*([^*\n]+)\*/g, "$1")
    .replace(/_([^_\n]+)_/g, (whole, inner: string, offset: number, full: string) => {
      const before = offset > 0 ? full.charAt(offset - 1) : " ";
      const after = full.charAt(offset + whole.length) || " ";
      return /[A-Za-z0-9]/.test(before) || /[A-Za-z0-9]/.test(after) ? whole : inner;
    })
    .replace(/`/g, "")
    .trim();
}

function analysisToBlocks(analysis: string): Block[] {
  const out: Block[] = [];
  // Normalize line endings
  const text = normalizeReportHeadings(analysis.replace(/\r\n/g, "\n").replace(/\r/g, "\n"));
  const lines = text.split("\n");
  let i = 0;

  const isPipeLine = (l: string) => l.includes("|") && l.trim().startsWith("|");
  const isSepLine = (l: string) => /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)+\|?\s*$/.test(l.trim());
  const isAsciiBorder = (l: string) => /^\s*\+[-=+]+\+\s*$/.test(l.trim());
  const isHr = (l: string) => /^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(l);
  const isFence = (l: string) => /^\s*(```|~~~)/.test(l);

  while (i < lines.length) {
    const line = lines[i].trim();
    if (!line) { i++; continue; }

    // Fenced code block: on retire uniquement les délimiteurs et on continue à
    // interpréter le contenu normalement (l'IA ne doit pas produire de bloc de code).
    if (isFence(lines[i])) {
      i++;
      continue;
    }

    // :::pae block (équilibre Parent / Adulte / Enfant)
    if (line === ":::pae") {
      const pLines: string[] = [];
      i++;
      while (i < lines.length && lines[i].trim() !== ":::") {
        pLines.push(lines[i]);
        i++;
      }
      i++; // skip :::
      const groups = parsePaeBlock(pLines.join("\n"));
      if (groups) out.push({ type: "pae", groups });
      continue;
    }

    // :::echanges block (qui parle à qui) → une ligne « A → B : exemple » par échange
    if (line === ":::echanges") {
      const eLines: string[] = [];
      i++;
      while (i < lines.length && lines[i].trim() !== ":::") {
        eLines.push(lines[i]);
        i++;
      }
      i++; // skip :::
      for (const x of parseExchanges(eLines.join("\n"))) {
        out.push({
          type: "li",
          text: stripMd(`${x.from} → ${x.to}${x.example ? ` : ${x.example}` : ""}`),
        });
      }
      continue;
    }

    // Schéma en caractères de boîte : on ne garde que les échanges lisibles
    if (isDiagramLine(lines[i])) {
      const { items, next } = readDiagram(lines, i);
      for (const t of items) out.push({ type: "li", text: stripMd(t) });
      i = next;
      continue;
    }

    // :::karpman block
    if (line === ":::karpman") {
      const kLines: string[] = [];
      i++;
      while (i < lines.length && lines[i].trim() !== ":::") {
        kLines.push(lines[i]);
        i++;
      }
      i++; // skip :::
      const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      const get = (role: string) => {
        const found = kLines.find((l) => norm(l.trim()).startsWith(norm(role) + ":"));
        return found ? stripMd(found.slice(found.indexOf(":") + 1).trim()) : role;
      };
      out.push({
        type: "karpman",
        persecuteur: get("Persécuteur"),
        sauveur: get("Sauveur"),
        victime: get("Victime"),
      });
      continue;
    }

    // ASCII-art table (+---+---+)
    if (isAsciiBorder(lines[i])) {
      const asciiLines: string[] = [];
      while (i < lines.length) {
        if (isAsciiBorder(lines[i]) || (lines[i].includes("|") && !isAsciiBorder(lines[i]))) {
          asciiLines.push(lines[i]);
          i++;
        } else if (lines[i].trim() === "" && i + 1 < lines.length && (isAsciiBorder(lines[i + 1]) || lines[i + 1].includes("|"))) {
          i++;
        } else {
          break;
        }
      }
      const dataRows = asciiLines
        .filter((l) => !isAsciiBorder(l) && l.includes("|"))
        .map((l) => l.replace(/^\s*\|/, "").replace(/\|\s*$/, "").split("|").map((c) => stripMd(c.trim())));
      if (dataRows.length > 1) {
        out.push({ type: "table", headers: dataRows[0], rows: dataRows.slice(1) });
      }
      continue;
    }

    // Pipe table — uniquement si la ligne séparateur Markdown (|---|---|) est présente,
    // sinon un schéma dessiné à la main serait avalé comme un tableau.
    if (isPipeLine(lines[i]) && !isSepLine(lines[i])) {
      let probe = i + 1;
      while (probe < lines.length && lines[probe].trim() === "") probe++;
      if (probe < lines.length && isSepLine(lines[probe])) {
        const tableLines: string[] = [];
        while (i < lines.length) {
          if (isPipeLine(lines[i]) || isSepLine(lines[i])) {
            tableLines.push(lines[i]);
            i++;
          } else if (lines[i].trim() === "" && i + 1 < lines.length && (isPipeLine(lines[i + 1]) || isSepLine(lines[i + 1]))) {
            i++; // skip blank line between table rows
          } else if (isHr(lines[i]) && i + 1 < lines.length && (isPipeLine(lines[i + 1]) || isSepLine(lines[i + 1]))) {
            i++; // skip horizontal rule between table rows (sometimes generated by AI)
          } else {
            break;
          }
        }
        const dataRows = tableLines
          .filter((l) => !isSepLine(l))
          .map((l) => l.replace(/^\s*\|/, "").replace(/\|\s*$/, "").split("|").map((c) => stripMd(c.trim())));
        if (dataRows.length > 1) {
          const [headers, ...body] = dataRows;
          const cols = headers.length;
          const rows = body.map((r) => {
            if (r.length === cols) return r;
            if (r.length < cols) return [...r, ...Array(cols - r.length).fill("")];
            return [...r.slice(0, cols - 1), r.slice(cols - 1).join(" ")];
          });
          out.push({ type: "table", headers, rows });
        }
        continue;
      }
    }

    // Horizontal rule (---, ***, ___) → real separator instead of literal dashes
    if (isHr(line)) {
      out.push({ type: "rule" });
      i++;
      continue;
    }

    // Blockquote
    if (/^>\s?/.test(line)) {
      const quoted: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        const content = lines[i].trim().replace(/^>\s?/, "");
        if (content.trim()) quoted.push(stripMd(content));
        i++;
      }
      if (quoted.length) out.push({ type: "quote", text: quoted.join(" ") });
      continue;
    }

    // Heading
    const hMatch = line.match(/^(#{1,6})\s/);
    if (hMatch) {
      out.push({
        type: hMatch[1].length <= 2 ? "h2" : "h3",
        text: stripMd(line.replace(/^#+\s*/, "")),
      });
      i++;
      continue;
    }

    // List item
    if (/^[-*]\s+/.test(line)) {
      out.push({ type: "li", text: stripMd(line.replace(/^[-*]\s+/, "")) });
      i++;
      continue;
    }

    // Numbered list
    if (/^\d+\.\s+/.test(line)) {
      out.push({ type: "li", text: stripMd(line.replace(/^\d+\.\s+/, "")) });
      i++;
      continue;
    }

    // Regular paragraph
    out.push({ type: "p", text: stripMd(line) });
    i++;
  }
  return out;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

const BARS_H = 300;

function drawBars(
  ctx: CanvasRenderingContext2D,
  scores: ReportScores,
  x: number,
  y: number,
  w: number,
  title: string,
) {
  font(ctx, 14, "600");
  ctx.fillStyle = INK;
  ctx.textAlign = "left";
  ctx.fillText(title, x, y + 12);

  const top = y + 30;
  const chartH = 190;
  const axisX = x + 26;
  const chartW = w - 26;
  const base = top + chartH;

  // grid + Y axis
  font(ctx, 9);
  ctx.textAlign = "right";
  for (let n = 0; n <= 10; n += 2) {
    const gy = base - (chartH * n) / 10;
    ctx.strokeStyle = LINE;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(axisX, gy);
    ctx.lineTo(axisX + chartW, gy);
    ctx.stroke();
    ctx.fillStyle = MUTED;
    ctx.fillText(String(n), axisX - 6, gy + 3);
  }

  const n = REPORT_CATEGORIES.length;
  const slot = chartW / n;
  const barW = Math.min(46, slot * 0.55);
  REPORT_CATEGORIES.forEach((c, i) => {
    const v = Math.max(0, Math.min(10, scores[c.key] ?? 0));
    const bh = (chartH * v) / 10;
    const bx = axisX + slot * i + (slot - barW) / 2;
    ctx.fillStyle = c.color;
    if (bh > 0) {
      roundRect(ctx, bx, base - bh, barW, bh, 10);
      ctx.fill();
    } else {
      ctx.fillStyle = LINE;
      ctx.fillRect(bx, base - 2, barW, 2);
    }
    ctx.textAlign = "center";
    font(ctx, 12, "700");
    ctx.fillStyle = INK;
    ctx.fillText(String(v), bx + barW / 2, base - bh - 8);
    font(ctx, 11, "600");
    ctx.fillStyle = INK;
    ctx.fillText(c.short, bx + barW / 2, base + 18);
    font(ctx, 8);
    ctx.fillStyle = MUTED;
    const words = c.label.split(" ");
    ctx.fillText(words.slice(0, 2).join(" "), bx + barW / 2, base + 31);
    if (words.length > 2) ctx.fillText(words.slice(2).join(" "), bx + barW / 2, base + 41);
  });
  ctx.textAlign = "left";
}

function membersHeight(members: ReportMember[]) {
  return 26 + members.length * 20;
}

function drawMembers(
  ctx: CanvasRenderingContext2D,
  members: ReportMember[],
  x: number,
  y: number,
  w: number,
) {
  font(ctx, 10, "700");
  ctx.fillStyle = MUTED;
  ctx.fillText("MEMBRE", x, y + 10);
  const cols = REPORT_CATEGORIES.length;
  const colW = 46;
  const startX = x + w - cols * colW;
  ctx.textAlign = "center";
  REPORT_CATEGORIES.forEach((c, i) => {
    ctx.fillText(c.short, startX + i * colW + colW / 2, y + 10);
  });
  ctx.textAlign = "left";
  ctx.strokeStyle = LINE;
  ctx.beginPath();
  ctx.moveTo(x, y + 18);
  ctx.lineTo(x + w, y + 18);
  ctx.stroke();

  members.forEach((m, idx) => {
    const ry = y + 34 + idx * 20;
    font(ctx, 11);
    ctx.fillStyle = INK;
    const name = m.name.length > 46 ? `${m.name.slice(0, 44)}…` : m.name;
    ctx.fillText(name, x, ry);
    ctx.textAlign = "center";
    REPORT_CATEGORIES.forEach((c, i) => {
      font(ctx, 11, "600");
      ctx.fillStyle = c.color;
      ctx.fillText(String(m.scores[c.key] ?? 0), startX + i * colW + colW / 2, ry);
    });
    ctx.textAlign = "left";
  });
}

const TABLE_ROW_H = 18;
const TABLE_PAD = 4;

function tableHeight(ctx: CanvasRenderingContext2D, b: { headers: string[]; rows: string[][] }, w: number): number {
  const colW = w / b.headers.length;
  let h = TABLE_ROW_H + 4; // header row + separator
  for (const row of b.rows) {
    let maxLines = 1;
    font(ctx, 9);
    for (const cell of row) {
      const lines = wrap(ctx, cell, colW - TABLE_PAD * 2);
      maxLines = Math.max(maxLines, lines.length);
    }
    h += maxLines * 13 + TABLE_PAD;
  }
  return h + 10; // bottom margin
}

function drawTable(
  ctx: CanvasRenderingContext2D,
  headers: string[],
  rows: string[][],
  x: number,
  y: number,
  w: number,
) {
  const cols = headers.length;
  const colW = w / cols;

  // Header row
  ctx.fillStyle = "#e8ecf2";
  ctx.fillRect(x, y, w, TABLE_ROW_H);
  font(ctx, 9, "700");
  ctx.fillStyle = INK;
  headers.forEach((h, ci) => {
    ctx.fillText(h, x + ci * colW + TABLE_PAD, y + 13, colW - TABLE_PAD * 2);
  });

  // Header bottom line
  ctx.strokeStyle = NAVY;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x, y + TABLE_ROW_H);
  ctx.lineTo(x + w, y + TABLE_ROW_H);
  ctx.stroke();

  let ry = y + TABLE_ROW_H + 2;

  rows.forEach((row, ri) => {
    font(ctx, 9);
    // Calculate max lines in this row
    let maxLines = 1;
    const cellLines: string[][] = [];
    for (let ci = 0; ci < cols; ci++) {
      const cell = ci < row.length ? row[ci] : "";
      const lines = wrap(ctx, cell, colW - TABLE_PAD * 2);
      cellLines.push(lines);
      maxLines = Math.max(maxLines, lines.length);
    }
    const rowH = maxLines * 13 + TABLE_PAD;

    // Alternating row background
    if (ri % 2 === 1) {
      ctx.fillStyle = "#f6f8fb";
      ctx.fillRect(x, ry, w, rowH);
    }

    // Cell text
    ctx.fillStyle = "#333c4d";
    font(ctx, 9);
    cellLines.forEach((lines, ci) => {
      lines.forEach((l, li) => {
        ctx.fillText(l, x + ci * colW + TABLE_PAD, ry + 11 + li * 13, colW - TABLE_PAD * 2);
      });
    });

    // Row bottom line
    ctx.strokeStyle = LINE;
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    ctx.moveTo(x, ry + rowH);
    ctx.lineTo(x + w, ry + rowH);
    ctx.stroke();

    ry += rowH;
  });

  // Vertical column lines
  ctx.strokeStyle = LINE;
  ctx.lineWidth = 0.5;
  for (let ci = 1; ci < cols; ci++) {
    ctx.beginPath();
    ctx.moveTo(x + ci * colW, y);
    ctx.lineTo(x + ci * colW, ry);
    ctx.stroke();
  }
  // Outer border
  ctx.strokeStyle = "#c0c8d6";
  ctx.lineWidth = 1;
  ctx.strokeRect(x, y, w, ry - y);
}

const KARPMAN_H = 130;

function drawKarpman(
  ctx: CanvasRenderingContext2D,
  persecuteur: string,
  sauveur: string,
  victime: string,
  x: number,
  y: number,
  w: number,
) {
  const cx = x + w / 2;
  const topY = y + 10;
  const botY = y + KARPMAN_H - 20;
  const leftX = x + w * 0.15;
  const rightX = x + w * 0.85;

  // Title
  font(ctx, 11, "700");
  ctx.fillStyle = "#92400e";
  ctx.textAlign = "center";
  ctx.fillText("🔺 Triangle de Karpman", cx, topY);

  // Triangle lines
  ctx.strokeStyle = "#f59e0b";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(cx, topY + 12);
  ctx.lineTo(leftX + 30, botY - 20);
  ctx.lineTo(rightX - 30, botY - 20);
  ctx.closePath();
  ctx.stroke();

  // Draw role boxes
  const boxW = 130;
  const boxH = 32;
  const drawRoleBox = (bx: number, by: number, emoji: string, role: string, name: string) => {
    ctx.fillStyle = "#fef3c7";
    ctx.strokeStyle = "#f59e0b";
    ctx.lineWidth = 1;
    roundRect(ctx, bx - boxW / 2, by, boxW, boxH, 6);
    ctx.fill();
    ctx.stroke();
    font(ctx, 9, "700");
    ctx.fillStyle = "#92400e";
    ctx.textAlign = "center";
    ctx.fillText(`${emoji} ${role}`, bx, by + 12);
    font(ctx, 8);
    ctx.fillStyle = "#78350f";
    ctx.fillText(name, bx, by + 25);
  };

  // Persécuteur at top
  drawRoleBox(cx, topY + 16, "⚔️", "Persécuteur", persecuteur);
  // Victime bottom-left
  drawRoleBox(leftX + 30, botY - 16, "😢", "Victime", victime);
  // Sauveur bottom-right
  drawRoleBox(rightX - 30, botY - 16, "🤲", "Sauveur", sauveur);

  // Circulation arrows label
  font(ctx, 7);
  ctx.fillStyle = "#78350f";
  ctx.textAlign = "center";
  ctx.fillText("↗ ← → ↖ (les rôles circulent)", cx, botY + 4);

  ctx.textAlign = "left";
}

const PAE_H = 96;

function drawPae(ctx: CanvasRenderingContext2D, groups: PaeInstance[], x: number, y: number, w: number) {
  font(ctx, 11, "700");
  ctx.fillStyle = INK;
  ctx.textAlign = "left";
  ctx.fillText("⚖️ Répartition de l'énergie", x, y + 10);

  const gap = 10;
  const n = groups.length || 1;
  const cardW = (w - gap * (n - 1)) / n;
  const cardY = y + 20;
  const cardH = PAE_H - 26;

  groups.forEach((g, idx) => {
    const cx = x + idx * (cardW + gap);
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = LINE;
    ctx.lineWidth = 1;
    roundRect(ctx, cx, cardY, cardW, cardH, 8);
    ctx.fill();
    ctx.stroke();

    font(ctx, 8, "700");
    ctx.fillStyle = g.color;
    ctx.fillText(g.label.toUpperCase(), cx + 10, cardY + 16);

    font(ctx, 17, "700");
    ctx.fillStyle = INK;
    const totalText = String(g.total);
    ctx.fillText(totalText, cx + 10, cardY + 36);
    const totalW = ctx.measureText(totalText).width;
    font(ctx, 9);
    ctx.fillStyle = MUTED;
    ctx.fillText(`/${g.max}`, cx + 10 + totalW + 2, cardY + 36);

    const barW = cardW - 20;
    const pct = g.max > 0 ? g.total / g.max : 0;
    ctx.fillStyle = "#e2e8f0";
    roundRect(ctx, cx + 10, cardY + 44, barW, 5, 2.5);
    ctx.fill();
    if (pct > 0) {
      ctx.fillStyle = g.color;
      roundRect(ctx, cx + 10, cardY + 44, Math.max(3, barW * pct), 5, 2.5);
      ctx.fill();
    }

    font(ctx, 8);
    ctx.fillStyle = MUTED;
    ctx.fillText(g.parts.map((p) => `${p.short} ${p.value}`).join(" · "), cx + 10, cardY + 62);
  });
}

function blockHeight(ctx: CanvasRenderingContext2D, b: Block, w: number): number {
  switch (b.type) {
    case "space":
      return b.h;
    case "rule":
      return 18;
    case "bars":
      return BARS_H;
    case "members":
      return membersHeight(b.members);
    case "table":
      return tableHeight(ctx, b, w);
    case "pae":
      return PAE_H;
    case "karpman":
      return KARPMAN_H;
    case "h1":
      font(ctx, 22, "700");
      return wrap(ctx, b.text, w).length * 30 + 8;
    case "h2":
      font(ctx, 15, "700");
      return wrap(ctx, b.text, w).length * 22 + 10;
    case "h3":
      font(ctx, 13, "700");
      return wrap(ctx, b.text, w).length * 20 + 6;
    case "small":
      font(ctx, 10);
      return wrap(ctx, b.text, w).length * 15 + 4;
    case "quote":
      font(ctx, 11.5, "italic 400");
      return wrap(ctx, b.text, w - 18).length * 17 + 12;
    case "li":
      font(ctx, 11.5);
      return wrap(ctx, b.text, w - 16).length * 17 + 5;
    default:
      font(ctx, 11.5);
      return wrap(ctx, b.text, w).length * 17 + 6;
  }
}

function drawBlock(ctx: CanvasRenderingContext2D, b: Block, x: number, y: number, w: number) {
  switch (b.type) {
    case "space":
      return;
    case "rule":
      ctx.strokeStyle = LINE;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, y + 8);
      ctx.lineTo(x + w, y + 8);
      ctx.stroke();
      return;
    case "bars":
      drawBars(ctx, b.scores, x, y, w, b.title);
      return;
    case "members":
      drawMembers(ctx, b.members, x, y, w);
      return;
    case "table":
      drawTable(ctx, b.headers, b.rows, x, y, w);
      return;
    case "pae":
      drawPae(ctx, b.groups, x, y, w);
      return;
    case "karpman":
      drawKarpman(ctx, b.persecuteur, b.sauveur, b.victime, x, y, w);
      return;
    case "h1": {
      font(ctx, 22, "700");
      ctx.fillStyle = NAVY;
      wrap(ctx, b.text, w).forEach((l, i) => ctx.fillText(l, x, y + 22 + i * 30));
      return;
    }
    case "h2": {
      font(ctx, 15, "700");
      ctx.fillStyle = NAVY;
      wrap(ctx, b.text, w).forEach((l, i) => ctx.fillText(l, x, y + 16 + i * 22));
      return;
    }
    case "h3": {
      font(ctx, 13, "700");
      ctx.fillStyle = INK;
      wrap(ctx, b.text, w).forEach((l, i) => ctx.fillText(l, x, y + 14 + i * 20));
      return;
    }
    case "small": {
      font(ctx, 10);
      ctx.fillStyle = MUTED;
      wrap(ctx, b.text, w).forEach((l, i) => ctx.fillText(l, x, y + 11 + i * 15));
      return;
    }
    case "quote": {
      font(ctx, 11.5, "italic 400");
      const qLines = wrap(ctx, b.text, w - 18);
      ctx.strokeStyle = NAVY;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x + 1, y + 2);
      ctx.lineTo(x + 1, y + qLines.length * 17 + 6);
      ctx.stroke();
      ctx.fillStyle = MUTED;
      qLines.forEach((l, i) => ctx.fillText(l, x + 14, y + 13 + i * 17));
      return;
    }
    case "li": {
      font(ctx, 11.5);
      ctx.fillStyle = INK;
      const lines = wrap(ctx, b.text, w - 16);
      ctx.fillStyle = NAVY;
      ctx.beginPath();
      ctx.arc(x + 4, y + 8, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#333c4d";
      lines.forEach((l, i) => ctx.fillText(l, x + 16, y + 12 + i * 17));
      return;
    }
    default: {
      font(ctx, 11.5);
      ctx.fillStyle = "#333c4d";
      wrap(ctx, b.text, w).forEach((l, i) => ctx.fillText(l, x, y + 12 + i * 17));
    }
  }
}

function newPage(): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement("canvas");
  canvas.width = W * SCALE;
  canvas.height = H * SCALE;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(SCALE, SCALE);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = "alphabetic";
  return { canvas, ctx };
}

function drawHeader(
  ctx: CanvasRenderingContext2D,
  logo: HTMLImageElement | null,
  first: boolean,
  subtitle: string,
): number {
  if (first) {
    ctx.fillStyle = "#f4f7fb";
    ctx.fillRect(0, 0, W, 168);
    ctx.fillStyle = NAVY;
    ctx.fillRect(0, 166, W, 3);
    if (logo) {
      const lh = 116;
      const lw = (logo.width / logo.height) * lh;
      ctx.drawImage(logo, M, 26, lw, lh);
    } else {
      font(ctx, 26, "700");
      ctx.fillStyle = NAVY;
      ctx.fillText("TEAM PERFORMANCE", M, 90);
    }
    font(ctx, 10, "700");
    ctx.fillStyle = MUTED;
    ctx.textAlign = "right";
    ctx.fillText("ANALYSE TRANSACTIONNELLE — ÉGOGRAMME D'ÉQUIPE", W - M, 70);
    font(ctx, 10);
    ctx.fillText(subtitle, W - M, 88);
    ctx.textAlign = "left";
    return 200;
  }
  if (logo) {
    const lh = 56;
    const lw = (logo.width / logo.height) * lh;
    ctx.drawImage(logo, M, 20, lw, lh);
  } else {
    font(ctx, 13, "700");
    ctx.fillStyle = NAVY;
    ctx.fillText("TEAM PERFORMANCE", M, 48);
  }
  font(ctx, 9);
  ctx.fillStyle = MUTED;
  ctx.textAlign = "right";
  ctx.fillText(subtitle, W - M, 50);
  ctx.textAlign = "left";
  ctx.strokeStyle = LINE;
  ctx.beginPath();
  ctx.moveTo(M, 96);
  ctx.lineTo(W - M, 96);
  ctx.stroke();
  return 120;
}

function drawFooter(ctx: CanvasRenderingContext2D, page: number, total: number) {
  font(ctx, 9);
  ctx.fillStyle = MUTED;
  ctx.fillText("Team Performance — rapport confidentiel", M, H - 30);
  ctx.textAlign = "right";
  ctx.fillText(`Page ${page}/${total}`, W - M, H - 30);
  ctx.textAlign = "left";
}

export async function renderTeamReportPages(input: TeamReportInput): Promise<HTMLCanvasElement[]> {
  const logo = await loadLogo();
  const title = input.teamName.trim() || "Analyse d'équipe";
  const now = new Date().toLocaleDateString("fr-FR", { dateStyle: "long" });
  const subtitle = `${title} · ${now}`;

  const blocks: Block[] = [
    { type: "h1", text: `Analyse d'équipe — ${title}` },
    { type: "small", text: `Généré le ${now} · ${input.members.length} membre(s) analysé(s)` },
    { type: "space", h: 12 },
    { type: "bars", scores: input.average, title: "Égogramme moyen de l'équipe" },
    { type: "space", h: 8 },
    { type: "h2", text: "Membres et scores" },
    { type: "members", members: input.members },
    { type: "space", h: 14 },
    { type: "rule" },
    { type: "h2", text: "Analyse transactionnelle" },
    ...analysisToBlocks(input.analysis),
    { type: "space", h: 10 },
    { type: "rule" },
    { type: "h1", text: "Annexe — résultats individuels" },
    { type: "space", h: 6 },
  ];

  input.members.forEach((m) => {
    blocks.push({
      type: "bars",
      scores: m.scores,
      title: `${m.name}${m.date ? ` — ${m.date}` : ""}`,
    });
    blocks.push({ type: "space", h: 10 });
  });

  return paginate(blocks, logo, subtitle);
}

function paginate(
  blocks: Block[],
  logo: HTMLImageElement | null,
  subtitle: string,
): HTMLCanvasElement[] {
  const pages: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D }[] = [];
  const contentW = W - M * 2;
  const bottom = H - 60;

  let page = newPage();
  let y = drawHeader(page.ctx, logo, true, subtitle);
  pages.push(page);

  for (let bi = 0; bi < blocks.length; bi++) {
    const b = blocks[bi];
    const h = blockHeight(page.ctx, b, contentW);
    let need = h;
    if (b.type === "h1" || b.type === "h2" || b.type === "h3") {
      const next = blocks[bi + 1];
      if (next) need += Math.min(blockHeight(page.ctx, next, contentW), 60);
    }
    if (y + need > bottom && b.type !== "space") {
      page = newPage();
      pages.push(page);
      y = drawHeader(page.ctx, logo, false, subtitle);
    }
    drawBlock(page.ctx, b, M, y, contentW);
    y += h;
  }

  pages.forEach((p, i) => drawFooter(p.ctx, i + 1, pages.length));
  return pages.map((p) => p.canvas);
}

export type IndividualReportInput = {
  name: string;
  date: string;
  scores: ReportScores;
  analysis: string;
  reportKind?: "individual" | "notebook";
};

export async function renderIndividualReportPages(
  input: IndividualReportInput,
): Promise<HTMLCanvasElement[]> {
  const logo = await loadLogo();
  const name = input.name.trim() || "Résultat individuel";
  const subtitle = `${name} · ${input.date}`;
  const blocks: Block[] = [
    { type: "h1", text: `Analyse individuelle — ${name}` },
    { type: "small", text: `Égogramme réalisé le ${input.date}` },
    { type: "space", h: 12 },
    { type: "bars", scores: input.scores, title: "Votre égogramme" },
    { type: "space", h: 8 },
    { type: "rule" },
    { type: "h2", text: "Analyse transactionnelle" },
    ...analysisToBlocks(input.analysis),
    { type: "space", h: 10 },
    { type: "rule" },
    {
      type: "small",
      text:
        "D'après Michel Josien, « Techniques de communication interpersonnelle » — Éditions d'Organisation. Analyse indicative, à visée pédagogique : elle ne remplace pas un entretien avec un professionnel.",
    },
  ];
  return paginate(blocks, logo, subtitle);
}

function canvasesToPdf(pages: HTMLCanvasElement[], name: string) {
  return import("jspdf").then(({ default: JsPDF }) => {
    const pdf = new JsPDF({ unit: "pt", format: "a4", orientation: "portrait" });
    const pw = pdf.internal.pageSize.getWidth();
    const ph = pdf.internal.pageSize.getHeight();
    pages.forEach((c, i) => {
      if (i > 0) pdf.addPage();
      pdf.addImage(c.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, pw, ph);
    });
    pdf.save(`${name}.pdf`);
  });
}

function canvasesToImage(pages: HTMLCanvasElement[], name: string) {
  const out = document.createElement("canvas");
  const gap = 24 * SCALE;
  out.width = W * SCALE;
  out.height = pages.length * H * SCALE + gap * (pages.length - 1);
  const ctx = out.getContext("2d")!;
  ctx.fillStyle = "#e6eaf1";
  ctx.fillRect(0, 0, out.width, out.height);
  pages.forEach((c, i) => ctx.drawImage(c, 0, i * (H * SCALE + gap)));
  triggerDownload(out.toDataURL("image/png"), `${name}.png`);
}

function individualFileBase(name: string) {
  const slug = (name.trim() || "egogramme")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `egogramme-${slug}-${new Date().toISOString().slice(0, 10)}`;
}

export async function downloadIndividualReportPdf(input: IndividualReportInput) {
  const pages = await renderIndividualReportPages(input);
  await canvasesToPdf(pages, individualFileBase(input.name));
  void usageDownload(input.analysis, input.reportKind ?? "individual", "pdf");
}

export async function downloadIndividualReportImage(input: IndividualReportInput) {
  const pages = await renderIndividualReportPages(input);
  canvasesToImage(pages, individualFileBase(input.name));
  void usageDownload(input.analysis, input.reportKind ?? "individual", "png");
}

function fileBase(teamName: string) {
  const slug = (teamName.trim() || "equipe")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  const d = new Date().toISOString().slice(0, 10);
  return `analyse-equipe-${slug}-${d}`;
}

function triggerDownload(url: string, name: string) {
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
}

export async function downloadTeamReportPdf(input: TeamReportInput) {
  const pages = await renderTeamReportPages(input);
  const { default: JsPDF } = await import("jspdf");
  const pdf = new JsPDF({ unit: "pt", format: "a4", orientation: "portrait" });
  const pw = pdf.internal.pageSize.getWidth();
  const ph = pdf.internal.pageSize.getHeight();
  pages.forEach((c, i) => {
    if (i > 0) pdf.addPage();
    pdf.addImage(c.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, pw, ph);
  });
  pdf.save(`${fileBase(input.teamName)}.pdf`);
  void usageDownload(input.analysis, "collective", "pdf");
}

export async function downloadFamilyBriefPdf(analysis: string) {
  const title = "Un moment en famille";
  const pages = paginate([{ type: "h1", text: title }, ...analysisToBlocks(analysis)], await loadLogo(), title);
  await canvasesToPdf(pages, `debrief-famille-${new Date().toISOString().slice(0, 10)}`);
  void usageDownload(analysis, "collective", "pdf");
}

export async function downloadAgreementsPdf(input: {
  date: string;
  members: string[];
  agreements: { title: string; text: string }[];
}) {
  if (!input.agreements.length) throw new Error("Choisissez au moins un accord.");
  const logo = await loadLogo();
  const blocks: Block[] = [
    { type: "h1", text: "Nos accords de fonctionnement APEL" },
    { type: "small", text: `Validés le ${input.date}` },
    { type: "p", text: `Participants : ${input.members.join(", ")}` },
    { type: "rule" },
    ...input.agreements.flatMap((agreement): Block[] => [
      { type: "h2", text: agreement.title },
      { type: "p", text: agreement.text },
      { type: "space", h: 12 },
    ]),
    { type: "small", text: "Accords choisis ensemble par les participants présents, à revoir lors d'une prochaine réunion." },
  ];
  await canvasesToPdf(paginate(blocks, logo, "Bureau APEL"), `accords-apel-${new Date().toISOString().slice(0, 10)}`);
}

export async function downloadTeamReportImage(input: TeamReportInput) {
  const pages = await renderTeamReportPages(input);
  const out = document.createElement("canvas");
  const gap = 24 * SCALE;
  out.width = W * SCALE;
  out.height = pages.length * H * SCALE + gap * (pages.length - 1);
  const ctx = out.getContext("2d")!;
  ctx.fillStyle = "#e6eaf1";
  ctx.fillRect(0, 0, out.width, out.height);
  pages.forEach((c, i) => ctx.drawImage(c, 0, i * (H * SCALE + gap)));
  triggerDownload(out.toDataURL("image/png"), `${fileBase(input.teamName)}.png`);
  void usageDownload(input.analysis, "collective", "png");
}

// --- Persistence helpers: build the report as uploadable base64 blobs -------

function composeImageCanvas(pages: HTMLCanvasElement[]) {
  const out = document.createElement("canvas");
  const gap = 24 * SCALE;
  out.width = W * SCALE;
  out.height = pages.length * H * SCALE + gap * (pages.length - 1);
  const ctx = out.getContext("2d")!;
  ctx.fillStyle = "#e6eaf1";
  ctx.fillRect(0, 0, out.width, out.height);
  pages.forEach((c, i) => ctx.drawImage(c, 0, i * (H * SCALE + gap)));
  return out;
}

async function canvasesToPdfBlob(pages: HTMLCanvasElement[]): Promise<Blob> {
  const { default: JsPDF } = await import("jspdf");
  const pdf = new JsPDF({ unit: "pt", format: "a4", orientation: "portrait" });
  const pw = pdf.internal.pageSize.getWidth();
  const ph = pdf.internal.pageSize.getHeight();
  pages.forEach((c, i) => {
    if (i > 0) pdf.addPage();
    pdf.addImage(c.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, pw, ph);
  });
  return pdf.output("blob");
}

function canvasesToImageBlob(pages: HTMLCanvasElement[]): Promise<Blob> {
  const out = composeImageCanvas(pages);
  return new Promise((resolve, reject) =>
    out.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Image non générée"))),
      "image/png",
    ),
  );
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error("Lecture du fichier échouée"));
    reader.readAsDataURL(blob);
  });
}

export type EncodedReport = { base: string; pdfBase64: string; imageBase64: string; telemetry: ReportContext };

export async function buildIndividualReportUploads(
  input: IndividualReportInput,
): Promise<EncodedReport> {
  const pages = await renderIndividualReportPages(input);
  const [pdf, image] = await Promise.all([
    canvasesToPdfBlob(pages),
    canvasesToImageBlob(pages),
  ]);
  const [pdfBase64, imageBase64] = await Promise.all([
    blobToBase64(pdf),
    blobToBase64(image),
  ]);
  return { base: individualFileBase(input.name), pdfBase64, imageBase64, telemetry: await findUsageReport(input.analysis, "individual") };
}

export async function buildTeamReportUploads(
  input: TeamReportInput,
): Promise<EncodedReport> {
  const pages = await renderTeamReportPages(input);
  const [pdf, image] = await Promise.all([
    canvasesToPdfBlob(pages),
    canvasesToImageBlob(pages),
  ]);
  const [pdfBase64, imageBase64] = await Promise.all([
    blobToBase64(pdf),
    blobToBase64(image),
  ]);
  return { base: fileBase(input.teamName), pdfBase64, imageBase64, telemetry: await findUsageReport(input.analysis, "collective") };
}
