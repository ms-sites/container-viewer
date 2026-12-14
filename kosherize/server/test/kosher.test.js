import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kosherize, classifyIngredient } from '../public/shared/kosher.js';

const ing = (...names) => names.map((name) => ({ name, quantity: '', unit: '', notes: '' }));
const byOriginal = (out, name) => out.recipe.ingredients.find((i) => (i.original || i.name) === name);

test('look-alikes are not treated as dairy, meat or eggs', () => {
  for (const name of ['peanut butter', 'coconut milk', 'butternut squash', 'cream of tartar', 'eggplant', 'oat milk']) {
    const e = classifyIngredient(name);
    assert.ok(!e || e.kosherIf, `${name} -> ${e?.key}`);
  }
  assert.equal(classifyIngredient('swiss chard').key, 'leafy');
  assert.equal(classifyIngredient('oyster mushrooms'), null);
  assert.equal(classifyIngredient('turkey bacon').kind, 'poultry');
  assert.equal(classifyIngredient('beef salami').kind, 'meat');
});

test('treif is always replaced; choice depends on meal type', () => {
  const meat = kosherize({ title: 't', ingredients: ing('chicken thighs', 'bacon', 'shrimp'), steps: ['Fry the bacon.'] });
  assert.equal(meat.mealType, 'meat');
  assert.match(byOriginal(meat, 'bacon').name, /beef fry/);
  assert.match(byOriginal(meat, 'shrimp').name, /chicken/, 'no fish substitute in a meat dish');
  assert.equal(meat.recipe.steps[0], 'Fry the beef fry.');

  const parve = kosherize({ title: 't', ingredients: ing('shrimp', 'garlic'), steps: [] });
  assert.match(byOriginal(parve, 'shrimp').name, /imitation shrimp/);
});

test('meat and dairy are never combined', () => {
  const r = { title: 't', ingredients: ing('chicken breast', 'heavy cream', 'parmesan cheese', 'butter'), steps: ['Melt the butter, add cream and Parmesan.'] };
  const meat = kosherize(r);
  assert.equal(meat.mealType, 'meat');
  assert.equal(meat.changes.length, 3);
  assert.equal(meat.recipe.steps[0], 'Melt the margarine, add coconut cream and Nutritional yeast.');

  const dairy = kosherize(r, { mealType: 'dairy' });
  assert.match(byOriginal(dairy, 'chicken breast').name, /plant-based/);
  assert.equal(byOriginal(dairy, 'butter').changed, false);
});

test('peanut butter in a step is not rewritten when butter is swapped', () => {
  const out = kosherize({ title: 't', ingredients: ing('ground beef', 'butter', 'peanut butter'), steps: ['Mix butter and peanut butter.'] });
  assert.equal(out.recipe.steps[0], 'Mix margarine and peanut butter.');
});

test('kashrut option labels', () => {
  const r = { title: 't', ingredients: ing('ground beef', 'chicken', 'flour', 'romaine lettuce', 'red wine', 'pita bread'), steps: [] };
  const out = kosherize(r, { beitYosef: false, glatt: true, kemachYashan: true, pasYisrael: true, bugChecked: true, mevushal: true });
  assert.deepEqual(byOriginal(out, 'ground beef').labels, ['Glatt kosher']);
  assert.ok(byOriginal(out, 'flour').labels.includes('Yashan'));
  assert.ok(byOriginal(out, 'pita bread').labels.includes('Pat Yisrael'));
  assert.ok(byOriginal(out, 'romaine lettuce').labels.includes('Check for insects'));
  assert.ok(byOriginal(out, 'red wine').labels.includes('Kosher mevushal'));

  const by = kosherize(r, { beitYosef: true });
  assert.deepEqual(byOriginal(by, 'ground beef').labels, ['Chalak Beit Yosef']);
  assert.deepEqual(byOriginal(by, 'chicken').labels, ['Beit Yosef shechita']);

  const cy = kosherize({ title: 't', ingredients: ing('milk', 'cheddar cheese'), steps: [] }, { chalavYisrael: true });
  assert.equal(cy.mealType, 'dairy');
  assert.ok(cy.recipe.ingredients.every((i) => i.labels.includes('Chalav Yisrael')));
});

test('substitutes get labels for what is actually used', () => {
  const out = kosherize({ title: 't', ingredients: ing('chicken', 'bacon'), steps: [] });
  assert.ok(byOriginal(out, 'bacon').labels.includes('Chalak Beit Yosef'), 'Beit Yosef is the default');
});

test('fish flavourings in a meat dish, and fish + meat warning', () => {
  const out = kosherize({ title: 't', ingredients: ing('beef brisket', 'Worcestershire sauce', 'salmon fillet'), steps: [] });
  assert.match(byOriginal(out, 'Worcestershire sauce').name, /fish-free/);
  assert.ok(out.warnings.some((w) => /fish and meat/.test(w)));
});

test('Beit Yosef warns about fish with dairy', () => {
  const out = kosherize({ title: 't', ingredients: ing('salmon', 'cream cheese'), steps: [] }, { beitYosef: true });
  assert.ok(out.warnings.some((w) => /Beit Yosef/.test(w)));
});

test('Pesach for Edot HaMizrach: chametz replaced, kitniyot kept', () => {
  const r = { title: 't', ingredients: ing('all-purpose flour', 'white rice', 'chickpeas', 'panko breadcrumbs', 'matzah meal'), steps: [] };
  const out = kosherize(r, { pesach: true });
  assert.ok(byOriginal(out, 'all-purpose flour').changed);
  assert.match(byOriginal(out, 'panko breadcrumbs').name, /matzah meal/i);
  assert.equal(byOriginal(out, 'white rice').changed, false);
  assert.equal(byOriginal(out, 'chickpeas').changed, false);
  assert.ok(byOriginal(out, 'chickpeas').labels.includes('Kitniyot, kasher l’Pesach'));
  assert.equal(byOriginal(out, 'matzah meal').changed, false, 'gebrokts is fine');
  assert.ok(out.notes.some((n) => /Kitniyot are permitted/.test(n)));

  const noRice = kosherize(r, { pesach: true, noRice: true });
  assert.ok(byOriginal(noRice, 'white rice').changed);
  assert.equal(byOriginal(noRice, 'chickpeas').changed, false);

  assert.equal(kosherize(r, { noRice: true }).changes.length, 0, 'no-rice does nothing outside Pesach');
});

test('defaults follow Maran: Beit Yosef, Bishul Yisrael, six-hour wait, Basari terms', () => {
  const out = kosherize({ title: 't', ingredients: ing('lamb shoulder'), steps: [] });
  assert.deepEqual(byOriginal(out, 'lamb shoulder').labels, ['Chalak Beit Yosef']);
  assert.ok(out.notes.some((n) => /six hours/.test(n)));
  assert.ok(out.notes.some((n) => /places the food on the fire/.test(n)));
  assert.equal(byOriginal(out, 'lamb shoulder').category, 'meat');
});

test('prep notes from the recipe are kept', () => {
  const out = kosherize({ title: 't', ingredients: [{ name: 'butter', quantity: '2', unit: 'tbsp', notes: 'softened' }], steps: [] });
  assert.equal(out.recipe.ingredients[0].notes, 'softened');
});
