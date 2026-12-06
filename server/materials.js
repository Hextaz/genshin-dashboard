// Calcul des matériaux nécessaires aux objectifs du planificateur.
// Fonctions pures (aucun accès DB/réseau) sauf fetchYattaDetail, isolée et injectable.

export const MORA_ID = 202;
export const HERO_WIT_ID = 104003;
const HERO_WIT_EXP = 20000;
const EXP_PER_MORA = 5; // 1 Mora dépensé pour 5 EXP de personnage

// EXP de personnage par palier du planificateur (mêmes paliers que LEVEL_STEPS côté client).
// Total 1 → 90 : 8 362 650 EXP (419 Leçons du héros).
const CHARACTER_EXP_BRACKETS = [
  [1, 20, 120175],
  [20, 40, 578325],
  [40, 50, 579100],
  [50, 60, 854125],
  [60, 70, 1195925],
  [70, 80, 1611875],
  [80, 90, 3423125]
];
export const LEVEL_STEPS = [1, ...CHARACTER_EXP_BRACKETS.map(([, to]) => to)];

export const CATEGORY_ORDER = [
  'local', 'gem', 'world_boss', 'mob', 'book', 'weekly_boss', 'crown',
  'weapon_domain', 'char_exp', 'weapon_ore', 'mora', 'other'
];

export const CATEGORY_LABELS = {
  local: 'Produits régionaux',
  gem: "Gemmes d'élévation",
  world_boss: 'Boss de monde',
  mob: 'Butins de monstres',
  book: "Livres d'aptitude",
  weekly_boss: 'Boss hebdomadaires',
  crown: 'Couronne de la sagesse',
  weapon_domain: "Matériaux d'arme (domaine)",
  char_exp: 'EXP de personnage',
  weapon_ore: "Minerai d'amélioration",
  mora: 'Mora',
  other: 'Autres'
};

export function classifyMaterial(id, rank) {
  const n = Number(id);
  if (n === MORA_ID) return 'mora';
  if (n >= 100000 && n < 102000) return 'local';
  if (n >= 104001 && n <= 104003) return 'char_exp';
  if (n >= 104011 && n <= 104013) return 'weapon_ore';
  if (n >= 104100 && n < 104300) return 'gem';
  if (n === 104319) return 'crown';
  if (n >= 104300 && n < 105000) return 'book';
  if (n >= 112000 && n < 113000) return 'mob';
  if (n >= 113000 && n < 114000) return rank >= 5 ? 'weekly_boss' : 'world_boss';
  if (n >= 114000 && n < 115000) return 'weapon_domain';
  return 'other';
}

function assertLevel(level) {
  if (!LEVEL_STEPS.includes(level)) {
    throw new RangeError(`Niveau invalide : ${level} (paliers acceptés : ${LEVEL_STEPS.join(', ')})`);
  }
}

export function characterLevelExp(from, to) {
  assertLevel(from);
  assertLevel(to);
  return CHARACTER_EXP_BRACKETS
    .filter(([start, end]) => start >= from && end <= to)
    .reduce((sum, [, , exp]) => sum + exp, 0);
}

function compactCost(costItems, coinCost) {
  return { items: costItems ? { ...costItems } : {}, mora: coinCost || 0 };
}

// Réduit une fiche détaillée Yatta (~50 Ko) à ses seuls coûts (~2 Ko) pour le cache SQLite.
export function extractCosts(detail, kind) {
  const promote = detail?.upgrade?.promote;
  if (!Array.isArray(promote) || promote.length === 0) {
    throw new Error(`Fiche Yatta ${detail?.id} sans paliers d'élévation`);
  }
  const ascension = promote
    .filter(p => p.promoteLevel > 0)
    .map(p => ({ unlockMaxLevel: p.unlockMaxLevel, ...compactCost(p.costItems, p.coinCost) }));

  const items = {};
  for (const [id, meta] of Object.entries(detail.items || {})) {
    items[id] = { name: meta.name, rank: meta.rank, icon: meta.icon };
  }

  const costs = { kind, ascension, items };
  if (kind !== 'character') return costs;

  // Aptitudes actives : type 0 = attaque normale puis compétence (le sprint alternatif
  // éventuel vient après), type 1 = déchaînement. Seules celles avec des coûts comptent.
  const upgradable = Object.entries(detail.talent || {})
    .filter(([, t]) => t.promote)
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([, t]) => t);
  const normals = upgradable.filter(t => t.type === 0);
  const burst = upgradable.find(t => t.type === 1);
  if (normals.length < 2 || !burst) {
    throw new Error(`Fiche Yatta ${detail.id} : aptitudes actives introuvables`);
  }

  const toLevels = (talent) => {
    const levels = {};
    for (const [lv, p] of Object.entries(talent.promote)) {
      if (Number(lv) >= 2 && Number(lv) <= 10) levels[lv] = compactCost(p.costItems, p.coinCost);
    }
    return levels;
  };
  costs.talents = { normal: toLevels(normals[0]), skill: toLevels(normals[1]), burst: toLevels(burst) };
  return costs;
}

function addTo(totals, id, qty) {
  if (!qty) return;
  totals.set(Number(id), (totals.get(Number(id)) || 0) + qty);
}

function addCost(totals, cost) {
  for (const [id, qty] of Object.entries(cost.items)) addTo(totals, id, qty);
  addTo(totals, MORA_ID, cost.mora);
}

const TALENT_FIELDS = [
  ['normal', 'talent_normal_current', 'talent_normal_target'],
  ['skill', 'talent_skill_current', 'talent_skill_target'],
  ['burst', 'talent_burst_current', 'talent_burst_target']
];

// Liste des matériaux requis pour un objectif, triée par catégorie puis rareté.
export function computeRequirements(costs, goal) {
  const totals = new Map();
  const from = Number(goal.current_level || 1);
  const to = Number(goal.target_level || from);

  if (!goal.is_level_done && to > from) {
    for (const step of costs.ascension) {
      if (step.unlockMaxLevel > from && step.unlockMaxLevel <= to) addCost(totals, step);
    }
    if (costs.kind === 'character') {
      const exp = characterLevelExp(from, to);
      addTo(totals, HERO_WIT_ID, Math.ceil(exp / HERO_WIT_EXP));
      addTo(totals, MORA_ID, exp / EXP_PER_MORA);
    }
  }

  if (costs.kind === 'character' && !goal.is_talents_done) {
    for (const [key, curField, targetField] of TALENT_FIELDS) {
      const cur = Number(goal[curField] || 1);
      const target = Math.min(Number(goal[targetField] || 1), 10);
      for (let lv = cur + 1; lv <= target; lv++) {
        const cost = costs.talents[key][lv];
        if (!cost) throw new Error(`Coût d'aptitude ${key} niveau ${lv} absent`);
        addCost(totals, cost);
      }
    }
  }

  const rows = [];
  for (const [id, required] of totals) {
    const meta = costs.items[id] || { name: `Objet ${id}`, rank: 1, icon: '' };
    rows.push({ id, name: meta.name, rank: meta.rank, icon: meta.icon, category: classifyMaterial(id, meta.rank), required });
  }
  return sortMaterials(rows);
}

export function sortMaterials(rows) {
  return rows.sort((a, b) =>
    CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category) ||
    a.id - b.id // les identifiants d'une même famille se suivent par rareté croissante
  );
}

export function sumRequirements(lists) {
  const merged = new Map();
  for (const rows of lists) {
    for (const row of rows) {
      const existing = merged.get(row.id);
      if (existing) existing.required += row.required;
      else merged.set(row.id, { ...row });
    }
  }
  return sortMaterials([...merged.values()]);
}

export function applyInventory(rows, inventory) {
  return rows.map(row => {
    const owned = inventory[row.id] || 0;
    return { ...row, owned, missing: Math.max(0, row.required - owned) };
  });
}

const TRAVELER_IDS = [10000005, 10000007];

export function yattaIdForGoal(goal, travelerElement) {
  if (goal.target_type === 'weapon') return String(goal.weapon_id);
  const id = Number(goal.character_id);
  if (TRAVELER_IDS.includes(id)) return `${TRAVELER_IDS[0]}-${String(travelerElement).toLowerCase()}`;
  return String(id);
}

const YATTA_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';

export async function fetchYattaDetail(kind, yattaId, fetchImpl = fetch) {
  const endpoint = kind === 'weapon' ? 'weapon' : 'avatar';
  const url = `https://gi.yatta.moe/api/v2/fr/${endpoint}/${encodeURIComponent(yattaId)}`;
  const res = await fetchImpl(url, { headers: { 'User-Agent': YATTA_UA } });
  if (!res.ok) throw new Error(`Yatta HTTP ${res.status} pour ${endpoint}/${yattaId}`);
  const json = await res.json();
  if (!json.data || typeof json.data !== 'object') throw new Error(`Réponse Yatta vide pour ${endpoint}/${yattaId}`);
  return json.data;
}
