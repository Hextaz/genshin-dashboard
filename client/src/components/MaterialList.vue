<script setup>
import { getIconUrl } from '../api.js';

defineProps({
  groups: { type: Array, required: true },
  compact: { type: Boolean, default: false }
});

const emit = defineEmits(['update-owned']);

const RARITY_COLORS = { 1: '#8F97AA', 2: '#6FCF97', 3: '#4FB2FF', 4: '#B98CFF', 5: '#F3C552' };
const fmt = (n) => Number(n).toLocaleString('fr-FR');

function onOwnedChange(item, event) {
  const value = Number(event.target.value);
  if (!Number.isInteger(value) || value < 0) {
    event.target.value = item.owned;
    return;
  }
  if (value !== item.owned) emit('update-owned', item.id, value);
}
</script>

<template>
  <div :class="['material-list', { compact }]">
    <section v-for="group in groups" :key="group.id" class="mat-group">
      <header class="mat-group-head">
        <span class="mat-group-title">{{ group.label }}</span>
        <span v-if="group.missingCount" class="mat-group-badge">{{ group.missingCount }} manquant{{ group.missingCount > 1 ? 's' : '' }}</span>
        <span v-else class="mat-group-badge ok">✓</span>
      </header>

      <div
        v-for="item in group.items"
        :key="item.id"
        :class="['mat-row', { done: item.missing === 0 }]"
      >
        <span class="mat-icon" :style="{ borderColor: RARITY_COLORS[item.rank] || '#2A3040' }">
          <img v-if="item.icon" :src="getIconUrl(item.icon)" :alt="item.name" loading="lazy" />
        </span>
        <span class="mat-name" :title="item.name">{{ item.name }}</span>
        <span class="mat-required" title="Requis">{{ fmt(item.required) }}</span>
        <input
          class="mat-owned"
          type="number"
          min="0"
          step="1"
          inputmode="numeric"
          :value="item.owned"
          :aria-label="`Quantité possédée : ${item.name}`"
          title="J'ai"
          @change="onOwnedChange(item, $event)"
        />
        <span :class="['mat-missing', { ok: item.missing === 0 }]" title="Manquant">
          {{ item.missing === 0 ? '✓' : `-${fmt(item.missing)}` }}
        </span>
      </div>
    </section>
  </div>
</template>

<style scoped>
.material-list {
  display: flex;
  flex-direction: column;
  gap: 0.85rem;
}

.mat-group {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
}

.mat-group-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 0.2rem;
  border-bottom: 1px solid #1F2430;
}

.mat-group-title {
  font-size: 0.7rem;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: #8F97AA;
}

.mat-group-badge {
  font-size: 0.68rem;
  font-weight: 700;
  color: #FF7A52;
}

.mat-group-badge.ok {
  color: #7CF0D0;
}

.mat-row {
  display: grid;
  grid-template-columns: 28px minmax(0, 1fr) auto 96px 80px;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.78rem;
}

.mat-row.done .mat-name {
  color: #6E768A;
}

.mat-icon {
  width: 28px;
  height: 28px;
  border-radius: 6px;
  border: 1px solid;
  background: #0B0D12;
  overflow: hidden;
  display: inline-flex;
}

.mat-icon img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.mat-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #E7E9EE;
}

.mat-required {
  font-family: var(--font-mono);
  color: #8F97AA;
  text-align: right;
}

.mat-owned {
  width: 100%;
  height: 26px;
  padding: 0 0.4rem;
  border-radius: 6px;
  border: 1px solid #2A3040;
  background: #0B0D12;
  color: #E7E9EE;
  font-family: var(--font-mono);
  font-size: 0.75rem;
  text-align: right;
}

.mat-owned:focus {
  outline: none;
  border-color: #7CF0D0;
}

.mat-missing {
  font-family: var(--font-mono);
  font-weight: 700;
  color: #FF7A52;
  text-align: right;
}

.mat-missing.ok {
  color: #7CF0D0;
}

.compact .mat-row {
  grid-template-columns: 24px minmax(0, 1fr) auto 84px 72px;
  font-size: 0.72rem;
}

.compact .mat-icon {
  width: 24px;
  height: 24px;
}

@media (max-width: 640px) {
  .mat-row,
  .compact .mat-row {
    grid-template-columns: 24px minmax(0, 1fr) auto 64px 52px;
    gap: 0.4rem;
  }
}
</style>
