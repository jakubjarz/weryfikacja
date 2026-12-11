import { formatCaseNumber } from '../acts/Act0Preloader';
import type { AssetManager } from '../core/AssetManager';
import { releaseCanvas } from '../core/CanvasPool';
import type { TelemetrySnapshot } from '../core/types';
import { pluralizePolish, type AuditReport } from './AuditEngine';

export const AUDIT_CARD_WIDTH = 1024;
export const AUDIT_CARD_HEIGHT = 1536;

export interface ExportDiagnosticRecord {
  mimeType: string;
  filename: string;
  sizeBytes: number;
  headerHex: string;
  method: 'share' | 'download' | 'aborted';
}

declare global {
  interface Window {
    __AGY_LAST_EXPORT_PNG__?: ExportDiagnosticRecord;
  }
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) {
    lines.push(current);
  }
  return lines;
}

export async function renderAuditCardPngBlob(
  report: AuditReport,
  snapshot: TelemetrySnapshot,
  assets: AssetManager,
  date: Date = new Date(),
): Promise<Blob> {
  const exportCanvas = document.createElement('canvas');
  exportCanvas.width = AUDIT_CARD_WIDTH;
  exportCanvas.height = AUDIT_CARD_HEIGHT;

  try {
    const ctx = exportCanvas.getContext('2d');
    if (!ctx) {
      throw new Error('Brak kontekstu 2D dla karty audytu');
    }

    // 1. Archival Dossier Paper Background (1024x1536)
    const paperImg = assets.tryGetImage('audit-paper');
    if (paperImg) {
      ctx.drawImage(paperImg, 0, 0, AUDIT_CARD_WIDTH, AUDIT_CARD_HEIGHT);
    } else {
      ctx.fillStyle = '#F5F1E6';
      ctx.fillRect(0, 0, AUDIT_CARD_WIDTH, AUDIT_CARD_HEIGHT);
    }

    // Double institutional inner border
    ctx.strokeStyle = '#1E293B';
    ctx.lineWidth = 3;
    ctx.strokeRect(54, 54, AUDIT_CARD_WIDTH - 108, AUDIT_CARD_HEIGHT - 108);
    ctx.lineWidth = 1;
    ctx.strokeRect(64, 64, AUDIT_CARD_WIDTH - 128, AUDIT_CARD_HEIGHT - 128);

    // 2. Top Header Block
    const marginX = 96;
    const contentW = AUDIT_CARD_WIDTH - marginX * 2;

    ctx.fillStyle = '#334155';
    ctx.font = '700 18px ui-monospace, SFMono-Regular, Menlo, "DejaVu Sans Mono", monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('PAŃSTWOWA INSPEKCJA ZGODNOŚCI • WYDZIAŁ AUDYTU UX', marginX, 98);

    const caseStr = formatCaseNumber(date);
    const dateStr = date.toISOString().slice(0, 10);
    ctx.fillStyle = '#475569';
    ctx.font = '17px ui-monospace, SFMono-Regular, Menlo, "DejaVu Sans Mono", monospace';
    ctx.fillText(`${caseStr}   |   DATA: ${dateStr}`, marginX, 128);

    // Proper Title revealed exclusively in Act 5: PROTOKÓŁ WERYFIKACJI
    ctx.fillStyle = '#0F1D36';
    ctx.font = '700 54px Georgia, "Liberation Serif", serif';
    ctx.fillText('PROTOKÓŁ WERYFIKACJI', marginX, 172);

    ctx.fillStyle = '#334155';
    ctx.font = '600 24px -apple-system, BlinkMacSystemFont, "Segoe UI", "Liberation Sans", sans-serif';
    ctx.fillText('Oficjalny Raport Audytu UX', marginX, 240);

    ctx.strokeStyle = '#0F1D36';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(marginX, 286);
    ctx.lineTo(marginX + contentW, 286);
    ctx.stroke();

    // 3. Archetype Classification Box
    ctx.fillStyle = 'rgba(15, 29, 54, 0.06)';
    ctx.fillRect(marginX, 312, contentW, 184);
    ctx.strokeStyle = '#0F1D36';
    ctx.lineWidth = 2;
    ctx.strokeRect(marginX, 312, contentW, 184);

    ctx.fillStyle = '#475569';
    ctx.font = '700 16px ui-monospace, SFMono-Regular, Menlo, "DejaVu Sans Mono", monospace';
    ctx.fillText('ZAKLASYFIKOWANY ARCHETYP UŻYTKOWNIKA:', marginX + 26, 334);

    ctx.fillStyle = '#0F1D36';
    ctx.font = '800 32px -apple-system, BlinkMacSystemFont, "Segoe UI", "Liberation Sans", sans-serif';
    const archLines = wrapTextLines(ctx, report.archetypeTitle, contentW - 52);
    let archY = 368;
    for (const line of archLines) {
      ctx.fillText(line, marginX + 26, archY);
      archY += 38;
    }

    ctx.fillStyle = '#991B1B';
    ctx.font = '700 21px ui-monospace, SFMono-Regular, Menlo, "DejaVu Sans Mono", monospace';
    ctx.fillText(`OCENA KORPORACYJNA: ${report.corporateGrade}`, marginX + 26, 452);

    // 4. Four Personalized Diagnostic Findings
    ctx.fillStyle = '#0F1D36';
    ctx.font = '700 20px ui-monospace, SFMono-Regular, Menlo, "DejaVu Sans Mono", monospace';
    ctx.fillText('USTALENIA KOMISJI DIAGNOSTYCZNEJ:', marginX, 532);

    let cursorY = 576;
    for (let i = 0; i < report.points.length; i += 1) {
      const pointText = report.points[i] ?? '';
      const badgeNum = `0${i + 1}`;

      // Number badge
      ctx.fillStyle = '#0F1D36';
      ctx.fillRect(marginX, cursorY + 2, 44, 34);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 18px ui-monospace, SFMono-Regular, Menlo, "DejaVu Sans Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(badgeNum, marginX + 22, cursorY + 10);

      // Wrapped Polish paragraph
      ctx.textAlign = 'left';
      ctx.fillStyle = '#1E293B';
      ctx.font = '500 24px -apple-system, BlinkMacSystemFont, "Segoe UI", "Liberation Sans", sans-serif';
      const lines = wrapTextLines(ctx, pointText, contentW - 68);
      for (const line of lines) {
        ctx.fillText(line, marginX + 64, cursorY + 4);
        cursorY += 33;
      }

      cursorY += 26;
      ctx.strokeStyle = 'rgba(15, 29, 54, 0.14)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(marginX, cursorY - 12);
      ctx.lineTo(marginX + contentW, cursorY - 12);
      ctx.stroke();
    }

    // 5. Telemetry Metrics Table Strip
    const tableY = Math.max(cursorY + 12, 1100);
    ctx.fillStyle = 'rgba(15, 29, 54, 0.045)';
    ctx.fillRect(marginX, tableY, contentW, 132);
    ctx.strokeStyle = '#64748B';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(marginX, tableY, contentW, 132);

    const tilesWord = pluralizePolish(snapshot.captchaClicks, 'kafelek', 'kafelki', 'kafelków');
    const metrics: Array<[string, string]> = [
      ['OPÓR [NIE]', `${snapshot.noClickAttempts}×`],
      ['CZAS WAHANIA', `${(snapshot.act1HesitationMs / 1000).toFixed(1).replace('.', ',')} s`],
      ['CAPTCHA', `${snapshot.captchaClicks} ${tilesWord}`],
      ['MAKS. PRZECHYŁ', `${snapshot.maxTiltDeg}°`],
      ['MIN. BUDŻET', `${snapshot.minBudgetPct}%`],
      ['TRAFIENIA ASAP', `${snapshot.hitsTaken}`],
    ];

    const colW = contentW / 3;
    metrics.forEach(([k, v], idx) => {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      const cellX = marginX + col * colW + 20;
      const cellY = tableY + row * 64 + 14;
      ctx.fillStyle = '#64748B';
      ctx.font = '700 14px ui-monospace, SFMono-Regular, Menlo, "DejaVu Sans Mono", monospace';
      ctx.fillText(k, cellX, cellY);
      ctx.fillStyle = '#0F1D36';
      ctx.font = '700 22px ui-monospace, SFMono-Regular, Menlo, "DejaVu Sans Mono", monospace';
      ctx.fillText(v, cellX, cellY + 20);
    });

    // 6. Signature ("Starszy Inspektor Kuba J.") & Rotated Red Ink Stamp ("ZAUDYTOWANO")
    const footerY = 1288;
    ctx.fillStyle = '#475569';
    ctx.font = '16px ui-monospace, SFMono-Regular, Menlo, "DejaVu Sans Mono", monospace';
    ctx.fillText('Zatwierdził i podpisał:', marginX, footerY);

    // Fountain-pen ink handwritten signature flourish ("Kuba J.") above dotted signature line
    ctx.save();
    ctx.strokeStyle = '#163570';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    // Stylized cursive 'K' + 'uba' + 'J.'
    ctx.moveTo(marginX + 14, footerY + 26);
    ctx.lineTo(marginX + 8, footerY + 68);
    ctx.moveTo(marginX + 38, footerY + 28);
    ctx.quadraticCurveTo(marginX + 14, footerY + 48, marginX + 11, footerY + 49);
    ctx.quadraticCurveTo(marginX + 26, footerY + 62, marginX + 44, footerY + 63);
    ctx.quadraticCurveTo(marginX + 58, footerY + 46, marginX + 64, footerY + 61);
    ctx.quadraticCurveTo(marginX + 76, footerY + 30, marginX + 86, footerY + 27);
    ctx.quadraticCurveTo(marginX + 80, footerY + 63, marginX + 98, footerY + 60);
    ctx.quadraticCurveTo(marginX + 116, footerY + 46, marginX + 132, footerY + 61);
    // Cursive 'J.'
    ctx.moveTo(marginX + 162, footerY + 30);
    ctx.bezierCurveTo(marginX + 184, footerY + 26, marginX + 174, footerY + 76, marginX + 150, footerY + 74);
    ctx.quadraticCurveTo(marginX + 140, footerY + 68, marginX + 210, footerY + 54);
    ctx.stroke();
    ctx.fillStyle = '#163570';
    ctx.beginPath();
    ctx.arc(marginX + 220, footerY + 58, 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = 'rgba(15, 29, 54, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(marginX, footerY + 78);
    ctx.lineTo(marginX + 390, footerY + 78);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = '#0F1D36';
    ctx.font = 'italic 700 28px Georgia, "Liberation Serif", serif';
    ctx.fillText('Starszy Inspektor Kuba J.', marginX, footerY + 90);

    ctx.fillStyle = '#64748B';
    ctx.font = '15px ui-monospace, SFMono-Regular, Menlo, "DejaVu Sans Mono", monospace';
    ctx.fillText('Dokument wygenerowany lokalnie • Brak transmisji danych osobowych', marginX, 1425);

    const stampImg = assets.tryGetImage('audit-stamp');
    ctx.save();
    ctx.translate(marginX + contentW - 175, footerY + 28);
    ctx.rotate(-0.14); // ~ -8 degrees authentic hand-stamped tilt
    if (stampImg) {
      ctx.globalAlpha = 0.9;
      ctx.drawImage(stampImg, -175, -175, 350, 350);
    } else {
      ctx.strokeStyle = '#C5221F';
      ctx.lineWidth = 6;
      ctx.strokeRect(-140, -56, 280, 112);
      ctx.fillStyle = '#C5221F';
      ctx.font = '800 32px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('ZAUDYTOWANO', 0, 0);
    }
    ctx.restore();

    // Always export strictly as 'image/png' (never 'image/webp' due to iOS Safari silent fallback)
    const blob = await new Promise<Blob>((resolve, reject) => {
      exportCanvas.toBlob((result) => {
        if (result) {
          resolve(result);
        } else {
          reject(new Error('HTMLCanvasElement.toBlob zwróciło null'));
        }
      }, 'image/png');
    });

    return blob;
  } finally {
    // Immediately free the 6.00 MB 1024x1536 backing store
    releaseCanvas(exportCanvas);
  }
}

export async function inspectPngHeaderHex(blob: Blob): Promise<string> {
  const head = new Uint8Array(await blob.slice(0, 8).arrayBuffer());
  return Array.from(head)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Shares the PNG certificate via Web Share API (omitting `text` on iOS Safari and silencing AbortError),
 * falling back cleanly to `<a download="protokol-weryfikacji.png">` with `URL.revokeObjectURL`.
 */
export async function shareOrDownloadPngBlob(
  blob: Blob,
  options?: { forceDownload?: boolean },
): Promise<ExportDiagnosticRecord> {
  const ext = blob.type === 'image/png' ? 'png' : (blob.type.split('/')[1] || 'png');
  const filename = `protokol-weryfikacji.${ext}`;
  const headerHex = await inspectPngHeaderHex(blob);

  if (!options?.forceDownload && typeof navigator !== 'undefined' && typeof File !== 'undefined') {
    const file = new File([blob], filename, { type: 'image/png' });
    if (typeof navigator.canShare === 'function' && typeof navigator.share === 'function') {
      let shareSupported = false;
      try {
        shareSupported = navigator.canShare({ files: [file] });
      } catch {
        shareSupported = false;
      }

      if (shareSupported) {
        try {
          // Deliberately omit `text` parameter (iOS Safari share sheet compatibility)
          await navigator.share({
            files: [file],
            title: 'Protokół Weryfikacji',
          });
          const rec: ExportDiagnosticRecord = {
            mimeType: blob.type,
            filename,
            sizeBytes: blob.size,
            headerHex,
            method: 'share',
          };
          window.__AGY_LAST_EXPORT_PNG__ = rec;
          return rec;
        } catch (err: unknown) {
          if (err instanceof DOMException && err.name === 'AbortError') {
            const rec: ExportDiagnosticRecord = {
              mimeType: blob.type,
              filename,
              sizeBytes: blob.size,
              headerHex,
              method: 'aborted',
            };
            window.__AGY_LAST_EXPORT_PNG__ = rec;
            return rec;
          }
          // Fall through to reliable object-URL download if share rejected for non-abort reason
        }
      }
    }
  }

  const objectUrl = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    window.setTimeout(() => {
      URL.revokeObjectURL(objectUrl);
    }, 1500);
  }

  const rec: ExportDiagnosticRecord = {
    mimeType: blob.type,
    filename,
    sizeBytes: blob.size,
    headerHex,
    method: 'download',
  };
  window.__AGY_LAST_EXPORT_PNG__ = rec;
  return rec;
}
