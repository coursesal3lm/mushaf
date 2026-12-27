<script lang="ts">
  import { AR_JUZ, ar, pageOfAyah } from '../lib/layout';
  import type { JumpKind, MushafData } from '../lib/types';

  interface Props {
    kind: JumpKind | null;
    currentPage: number;
    data: MushafData | null;
    onSelectPage: (page: number) => void;
    onClose: () => void;
  }

  let { kind, currentPage, data, onSelectPage, onClose }: Props = $props();
  let listEl: HTMLDivElement | null = $state(null);

  const surahItems = $derived.by(() => {
    if (kind !== 'surah') return [];
    const meta = (typeof SURAHS !== 'undefined' ? SURAHS : window.SURAHS) || [];
    return Array.from({ length: 114 }, (_, i) => {
      const num = i + 1;
      const name = meta[i]?.name || data?.surahAr?.[i] || '';
      const page = pageOfAyah(num, 1);
      return { num, name, page };
    });
  });

  const juzItems = $derived.by(() => {
    if (kind !== 'juz') return [];
    const curJ = data?.pageJuz?.[currentPage - 1] || 1;
    return Array.from({ length: 30 }, (_, i) => {
      const j = i + 1;
      const js = typeof window.juzStart === 'function' ? window.juzStart(j) : null;
      const page = js ? pageOfAyah(js.surah, js.ayah) : 1;
      return { num: j, label: `الجزء ${AR_JUZ[j]}`, page, active: j === curJ };
    });
  });

  const title = $derived(kind === 'surah' ? 'السور' : kind === 'juz' ? 'الأجزاء' : 'الصفحات');

  $effect(() => {
    if (kind && listEl) {
      setTimeout(() => {
        try {
          listEl?.querySelector('.active')?.scrollIntoView({ block: 'center' });
        } catch {
          // ignore
        }
      }, 20);
    }
  });

  declare const SURAHS: { name: string; ayahs: number }[] | undefined;
</script>

<div
  class="mushaf-jump-modal"
  class:on={kind !== null}
  onclick={(e) => {
    if (e.target === e.currentTarget) onClose();
  }}
  role="dialog"
  aria-modal="true"
  aria-label={title}
>
  <div class="mushaf-jump-box">
    <div class="mushaf-jump-title">{title}</div>
    <div class="mushaf-jump-list" bind:this={listEl}>
      {#if kind === 'surah'}
        {#each surahItems as s}
          <button
            type="button"
            class="mushaf-jump-item"
            class:active={s.page === currentPage}
            onclick={() => onSelectPage(s.page)}
          >
            <span>{ar(s.num)}. {s.name}</span>
            <small>{ar(s.page)}</small>
          </button>
        {/each}
      {:else if kind === 'juz'}
        {#each juzItems as j}
          <button
            type="button"
            class="mushaf-jump-item"
            class:active={j.active}
            onclick={() => onSelectPage(j.page)}
          >
            <span>{j.label}</span>
            <small>{ar(j.page)}</small>
          </button>
        {/each}
      {:else if kind === 'page'}
        <div class="mushaf-jump-grid">
          {#each Array.from({ length: 604 }, (_, i) => i + 1) as p}
            <button
              type="button"
              class="mushaf-jump-page-btn"
              class:active={p === currentPage}
              onclick={() => onSelectPage(p)}
            >
              {ar(p)}
            </button>
          {/each}
        </div>
      {/if}
    </div>
  </div>
</div>
