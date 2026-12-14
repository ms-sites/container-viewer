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

test('kashrus option labels', () => {
  const r = { title: 't', ingredients: ing('ground beef', 'chicken', 'flour', 'romaine lettuce', 'red wine', 'pita bread'), steps: [] };
  const out = kosherize(r, { glatt: true, kemachYashan: true, pasYisrael: true, bugChecked: true, mevushal: true });
  assert.deepEqual(byOriginal(out, 'ground beef').labels, ['Glatt kosher']);
  assert.ok(byOriginal(out, 'flour').labels.includes('Yashan'));
  assert.ok(byOriginal(out, 'pita bread').labels.includes('Pas Yisrael'));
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
  const out = kosherize({ title: 't', ingredients: ing('chicken', 'bacon'), steps: [] }, { glatt: true });
  assert.deepEqual(byOriginal(out, 'bacon').labels, ['Glatt kosher']);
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

test('Pesach: chametz and kitniyot', () => {
  const r = { title: 't', ingredients: ing('all-purpose flour', 'white rice', 'panko breadcrumbs', 'matzah meal'), steps: [] };
  const ashk = kosherize(r, { pesach: true });
  assert.ok(byOriginal(ashk, 'all-purpose flour').changed);
  assert.ok(byOriginal(ashk, 'white rice').changed);
  assert.match(byOriginal(ashk, 'panko breadcrumbs').name, /matzah meal/i);
  assert.equal(byOriginal(ashk, 'matzah meal').changed, false);

  const seph = kosherize(r, { pesach: true, kitniyot: true });
  assert.equal(byOriginal(seph, 'white rice').changed, false);

  const nonGeb = kosherize(r, { pesach: true, nonGebrokts: true });
  assert.ok(byOriginal(nonGeb, 'matzah meal').changed);
  assert.match(byOriginal(nonGeb, 'panko breadcrumbs').name, /almond|potato/);

  const off = kosherize(r, { kitniyot: true, nonGebrokts: true });
  assert.equal(off.changes.length, 0, 'Pesach sub-options do nothing when Pesach is off');
});

test('prep notes from the recipe are kept', () => {
  const out = kosherize({ title: 't', ingredients: [{ name: 'butter', quantity: '2', unit: 'tbsp', notes: 'softened' }], steps: [] });
  assert.equal(out.recipe.ingredients[0].notes, 'softened');
});
