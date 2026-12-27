<script lang="ts">
  import { onMount } from 'svelte';
  import SvgSprite from './SvgSprite.svelte';
  import MistakePopup from './MistakePopup.svelte';
  import JumpModal from './JumpModal.svelte';
  import {
    AR_JUZ,
    BISM_GLYPHS,
    ar,
    buildPrintedRows,
    escHtml,
    fitPageLines,
    mistakeWords,
    surahHeaderGlyph,
    syncLineHighlightBands,
  } from '../lib/layout';
  import { loadLastPage, loadMistakes, saveLastPage, saveMistakes } from '../lib/storage';
  import type { JumpKind, MistakeEntry, MistakeType, MushafData, WordRef } from '../lib/types';

  let data: MushafData | null = $state(null);
  let loadError = $state('');
  let currentPage = $state(1);
  let jumpKind: JumpKind | null = $state(null);
  let isRangeSelecting = $state(false);

  // Popup state
  let popOpen = $state(false);
  let popLeft = $state(180);
  let popTop = $state(180);
  let popType: MistakeType | null = $state(null);
  let popTarget: { s: number; a: number; w: number; words: WordRef[]; entryIdx: number } | null = null;

  // DOM refs
  let trackEl: HTMLDivElement | null = $state(null);
  let slotPrev: HTMLDivElement | null = $state(null);
  let slotCurr: HTMLDivElement | null = $state(null);
  let slotNext: HTMLDivElement | null = $state(null);

  let rubSet: Record<string, number> = {};
  let wordsCache: Record<number, Record<number, string[]>> = {};
  let mistakes: MistakeEntry[] = [];

  let lastWordTap = { key: '', time: 0 };
  let closedOnTarget = { key: '', time: 0 };
  let suppressDblUntil = 0;
  let suppressClickUntil = 0;

  let drag: { id: number; startX: number; startY: number; startTime: number; dx: number; locked: boolean; vertical: boolean } | null = null;
  let slideTimer: ReturnType<typeof setTimeout> | null = null;
  let slideFinalize: (() => void) | null = null;
  let lpTimer: ReturnType<typeof setTimeout> | null = null;
  let lpOrigin: { id: number; x: number; y: number; el: HTMLElement } | null = null;
  let rangeSel: { active: boolean; id: number; words: HTMLElement[]; flow: HTMLElement[]; startIdx: number; endIdx: number } | null = null;

  function getWords(sn: number, an: number): string[] {
    let byS = wordsCache[sn];
    if (!byS) {
      byS = {};
      wordsCache[sn] = byS;
    }
    if (byS[an]) return byS[an];
    const fullText = data?.surahs[sn - 1]?.[an - 1] || '';
    const arr = fullText ? fullText.split(' ') : [];
    byS[an] = arr;
    return arr;
  }

  function findMistakeInfo(sn: number, an: number, wi: number) {
    for (let i = mistakes.length - 1; i >= 0; i--) {
      const m = mistakes[i];
      const ws = mistakeWords(m);
      for (let j = 0; j < ws.length; j++) {
        if (ws[j] && ws[j].s === sn && ws[j].a === an && ws[j].w === wi) {
          return { idx: i, entry: m, words: ws };
        }
      }
    }
    return null;
  }

  function isWordInPopTarget(sn: number, an: number, wi: number): boolean {
    if (!popTarget) return false;
    if (Array.isArray(popTarget.words) && popTarget.words.length) {
      return popTarget.words.some((pw) => pw.s === sn && pw.a === an && pw.w === wi);
    }
    return popTarget.s === sn && popTarget.a === an && popTarget.w === wi;
  }

  function removeWordsFromMistakes(wordsToRemove: WordRef[]) {
    if (!wordsToRemove.length) return;
    const rmSet: Record<string, 1> = {};
    for (const rw of wordsToRemove) rmSet[`${rw.s}:${rw.a}:${rw.w}`] = 1;
    for (let i = mistakes.length - 1; i >= 0; i--) {
      const m = mistakes[i];
      const ws = mistakeWords(m);
      const kept = ws.filter((w) => !rmSet[`${w.s}:${w.a}:${w.w}`]);
      if (kept.length === 0) {
        mistakes.splice(i, 1);
      } else if (kept.length < ws.length) {
        mistakes[i] = kept.length === 1 ? { s: kept[0].s, a: kept[0].a, w: kept[0].w, t: m.t || 'h' } : { words: kept, t: m.t || 'h' };
      }
    }
  }

  function applyTrackOffset(dx: number, animate: boolean) {
    if (!trackEl || !slotCurr || !slotPrev || !slotNext) return;
    const W = trackEl.clientWidth || window.innerWidth || 360;
    const tr = animate ? 'transform 220ms cubic-bezier(.22,.61,.36,1)' : 'none';
    slotPrev.style.transition = tr;
    slotCurr.style.transition = tr;
    slotNext.style.transition = tr;
    slotPrev.style.transform = `translate3d(${W + dx}px, 0, 0)`;
    slotCurr.style.transform = `translate3d(${dx}px, 0, 0)`;
    slotNext.style.transform = `translate3d(${-W + dx}px, 0, 0)`;
  }

  function commitPendingSlide() {
    if (slideTimer) {
      clearTimeout(slideTimer);
      slideTimer = null;
    }
    if (slideFinalize) {
      const fn = slideFinalize;
      slideFinalize = null;
      fn();
    }
  }

  function renderSlot(slot: HTMLDivElement | null, pageNum: number, force = false) {
    if (!slot || !data) return;
    if (pageNum < 1 || pageNum > 604) {
      slot.innerHTML = '';
      slot.removeAttribute('data-page');
      return;
    }
    if (!force && slot.getAttribute('data-page') === String(pageNum)) return;

    const pd = typeof window.getPageData === 'function' ? window.getPageData() : [];
    const pg = pd[pageNum - 1];
    if (!pg) return;

    const surahsMeta = (typeof SURAHS !== 'undefined' ? SURAHS : window.SURAHS) || [];
    const { rows, surahsOnPage } = buildPrintedRows(pg, pageNum, pd, data, getWords);

    let hdrSn: number | null = surahsOnPage.length ? surahsOnPage[0] : null;
    if (!hdrSn) {
      for (const r of rows) {
        if (r.kind === 'surah') {
          hdrSn = r.sn;
          break;
        }
      }
    }
    const hdrRawName = hdrSn ? surahsMeta[hdrSn - 1]?.name || data.surahAr?.[hdrSn - 1] || '' : '';
    const surahNamesHdr = hdrRawName ? `سورة ${hdrRawName}` : '';
    const surahHeadGlyph = hdrSn ? surahHeaderGlyph(hdrSn) : '';

    const juzNum = data.pageJuz?.[pageNum - 1] || 1;
    const juzText = `الجزء ${AR_JUZ[juzNum] || ar(juzNum)}`;
    const isOpening = pageNum === 1 || pageNum === 2;
    const isOdd = pageNum % 2 === 1;
    const footSideCls = isOdd ? 'is-odd' : 'is-even';

    const surahBannerHtml = (sn: number) => {
      const sName = data?.surahAr?.[sn - 1] || surahsMeta[sn - 1]?.name || '';
      const sGlyph = surahHeaderGlyph(sn);
      return `<div class="mushaf-surah-banner" aria-label="سورة ${escHtml(sName)}"><svg class="mushaf-surah-frame-svg" viewBox="0 0 1040.5 118.5" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><use href="#m-surah-frame"/></svg><span class="mushaf-surah-title">${sGlyph}</span></div>`;
    };

    let rowsHtml = '';
    for (const row of rows) {
      if (row.kind === 'surah') {
        rowsHtml += surahBannerHtml(row.sn);
      } else if (row.kind === 'bismillah') {
        rowsHtml += `<div class="mushaf-bismillah" aria-label="بسم الله الرحمن الرحيم"><span class="mushaf-bismillah-glyph">${BISM_GLYPHS}</span></div>`;
      } else if (row.kind === 'empty') {
        rowsHtml += '<div class="mushaf-empty-row" aria-hidden="true"></div>';
      } else {
        let segsHtml = '';
        for (const seg of row.segs) {
          let segWordCount = 0;
          let segInner = '';
          if (seg.wStart === 0 && rubSet[`${seg.sn}:${seg.an}`]) {
            segsHtml += '<span class="m-rub">۞</span>';
          }
          for (let wi = seg.wStart; wi <= seg.wEnd; wi++) {
            if (wi < 0 || wi >= seg.words.length) continue;
            segWordCount++;
            const mInfo = findMistakeInfo(seg.sn, seg.an, wi);
            let wCls = 'm-w';
            if (mInfo) wCls += ` err-${mInfo.entry.t}`;
            if (isWordInPopTarget(seg.sn, seg.an, wi)) wCls += ' pop-active';
            const eiAttr = mInfo ? ` data-ei="${mInfo.idx}"` : '';
            segInner += `<span class="${wCls}" data-s="${seg.sn}" data-a="${seg.an}" data-w="${wi}"${eiAttr}>${escHtml(seg.words[wi])}</span>`;
          }
          if (segWordCount > 0) {
            segsHtml += `<span class="m-seg${segWordCount > 1 ? ' multi' : ''}">${segInner}</span>`;
          }
          if (seg.hasEnd) {
            const digCls = seg.an >= 100 ? ' m-end-3' : seg.an >= 10 ? ' m-end-2' : '';
            segsHtml += `<span class="m-end${digCls}" data-s="${seg.sn}" data-a="${seg.an}"><svg class="m-end-svg" viewBox="0 0 65.877 92.563" aria-hidden="true"><use href="#m-ayah-frame"/></svg><span class="m-end-num">${ar(seg.an)}</span></span>`;
          }
        }
        const isEndLine = Boolean(row.segs.length && row.segs[row.segs.length - 1].isSurahEnd);
        rowsHtml += `<div class="mushaf-line"${isEndLine ? ' data-surah-end="1"' : ''}>${segsHtml}</div>`;
      }
    }

    const surahHeadBtn = `<button type="button" class="m-head-surah" data-jump-type="surah" aria-label="${escHtml(surahNamesHdr)}">${surahHeadGlyph}</button>`;
    const juzHeadBtn = `<button type="button" class="m-head-juz" data-jump-type="juz">${escHtml(juzText)}</button>`;
    const headInnerHtml = isOdd ? surahHeadBtn + juzHeadBtn : juzHeadBtn + surahHeadBtn;

    slot.innerHTML =
      `<div class="mushaf-sheet${isOpening ? ' opening-spread' : ''}">` +
        `<div class="mushaf-page-head">${headInnerHtml}</div>` +
        `<div class="mushaf-frame"><div class="mushaf-frame-inner">${rowsHtml}</div></div>` +
        `<div class="mushaf-page-foot ${footSideCls}">` +
          `<button type="button" class="mushaf-page-num-badge" data-jump-type="page" aria-label="صفحة ${ar(pageNum)}">` +
            `<svg class="mushaf-page-frame-svg" viewBox="0 0 180.439 51.939" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><use href="#m-page-frame"/></svg>` +
            `<span class="mushaf-page-num-text">${ar(pageNum)}</span>` +
          `</button>` +
        `</div>` +
      `</div>`;
    slot.setAttribute('data-page', String(pageNum));

    // Extend mistake highlight across ayah/rub markers inside a multi-word mistake
    try {
      const flow = slot.querySelectorAll<HTMLElement>('.mushaf-frame-inner .m-w, .mushaf-frame-inner .m-end, .mushaf-frame-inner .m-rub');
      const spansMap: Record<string, { first: number; last: number; t: MistakeType | null; pop: boolean }> = {};
      for (let fi = 0; fi < flow.length; fi++) {
        const fel = flow[fi];
        if (!fel.classList.contains('m-w')) continue;
        const ei = fel.getAttribute('data-ei');
        if (ei == null) continue;
        if (!spansMap[ei]) {
          let mT: MistakeType | null = null;
          if (fel.classList.contains('err-h')) mT = 'h';
          else if (fel.classList.contains('err-n')) mT = 'n';
          else if (fel.classList.contains('err-g')) mT = 'g';
          else if (fel.classList.contains('err-j')) mT = 'j';
          spansMap[ei] = { first: fi, last: fi, t: mT, pop: fel.classList.contains('pop-active') };
        } else {
          spansMap[ei].last = fi;
          if (fel.classList.contains('pop-active')) spansMap[ei].pop = true;
        }
      }
      for (const sk in spansMap) {
        const sp = spansMap[sk];
        if (sp.first >= sp.last || !sp.t) continue;
        for (let ki = sp.first + 1; ki < sp.last; ki++) {
          const midEl = flow[ki];
          if (midEl.classList.contains('m-end') || midEl.classList.contains('m-rub')) {
            midEl.classList.add(`err-${sp.t}`);
            midEl.setAttribute('data-ei', sk);
            if (sp.pop) midEl.classList.add('pop-active');
          }
        }
      }
    } catch {
      // ignore
    }

    fitPageLines(slot);
  }

  function rerenderVisiblePages() {
    if (!data || !slotCurr) return;
    const p = currentPage;
    renderSlot(slotCurr, p, true);
    requestAnimationFrame(() => {
      if (currentPage !== p) return;
      renderSlot(slotPrev, p - 1, true);
      renderSlot(slotNext, p + 1, true);
    });
  }

  function resetSlotScroll(slot: HTMLDivElement | null) {
    const sh = slot?.querySelector<HTMLElement>('.mushaf-sheet');
    if (sh) sh.scrollTop = 0;
  }

  function refitVisibleSlots() {
    fitPageLines(slotCurr);
    fitPageLines(slotPrev);
    fitPageLines(slotNext);
  }

  function hideMistakePop() {
    const had = Boolean(popTarget);
    popTarget = null;
    popOpen = false;
    popType = null;
    if (had) rerenderVisiblePages();
  }

  function jumpToPage(pageNum: number, force = false) {
    commitPendingSlide();
    const clamped = Math.max(1, Math.min(604, pageNum || 1));
    currentPage = clamped;
    saveLastPage(clamped);
    hideMistakePop();
    applyTrackOffset(0, false);
    renderSlot(slotCurr, clamped, force);
    resetSlotScroll(slotCurr);
    requestAnimationFrame(() => {
      if (currentPage !== clamped) return;
      renderSlot(slotPrev, clamped - 1, force);
      renderSlot(slotNext, clamped + 1, force);
      resetSlotScroll(slotPrev);
      resetSlotScroll(slotNext);
    });
  }

  function slideStep(step: -1 | 0 | 1) {
    commitPendingSlide();
    const W = trackEl?.clientWidth || window.innerWidth || 360;
    const targetDx = step === 1 ? W : step === -1 ? -W : 0;
    applyTrackOffset(targetDx, true);

    const finalize = () => {
      slideTimer = null;
      slideFinalize = null;
      if (step === 1 && currentPage < 604) {
        currentPage += 1;
        saveLastPage(currentPage);
        const oldPrev = slotPrev;
        slotPrev = slotCurr;
        slotCurr = slotNext;
        slotNext = oldPrev;
        slotPrev?.setAttribute('data-role', 'prev');
        slotCurr?.setAttribute('data-role', 'curr');
        slotNext?.setAttribute('data-role', 'next');
        applyTrackOffset(0, false);
        resetSlotScroll(slotCurr);
        const np = currentPage + 1;
        requestAnimationFrame(() => renderSlot(slotNext, np, false));
      } else if (step === -1 && currentPage > 1) {
        currentPage -= 1;
        saveLastPage(currentPage);
        const oldNext = slotNext;
        slotNext = slotCurr;
        slotCurr = slotPrev;
        slotPrev = oldNext;
        slotPrev?.setAttribute('data-role', 'prev');
        slotCurr?.setAttribute('data-role', 'curr');
        slotNext?.setAttribute('data-role', 'next');
        applyTrackOffset(0, false);
        resetSlotScroll(slotCurr);
        const pp = currentPage - 1;
        requestAnimationFrame(() => renderSlot(slotPrev, pp, false));
      } else {
        applyTrackOffset(0, false);
      }
    };

    slideFinalize = finalize;
    slideTimer = setTimeout(finalize, 225);
  }

  function positionAndOpenPop(anchorW: WordRef, fallbackEl: HTMLElement | null, curType: MistakeType) {
    const fresh = slotCurr?.querySelector<HTMLElement>(`.m-w[data-s="${anchorW.s}"][data-a="${anchorW.a}"][data-w="${anchorW.w}"]`);
    const targetEl = fresh || fallbackEl;
    if (targetEl) {
      const rect = targetEl.getBoundingClientRect();
      const vw = window.innerWidth || document.documentElement.clientWidth || 360;
      popLeft = Math.max(88, Math.min(vw - 88, rect.left + rect.width / 2));
      let top = rect.top - 10;
      if (top < 84) top = rect.bottom + 54;
      popTop = top;
    }
    popType = curType;
    popOpen = true;
  }

  function showMistakePop(wordEl: HTMLElement, sn: number, an: number, wi: number) {
    const existing = findMistakeInfo(sn, an, wi);
    let curType: MistakeType | null = existing ? existing.entry.t : null;
    const targetWords = existing ? existing.words : [{ s: sn, a: an, w: wi }];
    let entryIdx = existing ? existing.idx : -1;

    if (!curType) {
      mistakes.push({ s: sn, a: an, w: wi, t: 'h' });
      curType = 'h';
      entryIdx = mistakes.length - 1;
      saveMistakes(mistakes);
    }

    popTarget = { s: sn, a: an, w: wi, words: targetWords, entryIdx };
    rerenderVisiblePages();
    positionAndOpenPop({ s: sn, a: an, w: wi }, wordEl, curType);
  }

  function commitRangeMistakeSelection(selectedWords: WordRef[], anchorWord: WordRef, anchorEl: HTMLElement | null) {
    if (!selectedWords.length) return;
    let firstType: MistakeType = 'h';
    if (selectedWords.length === 1) {
      const ex1 = findMistakeInfo(selectedWords[0].s, selectedWords[0].a, selectedWords[0].w);
      if (ex1 && ex1.words.length === 1 && ex1.entry.t) firstType = ex1.entry.t;
    }
    removeWordsFromMistakes(selectedWords);
    if (selectedWords.length === 1) {
      mistakes.push({ ...selectedWords[0], t: firstType });
    } else {
      mistakes.push({ words: selectedWords.map((x) => ({ ...x })), t: firstType });
    }
    saveMistakes(mistakes);
    popTarget = { ...anchorWord, words: selectedWords, entryIdx: mistakes.length - 1 };
    rerenderVisiblePages();
    positionAndOpenPop(anchorWord, anchorEl, firstType);
  }

  function clearWordMistake(sn: number, an: number, wi: number) {
    const info = findMistakeInfo(sn, an, wi);
    if (info && info.idx >= 0 && info.idx < mistakes.length) {
      mistakes.splice(info.idx, 1);
    } else {
      removeWordsFromMistakes([{ s: sn, a: an, w: wi }]);
    }
    saveMistakes(mistakes);
    popTarget = null;
    popOpen = false;
    popType = null;
    rerenderVisiblePages();
  }

  function applyWordMistake(mType: MistakeType) {
    if (!popTarget) return;
    const tgt = popTarget;
    const info =
      tgt.entryIdx >= 0 && tgt.entryIdx < mistakes.length
        ? { idx: tgt.entryIdx, entry: mistakes[tgt.entryIdx] }
        : findMistakeInfo(tgt.s, tgt.a, tgt.w);
    const curType = info ? info.entry.t : null;

    if (curType === mType) {
      if (info && info.idx >= 0 && info.idx < mistakes.length) mistakes.splice(info.idx, 1);
    } else if (info?.entry) {
      info.entry.t = mType;
    } else if (tgt.words.length > 1) {
      removeWordsFromMistakes(tgt.words);
      mistakes.push({ words: tgt.words.map((x) => ({ ...x })), t: mType });
    } else {
      removeWordsFromMistakes([{ s: tgt.s, a: tgt.a, w: tgt.w }]);
      mistakes.push({ s: tgt.s, a: tgt.a, w: tgt.w, t: mType });
    }

    saveMistakes(mistakes);
    popTarget = null;
    popOpen = false;
    popType = null;
    rerenderVisiblePages();
  }

  function clearLongPress() {
    if (lpTimer) {
      clearTimeout(lpTimer);
      lpTimer = null;
    }
    lpOrigin = null;
  }

  function clearRangePreview() {
    if (rangeSel?.flow) {
      for (const el of rangeSel.flow) el.classList.remove('is-selecting');
    }
    rangeSel = null;
    isRangeSelecting = false;
    syncLineHighlightBands(slotCurr);
  }

  function paintRangePreview() {
    if (!rangeSel) return;
    const loIdx = Math.min(rangeSel.startIdx, rangeSel.endIdx);
    const hiIdx = Math.max(rangeSel.startIdx, rangeSel.endIdx);
    let fLo = rangeSel.flow.indexOf(rangeSel.words[loIdx]);
    let fHi = rangeSel.flow.indexOf(rangeSel.words[hiIdx]);
    if (fLo < 0 || fHi < 0) return;
    if (fLo > fHi) [fLo, fHi] = [fHi, fLo];
    rangeSel.flow.forEach((el, fi) => el.classList.toggle('is-selecting', fi >= fLo && fi <= fHi));
    syncLineHighlightBands(slotCurr);
  }

  function hitTestWordIndex(words: HTMLElement[], clientX: number, clientY: number): number {
    if (!words.length) return -1;
    const direct = document.elementFromPoint(clientX, clientY);
    if (direct) {
      if (direct.closest('.mushaf-surah-banner, .mushaf-bismillah')) return -1;
      const wDirect = direct.closest<HTMLElement>('.m-w');
      if (wDirect) {
        const di = words.indexOf(wDirect);
        if (di !== -1) return di;
      }
    }
    let bestSameRow = -1;
    let bestSameRowDx = Infinity;
    let bestNear = -1;
    let bestNearDist = Infinity;
    const inFrame = Boolean(direct?.closest('.mushaf-frame-inner'));
    words.forEach((w, i) => {
      const r = w.getBoundingClientRect();
      if (r.width <= 0) return;
      const dx = clientX < r.left ? r.left - clientX : clientX > r.right ? clientX - r.right : 0;
      if (clientY >= r.top - 6 && clientY <= r.bottom + 6) {
        if (dx < bestSameRowDx) {
          bestSameRowDx = dx;
          bestSameRow = i;
        }
      } else if (inFrame) {
        const dy = clientY < r.top ? r.top - clientY : clientY > r.bottom ? clientY - r.bottom : 0;
        if (dy <= 26) {
          const dScore = dy * 4 + dx;
          if (dScore < bestNearDist) {
            bestNearDist = dScore;
            bestNear = i;
          }
        }
      }
    });
    return bestSameRow !== -1 ? bestSameRow : bestNear;
  }

  function handlePointerDown(e: PointerEvent) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if ((e.target as HTMLElement)?.closest('.mushaf-mistake-pop, .mushaf-jump-modal')) return;
    commitPendingSlide();
    clearLongPress();
    clearRangePreview();

    drag = { id: e.pointerId, startX: e.clientX, startY: e.clientY, startTime: Date.now(), dx: 0, locked: false, vertical: false };

    const wEl = (e.target as HTMLElement)?.closest<HTMLElement>('.m-w');
    if (wEl && slotCurr?.contains(wEl)) {
      const pid = e.pointerId;
      lpOrigin = { id: pid, x: e.clientX, y: e.clientY, el: wEl };
      lpTimer = setTimeout(() => {
        lpTimer = null;
        if (!lpOrigin || lpOrigin.id !== pid || drag?.locked) return;
        const frameInner = slotCurr?.querySelector<HTMLElement>('.mushaf-frame-inner');
        if (!frameInner) return;
        const words = Array.from(frameInner.querySelectorAll<HTMLElement>('.m-w'));
        const flow = Array.from(frameInner.querySelectorAll<HTMLElement>('.m-w, .m-end, .m-rub'));
        const sIdx = words.indexOf(lpOrigin.el);
        if (sIdx === -1) return;

        drag = null;
        lastWordTap = { key: '', time: 0 };
        closedOnTarget = { key: '', time: 0 };
        hideMistakePop();
        try { navigator.vibrate?.(18); } catch { /* ignore */ }
        try { trackEl?.setPointerCapture?.(pid); } catch { /* ignore */ }

        rangeSel = { active: true, id: pid, words, flow, startIdx: sIdx, endIdx: sIdx };
        isRangeSelecting = true;
        paintRangePreview();
      }, 380);
    }
  }

  function handlePointerMove(e: PointerEvent) {
    if (rangeSel?.active && e.pointerId === rangeSel.id) {
      if (e.cancelable) e.preventDefault();
      const hit = hitTestWordIndex(rangeSel.words, e.clientX, e.clientY);
      if (hit !== -1 && hit !== rangeSel.endIdx) {
        rangeSel.endIdx = hit;
        paintRangePreview();
      }
      return;
    }
    if (lpOrigin && e.pointerId === lpOrigin.id) {
      if (Math.hypot(e.clientX - lpOrigin.x, e.clientY - lpOrigin.y) > 8) clearLongPress();
    }
    if (!drag || e.pointerId !== drag.id) return;
    let dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.locked && !drag.vertical) {
      const curSheet = slotCurr?.querySelector<HTMLElement>('.mushaf-sheet');
      const isVertScrollable = Boolean(curSheet && curSheet.scrollHeight > curSheet.clientHeight + 4);
      if (isVertScrollable) {
        if (Math.abs(dy) > 7 && Math.abs(dy) >= Math.abs(dx) * 0.85) { drag.vertical = true; return; }
        if (Math.abs(dx) > 16 && Math.abs(dx) > Math.abs(dy) * 1.45) { clearLongPress(); drag.locked = true; hideMistakePop(); }
      } else {
        if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx) * 1.15) { drag.vertical = true; return; }
        if (Math.abs(dx) > 8 && Math.abs(dx) >= Math.abs(dy)) { clearLongPress(); drag.locked = true; hideMistakePop(); }
      }
    }
    if (drag.locked) {
      if ((dx > 0 && currentPage >= 604) || (dx < 0 && currentPage <= 1)) dx *= 0.22;
      drag.dx = dx;
      applyTrackOffset(dx, false);
    }
  }

  function finishDrag(e: PointerEvent) {
    if (lpOrigin && e.pointerId === lpOrigin.id) clearLongPress();
    if (rangeSel?.active && e.pointerId === rangeSel.id) {
      const sel = rangeSel;
      const loIdx = Math.min(sel.startIdx, sel.endIdx);
      const hiIdx = Math.max(sel.startIdx, sel.endIdx);
      const selectedEls = sel.words.slice(loIdx, hiIdx + 1);
      const anchorEl = sel.words[sel.endIdx] || selectedEls[selectedEls.length - 1];
      clearRangePreview();
      try { trackEl?.releasePointerCapture?.(e.pointerId); } catch { /* ignore */ }
      suppressClickUntil = Date.now() + 340;
      suppressDblUntil = Date.now() + 340;
      if (e.type === 'pointerup' && selectedEls.length) {
        const selectedWords = selectedEls.map((el) => ({
          s: parseInt(el.getAttribute('data-s') || '1', 10),
          a: parseInt(el.getAttribute('data-a') || '1', 10),
          w: parseInt(el.getAttribute('data-w') || '0', 10),
        }));
        const anchorWord = anchorEl
          ? {
              s: parseInt(anchorEl.getAttribute('data-s') || '1', 10),
              a: parseInt(anchorEl.getAttribute('data-a') || '1', 10),
              w: parseInt(anchorEl.getAttribute('data-w') || '0', 10),
            }
          : selectedWords[selectedWords.length - 1];
        commitRangeMistakeSelection(selectedWords, anchorWord, anchorEl);
      }
      return;
    }
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    if (!d.locked) return;
    suppressClickUntil = Date.now() + 140;
    const dt = Math.max(16, Date.now() - d.startTime);
    const vx = d.dx / dt;
    const W = trackEl?.clientWidth || 360;
    if ((d.dx > W * 0.18 || vx > 0.34) && currentPage < 604) slideStep(1);
    else if ((d.dx < -W * 0.18 || vx < -0.34) && currentPage > 1) slideStep(-1);
    else slideStep(0);
  }

  function handleTrackClick(e: MouseEvent) {
    if (Date.now() < suppressClickUntil) return;
    const target = e.target as HTMLElement;
    const wEl = target?.closest<HTMLElement>('.m-w');

    if (popTarget) {
      const curPopKey = `${popTarget.s}:${popTarget.a}:${popTarget.w}`;
      if (wEl) {
        const cs = parseInt(wEl.getAttribute('data-s') || '1', 10);
        const ca = parseInt(wEl.getAttribute('data-a') || '1', 10);
        const cw = parseInt(wEl.getAttribute('data-w') || '0', 10);
        const cKey = `${cs}:${ca}:${cw}`;
        const inSamePop = isWordInPopTarget(cs, ca, cw);
        closedOnTarget = { key: inSamePop ? cKey : curPopKey, time: Date.now() };
        lastWordTap = !inSamePop && cKey !== curPopKey ? { key: cKey, time: Date.now() } : { key: '', time: 0 };
      } else {
        closedOnTarget = { key: curPopKey, time: Date.now() };
      }
      hideMistakePop();
      return;
    }

    const jumpBtn = target?.closest<HTMLElement>('[data-jump-type]');
    if (jumpBtn) {
      e.stopPropagation();
      jumpKind = jumpBtn.getAttribute('data-jump-type') as JumpKind;
      return;
    }

    if (wEl) {
      const sn = parseInt(wEl.getAttribute('data-s') || '1', 10);
      const an = parseInt(wEl.getAttribute('data-a') || '1', 10);
      const wi = parseInt(wEl.getAttribute('data-w') || '0', 10);
      const key = `${sn}:${an}:${wi}`;
      const now = Date.now();
      if (closedOnTarget.key === key && now - closedOnTarget.time < 450) {
        closedOnTarget = { key: '', time: 0 };
        lastWordTap = { key: '', time: 0 };
        suppressDblUntil = now + 320;
        clearWordMistake(sn, an, wi);
        return;
      }
      if (lastWordTap.key === key && now - lastWordTap.time < 450) {
        lastWordTap = { key: '', time: 0 };
        closedOnTarget = { key: '', time: 0 };
        suppressDblUntil = now + 320;
        showMistakePop(wEl, sn, an, wi);
        return;
      }
      lastWordTap = { key, time: now };
      return;
    }

    if (closedOnTarget.key && Date.now() - closedOnTarget.time < 450 && !target?.closest('.mushaf-mistake-pop, .mushaf-jump-modal')) {
      const parts = closedOnTarget.key.split(':');
      closedOnTarget = { key: '', time: 0 };
      suppressDblUntil = Date.now() + 320;
      clearWordMistake(parseInt(parts[0], 10), parseInt(parts[1], 10), parseInt(parts[2], 10));
    }
  }

  function handleTrackDblClick(e: MouseEvent) {
    const now = Date.now();
    if (now < suppressClickUntil || now < suppressDblUntil) return;
    const wEl = (e.target as HTMLElement)?.closest<HTMLElement>('.m-w');

    if (popTarget) {
      e.preventDefault();
      lastWordTap = { key: '', time: 0 };
      closedOnTarget = { key: '', time: 0 };
      suppressDblUntil = now + 320;
      clearWordMistake(popTarget.s, popTarget.a, popTarget.w);
      return;
    }
    if (closedOnTarget.key && now - closedOnTarget.time < 450) {
      e.preventDefault();
      const parts = closedOnTarget.key.split(':');
      closedOnTarget = { key: '', time: 0 };
      lastWordTap = { key: '', time: 0 };
      suppressDblUntil = now + 320;
      clearWordMistake(parseInt(parts[0], 10), parseInt(parts[1], 10), parseInt(parts[2], 10));
      return;
    }
    if (!wEl) return;
    e.preventDefault();
    lastWordTap = { key: '', time: 0 };
    suppressDblUntil = now + 320;
    showMistakePop(
      wEl,
      parseInt(wEl.getAttribute('data-s') || '1', 10),
      parseInt(wEl.getAttribute('data-a') || '1', 10),
      parseInt(wEl.getAttribute('data-w') || '0', 10),
    );
  }

  function handleTouchMove(e: TouchEvent) {
    if (rangeSel?.active) {
      e.preventDefault();
      return;
    }
    const target = e.target as HTMLElement;
    if (target?.closest('.mushaf-jump-list')) return;
    const curSheet = slotCurr?.querySelector<HTMLElement>('.mushaf-sheet');
    if (curSheet && target?.closest('.mushaf-sheet') && curSheet.scrollHeight > curSheet.clientHeight + 2) return;
    e.preventDefault();
  }

  onMount(() => {
    const syncTheme = (mq: MediaQueryList | MediaQueryListEvent) => {
      document.documentElement.classList.toggle('dark', Boolean(mq.matches));
    };
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (mq) {
      syncTheme(mq);
      mq.addEventListener?.('change', syncTheme);
    }

    const loaded = window.__MUSHAF_DATA__ || null;
    if (!loaded) {
      loadError = 'تعذر تحميل بيانات المصحف';
      return;
    }
    data = loaded;
    rubSet = {};
    if (Array.isArray(loaded.rubAyahs)) {
      for (const k of loaded.rubAyahs) rubSet[k] = 1;
    }
    try { window.buildPageOfAyahIndex?.(); } catch { /* ignore */ }
    mistakes = loadMistakes();
    jumpToPage(loadLastPage(), true);

    if (document.fonts) {
      document.fonts.ready?.then(refitVisibleSlots).catch(() => {});
      document.fonts.addEventListener?.('loadingdone', refitVisibleSlots);
      Promise.all([
        document.fonts.load('22px UthmanicHafs_v18', '٠١٢٣٤٥٦٧٨٩ب').catch(() => {}),
        document.fonts.load('22px SurahNames').catch(() => {}),
        document.fonts.load('22px QCF4_BSML', BISM_GLYPHS).catch(() => {}),
      ]).then(refitVisibleSlots).catch(() => {});
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (jumpKind) {
        if (e.key === 'Escape') jumpKind = null;
        return;
      }
      if (e.key === 'Escape' && popTarget) {
        hideMistakePop();
        return;
      }
      if (e.key === 'ArrowLeft' && currentPage < 604) slideStep(1);
      else if (e.key === 'ArrowRight' && currentPage > 1) slideStep(-1);
    };

    const onResize = () => {
      applyTrackOffset(0, false);
      refitVisibleSlots();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onResize);

    return () => {
      mq?.removeEventListener?.('change', syncTheme);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
    };
  });

  declare const SURAHS: { name: string; ayahs: number }[] | undefined;
</script>

{#if loadError}
  <div style="padding:24px;text-align:center;font-weight:700">{loadError}</div>
{:else}
  <div
    class="mushaf-app"
    class:is-range-selecting={isRangeSelecting}
    ontouchmove={handleTouchMove}
  >
    <SvgSprite />

    <div
      class="mushaf-track"
      bind:this={trackEl}
      onpointerdown={handlePointerDown}
      onpointermove={handlePointerMove}
      onpointerup={finishDrag}
      onpointercancel={finishDrag}
      onclick={handleTrackClick}
      ondblclick={handleTrackDblClick}
      oncontextmenu={(e) => e.preventDefault()}
    >
      <div class="mushaf-page-slot" data-role="prev" bind:this={slotPrev}></div>
      <div class="mushaf-page-slot" data-role="curr" bind:this={slotCurr}></div>
      <div class="mushaf-page-slot" data-role="next" bind:this={slotNext}></div>
    </div>

    <MistakePopup
      open={popOpen}
      left={popLeft}
      top={popTop}
      selectedType={popType}
      onSelect={applyWordMistake}
    />

    <JumpModal
      kind={jumpKind}
      {currentPage}
      {data}
      onSelectPage={(p) => {
        jumpKind = null;
        jumpToPage(p, false);
      }}
      onClose={() => (jumpKind = null)}
    />
  </div>
{/if}
