// Parse schema.org Recipe data (from recipe websites) without calling Claude.
const UNITS = ['cups?', 'c\\.', 'tablespoons?', 'tbsps?\\.?', 'tbs\\.?', 'teaspoons?', 'tsps?\\.?', 'grams?', 'g', 'kg', 'kilograms?',
  'ml', 'millilit(?:er|re)s?', 'l', 'lit(?:er|re)s?', 'ounces?', 'oz\\.?', 'pounds?', 'lbs?\\.?', 'pinch(?:es)?', 'dash(?:es)?',
  'cloves?', 'cans?', 'packages?', 'sticks?', 'slices?', 'bunch(?:es)?', 'handfuls?', 'sprigs?', 'quarts?', 'pints?'];
const QTY = '(?:\\d+\\s+\\d+\\/\\d+|\\d+\\/\\d+|\\d+(?:\\.\\d+)?(?:\\s*-\\s*\\d+(?:\\.\\d+)?)?|[¼½¾⅓⅔⅛]|\\d+\\s*[¼½¾⅓⅔⅛])';
const LINE = new RegExp(`^\\s*(${QTY})?\\s*(?:(${UNITS.join('|')})\\b\\.?)?\\s*(?:of\\s+)?(.*)$`, 'i');

export function parseIngredientLine(line) {
  const text = String(line).replace(/\s+/g, ' ').trim();
  const m = text.match(LINE);
  let [, quantity = '', unit = '', rest = text] = m || [];
  let notes = '';
  const comma = rest.indexOf(',');
  if (comma > 0) { notes = rest.slice(comma + 1).trim(); rest = rest.slice(0, comma); }
  const paren = rest.match(/\(([^)]*)\)/);
  if (paren) { notes = [paren[1], notes].filter(Boolean).join(', '); rest = rest.replace(paren[0], ''); }
  return { name: rest.trim() || text, quantity: quantity.trim(), unit: unit.trim(), notes, estimated: false };
}

export function structuredToRecipe(s) {
  return {
    isRecipe: s.ingredientLines.length > 0,
    title: s.title || 'Recipe',
    description: s.description || '',
    servings: s.servings || '',
    totalTime: '',
    ingredients: s.ingredientLines.map(parseIngredientLine),
    steps: s.instructionLines,
    tips: [],
  };
}
