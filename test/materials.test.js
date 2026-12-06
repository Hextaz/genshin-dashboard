import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  classifyMaterial,
  characterLevelExp,
  extractCosts,
  computeRequirements,
  applyInventory,
  sumRequirements,
  yattaIdForGoal
} from '../server/materials.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const fixture = (name) => JSON.parse(readFileSync(join(__dirname, 'fixtures', name), 'utf8'));

const furina = fixture('yatta-avatar-10000089.json');
const ayaka = fixture('yatta-avatar-10000002.json');
const uraku = fixture('yatta-weapon-11514.json');

const byId = (rows) => Object.fromEntries(rows.map(r => [r.id, r]));
const countOf = (rows, id) => byId(rows)[id]?.required ?? 0;
const sumCategory = (rows, category) =>
  rows.filter(r => r.category === category).reduce((s, r) => s + r.required, 0);

const FULL_CHAR_GOAL = {
  target_type: 'character',
  current_level: 1,
  target_level: 90,
  talent_normal_current: 1,
  talent_normal_target: 10,
  talent_skill_current: 1,
  talent_skill_target: 10,
  talent_burst_current: 1,
  talent_burst_target: 10,
  is_level_done: 0,
  is_talents_done: 0
};

describe('Matériaux - classification', () => {
  it('classe chaque famille de matériau par identifiant et rareté', () => {
    assert.equal(classifyMaterial(202, 3), 'mora');
    assert.equal(classifyMaterial(100021, 1), 'local');
    assert.equal(classifyMaterial(101238, 1), 'local');
    assert.equal(classifyMaterial(104003, 4), 'char_exp');
    assert.equal(classifyMaterial(104013, 3), 'weapon_ore');
    assert.equal(classifyMaterial(104124, 5), 'gem');
    assert.equal(classifyMaterial(104319, 5), 'crown');
    assert.equal(classifyMaterial(104343, 4), 'book');
    assert.equal(classifyMaterial(112040, 3), 'mob');
    assert.equal(classifyMaterial(113057, 4), 'world_boss');
    assert.equal(classifyMaterial(113056, 5), 'weekly_boss');
    assert.equal(classifyMaterial(114028, 5), 'weapon_domain');
    assert.equal(classifyMaterial(999999, 1), 'other');
  });
});

describe('Matériaux - EXP de personnage', () => {
  it('totalise 8 362 650 EXP du niveau 1 au niveau 90', () => {
    assert.equal(characterLevelExp(1, 90), 8362650);
  });

  it('additionne les tranches partielles et renvoie 0 sans progression', () => {
    assert.equal(characterLevelExp(1, 20) + characterLevelExp(20, 90), 8362650);
    assert.equal(characterLevelExp(90, 90), 0);
    assert.equal(characterLevelExp(90, 80), 0);
  });

  it('rejette un niveau hors bornes plutôt que de renvoyer un faux total', () => {
    assert.throws(() => characterLevelExp(0, 90), RangeError);
    assert.throws(() => characterLevelExp(1, 91), RangeError);
    assert.throws(() => characterLevelExp(1, 85), RangeError);
  });
});

describe('Matériaux - extraction des coûts Yatta', () => {
  it('extrait les 6 élévations et les 3 aptitudes actives d\'un personnage', () => {
    const costs = extractCosts(furina, 'character');
    assert.equal(costs.ascension.length, 6);
    assert.equal(costs.ascension[5].unlockMaxLevel, 90);
    for (const key of ['normal', 'skill', 'burst']) {
      assert.equal(Object.keys(costs.talents[key]).length, 9, key);
      assert.ok(costs.talents[key][10], key);
    }
    assert.equal(costs.items['113056'].name, 'Masse sans lumière');
  });

  it('ignore le sprint alternatif (Ayaka) pour identifier compétence et déchaînement', () => {
    const costs = extractCosts(ayaka, 'character');
    const burstLv2 = costs.talents.burst[2].items;
    const skillLv2 = costs.talents.skill[2].items;
    assert.equal(ayaka.talent['2'].type, 0, 'le sprint est bien une aptitude de type 0');
    assert.deepEqual(burstLv2, ayaka.talent['4'].promote['2'].costItems);
    assert.deepEqual(skillLv2, ayaka.talent['1'].promote['2'].costItems);
  });

  it('refuse une fiche personnage sans aptitudes exploitables', () => {
    assert.throws(() => extractCosts({ ...furina, talent: {} }, 'character'), /aptitude/i);
  });

  it('extrait les élévations d\'une arme sans aptitudes', () => {
    const costs = extractCosts(uraku, 'weapon');
    assert.equal(costs.ascension.length, 6);
    assert.equal(costs.talents, undefined);
  });
});

describe('Matériaux - calcul des besoins', () => {
  const furinaCosts = extractCosts(furina, 'character');

  it('calcule le total canonique d\'un personnage 5★ 1→90 avec aptitudes 10/10/10', () => {
    const rows = computeRequirements(furinaCosts, FULL_CHAR_GOAL);
    assert.equal(countOf(rows, 101238), 168);           // Produit régional
    assert.equal(countOf(rows, 113057), 46);            // Boss de monde
    assert.equal(countOf(rows, 104121), 1);
    assert.equal(countOf(rows, 104122), 9);
    assert.equal(countOf(rows, 104123), 9);
    assert.equal(countOf(rows, 104124), 6);
    assert.equal(sumCategory(rows, 'weekly_boss'), 18); // 6 par aptitude
    assert.equal(countOf(rows, 104319), 3);             // Couronnes
    assert.equal(countOf(rows, 104341), 9);             // 3 livres verts x3
    assert.equal(countOf(rows, 104342), 63);
    assert.equal(countOf(rows, 104343), 114);
    assert.equal(countOf(rows, 104003), 419);           // Leçons du héros
    // Moras : élévations 420k + aptitudes 3 x 1 652 500 + EXP 8 362 650 / 5
    assert.equal(countOf(rows, 202), 420000 + 3 * 1652500 + 1672530);
  });

  it('ne compte que les élévations franchies entre 80 et 90', () => {
    const rows = computeRequirements(furinaCosts, {
      ...FULL_CHAR_GOAL, current_level: 80, talent_normal_target: 1, talent_skill_target: 1, talent_burst_target: 1
    });
    const last = furina.upgrade.promote[6].costItems;
    for (const [id, qty] of Object.entries(last)) assert.equal(countOf(rows, Number(id)), qty, id);
    assert.equal(sumCategory(rows, 'book'), 0);
  });

  it('ne demande rien quand l\'objectif est déjà atteint', () => {
    const rows = computeRequirements(furinaCosts, {
      ...FULL_CHAR_GOAL,
      current_level: 90,
      talent_normal_current: 10, talent_skill_current: 10, talent_burst_current: 10
    });
    assert.deepEqual(rows, []);
  });

  it('exclut les blocs déjà cochés (niveau / aptitudes)', () => {
    const rows = computeRequirements(furinaCosts, { ...FULL_CHAR_GOAL, is_level_done: 1, is_talents_done: 1 });
    assert.deepEqual(rows, []);
  });

  it('calcule les élévations d\'une arme 5★ 1→90 (minerai d\'amélioration exclu)', () => {
    const rows = computeRequirements(extractCosts(uraku, 'weapon'), {
      target_type: 'weapon', current_level: 1, target_level: 90, is_level_done: 0
    });
    const domain = rows.filter(r => r.category === 'weapon_domain').sort((a, b) => a.rank - b.rank);
    assert.deepEqual(domain.map(r => r.required), [5, 14, 14, 6]);
    assert.equal(countOf(rows, 202), 225000);
    assert.equal(sumCategory(rows, 'weapon_ore'), 0);
  });
});

describe('Matériaux - inventaire et récapitulatif', () => {
  it('calcule le manquant sans jamais descendre sous zéro', () => {
    const rows = applyInventory(
      [{ id: 1, required: 10 }, { id: 2, required: 5 }, { id: 3, required: 4 }],
      { 1: 3, 2: 50 }
    );
    assert.deepEqual(rows.map(r => [r.owned, r.missing]), [[3, 7], [50, 0], [0, 4]]);
  });

  it('additionne les besoins de plusieurs objectifs par matériau', () => {
    const total = sumRequirements([
      [{ id: 1, name: 'A', required: 10 }, { id: 2, name: 'B', required: 1 }],
      [{ id: 1, name: 'A', required: 5 }]
    ]);
    assert.equal(byId(total)[1].required, 15);
    assert.equal(byId(total)[2].required, 1);
  });

  it('résout l\'identifiant Yatta du Voyageur selon son élément', () => {
    assert.equal(yattaIdForGoal({ target_type: 'character', character_id: 10000005 }, 'Dendro'), '10000005-dendro');
    assert.equal(yattaIdForGoal({ target_type: 'character', character_id: 10000089 }, 'Pyro'), '10000089');
    assert.equal(yattaIdForGoal({ target_type: 'weapon', weapon_id: 11514 }, 'Pyro'), '11514');
  });
});

describe('Matériaux - API REST', async () => {
  const { default: app } = await import('../server/index.js');
  const { default: db } = await import('../server/db.js');
  const goalId = `test-mat-${Date.now()}`;

  after(() => {
    db.prepare('DELETE FROM upgrade_planner WHERE id = ?').run(goalId);
    db.prepare('DELETE FROM material_inventory WHERE material_id = ?').run(999101238);
  });

  it('valide la quantité possédée (entier ≥ 0)', async () => {
    for (const owned of [-1, 1.5, 'abc', null]) {
      const res = await app.request('/api/inventory/101238', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ owned })
      });
      assert.equal(res.status, 400, String(owned));
    }
    const badId = await app.request('/api/inventory/abc', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ owned: 1 })
    });
    assert.equal(badId.status, 400);

    const ok = await app.request('/api/inventory/999101238', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ owned: 12 })
    });
    assert.equal(ok.status, 200);
    const row = db.prepare('SELECT owned FROM material_inventory WHERE material_id = ?').get(999101238);
    assert.equal(row.owned, 12);
  });

  it('renvoie besoins par objectif et récap global depuis le cache des coûts', async () => {
    db.prepare(`INSERT OR REPLACE INTO material_costs (kind, yatta_id, data_json) VALUES ('character', '10000089', ?)`)
      .run(JSON.stringify(extractCosts(furina, 'character')));
    db.prepare(`INSERT INTO upgrade_planner (id, target_type, character_id, name, tier, current_level, target_level,
      talent_normal_current, talent_normal_target, talent_skill_current, talent_skill_target, talent_burst_current, talent_burst_target)
      VALUES (?, 'character', 10000089, 'Furina', 'S', 80, 90, 1, 1, 1, 1, 1, 1)`).run(goalId);

    const res = await app.request('/api/materials/plan?tier=S');
    assert.equal(res.status, 200);
    const body = await res.json();
    const goal = body.goals.find(g => g.id === goalId);
    assert.ok(goal, 'objectif présent');
    assert.equal(goal.error, undefined);
    assert.ok(goal.materials.some(m => m.id === 113057 && m.required === 20));
    assert.ok(body.summary.some(m => m.id === 113057 && m.required >= 20 && 'missing' in m));

    const bad = await app.request('/api/materials/plan?tier=Z');
    assert.equal(bad.status, 400);
  });
});

describe('Matériaux - helpers client', () => {
  it('regroupe par catégorie dans l\'ordre fourni et recalcule le manquant avec l\'inventaire local', async () => {
    const { groupMaterialsByCategory } = await import('../client/src/api.js');
    const categories = [{ id: 'local', label: 'Produits régionaux' }, { id: 'weekly_boss', label: 'Boss hebdomadaires' }, { id: 'mora', label: 'Mora' }];
    const rows = [
      { id: 202, category: 'mora', required: 100 },
      { id: 101238, category: 'local', required: 168 },
      { id: 113056, category: 'weekly_boss', required: 6 }
    ];
    const groups = groupMaterialsByCategory(rows, categories, { 101238: 200, 113056: 2 });
    assert.deepEqual(groups.map(g => g.id), ['local', 'weekly_boss', 'mora']);
    assert.deepEqual(groups[0].items[0], { id: 101238, category: 'local', required: 168, owned: 200, missing: 0 });
    assert.equal(groups[1].items[0].missing, 4);
    assert.equal(groups[1].missingCount, 1);
    assert.equal(groups[0].missingCount, 0);
  });

  it('n\'affiche pas les catégories vides', async () => {
    const { groupMaterialsByCategory } = await import('../client/src/api.js');
    const groups = groupMaterialsByCategory([], [{ id: 'local', label: 'x' }], {});
    assert.deepEqual(groups, []);
  });
});

describe('Matériaux - tri', () => {
  it('trie par catégorie puis par identifiant (famille groupée par rareté croissante)', async () => {
    const { sortMaterials } = await import('../server/materials.js');
    const rows = sortMaterials([
      { id: 104124, category: 'gem', name: 'Pierre de lazurite', rank: 5 },
      { id: 202, category: 'mora', name: 'Mora', rank: 3 },
      { id: 104121, category: 'gem', name: 'Éclat de lazurite', rank: 2 },
      { id: 101238, category: 'local', name: 'Lys', rank: 1 }
    ]);
    assert.deepEqual(rows.map(r => r.id), [101238, 104121, 104124, 202]);
  });
});
