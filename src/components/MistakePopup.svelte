<script lang="ts">
  import type { MistakeType } from '../lib/types';

  interface Props {
    open: boolean;
    left: number;
    top: number;
    selectedType: MistakeType | null;
    onSelect: (type: MistakeType) => void;
  }

  let { open, left, top, selectedType, onSelect }: Props = $props();

  const colors: { type: MistakeType; label: string }[] = [
    { type: 'h', label: 'خطأ حفظ' },
    { type: 'n', label: 'تنبيه' },
    { type: 'j', label: 'خطأ تجويد' },
    { type: 'g', label: 'خطأ سابق تمّ تصحيحه' },
  ];
</script>

<div
  class="mushaf-mistake-pop"
  class:on={open}
  style:left={`${left}px`}
  style:top={`${top}px`}
  role="group"
  aria-label="نوع الخطأ"
>
  {#each colors as item}
    <button
      type="button"
      class={`mushaf-color-circle ${item.type}`}
      class:is-selected={selectedType === item.type}
      aria-label={item.label}
      onclick={(e) => {
        e.stopPropagation();
        onSelect(item.type);
      }}
    ></button>
  {/each}
</div>
