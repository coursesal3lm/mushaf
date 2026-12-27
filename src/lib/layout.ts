import type { MistakeEntry, MushafData, PageLineData, WordRef } from './types';

export const BISM_GLYPHS = '\uFAD5\uFAD6\uFAD7\uFAD8';

export const AR_JUZ = [
  '', 'الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس',
  'السادس', 'السابع', 'الثامن', 'التاسع', 'العاشر',
  'الحادي عشر', 'الثاني عشر', 'الثالث عشر', 'الرابع عشر', 'الخامس عشر',
  'السادس عشر', 'السابع عشر', 'الثامن عشر', 'التاسع عشر', 'العشرون',
  'الحادي والعشرون', 'الثاني والعشرون', 'الثالث والعشرون', 'الرابع والعشرون', 'الخامس والعشرون',
  'السادس والعشرون', 'السابع والعشرون', 'الثامن والعشرون', 'التاسع والعشرون', 'الثلاثون',
];

export function ar(v: string | number): string {
  return typeof window.toArabicNumerals === 'function' ? window.toArabicNumerals(v) : String(v);
}

export function escHtml(v: string | null | undefined): string {
  return typeof window.esc === 'function' ? window.esc(String(v ?? '')) : String(v ?? '');
}

export function surahHeaderGlyph(sn: number): string {
  return '\uE000' + String.fromCharCode(parseInt('E' + String(sn).padStart(3, '0'), 16));
}

export function pageOfAyah(sn: number, an: number): number {
  try {
    const idx = typeof window.buildPageOfAyahIndex === 'function' ? window.buildPageOfAyahIndex() : null;
    if (idx && idx[`${sn}:${an}`]) return idx[`${sn}:${an}`];
  } catch {
    // ignore
  }
  return 1;
}

export function mistakeWords(entry: MistakeEntry | null | undefined): WordRef[] {
  if (!entry) return [];
  if (Array.isArray(entry.words) && entry.words.length) return entry.words;
  if (entry.s != null && entry.a != null && entry.w != null) {
    return [{ s: entry.s, a: entry.a, w: entry.w }];
  }
  return [];
}

function prevCanHostBanner(pg: PageLineData | undefined): boolean {
  const lines = (pg && pg.lines) || [];
  if (lines.length === 12) return true;
  if (lines.length && lines[lines.length - 1].length === 0) return true;
  if (lines.length === 15 && lines[0].length === 0) {
    let nonEmpty = 0;
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].length > 0) nonEmpty++;
    }
    if (nonEmpty === 14) return true;
  }
  return false;
}

function getTrailingBanner(pageNum: number, pd: PageLineData[]): number | null {
  if (pageNum <= 2 || pageNum >= 604) return null;
  const pg = pd[pageNum - 1];
  const nextPg = pd[pageNum];
  if (!pg || !nextPg) return null;
  const nl = nextPg.lines || [];
  if (nl.length >= 2 && nl[0].length === 0 && nl[1].length > 0 && nl[1][0][1] === 1) {
    const nextSn = nl[1][0][0];
    if (nextSn !== 9 && prevCanHostBanner(pg)) return nextSn;
  }
  return null;
}

interface LineSeg {
  sn: number;
  an: number;
  words: string[];
  wStart: number;
  wEnd: number;
  hasEnd: boolean;
  isSurahEnd: boolean;
}

type PrintedRow =
  | { kind: 'text'; segs: LineSeg[] }
  | { kind: 'empty' }
  | { kind: 'surah'; sn: number }
  | { kind: 'bismillah' };

export function buildPrintedRows(
  pg: PageLineData,
  pageNum: number,
  pd: PageLineData[],
  data: MushafData,
  getWords: (sn: number, an: number) => string[],
): { rows: PrintedRow[]; surahsOnPage: number[] } {
  const surahsMeta = (typeof SURAHS !== 'undefined' ? SURAHS : window.SURAHS) || [];
  const rawLines = (pg.lines || []).slice();
  const trailingSn = getTrailingBanner(pageNum, pd);

  if (trailingSn && rawLines.length === 15 && rawLines[0].length === 0 && rawLines[14].length > 0) {
    rawLines.shift();
  }

  const nLines = rawLines.length;
  const occMap: Record<string, number[]> = {};
  const surahsSeen: number[] = [];
  const surahHas: Record<number, number> = {};

  for (let li = 0; li < nLines; li++) {
    const line = rawLines[li];
    const seenInLine: Record<string, number> = {};
    for (let ai = 0; ai < line.length; ai++) {
      const [sn, an] = line[ai];
      const key = `${sn}:${an}`;
      if (!surahHas[sn]) {
        surahHas[sn] = 1;
        surahsSeen.push(sn);
      }
      if (seenInLine[key]) continue;
      seenInLine[key] = 1;
      if (!occMap[key]) occMap[key] = [];
      occMap[key].push(li);
    }
  }

  const slots: PrintedRow[] = [];
  for (let r = 0; r < nLines; r++) {
    slots.push(rawLines[r].length ? { kind: 'text', segs: [] } : { kind: 'empty' });
  }

  for (let r2 = 0; r2 < nLines; r2++) {
    const lnArr = rawLines[r2];
    const addedOnLine: Record<string, number> = {};
    for (let j = 0; j < lnArr.length; j++) {
      const [sn2, an2] = lnArr[j];
      const k2 = `${sn2}:${an2}`;
      if (addedOnLine[k2]) continue;
      addedOnLine[k2] = 1;

      const occList = occMap[k2];
      const occIdx = occList.indexOf(r2);
      const occTotal = occList.length;

      const words = getWords(sn2, an2);
      const cuts = (data.breaks && data.breaks[k2]) || [];

      const wStart = occIdx === 0 ? 0 : cuts[occIdx - 1] !== undefined ? cuts[occIdx - 1] : words.length;
      const wEnd =
        occIdx === occTotal - 1
          ? words.length - 1
          : (cuts[occIdx] !== undefined ? cuts[occIdx] : words.length) - 1;
      const hasEnd = occIdx === occTotal - 1;

      const rowSlot = slots[r2];
      if (rowSlot.kind === 'text') {
        rowSlot.segs.push({
          sn: sn2,
          an: an2,
          words,
          wStart,
          wEnd,
          hasEnd,
          isSurahEnd: Boolean(hasEnd && surahsMeta[sn2 - 1] && an2 === surahsMeta[sn2 - 1].ayahs),
        });
      }
    }
  }

  const insertedSurah: Record<number, number> = {};
  for (let r3 = 0; r3 < nLines; r3++) {
    const line3 = rawLines[r3];
    for (let c3 = 0; c3 < line3.length; c3++) {
      const [s3, a3] = line3[c3];
      if (a3 !== 1 || insertedSurah[s3]) continue;
      const occ1 = occMap[`${s3}:1`];
      if (!occ1 || occ1[0] !== r3) continue;
      insertedSurah[s3] = 1;

      const needBism = s3 !== 1 && s3 !== 9;
      const slotIdx = r3 + (slots.length - nLines);
      const hostedOnPrev =
        pageNum > 3 && r3 === 1 && rawLines[0].length === 0 && getTrailingBanner(pageNum - 1, pd) === s3;

      if (hostedOnPrev) {
        if (needBism) slots[0] = { kind: 'bismillah' };
      } else {
        let emptyAbove = 0;
        let p = slotIdx - 1;
        while (p >= 0 && slots[p] && slots[p].kind === 'empty') {
          emptyAbove++;
          p--;
        }
        if (emptyAbove >= 2) {
          slots[slotIdx - 2] = { kind: 'surah', sn: s3 };
          slots[slotIdx - 1] = needBism ? { kind: 'bismillah' } : { kind: 'empty' };
        } else if (emptyAbove === 1) {
          slots[slotIdx - 1] = { kind: 'surah', sn: s3 };
          if (needBism) slots.splice(slotIdx, 0, { kind: 'bismillah' });
        } else {
          const ins: PrintedRow[] = needBism
            ? [{ kind: 'surah', sn: s3 }, { kind: 'bismillah' }]
            : [{ kind: 'surah', sn: s3 }];
          slots.splice(slotIdx, 0, ...ins);
        }
      }
      break;
    }
  }

  if (pageNum > 2) {
    while (slots.length < 15) slots.push({ kind: 'empty' });
    if (trailingSn) slots[14] = { kind: 'surah', sn: trailingSn };
    if (slots.length > 15) slots.length = 15;
  }

  return { rows: slots, surahsOnPage: surahsSeen };
}

function countLineGaps(line: HTMLElement) {
  const res = { words: 0, endPre: 0, endPost: 0, rubPre: 0, rubPost: 0 };
  const ch = line.children;
  let prevReal: Element | null = null;
  for (let c = 0; c < ch.length; c++) {
    const curr = ch[c];
    if (!curr || curr.classList.contains('m-hl-band')) continue;
    if (prevReal) {
      const pEnd = prevReal.classList.contains('m-end');
      const pRub = prevReal.classList.contains('m-rub');
      const cEnd = curr.classList.contains('m-end');
      const cRub = curr.classList.contains('m-rub');
      if (pEnd && cRub) res.rubPre++;
      else if (pRub && !cEnd && !cRub) res.rubPost++;
      else if (!pEnd && !pRub && cEnd) res.endPre++;
      else if (pEnd && !cEnd && !cRub) res.endPost++;
      else if (!pEnd && !cEnd) res.words++;
    }
    prevReal = curr;
  }
  const multis = line.querySelectorAll('.m-seg.multi');
  for (let i = 0; i < multis.length; i++) {
    res.words += Math.max(0, multis[i].children.length - 1);
  }
  return res;
}

export function syncLineHighlightBands(slot: HTMLElement | null): void {
  if (!slot) return;
  const lines = slot.querySelectorAll<HTMLElement>('.mushaf-line');
  for (let li = 0; li < lines.length; li++) {
    const lineEl = lines[li];
    lineEl.querySelectorAll('.m-hl-band').forEach((b) => b.remove());
    const flow = Array.from(lineEl.querySelectorAll<HTMLElement>('.m-w, .m-end, .m-rub'));
    for (const f of flow) f.classList.remove('in-hl-band');
    if (!flow.length) continue;
    const lineRect = lineEl.getBoundingClientRect();
    if (lineRect.width <= 0) continue;

    const placeBand = (runEls: HTMLElement[], extraCls: string) => {
      if (!runEls.length) return;
      let minL = Infinity;
      let maxR = -Infinity;
      let minT = Infinity;
      let maxB = -Infinity;
      let hasWord = false;
      for (const el of runEls) {
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        if (r.left < minL) minL = r.left;
        if (r.right > maxR) maxR = r.right;
        if (el.classList.contains('m-w')) {
          let tVal = r.top;
          let bVal = r.bottom;
          const segParent = el.parentElement;
          if (segParent && segParent.classList.contains('m-seg')) {
            const sr = segParent.getBoundingClientRect();
            if (sr.height > 0) {
              if (sr.top < tVal) tVal = sr.top;
              if (sr.bottom > bVal) bVal = sr.bottom;
            }
          }
          if (!hasWord) {
            hasWord = true;
            minT = tVal;
            maxB = bVal;
          } else {
            if (tVal < minT) minT = tVal;
            if (bVal > maxB) maxB = bVal;
          }
        } else if (!hasWord) {
          if (r.top < minT) minT = r.top;
          if (r.bottom > maxB) maxB = r.bottom;
        }
      }
      if (!Number.isFinite(minL) || !Number.isFinite(maxR) || !Number.isFinite(minT) || !Number.isFinite(maxB)) {
        return;
      }
      const padX = 1.5;
      const band = document.createElement('span');
      band.className = 'm-hl-band ' + extraCls;
      band.setAttribute('aria-hidden', 'true');
      band.style.left = (minL - padX - lineRect.left).toFixed(2) + 'px';
      band.style.top = (minT - lineRect.top).toFixed(2) + 'px';
      band.style.width = (maxR - minL + padX * 2).toFixed(2) + 'px';
      band.style.height = Math.max(1, maxB - minT).toFixed(2) + 'px';
      lineEl.insertBefore(band, lineEl.firstChild);
      for (const el of runEls) el.classList.add('in-hl-band');
    };

    let idx = 0;
    while (idx < flow.length) {
      const cur = flow[idx];
      const ei = cur.getAttribute('data-ei');
      if (ei == null || cur.classList.contains('is-selecting')) {
        idx++;
        continue;
      }
      const run = [cur];
      let j = idx + 1;
      while (j < flow.length && flow[j].getAttribute('data-ei') === ei && !flow[j].classList.contains('is-selecting')) {
        run.push(flow[j]);
        j++;
      }
      let errCls = '';
      if (cur.classList.contains('err-h')) errCls = 'err-h';
      else if (cur.classList.contains('err-n')) errCls = 'err-n';
      else if (cur.classList.contains('err-g')) errCls = 'err-g';
      else if (cur.classList.contains('err-j')) errCls = 'err-j';
      if (errCls) {
        const hasPop = run.some((x) => x.classList.contains('pop-active'));
        placeBand(run, errCls + (hasPop ? ' pop-active' : ''));
      }
      idx = j;
    }

    let sIdx = 0;
    while (sIdx < flow.length) {
      if (!flow[sIdx].classList.contains('is-selecting')) {
        sIdx++;
        continue;
      }
      const sRun = [flow[sIdx]];
      let sj = sIdx + 1;
      while (sj < flow.length && flow[sj].classList.contains('is-selecting')) {
        sRun.push(flow[sj]);
        sj++;
      }
      placeBand(sRun, 'is-selecting is-selecting-band');
      sIdx = sj;
    }
  }
}

export function fitPageLines(slot: HTMLElement | null): void {
  if (!slot) return;
  slot.querySelectorAll('.m-hl-band').forEach((b) => b.remove());
  const sheet = slot.querySelector<HTMLElement>('.mushaf-sheet');
  const inner = slot.querySelector<HTMLElement>('.mushaf-frame-inner');
  if (!inner) return;

  const csInner = getComputedStyle(inner);
  const padL = parseFloat(csInner.paddingLeft) || 0;
  const padR = parseFloat(csInner.paddingRight) || 0;
  const padT = parseFloat(csInner.paddingTop) || 0;
  const padB = parseFloat(csInner.paddingBottom) || 0;
  const csSheet = sheet ? getComputedStyle(sheet) : null;
  const isScrollMode = Boolean(csSheet && (csSheet.overflowY === 'auto' || csSheet.overflowY === 'scroll'));
  const isOpening = Boolean(sheet && sheet.classList.contains('opening-spread'));
  const availW = Math.floor(inner.clientWidth - padL - padR - 2);
  if (availW <= 20) return;

  const rowCount = isOpening ? 11 : 15;
  const rowH = isScrollMode ? 56 : (inner.clientHeight - padT - padB) / rowCount;
  const maxFontByRow = rowH > 0 ? rowH * 0.68 : 28;
  const probePx = isScrollMode ? 42 : Math.min(isOpening ? 26 : 30, maxFontByRow);

  const lines = slot.querySelectorAll<HTMLElement>('.mushaf-line');
  const n = lines.length;
  let pageFitPx = probePx;

  if (n > 0) {
    const baseGapRatio = isOpening ? 0.095 : 0.075;
    for (let i = 0; i < n; i++) {
      lines[i].style.removeProperty('--m-line-gap');
      lines[i].style.removeProperty('--m-end-gap-pre');
      lines[i].style.removeProperty('--m-end-gap-post');
      lines[i].style.removeProperty('--m-rub-gap-pre');
      lines[i].style.removeProperty('--m-rub-gap-post');
      lines[i].style.fontSize = probePx.toFixed(2) + 'px';
      lines[i].style.width = 'max-content';
    }

    const natWidths: number[] = [];
    const gaps = [];
    for (let j = 0; j < n; j++) {
      natWidths.push(lines[j].getBoundingClientRect().width);
      gaps.push(countLineGaps(lines[j]));
    }

    const sortedW = natWidths.slice().sort((a, b) => b - a);
    const maxNaturalW = sortedW[0] || 0;
    const fitAllPx =
      maxNaturalW > availW && maxNaturalW > 0
        ? Math.max(10.5, probePx * (availW / maxNaturalW) * 0.99)
        : probePx;

    pageFitPx = fitAllPx;
    if (n >= 5 && sortedW[1] > 0 && maxNaturalW > sortedW[1] * 1.06) {
      const fitRestPx =
        sortedW[1] > availW ? Math.max(10.5, probePx * (availW / sortedW[1]) * 0.99) : probePx;
      pageFitPx = Math.min(fitRestPx, fitAllPx * 1.12, probePx);
    }

    for (let k = 0; k < n; k++) {
      lines[k].style.fontSize = pageFitPx.toFixed(2) + 'px';
      lines[k].style.width = 'max-content';
    }

    const fittedW: number[] = [];
    for (let m = 0; m < n; m++) fittedW.push(lines[m].getBoundingClientRect().width);

    const linePxList: number[] = [];
    const baseEndPre = 0.065 * pageFitPx;
    const baseEndPost = 0.115 * pageFitPx;
    const baseRubPre = 0.26 * pageFitPx;
    const baseRubPost = 0.18 * pageFitPx;
    const minEndPre = 0.032 * pageFitPx;
    const minEndPost = 0.06 * pageFitPx;
    const minRubPre = 0.165 * pageFitPx;
    const minRubPost = 0.105 * pageFitPx;

    for (let r = 0; r < n; r++) {
      const wCur = fittedW[r];
      const g = gaps[r];
      const gTotal = g.words + g.endPre + g.endPost + g.rubPre + g.rubPost;
      let curPx = pageFitPx;
      const baseGapPx = baseGapRatio * pageFitPx;
      const minGapPx = 0.028 * pageFitPx;

      if (wCur > availW) {
        const over = wCur - availW + 1;
        const saveWords = g.words * Math.max(0, baseGapPx - minGapPx);
        const saveEndPre = g.endPre * Math.max(0, baseEndPre - minEndPre);
        const saveEndPost = g.endPost * Math.max(0, baseEndPost - minEndPost);
        const saveRubPre = g.rubPre * Math.max(0, baseRubPre - minRubPre);
        const saveRubPost = g.rubPost * Math.max(0, baseRubPost - minRubPost);
        const maxSave = saveWords + saveEndPre + saveEndPost + saveRubPre + saveRubPost;

        if (gTotal > 0 && over <= maxSave) {
          const kTight = over / maxSave;
          if (g.words > 0) lines[r].style.setProperty('--m-line-gap', (baseGapPx - (baseGapPx - minGapPx) * kTight).toFixed(2) + 'px');
          if (g.endPre > 0) lines[r].style.setProperty('--m-end-gap-pre', (baseEndPre - (baseEndPre - minEndPre) * kTight).toFixed(2) + 'px');
          if (g.endPost > 0) lines[r].style.setProperty('--m-end-gap-post', (baseEndPost - (baseEndPost - minEndPost) * kTight).toFixed(2) + 'px');
          if (g.rubPre > 0) lines[r].style.setProperty('--m-rub-gap-pre', (baseRubPre - (baseRubPre - minRubPre) * kTight).toFixed(2) + 'px');
          if (g.rubPost > 0) lines[r].style.setProperty('--m-rub-gap-post', (baseRubPost - (baseRubPost - minRubPost) * kTight).toFixed(2) + 'px');
        } else {
          if (g.words > 0) lines[r].style.setProperty('--m-line-gap', minGapPx.toFixed(2) + 'px');
          if (g.endPre > 0) lines[r].style.setProperty('--m-end-gap-pre', minEndPre.toFixed(2) + 'px');
          if (g.endPost > 0) lines[r].style.setProperty('--m-end-gap-post', minEndPost.toFixed(2) + 'px');
          if (g.rubPre > 0) lines[r].style.setProperty('--m-rub-gap-pre', minRubPre.toFixed(2) + 'px');
          if (g.rubPost > 0) lines[r].style.setProperty('--m-rub-gap-post', minRubPost.toFixed(2) + 'px');
          const effW = Math.max(10, wCur - maxSave);
          curPx = Math.max(10, pageFitPx * (availW / effW) * 0.992);
          lines[r].style.fontSize = curPx.toFixed(2) + 'px';
        }
      } else if (!isOpening && !lines[r].hasAttribute('data-surah-end') && wCur >= availW * 0.68 && wCur < availW - 1.5 && gTotal > 0) {
        let rem = availW - wCur;
        const tiers = [];
        if (g.words > 0) tiers.push({ prop: '--m-line-gap', cnt: g.words, base: baseGapPx, w: 1.0, capAdd: 0.32 * pageFitPx, add: 0 });
        if (g.endPre > 0) tiers.push({ prop: '--m-end-gap-pre', cnt: g.endPre, base: baseEndPre, w: 0.55, capAdd: 0.175 * pageFitPx, add: 0 });
        if (g.endPost > 0) tiers.push({ prop: '--m-end-gap-post', cnt: g.endPost, base: baseEndPost, w: 0.95, capAdd: 0.205 * pageFitPx, add: 0 });
        if (g.rubPre > 0) tiers.push({ prop: '--m-rub-gap-pre', cnt: g.rubPre, base: baseRubPre, w: 0.5, capAdd: 0.12 * pageFitPx, add: 0 });
        if (g.rubPost > 0) tiers.push({ prop: '--m-rub-gap-post', cnt: g.rubPost, base: baseRubPost, w: 0.65, capAdd: 0.16 * pageFitPx, add: 0 });

        for (let iter = 0; iter < 5 && rem > 0.25; iter++) {
          let weightSum = 0;
          for (const ti of tiers) {
            if (ti.add < ti.capAdd - 0.01) weightSum += ti.cnt * ti.w;
          }
          if (weightSum <= 0) break;
          let used = 0;
          for (const tr of tiers) {
            if (tr.add >= tr.capAdd - 0.01) continue;
            const give = Math.min((rem * tr.w) / weightSum, tr.capAdd - tr.add);
            tr.add += give;
            used += give * tr.cnt;
          }
          if (used <= 0.05) break;
          rem -= used;
        }
        for (const tkItem of tiers) {
          if (tkItem.add > 0.05) {
            lines[r].style.setProperty(tkItem.prop, (tkItem.base + tkItem.add).toFixed(2) + 'px');
          }
        }
      }
      linePxList.push(curPx);
    }

    const finalW = Array.from(lines).map((ln) => ln.getBoundingClientRect().width);
    for (let t = 0; t < n; t++) {
      if (finalW[t] > availW + 0.25 && finalW[t] > 0) {
        const safePx = Math.max(9.5, linePxList[t] * ((availW - 0.5) / finalW[t]));
        lines[t].style.fontSize = safePx.toFixed(2) + 'px';
      }
      lines[t].style.width = '';
    }
  }

  const bismTargetFs = isOpening
    ? Math.min(22, Math.max(13, pageFitPx * 0.82))
    : isScrollMode
      ? Math.min(30, Math.max(16, pageFitPx * 0.82))
      : Math.min(rowH > 0 ? rowH * 0.54 : 21, Math.max(12.5, pageFitPx * 0.82));
  slot.querySelectorAll<HTMLElement>('.mushaf-bismillah-glyph').forEach((bSpan) => {
    bSpan.style.fontSize = bismTargetFs.toFixed(2) + 'px';
    const bMaxW = availW * (isOpening ? 0.84 : 0.78);
    const bRect = bSpan.getBoundingClientRect();
    if (bMaxW > 20 && bRect.width > bMaxW) {
      bSpan.style.fontSize = Math.max(11, bismTargetFs * (bMaxW / bRect.width) * 0.98).toFixed(2) + 'px';
    }
  });

  slot.querySelectorAll<HTMLElement>('.mushaf-surah-banner').forEach((bEl) => {
    const tEl = bEl.querySelector<HTMLElement>('.mushaf-surah-title');
    if (!tEl) return;
    tEl.style.fontSize = '';
    const bAvailW = Math.floor(bEl.clientWidth * 0.53);
    const bAvailH = Math.floor(bEl.clientHeight * 0.77);
    const curTs = parseFloat(getComputedStyle(tEl).fontSize) || 26;
    let targetTs = curTs;
    const tW = tEl.scrollWidth;
    if (bAvailW > 20 && tW > bAvailW) targetTs = Math.min(targetTs, curTs * (bAvailW / tW) * 0.95);
    if (bAvailH > 12) targetTs = Math.min(targetTs, bAvailH * 1.14);
    if (targetTs < curTs - 0.2) tEl.style.fontSize = Math.max(14, targetTs).toFixed(1) + 'px';
  });

  syncLineHighlightBands(slot);
}

declare const SURAHS: { name: string; ayahs: number }[] | undefined;
