<script setup>
import { ref, computed } from 'vue';
import {
  getIconUrl,
  ELEMENT_COLORS,
  ELEMENT_LABELS,
  getElementIconUrl,
  createTeam,
  updateTeam,
  deleteTeam,
  getRawCharacterId,
  matchesElementFilter,
  getEffectiveCharacterElement,
  formatTeamDps,
  computeSynergies,
  parseMainStats
} from '../api.js';

const props = defineProps({
  teams: {
    type: Array,
    default: () => []
  },
  characters: {
    type: Array,
    default: () => []
  },
  loadouts: {
    type: Array,
    default: () => []
  },
  weapons: {
    type: Array,
    default: () => []
  },
  reliquaries: {
    type: Array,
    default: () => []
  },
  ownership: {
    type: Object,
    default: () => ({})
  }
});

const emit = defineEmits(['refresh-teams']);

// Map des personnages par id numérique canonique
const charactersMap = computed(() => {
  const map = {};
  for (const c of props.characters) {
    const rawId = getRawCharacterId(c);
    if (rawId) map[rawId] = c;
  }
  return map;
});

// Map des loadouts par id
const loadoutsMap = computed(() => {
  const map = {};
  for (const l of props.loadouts) {
    map[l.id] = l;
  }
  return map;
});

// Map des armes
const weaponsMap = computed(() => {
  const map = {};
  for (const w of props.weapons) {
    const rawId = Number(w.id.replace('weapon_', ''));
    map[rawId] = w;
  }
  return map;
});

// Map des sets d'artéfacts
const relicsMap = computed(() => {
  const map = {};
  for (const r of props.reliquaries) {
    const rawId = Number(r.id.replace('relic_', ''));
    map[rawId] = r;
  }
  return map;
});

function getLoadoutsForCharacter(charId) {
  return props.loadouts.filter(l => l.character_id === Number(charId));
}

function getSlotElement(team, slotNum) {
  const cid = team[`slot${slotNum}_character_id`];
  const char = charactersMap.value[cid];
  if (!char) return '';
  const lid = team[`slot${slotNum}_loadout_id`];
  const loadout = lid ? loadoutsMap.value[lid] : null;
  return getEffectiveCharacterElement(char, loadout);
}

// -------------------------------------------------------------
// MODALE DÉTAILS D'UNE TEAM (ONGLETS COMPOSITION / NOTES)
// -------------------------------------------------------------
const detailTeamId = ref(null);
const detailTab = ref('composition'); // 'composition' | 'notes'
const detailEditDps = ref('');
const detailEditNotes = ref('');
const detailSaving = ref(false);
const detailSaved = ref(false);

const detailTeam = computed(() => {
  if (!detailTeamId.value) return null;
  return props.teams.find(t => t.id === detailTeamId.value) || null;
});

const detailTeamSynergies = computed(() => {
  if (!detailTeam.value) return { resonances: [], reactions: [] };
  const elements = [1, 2, 3, 4]
    .map(s => getSlotElement(detailTeam.value, s))
    .filter(Boolean);
  return computeSynergies(elements);
});

function openTeamDetails(team, initialTab = 'composition') {
  detailTeamId.value = team.id;
  detailTab.value = initialTab;
  detailEditDps.value = team.dps || '';
  detailEditNotes.value = team.notes || '';
  detailSaved.value = false;
}

function closeTeamDetails() {
  detailTeamId.value = null;
}

async function saveTeamDetailsNotes() {
  const team = detailTeam.value;
  if (!team) return;
  detailSaving.value = true;
  detailSaved.value = false;
  try {
    await updateTeam(team.id, {
      name: team.name,
      description: team.description || '',
      dps: detailEditDps.value.trim() || null,
      notes: detailEditNotes.value,
      slot1_character_id: team.slot1_character_id,
      slot1_loadout_id: team.slot1_loadout_id,
      slot2_character_id: team.slot2_character_id,
      slot2_loadout_id: team.slot2_loadout_id,
      slot3_character_id: team.slot3_character_id,
      slot3_loadout_id: team.slot3_loadout_id,
      slot4_character_id: team.slot4_character_id,
      slot4_loadout_id: team.slot4_loadout_id
    });
    emit('refresh-teams');
    detailSaved.value = true;
    setTimeout(() => { detailSaved.value = false; }, 2200);
  } catch (err) {
    console.error('Erreur sauvegarde notes/DPS équipe:', err);
  } finally {
    detailSaving.value = false;
  }
}

// -------------------------------------------------------------
// MODALE DE SÉLECTION DU BUILD POUR UN PERSONNAGE D'UNE TEAM
// -------------------------------------------------------------
const activeBuildPicker = ref(null); // { team, slotNum, character, currentLoadoutId }

function openBuildPicker(team, slotNum) {
  const charId = team[`slot${slotNum}_character_id`];
  if (!charId) return;
  activeBuildPicker.value = {
    team,
    slotNum,
    character: charactersMap.value[charId],
    currentLoadoutId: team[`slot${slotNum}_loadout_id`]
  };
}

async function selectBuildForTeam(buildId) {
  if (!activeBuildPicker.value) return;
  const { team, slotNum } = activeBuildPicker.value;
  const payload = {
    name: team.name,
    description: team.description || '',
    dps: team.dps || null,
    notes: team.notes || '',
    slot1_character_id: team.slot1_character_id,
    slot1_loadout_id: slotNum === 1 ? buildId : team.slot1_loadout_id,
    slot2_character_id: team.slot2_character_id,
    slot2_loadout_id: slotNum === 2 ? buildId : team.slot2_loadout_id,
    slot3_character_id: team.slot3_character_id,
    slot3_loadout_id: slotNum === 3 ? buildId : team.slot3_loadout_id,
    slot4_character_id: team.slot4_character_id,
    slot4_loadout_id: slotNum === 4 ? buildId : team.slot4_loadout_id
  };

  try {
    await updateTeam(team.id, payload);
    emit('refresh-teams');
  } catch (err) {
    console.error('Erreur mise à jour build équipe:', err);
  } finally {
    activeBuildPicker.value = null;
  }
}

// -------------------------------------------------------------
// ÉDITEUR MODAL DE TEAM SANS AUCUN <SELECT>
// -------------------------------------------------------------
const showEditModal = ref(false);
const editingTeamId = ref(null);
const editorActiveSlot = ref(1); // 1, 2, 3 ou 4
const editorElementFilter = ref('ALL');
const editorSearchQuery = ref('');

const editorForm = ref({
  name: 'Nouvelle Team',
  description: '',
  dps: '',
  notes: '',
  slots: [null, null, null, null] // [{ character_id, loadout_id }, ...]
});

function openNewTeamModal() {
  editingTeamId.value = null;
  editorActiveSlot.value = 1;
  editorElementFilter.value = 'ALL';
  editorSearchQuery.value = '';
  editorForm.value = {
    name: 'Nouvelle Team',
    description: '',
    dps: '',
    notes: '',
    slots: [null, null, null, null]
  };
  showEditModal.value = true;
}

function openEditTeamModal(team) {
  detailTeamId.value = null;
  editingTeamId.value = team.id;
  editorActiveSlot.value = 1;
  editorElementFilter.value = 'ALL';
  editorSearchQuery.value = '';
  editorForm.value = {
    name: team.name,
    description: team.description || '',
    dps: team.dps || '',
    notes: team.notes || '',
    slots: [1, 2, 3, 4].map(s => {
      const cid = team[`slot${s}_character_id`];
      const lid = team[`slot${s}_loadout_id`];
      return cid ? { character_id: cid, loadout_id: lid } : null;
    })
  };
  showEditModal.value = true;
}

const editorFilteredCharacters = computed(() => {
  return props.characters.filter(c => {
    if (!matchesElementFilter(c, editorElementFilter.value)) {
      return false;
    }
    if (editorSearchQuery.value.trim()) {
      const q = editorSearchQuery.value.toLowerCase().trim();
      const nameMatch = c.name.toLowerCase().includes(q);
      const travelerAlias = c.is_traveler && ('voyageur'.includes(q) || 'voyageuse'.includes(q) || 'aether'.includes(q) || 'lumine'.includes(q));
      if (!nameMatch && !travelerAlias) return false;
    }
    return true;
  });
});

function pickCharacterForEditor(char) {
  const rawId = getRawCharacterId(char);
  const currentSlotIndex = editorActiveSlot.value - 1;

  if (editorForm.value.slots[currentSlotIndex]?.character_id === rawId) {
    editorForm.value.slots[currentSlotIndex] = null;
    return;
  }

  const otherSlotIndex = editorForm.value.slots.findIndex(s => s?.character_id === rawId);
  if (otherSlotIndex >= 0) {
    editorForm.value.slots[otherSlotIndex] = null;
  }

  const builds = getLoadoutsForCharacter(rawId);
  editorForm.value.slots[currentSlotIndex] = {
    character_id: rawId,
    loadout_id: builds[0]?.id || null
  };

  const nextEmpty = editorForm.value.slots.findIndex(s => !s);
  if (nextEmpty >= 0) {
    editorActiveSlot.value = nextEmpty + 1;
  }
}

function clearEditorSlot(index) {
  editorForm.value.slots[index] = null;
}

async function saveEditorTeam() {
  const payload = {
    name: editorForm.value.name.trim() || 'Team sans nom',
    description: editorForm.value.description,
    dps: editorForm.value.dps.trim() || null,
    notes: editorForm.value.notes || '',
    slot1_character_id: editorForm.value.slots[0]?.character_id || null,
    slot1_loadout_id: editorForm.value.slots[0]?.loadout_id || null,
    slot2_character_id: editorForm.value.slots[1]?.character_id || null,
    slot2_loadout_id: editorForm.value.slots[1]?.loadout_id || null,
    slot3_character_id: editorForm.value.slots[2]?.character_id || null,
    slot3_loadout_id: editorForm.value.slots[2]?.loadout_id || null,
    slot4_character_id: editorForm.value.slots[3]?.character_id || null,
    slot4_loadout_id: editorForm.value.slots[3]?.loadout_id || null
  };

  if (editingTeamId.value) {
    await updateTeam(editingTeamId.value, payload);
  } else {
    await createTeam(payload);
  }

  showEditModal.value = false;
  emit('refresh-teams');
}

async function deleteEditorTeam() {
  if (!editingTeamId.value) return;
  await deleteTeam(editingTeamId.value);
  showEditModal.value = false;
  emit('refresh-teams');
}
</script>

<template>
  <div class="teams-view">
    <!-- En-tête avec bouton Créer une team -->
    <div class="teams-header-bar">
      <div>
        <span class="sub-kicker">VUE 2 · COMPOSITIONS</span>
        <h2 class="view-main-title">Presets de Teams</h2>
        <p class="view-main-desc">Vos équipes enregistrées, leurs armes, sets d'artéfacts, DPS testés et notes.</p>
      </div>

      <button type="button" class="btn-create-team" @click="openNewTeamModal">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round">
          <path d="M12 5v14M5 12h14" />
        </svg>
        Créer une team
      </button>
    </div>

    <!-- Liste des Teams -->
    <div class="teams-list">
      <article
        v-for="team in teams"
        :key="team.id"
        class="team-card"
      >
        <div class="team-title-row">
          <div class="team-title-wrap">
            <h3 class="team-name">{{ team.name }}</h3>
            <div class="team-sub-meta">
              <span v-if="team.dps" class="team-dps-badge" title="DPS mesuré / estimé">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" />
                </svg>
                {{ formatTeamDps(team.dps) }}
              </span>
              <span class="team-meta-desc">
                {{ [1, 2, 3, 4].filter(s => team[`slot${s}_character_id`]).length }}/4 personnages
                <template v-if="team.description"> · {{ team.description }}</template>
              </span>
            </div>
          </div>

          <div class="team-card-actions">
            <button
              type="button"
              class="btn-details-team"
              :class="{ 'has-notes': Boolean(team.notes && team.notes.trim()) }"
              @click="openTeamDetails(team, 'composition')"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <polyline points="14 2 14 8 20 8" />
                <line x1="16" y1="13" x2="8" y2="13" />
                <line x1="16" y1="17" x2="8" y2="17" />
              </svg>
              <span>Détails</span>
              <span v-if="team.notes && team.notes.trim()" class="notes-dot" title="Contient des notes"></span>
            </button>

            <button type="button" class="btn-edit-team" @click="openEditTeamModal(team)">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" />
              </svg>
              Modifier
            </button>
          </div>
        </div>

          <!-- 4 Slots Personnages avec Équipements complets -->
          <div class="team-slots-grid">
            <div
              v-for="s in [1, 2, 3, 4]"
              :key="s"
              class="team-slot-card"
            >
              <!-- Slot Rempli -->
              <template v-if="team[`slot${s}_character_id`] && charactersMap[team[`slot${s}_character_id`]]">
                <!-- Avatar du personnage cliquable pour changer de build -->
                <div class="slot-avatar-container" @click="openBuildPicker(team, s)" title="Cliquer pour changer de build">
                  <div
                    class="avatar-circle-ring"
                    :style="{
                      borderColor: ELEMENT_COLORS[getSlotElement(team, s)],
                      boxShadow: `0 0 16px ${ELEMENT_COLORS[getSlotElement(team, s)]}40`
                    }"
                  >
                    <img
                      :src="getIconUrl(charactersMap[team[`slot${s}_character_id`]].icon)"
                      :alt="charactersMap[team[`slot${s}_character_id`]].name"
                      class="avatar-img"
                    />
                  </div>

                  <!-- Insigne de l'élément officiel -->
                  <div class="slot-mini-el" :style="{ borderColor: ELEMENT_COLORS[getSlotElement(team, s)] }">
                    <img :src="getElementIconUrl(getSlotElement(team, s))" class="slot-mini-el-img" />
                  </div>
                </div>

                <div class="slot-name-row">
                  <span class="slot-char-name">
                    {{ charactersMap[team[`slot${s}_character_id`]].name }}
                  </span>
                  <span class="slot-constellation-badge">
                    C{{ ownership[team[`slot${s}_character_id`]]?.constellation || 0 }}
                  </span>
                </div>

                <!-- Vignettes d'équipements : Arme + Set d'artéfacts agrandis -->
                <div class="slot-gear-preview" v-if="team[`slot${s}_loadout_id`] && loadoutsMap[team[`slot${s}_loadout_id`]]">
                  <!-- Arme -->
                  <div
                    v-if="weaponsMap[loadoutsMap[team[`slot${s}_loadout_id`]].weapon_id]"
                    :class="['gear-icon-chip', `rarity-${weaponsMap[loadoutsMap[team[`slot${s}_loadout_id`]].weapon_id].rarity || 4}`]"
                    :title="`${weaponsMap[loadoutsMap[team[`slot${s}_loadout_id`]].weapon_id].name} (R${loadoutsMap[team[`slot${s}_loadout_id`]].weapon_refinement || 1})`"
                  >
                    <img :src="getIconUrl(weaponsMap[loadoutsMap[team[`slot${s}_loadout_id`]].weapon_id].icon)" class="gear-img" />
                    <span class="gear-sub-tag tag-refinement">R{{ loadoutsMap[team[`slot${s}_loadout_id`]].weapon_refinement || 1 }}</span>
                  </div>

                  <!-- Artéfact Set 1 -->
                  <div
                    v-if="relicsMap[loadoutsMap[team[`slot${s}_loadout_id`]].artifact_set_1_id]"
                    :class="['gear-icon-chip', `rarity-${relicsMap[loadoutsMap[team[`slot${s}_loadout_id`]].artifact_set_1_id].rarity || 5}`]"
                    :title="`${relicsMap[loadoutsMap[team[`slot${s}_loadout_id`]].artifact_set_1_id].name}`"
                  >
                    <img :src="getIconUrl(relicsMap[loadoutsMap[team[`slot${s}_loadout_id`]].artifact_set_1_id].icon, 'reliquary')" class="gear-img" />
                    <span :class="['gear-sub-tag', loadoutsMap[team[`slot${s}_loadout_id`]].artifact_set_2_id ? 'tag-relic-2p' : 'tag-relic-4p']">
                      {{ loadoutsMap[team[`slot${s}_loadout_id`]].artifact_set_2_id ? '2p' : '4p' }}
                    </span>
                  </div>

                  <!-- Artéfact Set 2 (si 2+2) -->
                  <div
                    v-if="loadoutsMap[team[`slot${s}_loadout_id`]].artifact_set_2_id && relicsMap[loadoutsMap[team[`slot${s}_loadout_id`]].artifact_set_2_id]"
                    :class="['gear-icon-chip', `rarity-${relicsMap[loadoutsMap[team[`slot${s}_loadout_id`]].artifact_set_2_id].rarity || 5}`]"
                    :title="`${relicsMap[loadoutsMap[team[`slot${s}_loadout_id`]].artifact_set_2_id].name}`"
                  >
                    <img :src="getIconUrl(relicsMap[loadoutsMap[team[`slot${s}_loadout_id`]].artifact_set_2_id].icon, 'reliquary')" class="gear-img" />
                    <span class="gear-sub-tag tag-relic-2p">2p</span>
                  </div>
                </div>

                <!-- Espace réservé si aucun build assigné pour garder l'alignement parfait -->
                <div v-else class="slot-gear-empty">
                  <span class="gear-empty-text">Aucun équipement</span>
                </div>

                <!-- Bouton Nom du Build qui ouvre la modale de sélection de build -->
                <button
                  type="button"
                  class="slot-loadout-pill"
                  :style="{
                    color: ELEMENT_COLORS[getSlotElement(team, s)],
                    background: `${ELEMENT_COLORS[getSlotElement(team, s)]}15`,
                    borderColor: `${ELEMENT_COLORS[getSlotElement(team, s)]}40`
                  }"
                  title="Cliquer pour choisir un autre build"
                  @click="openBuildPicker(team, s)"
                >
                  <span class="pill-name-truncate">
                    {{ (team[`slot${s}_loadout_id`] && loadoutsMap[team[`slot${s}_loadout_id`]]?.name) || 'Choisir un build' }}
                  </span>
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M6 9l6 6 6-6"/>
                  </svg>
                </button>
              </template>

              <!-- Slot Vide -->
              <template v-else>
                <div class="empty-slot-wrap" @click="openEditTeamModal(team)">
                  <div class="empty-circle-dashed">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
                      <path d="M12 5v14M5 12h14" />
                    </svg>
                  </div>
                  <span class="empty-text">Slot vide</span>
                </div>
              </template>
            </div>
          </div>
      </article>

      <div v-if="teams.length === 0" class="empty-teams-box">
        <p>Aucune équipe enregistrée. Cliquez sur « Créer une team » pour composer votre première composition.</p>
      </div>
    </div>

    <!-- ============================================================= -->
    <!-- MODALE DÉTAILS D'UN PRESET DE TEAM (COMPOSITION + ONGLET NOTES) -->
    <!-- ============================================================= -->
    <div
      v-if="detailTeam"
      class="modal-backdrop"
      @click.self="closeTeamDetails"
    >
      <div class="team-details-card">
        <div class="details-header">
          <div class="details-title-block">
            <h2 class="editor-title">{{ detailTeam.name }}</h2>
            <div class="details-header-meta">
              <span v-if="detailTeam.dps" class="team-dps-badge">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" />
                </svg>
                {{ formatTeamDps(detailTeam.dps) }}
              </span>
              <span class="details-sub-count">
                {{ [1, 2, 3, 4].filter(s => detailTeam[`slot${s}_character_id`]).length }}/4 personnages
              </span>
            </div>
          </div>

          <div class="details-header-actions">
            <button type="button" class="btn-edit-team" @click="openEditTeamModal(detailTeam)">
              Modifier
            </button>
            <button type="button" class="btn-close-modal" @click="closeTeamDetails">✕</button>
          </div>
        </div>

        <!-- Onglets Détails : Composition / Notes -->
        <div class="details-tabs">
          <button
            type="button"
            :class="['details-tab-btn', { active: detailTab === 'composition' }]"
            @click="detailTab = 'composition'"
          >
            Composition & Synergies
          </button>
          <button
            type="button"
            :class="['details-tab-btn', { active: detailTab === 'notes' }]"
            @click="detailTab = 'notes'"
          >
            <span>Notes & DPS</span>
            <span v-if="detailTeam.notes && detailTeam.notes.trim()" class="notes-dot"></span>
          </button>
        </div>

        <!-- Contenu Onglet 1 : Composition -->
        <div v-if="detailTab === 'composition'" class="details-tab-body">
          <div class="details-members-list">
            <div
              v-for="s in [1, 2, 3, 4]"
              :key="s"
              class="details-member-row"
            >
              <template v-if="detailTeam[`slot${s}_character_id`] && charactersMap[detailTeam[`slot${s}_character_id`]]">
                <div
                  class="details-member-avatar"
                  :style="{ borderColor: ELEMENT_COLORS[getSlotElement(detailTeam, s)] }"
                >
                  <img :src="getIconUrl(charactersMap[detailTeam[`slot${s}_character_id`]].icon)" class="avatar-img" />
                </div>

                <div class="details-member-info">
                  <div class="details-member-head">
                    <strong>{{ charactersMap[detailTeam[`slot${s}_character_id`]].name }}</strong>
                    <span class="slot-constellation-badge">
                      C{{ ownership[detailTeam[`slot${s}_character_id`]]?.constellation || 0 }}
                    </span>
                    <span class="details-member-el" :style="{ color: ELEMENT_COLORS[getSlotElement(detailTeam, s)] }">
                      <img :src="getElementIconUrl(getSlotElement(detailTeam, s))" class="details-mini-el" />
                      {{ ELEMENT_LABELS[getSlotElement(detailTeam, s)] || getSlotElement(detailTeam, s) }}
                    </span>
                  </div>

                  <div
                    v-if="detailTeam[`slot${s}_loadout_id`] && loadoutsMap[detailTeam[`slot${s}_loadout_id`]]"
                    class="details-member-gear"
                  >
                    <span class="details-build-tag">
                      {{ loadoutsMap[detailTeam[`slot${s}_loadout_id`]].name }}
                    </span>
                    <span v-if="weaponsMap[loadoutsMap[detailTeam[`slot${s}_loadout_id`]].weapon_id]" class="details-gear-txt">
                      · {{ weaponsMap[loadoutsMap[detailTeam[`slot${s}_loadout_id`]].weapon_id].name }} (R{{ loadoutsMap[detailTeam[`slot${s}_loadout_id`]].weapon_refinement || 1 }})
                    </span>
                    <span v-if="relicsMap[loadoutsMap[detailTeam[`slot${s}_loadout_id`]].artifact_set_1_id]" class="details-gear-txt">
                      · {{ relicsMap[loadoutsMap[detailTeam[`slot${s}_loadout_id`]].artifact_set_1_id].name }}
                      <template v-if="loadoutsMap[detailTeam[`slot${s}_loadout_id`]].artifact_set_2_id && relicsMap[loadoutsMap[detailTeam[`slot${s}_loadout_id`]].artifact_set_2_id]">
                        (2p) + {{ relicsMap[loadoutsMap[detailTeam[`slot${s}_loadout_id`]].artifact_set_2_id].name }} (2p)
                      </template>
                      <template v-else> (4p)</template>
                    </span>
                    <div v-if="parseMainStats(loadoutsMap[detailTeam[`slot${s}_loadout_id`]].main_stats)" class="details-stats-line">
                      ⏳ {{ parseMainStats(loadoutsMap[detailTeam[`slot${s}_loadout_id`]].main_stats).sands }}
                      · 🍷 {{ parseMainStats(loadoutsMap[detailTeam[`slot${s}_loadout_id`]].main_stats).goblet }}
                      · 👑 {{ parseMainStats(loadoutsMap[detailTeam[`slot${s}_loadout_id`]].main_stats).circlet }}
                    </div>
                  </div>
                  <div v-else class="details-member-gear empty">Aucun build assigné</div>
                </div>
              </template>
              <template v-else>
                <span class="details-empty-slot">Slot {{ s }} vide</span>
              </template>
            </div>
          </div>

          <!-- Synergies élémentaires (Résonances & Réactions) -->
          <div
            v-if="detailTeamSynergies.resonances.length > 0 || detailTeamSynergies.reactions.length > 0"
            class="details-synergies-box"
          >
            <div v-if="detailTeamSynergies.resonances.length > 0" class="synergy-group">
              <span class="synergy-label">Résonances actives</span>
              <div class="synergy-pills">
                <span
                  v-for="res in detailTeamSynergies.resonances"
                  :key="res.element"
                  class="synergy-pill"
                  :style="{ borderColor: `${res.color}55`, color: res.color }"
                >
                  <strong>{{ res.name }}</strong> · {{ res.desc }}
                </span>
              </div>
            </div>

            <div v-if="detailTeamSynergies.reactions.length > 0" class="synergy-group">
              <span class="synergy-label">Réactions possibles</span>
              <div class="synergy-pills">
                <span
                  v-for="rx in detailTeamSynergies.reactions"
                  :key="rx.name"
                  class="synergy-pill"
                  :style="{ borderColor: `${rx.color}55`, color: rx.color }"
                >
                  {{ rx.name }}
                </span>
              </div>
            </div>
          </div>
        </div>

        <!-- Contenu Onglet 2 : Notes & DPS (édition rapide facultative) -->
        <div v-else class="details-tab-body">
          <form class="details-notes-form" @submit.prevent="saveTeamDetailsNotes">
            <label class="form-label">
              <span>DPS de la team après tests (facultatif)</span>
              <input
                v-model="detailEditDps"
                type="text"
                class="form-input"
                placeholder="ex: 85000, 92.5k, ~110k (C0R1)..."
              />
            </label>

            <label class="form-label">
              <span>Notes, rotations & conditions de test (facultatif)</span>
              <textarea
                v-model="detailEditNotes"
                rows="7"
                class="form-textarea"
                placeholder="ex: Rotation : Furina EQ -> Xilonen E N2 -> Bennett EQ -> Mavuika Q CA...&#10;ER recommandée, remarques sur les tests DPS..."
              ></textarea>
            </label>

            <div class="details-notes-footer">
              <span v-if="detailSaved" class="save-confirm-text">✓ Enregistré</span>
              <button type="submit" class="btn-submit" :disabled="detailSaving">
                {{ detailSaving ? 'Enregistrement...' : 'Enregistrer les notes' }}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>

    <!-- ============================================================= -->
    <!-- MODALE DE SÉLECTION DU BUILD D'UN PERSONNAGE -->
    <!-- ============================================================= -->
    <div
      v-if="activeBuildPicker"
      class="modal-backdrop"
      @click.self="activeBuildPicker = null"
    >
      <div class="build-picker-card">
        <div class="picker-header">
          <div class="picker-char-summary">
            <div
              class="picker-char-ring"
              :style="{ borderColor: ELEMENT_COLORS[activeBuildPicker.character?.element] }"
            >
              <img :src="getIconUrl(activeBuildPicker.character?.icon)" class="picker-char-img" />
            </div>
            <div>
              <h3 class="picker-title">Choisir un build pour {{ activeBuildPicker.character?.name }}</h3>
              <span class="picker-sub">Sélectionnez le loadout avec ses armes et artéfacts associés</span>
            </div>
          </div>

          <button type="button" class="btn-close-modal" @click="activeBuildPicker = null">✕</button>
        </div>

        <div class="picker-builds-list">
          <div
            v-for="b in getLoadoutsForCharacter(activeBuildPicker.character ? getRawCharacterId(activeBuildPicker.character) : 0)"
            :key="b.id"
            :class="['build-option-card', { active: activeBuildPicker.currentLoadoutId === b.id }]"
            @click="selectBuildForTeam(b.id)"
          >
            <div class="build-option-top">
              <div class="build-option-name-wrap">
                <img
                  v-if="activeBuildPicker.character?.is_traveler && b.element"
                  :src="getElementIconUrl(b.element)"
                  :alt="ELEMENT_LABELS[b.element] || b.element"
                  class="picker-build-el-icon"
                />
                <span class="build-option-name">{{ b.name }}</span>
                <span v-if="activeBuildPicker.currentLoadoutId === b.id" class="active-badge">✓ Actif</span>
              </div>

              <button type="button" class="btn-apply-build">
                {{ activeBuildPicker.currentLoadoutId === b.id ? 'Sélectionné' : 'Choisir ce build' }}
              </button>
            </div>

            <!-- Équipements de ce build avec vraies images -->
            <div class="build-gear-row">
              <!-- Arme -->
              <div v-if="weaponsMap[b.weapon_id]" class="gear-detail-pill">
                <img :src="getIconUrl(weaponsMap[b.weapon_id].icon)" class="gear-detail-img" />
                <div class="gear-detail-info">
                  <span class="gear-title">{{ weaponsMap[b.weapon_id].name }}</span>
                  <span class="gear-meta">Raffinement R{{ b.weapon_refinement || 1 }}</span>
                </div>
              </div>

              <!-- Artéfact Set 1 -->
              <div v-if="relicsMap[b.artifact_set_1_id]" class="gear-detail-pill">
                <img :src="getIconUrl(relicsMap[b.artifact_set_1_id].icon, 'reliquary')" class="gear-detail-img" />
                <div class="gear-detail-info">
                  <span class="gear-title">{{ relicsMap[b.artifact_set_1_id].name }}</span>
                  <span class="gear-meta">{{ b.artifact_set_2_id ? 'Bonus 2 pièces' : 'Bonus 4 pièces' }}</span>
                </div>
              </div>

              <!-- Artéfact Set 2 (si 2+2) -->
              <div v-if="b.artifact_set_2_id && relicsMap[b.artifact_set_2_id]" class="gear-detail-pill">
                <img :src="getIconUrl(relicsMap[b.artifact_set_2_id].icon, 'reliquary')" class="gear-detail-img" />
                <div class="gear-detail-info">
                  <span class="gear-title">{{ relicsMap[b.artifact_set_2_id].name }}</span>
                  <span class="gear-meta">Bonus 2 pièces</span>
                </div>
              </div>
            </div>
          </div>

          <div
            v-if="getLoadoutsForCharacter(activeBuildPicker.character ? getRawCharacterId(activeBuildPicker.character) : 0).length === 0"
            class="empty-picker-notice"
          >
            <p>Aucun build n'est encore configuré pour {{ activeBuildPicker.character?.name }}.</p>
            <span>Rendez-vous dans l'onglet <strong>Personnages & Builds</strong> pour lui assigner une arme et des artéfacts.</span>
          </div>
        </div>
      </div>
    </div>

    <!-- ============================================================= -->
    <!-- MODALE CRÉATION / MODIFICATION D'ÉQUIPE (ZÉRO SELECT) -->
    <!-- ============================================================= -->
    <div
      v-if="showEditModal"
      class="modal-backdrop"
      @click.self="showEditModal = false"
    >
      <div class="team-editor-card">
        <div class="editor-header">
          <h2 class="editor-title">{{ editingTeamId ? 'Modifier l\'équipe' : 'Créer une équipe' }}</h2>
          <button type="button" class="btn-close-modal" @click="showEditModal = false">✕</button>
        </div>

        <form class="team-editor-form" @submit.prevent="saveEditorTeam">
          <div class="editor-field-row two-cols">
            <label class="form-label">
              <span>Nom de la team</span>
              <input
                v-model="editorForm.name"
                type="text"
                class="form-input"
                placeholder="ex: Raiden National, Freeze Ayaka, Neuvillette Hyper..."
                required
              />
            </label>

            <label class="form-label dps-field">
              <span>DPS testé (facultatif)</span>
              <input
                v-model="editorForm.dps"
                type="text"
                class="form-input"
                placeholder="ex: 85000 ou 92k"
              />
            </label>
          </div>

          <!-- 4 Slots interactifs dans l'éditeur -->
          <div class="editor-slots-row">
            <div
              v-for="s in [1, 2, 3, 4]"
              :key="s"
              :class="['editor-slot-box', { active: editorActiveSlot === s }]"
              @click="editorActiveSlot = s"
            >
              <div class="slot-badge-num">{{ s }}</div>

              <template v-if="editorForm.slots[s - 1]?.character_id && charactersMap[editorForm.slots[s - 1].character_id]">
                <div
                  class="editor-slot-avatar"
                  :style="{ borderColor: ELEMENT_COLORS[charactersMap[editorForm.slots[s - 1].character_id].element] }"
                >
                  <img
                    :src="getIconUrl(charactersMap[editorForm.slots[s - 1].character_id].icon)"
                    class="avatar-img"
                  />
                </div>
                <div class="editor-slot-name-row">
                  <span class="editor-slot-name">
                    {{ charactersMap[editorForm.slots[s - 1].character_id].name }}
                  </span>
                  <span class="slot-constellation-badge">
                    C{{ ownership[editorForm.slots[s - 1].character_id]?.constellation || 0 }}
                  </span>
                </div>
                <button
                  type="button"
                  class="btn-remove-slot"
                  title="Retirer"
                  @click.stop="clearEditorSlot(s - 1)"
                >
                  ✕
                </button>
              </template>

              <template v-else>
                <div class="editor-slot-empty">
                  <span>+ Choisir</span>
                </div>
                <span class="editor-slot-sub">Slot {{ s }}</span>
              </template>
            </div>
          </div>

          <!-- Notes facultatives -->
          <div class="editor-field-row">
            <label class="form-label">
              <span>Notes & Rotation (facultatif)</span>
              <textarea
                v-model="editorForm.notes"
                rows="2"
                class="form-textarea"
                placeholder="ex: Rotation, conditions du test DPS, recharge d'énergie conseillée..."
              ></textarea>
            </label>
          </div>

          <!-- Grille de sélection des personnages sans aucun <select> -->
          <div class="editor-roster-section">
            <div class="editor-roster-header">
              <span class="roster-instruction">
                Cliquez pour assigner au <strong>Slot {{ editorActiveSlot }}</strong> :
              </span>

              <!-- Barre de recherche rapide de perso -->
              <div class="roster-search-bar">
                <svg class="search-mini-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <circle cx="11" cy="11" r="8"></circle>
                  <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
                </svg>
                <input
                  v-model="editorSearchQuery"
                  type="search"
                  placeholder="Rechercher par nom..."
                  class="roster-search-input"
                />
              </div>

              <!-- Filtres Éléments -->
              <div class="roster-el-filters">
                <button
                  v-for="el in ['ALL', 'Pyro', 'Hydro', 'Anemo', 'Electro', 'Dendro', 'Cryo', 'Geo']"
                  :key="el"
                  type="button"
                  :class="['roster-filter-btn', { active: editorElementFilter === el }]"
                  @click="editorElementFilter = el"
                >
                  <img
                    v-if="el !== 'ALL'"
                    :src="getElementIconUrl(el)"
                    class="roster-el-icon"
                  />
                  <span>{{ el === 'ALL' ? 'Tous' : (ELEMENT_LABELS[el] || el) }}</span>
                </button>
              </div>
            </div>

            <div class="editor-roster-grid">
              <button
                v-for="char in editorFilteredCharacters"
                :key="char.id"
                type="button"
                :class="['roster-char-item', {
                  selected: editorForm.slots.some(s => s?.character_id === getRawCharacterId(char))
                }]"
                @click="pickCharacterForEditor(char)"
              >
                <div
                  class="roster-char-ring"
                  :style="{ borderColor: ELEMENT_COLORS[char.element] || '#7CF0D0' }"
                >
                  <img :src="getIconUrl(char.icon)" class="avatar-img" />
                  <img :src="getElementIconUrl(char.element)" class="char-mini-el" />
                </div>
                <span class="roster-char-name">{{ char.name }}</span>
              </button>

              <div v-if="editorFilteredCharacters.length === 0" class="empty-roster-hint">
                Aucun personnage ne correspond à vos filtres.
              </div>
            </div>
          </div>

          <!-- Actions de sauvegarde -->
          <div class="editor-bottom-actions">
            <button
              v-if="editingTeamId"
              type="button"
              class="btn-danger-link"
              @click="deleteEditorTeam"
            >
              Supprimer cette équipe
            </button>
            <div style="margin-left: auto; display: flex; gap: 0.75rem">
              <button type="button" class="btn-cancel" @click="showEditModal = false">Annuler</button>
              <button type="submit" class="btn-submit">Enregistrer l'équipe</button>
            </div>
          </div>
        </form>
      </div>
    </div>
  </div>
</template>

<style scoped>
.teams-view {
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
}

.teams-header-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 1rem;
}

.sub-kicker {
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: var(--accent-mint);
  text-transform: uppercase;
}

.view-main-title {
  font-family: var(--font-display);
  font-size: 1.6rem;
  font-weight: 700;
  color: var(--text-main);
  margin-top: 0.2rem;
}

.view-main-desc {
  font-size: 0.85rem;
  color: var(--text-dim);
}

.btn-create-team {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  background: var(--accent-mint);
  color: #0B0D12;
  font-weight: 700;
  font-size: 0.85rem;
  padding: 0.65rem 1.25rem;
  border-radius: var(--radius-sm);
  border: none;
  cursor: pointer;
  transition: all 0.2s ease;
}

.btn-create-team:hover {
  filter: brightness(1.1);
  transform: translateY(-1px);
  box-shadow: 0 4px 16px rgba(124, 240, 208, 0.3);
}

.teams-list {
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
}

.team-card {
  background: var(--bg-card);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  padding: 1.5rem;
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
  position: relative;
  transition: border-color 0.2s ease, box-shadow 0.2s ease;
}

.team-card:hover {
  border-color: #2F3648;
  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.4);
}

.team-title-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.team-title-wrap {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
}

.team-name {
  font-family: var(--font-display);
  font-size: 1.25rem;
  font-weight: 700;
  color: var(--text-main);
}

.team-meta-desc {
  font-size: 0.8rem;
  font-weight: 500;
  color: var(--text-muted);
}

.btn-edit-team {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  color: var(--text-muted);
  font-size: 0.8rem;
  font-weight: 600;
  padding: 0.4rem 0.8rem;
  border-radius: var(--radius-sm);
  cursor: pointer;
  transition: all 0.15s ease;
}

.btn-edit-team:hover {
  color: var(--text-main);
  border-color: var(--border-accent);
}

.team-slots-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 1rem;
}

.team-slot-card {
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  padding: 1rem 0.65rem 0.85rem;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.55rem;
  text-align: center;
  min-height: 215px;
}

.slot-avatar-container {
  position: relative;
  width: 56px;
  height: 56px;
  cursor: pointer;
}

.avatar-circle-ring {
  width: 56px;
  height: 56px;
  border-radius: 50%;
  border: 2px solid;
  overflow: hidden;
  background: var(--bg-dark);
}

.avatar-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: top center;
}

.slot-mini-el {
  position: absolute;
  top: -2px;
  right: -2px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: var(--bg-dark);
  border: 1.5px solid;
  display: flex;
  align-items: center;
  justify-content: center;
}

.slot-mini-el-img {
  width: 12px;
  height: 12px;
  object-fit: contain;
}

.slot-char-name {
  font-size: 0.82rem;
  font-weight: 700;
  color: var(--text-main);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 100%;
}

.slot-name-row,
.editor-slot-name-row {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.35rem;
  max-width: 100%;
}

.slot-constellation-badge {
  font-family: 'JetBrains Mono', monospace;
  font-size: 0.68rem;
  font-weight: 700;
  color: #C29BFF;
  background: rgba(194, 155, 255, 0.12);
  border: 1px solid rgba(194, 155, 255, 0.35);
  border-radius: 4px;
  padding: 1px 4px;
  line-height: 1.1;
  flex-shrink: 0;
}

/* Vignettes d'équipements agrandies (44px) */
.slot-gear-preview {
  display: flex;
  gap: 0.55rem;
  align-items: center;
  justify-content: center;
  min-height: 44px;
}

.slot-gear-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
}

.gear-empty-text {
  font-size: 0.68rem;
  color: #4A5264;
  font-style: italic;
}

.gear-icon-chip {
  position: relative;
  width: 44px;
  height: 44px;
  border-radius: 8px;
  background: var(--bg-dark);
  border: 1.5px solid var(--border-subtle);
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  transition: transform 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease;
}

.gear-icon-chip:hover {
  transform: translateY(-2px);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.45);
}

.gear-icon-chip.rarity-5 {
  border-color: rgba(243, 197, 82, 0.7);
  background: radial-gradient(circle, #7e4b17 0%, #151822 100%);
  box-shadow: 0 0 10px rgba(243, 197, 82, 0.2);
}

.gear-icon-chip.rarity-4 {
  border-color: rgba(185, 140, 255, 0.7);
  background: radial-gradient(circle, #52296e 0%, #151822 100%);
  box-shadow: 0 0 8px rgba(185, 140, 255, 0.15);
}

.gear-icon-chip.rarity-3 {
  border-color: rgba(66, 153, 225, 0.7);
  background: radial-gradient(circle, #1e457e 0%, #151822 100%);
}

.gear-img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  padding: 3px;
}

.gear-sub-tag {
  position: absolute;
  bottom: 0;
  right: 0;
  font-size: 0.6rem;
  font-weight: 800;
  padding: 1px 4px;
  line-height: 1.1;
  border-top-left-radius: 4px;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.5);
}

.gear-sub-tag.tag-refinement {
  background: #F3C552;
  color: #0B0D12;
}

.gear-sub-tag.tag-relic-4p {
  background: #7CF0D0;
  color: #0B0D12;
}

.gear-sub-tag.tag-relic-2p {
  background: #E8A838;
  color: #0B0D12;
}

/* Pilule du build */
.slot-loadout-pill {
  margin-top: auto;
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  border: 1px solid;
  border-radius: 9999px;
  font-size: 0.74rem;
  font-weight: 700;
  padding: 0.28rem 0.75rem;
  cursor: pointer;
  max-width: 100%;
  transition: all 0.2s ease;
}

.slot-loadout-pill:hover {
  transform: translateY(-1px);
  filter: brightness(1.15);
}

.pill-name-truncate {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 90px;
}

/* Slot Vide */
.empty-slot-wrap {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.4rem;
  cursor: pointer;
  padding: 0.75rem 0;
}

.empty-circle-dashed {
  width: 50px;
  height: 50px;
  border-radius: 50%;
  border: 1.5px dashed var(--border-subtle);
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-dim);
}

.empty-slot-wrap:hover .empty-circle-dashed {
  border-color: var(--accent-mint);
  color: var(--accent-mint);
}

.empty-text {
  font-size: 0.75rem;
  color: var(--text-dim);
}


/* ================= MODALE SÉLECTION DE BUILD ================= */
.modal-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(5, 7, 10, 0.85);
  backdrop-filter: blur(8px);
  z-index: 100;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1rem;
}

.build-picker-card {
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  width: 100%;
  max-width: 620px;
  max-height: 85vh;
  display: flex;
  flex-direction: column;
  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.7);
}

.picker-header {
  padding: 1.25rem 1.5rem;
  border-bottom: 1px solid var(--border-subtle);
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.picker-char-summary {
  display: flex;
  align-items: center;
  gap: 0.9rem;
}

.picker-char-ring {
  width: 46px;
  height: 46px;
  border-radius: 50%;
  border: 2px solid;
  overflow: hidden;
  background: var(--bg-dark);
}

.picker-char-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: top center;
}

.picker-title {
  font-family: var(--font-display);
  font-size: 1.1rem;
  font-weight: 700;
  color: var(--text-main);
}

.picker-sub {
  font-size: 0.78rem;
  color: var(--text-dim);
}

.btn-close-modal {
  background: transparent;
  border: none;
  color: var(--text-muted);
  font-size: 1.2rem;
  cursor: pointer;
  padding: 0.4rem;
}

.picker-builds-list {
  padding: 1.25rem 1.5rem;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.build-option-card {
  background: var(--bg-card);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  padding: 1rem;
  cursor: pointer;
  transition: all 0.2s ease;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.build-option-card:hover {
  border-color: var(--accent-mint);
  transform: translateY(-2px);
}

.build-option-card.active {
  border-color: var(--accent-mint);
  box-shadow: 0 0 0 1px var(--accent-mint), 0 8px 20px rgba(0, 0, 0, 0.4);
}

.build-option-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.build-option-name {
  font-weight: 700;
  font-size: 0.95rem;
  color: var(--text-main);
}

.active-badge {
  margin-left: 0.5rem;
  background: #172425;
  color: var(--accent-mint);
  font-size: 0.7rem;
  font-weight: 700;
  padding: 2px 6px;
  border-radius: 4px;
}

.btn-apply-build {
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  color: var(--text-main);
  font-size: 0.75rem;
  font-weight: 700;
  padding: 0.35rem 0.75rem;
  border-radius: var(--radius-sm);
  cursor: pointer;
}

.build-gear-row {
  display: flex;
  gap: 0.75rem;
  flex-wrap: wrap;
}

.gear-detail-pill {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  padding: 0.35rem 0.6rem;
}

.gear-detail-img {
  width: 32px;
  height: 32px;
  border-radius: 4px;
  object-fit: cover;
  background: var(--bg-dark);
}

.gear-detail-info {
  display: flex;
  flex-direction: column;
}

.gear-title {
  font-size: 0.78rem;
  font-weight: 700;
  color: var(--text-main);
}

.gear-meta {
  font-size: 0.68rem;
  color: var(--accent-mint);
}


.empty-picker-notice {
  text-align: center;
  padding: 2rem;
  color: var(--text-dim);
}

/* ================= MODALE ÉDITEUR D'ÉQUIPE ================= */
.team-editor-card {
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  width: 100%;
  max-width: 680px;
  max-height: 90vh;
  display: flex;
  flex-direction: column;
  padding: 1.5rem;
  gap: 1.25rem;
  overflow-y: auto;
}

.editor-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.editor-title {
  font-family: var(--font-display);
  font-size: 1.3rem;
  font-weight: 700;
  color: var(--text-main);
}

.team-editor-form {
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
}

.form-label {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  font-size: 0.8rem;
  font-weight: 700;
  color: var(--text-dim);
  text-transform: uppercase;
}

.form-input {
  background: var(--bg-dark);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  color: var(--text-main);
  padding: 0.65rem 0.9rem;
  font-size: 0.9rem;
  outline: none;
}

.form-input:focus {
  border-color: var(--accent-mint);
}

.editor-slots-row {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 0.75rem;
}

.editor-slot-box {
  background: var(--bg-dark);
  border: 1.5px solid var(--border-subtle);
  border-radius: var(--radius-md);
  padding: 0.9rem 0.6rem;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.5rem;
  cursor: pointer;
  position: relative;
  transition: all 0.15s ease;
}

.editor-slot-box.active {
  border-color: var(--accent-mint);
  box-shadow: 0 0 14px rgba(124, 240, 208, 0.25);
}

.slot-badge-num {
  position: absolute;
  top: 4px;
  left: 6px;
  font-size: 0.65rem;
  font-weight: 800;
  color: var(--text-dim);
}

.editor-slot-avatar {
  width: 50px;
  height: 50px;
  border-radius: 50%;
  border: 2px solid;
  overflow: hidden;
}

.editor-slot-name {
  font-size: 0.75rem;
  font-weight: 700;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 100%;
}

.btn-remove-slot {
  background: rgba(255, 90, 54, 0.2);
  border: 1px solid rgba(255, 90, 54, 0.4);
  color: #ff5a36;
  border-radius: 50%;
  width: 18px;
  height: 18px;
  font-size: 0.65rem;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.editor-slot-empty {
  width: 50px;
  height: 50px;
  border-radius: 50%;
  border: 1px dashed var(--border-subtle);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 0.7rem;
  color: var(--accent-mint);
}

.editor-slot-sub {
  font-size: 0.7rem;
  color: var(--text-dim);
}

.editor-roster-section {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  background: var(--bg-card);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  padding: 1rem;
}

.editor-roster-header {
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
}

.roster-instruction {
  font-size: 0.8rem;
  color: var(--text-muted);
}

.roster-search-bar {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  background: var(--bg-dark);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  padding: 0.45rem 0.75rem;
  width: 100%;
}

.search-mini-icon {
  color: var(--accent-mint);
  opacity: 0.7;
  flex-shrink: 0;
}

.roster-search-input {
  background: transparent;
  border: none;
  outline: none;
  color: var(--text-main);
  font-size: 0.85rem;
  width: 100%;
}

.roster-el-filters {
  display: flex;
  gap: 0.35rem;
  flex-wrap: wrap;
}

.roster-el-icon {
  width: 13px;
  height: 13px;
  object-fit: contain;
}

.roster-filter-btn {
  background: var(--bg-dark);
  border: 1px solid var(--border-subtle);
  color: var(--text-dim);
  font-size: 0.72rem;
  font-weight: 600;
  padding: 0.25rem 0.55rem;
  border-radius: 9999px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  transition: all 0.15s ease;
}

.roster-filter-btn:hover {
  border-color: var(--border-accent);
  color: var(--text-main);
}

.roster-filter-btn.active {
  border-color: var(--accent-mint);
  color: var(--accent-mint);
  background: rgba(124, 240, 208, 0.1);
}

.editor-roster-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(82px, 1fr));
  gap: 0.6rem;
  max-height: 290px;
  overflow-y: auto;
  padding-right: 0.3rem;
}

.roster-char-item {
  background: var(--bg-dark);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  padding: 0.5rem 0.25rem;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.35rem;
  cursor: pointer;
  transition: all 0.15s ease;
}

.roster-char-item:hover {
  background: var(--bg-surface-hover);
  border-color: var(--accent-mint);
  transform: translateY(-2px);
}

.roster-char-item.selected {
  opacity: 0.45;
  filter: grayscale(0.8);
}

.roster-char-ring {
  width: 52px;
  height: 52px;
  border-radius: 50%;
  border: 2px solid;
  overflow: hidden;
  background: var(--bg-surface);
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
}

.char-mini-el {
  position: absolute;
  bottom: 0;
  right: 0;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: rgba(11, 13, 18, 0.85);
  padding: 1px;
}

.roster-char-name {
  font-size: 0.72rem;
  font-weight: 600;
  color: var(--text-main);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 76px;
  text-align: center;
}

.empty-roster-hint {
  grid-column: 1 / -1;
  text-align: center;
  padding: 2rem 1rem;
  color: var(--text-dim);
  font-size: 0.85rem;
}

.editor-bottom-actions {
  display: flex;
  align-items: center;
  padding-top: 0.5rem;
}

.btn-danger-link {
  background: transparent;
  border: none;
  color: #ff5a36;
  font-size: 0.8rem;
  cursor: pointer;
}

.btn-cancel {
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  color: var(--text-muted);
  padding: 0.55rem 1.1rem;
  border-radius: var(--radius-sm);
  cursor: pointer;
}

.btn-submit {
  background: var(--accent-mint);
  color: #0B0D12;
  font-weight: 700;
  border: none;
  padding: 0.55rem 1.25rem;
  border-radius: var(--radius-sm);
  cursor: pointer;
}

.btn-submit:disabled {
  opacity: 0.6;
  cursor: wait;
}

/* Badge DPS sous le nom de la team & boutons d'action */
.team-sub-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.55rem;
  margin-top: 0.15rem;
}

.team-dps-badge {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  font-family: 'JetBrains Mono', monospace;
  font-size: 0.76rem;
  font-weight: 700;
  color: #F3C552;
  background: rgba(243, 197, 82, 0.12);
  border: 1px solid rgba(243, 197, 82, 0.38);
  padding: 0.15rem 0.55rem;
  border-radius: 6px;
  line-height: 1.3;
}

.team-card-actions {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  flex-shrink: 0;
}

.btn-details-team {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  color: var(--text-muted);
  font-size: 0.8rem;
  font-weight: 600;
  padding: 0.4rem 0.8rem;
  border-radius: var(--radius-sm);
  cursor: pointer;
  transition: all 0.15s ease;
}

.btn-details-team:hover {
  color: var(--accent-mint);
  border-color: var(--accent-mint);
}

.btn-details-team.has-notes {
  border-color: rgba(124, 240, 208, 0.35);
  color: #D7E5E2;
}

.notes-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--accent-mint);
  display: inline-block;
  box-shadow: 0 0 6px var(--accent-mint);
}

/* Modale Détails d'un preset de team */
.team-details-card {
  background: var(--bg-card);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  width: 100%;
  max-width: 720px;
  max-height: 88vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.7);
}

.details-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1rem;
  padding: 1.25rem 1.5rem 1rem;
  border-bottom: 1px solid var(--border-subtle);
}

.details-title-block {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  min-width: 0;
}

.details-header-meta {
  display: flex;
  align-items: center;
  gap: 0.65rem;
  flex-wrap: wrap;
}

.details-sub-count {
  font-size: 0.8rem;
  color: var(--text-muted);
}

.details-header-actions {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  flex-shrink: 0;
}

.details-tabs {
  display: flex;
  gap: 0.25rem;
  padding: 0.65rem 1.5rem 0;
  border-bottom: 1px solid var(--border-subtle);
  background: rgba(11, 13, 18, 0.35);
}

.details-tab-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  padding: 0.55rem 1rem;
  background: transparent;
  border: none;
  border-bottom: 2px solid transparent;
  color: var(--text-muted);
  font-size: 0.85rem;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.15s ease;
}

.details-tab-btn:hover {
  color: var(--text-main);
}

.details-tab-btn.active {
  color: var(--accent-mint);
  border-bottom-color: var(--accent-mint);
}

.details-tab-body {
  padding: 1.25rem 1.5rem 1.5rem;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
}

.details-members-list {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.details-member-row {
  display: flex;
  align-items: center;
  gap: 0.9rem;
  padding: 0.75rem 0.9rem;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
}

.details-member-avatar {
  width: 44px;
  height: 44px;
  border-radius: 50%;
  border: 2px solid;
  overflow: hidden;
  flex-shrink: 0;
  background: var(--bg-dark);
}

.details-member-info {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  min-width: 0;
  flex: 1;
}

.details-member-head {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  flex-wrap: wrap;
  font-size: 0.92rem;
  color: var(--text-main);
}

.details-member-el {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  font-size: 0.75rem;
  font-weight: 600;
}

.details-mini-el {
  width: 14px;
  height: 14px;
  object-fit: contain;
}

.details-member-gear {
  font-size: 0.8rem;
  color: var(--text-muted);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.35rem;
}

.details-member-gear.empty {
  font-style: italic;
  color: var(--text-dim);
}

.details-build-tag {
  color: var(--accent-mint);
  font-weight: 600;
}

.details-gear-txt {
  color: var(--text-muted);
}

.details-stats-line {
  width: 100%;
  font-size: 0.75rem;
  color: var(--text-dim);
  margin-top: 0.15rem;
}

.details-empty-slot {
  font-size: 0.82rem;
  color: var(--text-dim);
  font-style: italic;
}

.details-synergies-box {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  padding: 0.9rem 1rem;
  background: rgba(11, 13, 18, 0.45);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
}

.synergy-group {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}

.synergy-label {
  font-size: 0.7rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--text-dim);
}

.synergy-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
}

.synergy-pill {
  font-size: 0.76rem;
  padding: 0.2rem 0.6rem;
  border-radius: 6px;
  border: 1px solid;
  background: rgba(18, 21, 28, 0.8);
}

/* Formulaire Notes & DPS dans la modale Détails + Éditeur */
.details-notes-form {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.form-textarea {
  width: 100%;
  background: var(--bg-dark);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  color: var(--text-main);
  font-family: inherit;
  font-size: 0.86rem;
  line-height: 1.5;
  padding: 0.65rem 0.85rem;
  outline: none;
  resize: vertical;
}

.form-textarea:focus {
  border-color: var(--accent-mint);
}

.details-notes-footer {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 0.75rem;
}

.save-confirm-text {
  font-size: 0.82rem;
  font-weight: 600;
  color: var(--accent-mint);
}

.editor-field-row.two-cols {
  display: grid;
  grid-template-columns: 1fr 200px;
  gap: 0.85rem;
}

.picker-build-el-icon {
  width: 16px;
  height: 16px;
  object-fit: contain;
}

@media (max-width: 900px) {
  .team-slots-grid {
    grid-template-columns: repeat(2, 1fr);
  }
}

@media (max-width: 640px) {
  .editor-field-row.two-cols {
    grid-template-columns: 1fr;
  }
  .team-title-row {
    flex-direction: column;
    align-items: flex-start;
    gap: 0.75rem;
  }
}

@media (max-width: 540px) {
  .team-slots-grid {
    grid-template-columns: 1fr;
  }
}
</style>
