// Kosherize rules engine.
// Pure ES module with no dependencies: the server imports it for the API and
// the browser imports it so kashrus options apply instantly without a round trip.
//
// This is a guide for home cooks, not a psak. The UI always shows a
// "consult your rabbi" note and every packaged item still needs a reliable hechsher.

/** The options a user can turn on. Order here is the order shown on screen. */
export const KOSHER_OPTIONS = [
  { id: 'glatt', label: 'Glatt kosher', group: 'Meat & poultry',
    help: 'Beef, veal and lamb must be Glatt; poultry from a mehadrin hechsher.' },
  { id: 'beitYosef', label: 'Beit Yosef', group: 'Meat & poultry',
    help: 'Chalak Beit Yosef meat, Beit Yosef shechita poultry, and Sephardic customs (e.g. fish with dairy).' },
  { id: 'kemachYashan', label: 'Kemach Yashan (Yoshon)', group: 'Grains & bread',
    help: 'Wheat, barley, oats, rye and spelt products must be Yashan.' },
  { id: 'pasYisrael', label: 'Pas Yisrael', group: 'Grains & bread',
    help: 'Store-bought bread, crackers and baked goods must be Pas Yisrael.' },
  { id: 'chalavYisrael', label: 'Chalav Yisrael', group: 'Dairy',
    help: 'All milk, cheese, butter, cream and yogurt must be Chalav Yisrael.' },
  { id: 'bishulYisrael', label: 'Bishul Yisrael', group: 'Cooking',
    help: 'Adds a reminder that a Jew lights the fire, and flags cooked store-bought items.' },
  { id: 'bugChecked', label: 'Bug-checked produce', group: 'Produce',
    help: 'Flags leafy greens, herbs, berries and other produce that must be checked or bought certified insect-free.' },
  { id: 'mevushal', label: 'Mevushal wine', group: 'Wine',
    help: 'Wine and grape juice must be mevushal.' },
  { id: 'pesach', label: 'Kosher for Pesach', group: 'Pesach',
    help: 'Replaces chametz and requires Kosher for Passover certification.' },
  { id: 'kitniyot', label: 'I eat kitniyot on Pesach', group: 'Pesach', requires: 'pesach',
    help: 'Sephardic custom. Leave off to replace rice, corn, legumes and similar.' },
  { id: 'nonGebrokts', label: 'Non-gebrokts', group: 'Pesach', requires: 'pesach',
    help: 'No matzah or matzah meal that touches liquid.' },
];

export const MEAL_TYPES = [
  { id: 'auto', label: 'Auto' },
  { id: 'meat', label: 'Fleishig (meat)' },
  { id: 'dairy', label: 'Milchig (dairy)' },
  { id: 'parve', label: 'Parve' },
];

export const DEFAULT_SETTINGS = Object.freeze({
  mealType: 'auto',
  ...Object.fromEntries(KOSHER_OPTIONS.map((o) => [o.id, false])),
});

// A substitute. kind/tags describe the substitute itself so labels (Glatt,
// Chalav Yisrael...) apply to what will actually be used.
const sub = (name, short = name, note, kind = 'other', tags = ['hechsher']) => ({ name, short, note, kind, tags });
const meatSub = (name, short, note, tags = []) => sub(name, short, note, 'meat', tags);
const poultrySub = (name, short, note, tags = []) => sub(name, short, note, 'poultry', tags);
const fishSub = (name, short, note, tags = []) => sub(name, short, note, 'fish', tags);

// Each entry: key, match (regex on the lower-cased ingredient), optional exclude,
// kind ('meat' | 'poultry' | 'dairy' | 'fish' | 'egg' | 'other'), tags, and subs.
// Entries are tried in order and the first match wins, so specific entries
// ("peanut butter", "turkey bacon") come before general ones ("butter", "bacon").
//
// Tags:
//   treif       never kosher; must be replaced (subs keyed by meal type)
//   minorFish   fish used as a flavouring (problem in a meat dish)
//   grain5      one of the five grains (Yashan, chametz)
//   pas         baked bread product (Pas Yisrael)
//   wine        grape wine / juice (must be kosher; mevushal option)
//   bugs        produce that needs checking for insects
//   kitniyot    kitniyot on Pesach
//   chametz     chametz on Pesach (most grain5 items)
//   gebrokts    matzah product that may get wet
//   hechsher    packaged item that needs a reliable hechsher
//   cooked      cooked/prepared store item (Bishul Yisrael)
//   liver       must be broiled
//   eggs        check for blood spots
const INGREDIENTS = [
  // ---------- Things that look like a trigger word but are not ----------
  { key: 'parve-lookalike', kind: 'other', tags: [],
    match: /\b(peanut|almond|cashew|sunflower|apple|cocoa|shea|nut|seed|soy|pumpkin)\s+butter\b|\bbutternut\b|\bbutter\s*(lettuce|beans?)\b|\bcream of tartar\b|\bcoconut (milk|cream)\b|\b(oat|almond|soy|rice|cashew|hemp|pea) milk\b|\beggplants?\b|\begg ?(replacer|free)\b|\bnon-?dairy\b|\bparve\b|\bvegan\b|\bplant-based\b|\bimitation\b/,
    kosherIf: true },

  // ---------- Treif: pork ----------
  { key: 'bacon', kind: 'meat', tags: ['treif'], match: /\bbacon\b|\blardons?\b|\bguanciale\b|\bpancetta\b/,
    exclude: /\b(turkey|beef|veggie|vegan|imitation|kosher|facon)\b/,
    reason: 'Pork is not kosher.',
    subs: { meat: meatSub('beef fry (kosher beef bacon) or kosher turkey bacon', 'beef fry', undefined, ['hechsher', 'cooked']),
            other: sub('smoked imitation bacon bits or smoked tempeh (parve)', 'veggie bacon') } },
  { key: 'ham', kind: 'meat', tags: ['treif'], match: /\bham\b|\bprosciutto\b|\bjamón\b|\bjamon\b|\bspeck\b/,
    exclude: /\bhamburger\b/,
    reason: 'Pork is not kosher.',
    subs: { meat: poultrySub('smoked turkey breast or beef bresaola', 'smoked turkey', undefined, ['hechsher', 'cooked']),
            other: fishSub('smoked salmon (lox)', 'smoked salmon', 'Or plant-based deli slices to keep it non-fish.', ['hechsher']) } },
  { key: 'pork-sausage', kind: 'meat', tags: ['treif'],
    match: /\b(chorizo|pepperoni|salami|kielbasa|andouille|bratwurst|italian sausage|breakfast sausage|pork sausage|sausage|hot dogs?|frankfurters?|mortadella|soppressata|nduja)\b/,
    exclude: /\b(kosher|beef|chicken|turkey|veal|lamb)\b/,
    reason: 'Sausages and cured meats are usually pork; only certified kosher versions may be used.',
    subs: { meat: meatSub('kosher beef or chicken sausage of the same style', 'kosher sausage', undefined, ['hechsher', 'cooked']),
            other: sub('plant-based sausage of the same style (parve)', 'plant-based sausage') } },
  { key: 'lard', kind: 'meat', tags: ['treif'], match: /\blard\b|\bpork fat\b|\bbacon (fat|grease|drippings)\b/,
    reason: 'Lard is pork fat.',
    subs: { meat: poultrySub('schmaltz (chicken fat)', 'schmaltz'),
            other: sub('vegetable shortening (parve)', 'shortening') } },
  { key: 'pork', kind: 'meat', tags: ['treif'],
    match: /\bpork\b|\bpig\b|\bpiglet\b|\bboar\b|\bcarnitas\b|\bchicharr?ones?\b|\bspare ?ribs\b|\bbaby back ribs\b/,
    reason: 'Pork is not kosher.',
    subs: { meat: meatSub('veal or boneless chicken thighs (same cut size)', 'veal'),
            other: sub('extra-firm tofu or jackfruit (parve)', 'tofu', undefined, 'other', []) } },

  // ---------- Treif: shellfish & non-kosher fish ----------
  { key: 'shrimp', kind: 'fish', tags: ['treif'], match: /\bshrimps?\b|\bprawns?\b|\bscampi\b|\blangoustines?\b|\bcrawfish\b|\bcrayfish\b/,
    reason: 'Shellfish is not kosher.',
    subs: { other: fishSub('kosher imitation shrimp (made from pollock) or chunks of firm white fish', 'kosher imitation shrimp', undefined, ['hechsher']),
            meat: poultrySub('diced chicken breast', 'chicken', 'Fish is not cooked with meat, so chicken replaces the shrimp here.') } },
  { key: 'crab', kind: 'fish', tags: ['treif'], match: /\bcrabs?\b|\bcrabmeat\b|\blobsters?\b/,
    exclude: /\bimitation\b|\bkosher\b/,
    reason: 'Shellfish is not kosher.',
    subs: { other: fishSub('kosher imitation crab (surimi) or flaked cod/halibut', 'kosher imitation crab', undefined, ['hechsher']),
            meat: poultrySub('shredded chicken', 'chicken') } },
  { key: 'mollusks', kind: 'fish', tags: ['treif'],
    match: /\b(clams?|mussels?|oysters?|scallops?|squid|calamari|octopus|cuttlefish|abalone|conch|sea urchin|uni|escargots?|snails?)\b/,
    exclude: /\boyster mushrooms?\b|\bkosher\b/,
    reason: 'Shellfish and mollusks are not kosher.',
    subs: { any: sub('king oyster mushrooms (sliced into rounds) or hearts of palm', 'king oyster mushrooms', undefined, 'other', []) } },
  { key: 'oyster-sauce', kind: 'other', tags: ['treif'], match: /\boyster sauce\b/,
    exclude: /\bkosher\b|\bvegetarian\b|\bmushroom\b/,
    reason: 'Regular oyster sauce is made from oysters.',
    subs: { other: sub('kosher vegetarian "oyster" sauce (mushroom based)', 'vegetarian oyster sauce') } },
  { key: 'treif-fish', kind: 'fish', tags: ['treif'],
    match: /\b(catfish|eel|unagi|shark|monkfish|swordfish|sturgeon|caviar|skate|stingray|puffer|blowfish|lamprey)\b/,
    exclude: /\bsalmon caviar\b|\bkosher\b/,
    reason: 'This fish lacks kosher signs (fins and scales).',
    subs: { other: fishSub('cod, halibut or salmon', 'white fish', 'For caviar use salmon roe or kosher whitefish caviar.'),
            meat: poultrySub('chicken', 'chicken') } },

  // ---------- Treif: other animals & animal products ----------
  { key: 'treif-animals', kind: 'meat', tags: ['treif'],
    match: /\b(rabbit|hare|frog legs?|alligator|horse ?meat|kangaroo|camel|venison)\b/,
    reason: 'This animal is not kosher (or not available kosher-slaughtered).',
    subs: { meat: poultrySub('chicken thighs', 'chicken'), other: sub('mushrooms or tofu (parve)', 'mushrooms', undefined, 'other', []) } },
  { key: 'blood', kind: 'meat', tags: ['treif'], match: /\bblood\b|\bblack pudding\b|\bmorcilla\b/,
    reason: 'Blood is forbidden.',
    subs: { meat: sub('omit', 'omit', undefined, 'other', []), other: sub('omit', 'omit', undefined, 'other', []) } },
  { key: 'gelatin', kind: 'other', tags: ['hechsher'], match: /\bgelatin[e]?\b/,
    reason: 'Most gelatin is from non-kosher animals.',
    subs: { any: sub('kosher-certified gelatin, or agar agar (parve; use ⅓ the amount)', 'kosher gelatin') },
    alwaysReplace: true },
  { key: 'carmine', kind: 'other', tags: [], match: /\bcarmine\b|\bcochineal\b|\bnatural red 4\b/,
    reason: 'Carmine is made from insects.',
    subs: { any: sub('beet powder or a kosher red food colouring', 'beet powder', undefined, 'other', []) }, alwaysReplace: true },

  // ---------- Fish used as flavouring (meat + fish issue) ----------
  { key: 'worcestershire', kind: 'fish', tags: ['minorFish', 'hechsher'], match: /\bworcestershire\b/,
    reason: 'Worcestershire sauce usually contains anchovies.',
    meatSub: sub('fish-free kosher Worcestershire, or soy sauce + a few drops of vinegar', 'fish-free Worcestershire',
      'Some poskim permit a brand whose fish is under 1/60 — check the label (e.g. "OU-Fish") and ask your rav.') },
  { key: 'fish-sauce', kind: 'fish', tags: ['minorFish', 'hechsher'], match: /\bfish sauce\b|\bnam pla\b|\bnuoc mam\b|\bdashi\b|\bbonito\b/,
    reason: 'Fish sauce is made from fish.',
    meatSub: sub('soy sauce with a pinch of crumbled nori', 'soy sauce') },
  { key: 'anchovy', kind: 'fish', tags: ['minorFish', 'hechsher'], match: /\banchov(y|ies)\b/,
    reason: 'Anchovies are fish.',
    meatSub: sub('capers + a little white miso', 'capers and miso') },

  // ---------- Dairy look-alikes that are actually meat ----------
  { key: 'broth-meat', kind: 'meat', tags: ['hechsher', 'cooked'],
    match: /\b(chicken|beef|veal|turkey|bone|lamb|meat)\s+(broth|stock|bouillon|consomm[eé]|base|soup)\b|\bbouillon cubes?\b/,
    exclude: /\b(vegetable|veggie|parve|imitation|consomm[eé] powder \(parve\))\b/,
    toNonMeat: sub('vegetable broth (or parve "chicken-flavoured" consommé)', 'vegetable broth') },

  // ---------- Dairy ----------
  { key: 'buttermilk', kind: 'dairy', tags: ['hechsher'], match: /\bbuttermilk\b/,
    toParve: sub('unsweetened soy milk + 1 tbsp lemon juice per cup (let sit 5 min)', 'soured soy milk') },
  { key: 'ghee', kind: 'dairy', tags: ['hechsher'], match: /\bghee\b|\bclarified butter\b/,
    toParve: sub('coconut oil or schmaltz (if meat)', 'coconut oil') },
  { key: 'butter', kind: 'dairy', tags: [], match: /\bbutter\b/,
    toParve: sub('parve margarine or vegan butter (for sautéing, olive oil works)', 'margarine') },
  { key: 'cream-cheese', kind: 'dairy', tags: ['hechsher'], match: /\bcream cheese\b|\bmascarpone\b|\bneufch[aâ]tel\b/,
    toParve: sub('parve (tofu-based) cream cheese', 'parve cream cheese') },
  { key: 'sour-cream', kind: 'dairy', tags: ['hechsher'], match: /\bsour cream\b|\bcr[eè]me fra[iî]che\b|\bsmetana\b/,
    toParve: sub('parve sour cream', 'parve sour cream') },
  { key: 'ice-cream', kind: 'dairy', tags: ['hechsher'], match: /\bice cream\b|\bgelato\b/,
    toParve: sub('parve ice cream', 'parve ice cream') },
  { key: 'parmesan', kind: 'dairy', tags: ['hechsher'], match: /\bparmesan\b|\bparmigiano\b|\bpecorino\b|\bgrana padano\b|\bromano\b/,
    toParve: sub('nutritional yeast (about half the amount) or parve parmesan', 'nutritional yeast') },
  { key: 'cheese', kind: 'dairy', tags: ['hechsher'],
    match: /\bcheese\b|\bmozzarella\b|\bcheddar\b|\bricotta\b|\bfeta\b|\bbrie\b|\bgouda\b|\bhalloumi\b|\bburrata\b|\bprovolone\b|\bcottage cheese\b|\bpaneer\b|\bmonterey jack\b|\bswiss\b|\bgruy[eè]re\b|\bqueso\b/,
    exclude: /\bswiss chard\b/,
    reason: 'Cheese needs a hechsher (rennet).',
    toParve: sub('parve (vegan) cheese of the same style', 'parve cheese') },
  { key: 'cream', kind: 'dairy', tags: ['hechsher'],
    match: /\b(?:(?:heavy|whipping|double|single|light|table)\s+)?cream\b|\bhalf[- ]and[- ]half\b|\bcrema\b/,
    toParve: sub('full-fat coconut cream or parve whipping cream', 'coconut cream') },
  { key: 'yogurt', kind: 'dairy', tags: ['hechsher'], match: /\byogh?urt\b|\blabneh\b|\bkefir\b|\bskyr\b/,
    toParve: sub('unsweetened coconut or soy yogurt', 'coconut yogurt') },
  { key: 'milk-chocolate', kind: 'dairy', tags: ['hechsher'], match: /\bmilk chocolate\b|\bwhite chocolate\b/,
    toParve: sub('parve dark chocolate', 'parve dark chocolate') },
  { key: 'milk-powder', kind: 'dairy', tags: ['hechsher'], match: /\b(milk powder|powdered milk|whey|casein|condensed milk|evaporated milk|dulce de leche)\b/,
    toParve: sub('parve alternative (coconut condensed milk / soy milk powder)', 'parve alternative') },
  { key: 'milk', kind: 'dairy', tags: [], match: /\bmilk\b/,
    toParve: sub('unsweetened oat or soy milk', 'oat milk') },

  // ---------- Meat & poultry ----------
  { key: 'liver', kind: 'meat', tags: ['liver'], match: /\bliver\b|\bfoie gras\b/,
    toNonMeat: sub('sautéed mushrooms with caramelised onion', 'mushrooms', undefined, 'other', []) },
  { key: 'deli', kind: 'meat', tags: ['hechsher', 'cooked'], match: /\b(pastrami|corned beef|salami|bresaola|deli meat|cold cuts|smoked turkey|beef jerky|beef fry)\b/,
    toNonMeat: sub('smoked salmon or plant-based deli slices', 'plant-based deli slices') },
  { key: 'poultry', kind: 'poultry', tags: [],
    match: /\bchicken\b|\bturkey\b|\bduck\b|\bgoose\b|\bcornish hens?\b|\bpoultry\b|\bschmaltz\b|\bquail\b/,
    toNonMeat: sub('extra-firm tofu or plant-based chicken', 'plant-based chicken', 'Or salmon/cod for a fish dish.') },
  { key: 'meat', kind: 'meat', tags: [],
    match: /\bbeef\b|\bsteak\b|\bveal\b|\blamb\b|\bmutton\b|\bbrisket\b|\bribeye\b|\bsirloin\b|\bflank\b|\bshort ribs?\b|\bground meat\b|\bminced meat\b|\bmeatballs?\b|\bchuck\b|\boxtail\b|\bmarrow\b|\bgoat\b|\bbison\b|\bhamburger\b|\bburger patt(y|ies)\b/,
    toNonMeat: sub('plant-based ground "beef", lentils, or portobello mushrooms', 'plant-based meat') },

  // ---------- Fish & eggs ----------
  { key: 'fish', kind: 'fish', tags: [],
    match: /\b(salmon|tuna|cod|halibut|tilapia|trout|sea bass|branzino|snapper|haddock|flounder|sole|mackerel|sardines?|herring|whitefish|carp|pike|lox|gefilte|pollock|mahi[- ]?mahi|grouper|barramundi|fish)\b/,
  },

  // ---------- Wine & grape ----------
  { key: 'wine', kind: 'other', tags: ['wine', 'hechsher'],
    match: /\bwine\b|\bmarsala\b|\bsherry\b|\bport\b|\bmadeira\b|\bvermouth\b|\bchampagne\b|\bprosecco\b|\bcognac\b|\bbrandy\b|\bgrape juice\b|\barak\b|\bgrappa\b|\bmirin\b/,
    exclude: /\bwine vinegar\b|\bvinegar\b/,
    reason: 'Wine and grape products must be kosher (stam yeinam).' },
  { key: 'wine-vinegar', kind: 'other', tags: ['hechsher'], match: /\b(red|white|wine|sherry|champagne) vinegar\b|\bbalsamic\b/,
    reason: 'Grape-based vinegar must be kosher-certified.' },

  // ---------- Grains & baked goods ----------
  { key: 'matzah', kind: 'other', tags: ['gebrokts', 'grain5', 'hechsher', 'pas'], match: /\bmatz[oa]h?( meal| cake meal| farfel)?\b|\bmatzo\b/ },
  { key: 'bread', kind: 'other', tags: ['grain5', 'pas', 'chametz', 'hechsher'],
    match: /\bbread\b|\bbuns?\b|\brolls?\b|\bbagels?\b|\bpitas?\b|\bbaguette\b|\bbrioche\b|\bchallah\b|\bcroissants?\b|\bcrackers?\b|\bcroutons?\b|\bbreadcrumbs?\b|\bpanko\b|\bflour tortillas?\b|\bnaan\b|\blavash\b|\bpuff pastry\b|\bphyllo\b|\bfilo\b|\bpie crust\b|\bpizza dough\b|\bcookies?\b|\bgraham\b|\bladyfingers\b|\bsponge cake\b|\bwonton wrappers?\b|\bdumpling wrappers?\b|\begg roll wrappers?\b/,
    exclude: /\bcorn tortillas?\b|\bbread flour\b|\bshortbread\b/,
    pesachSub: sub('Kosher for Passover equivalent (matzah meal for crumbs, matzah for bread)', 'Pesach matzah meal'),
    gebroktsFree: sub('ground almonds or potato starch', 'ground almonds') },
  { key: 'pasta', kind: 'other', tags: ['grain5', 'chametz', 'hechsher'],
    match: /\bpasta\b|\bspaghetti\b|\bpenne\b|\bfettuccine\b|\blinguine\b|\bmacaroni\b|\blasagna\b|\borzo\b|\bnoodles?\b|\bravioli\b|\btortellini\b|\bgnocchi\b|\bcouscous\b|\budon\b|\bramen\b|\brigatoni\b|\bfusilli\b|\bfarfalle\b|\btagliatelle\b|\bvermicelli\b/,
    exclude: /\brice noodles?\b|\bglass noodles?\b|\bzucchini noodles?\b/,
    pesachSub: sub('Kosher for Passover noodles, spaghetti squash, or zucchini noodles', 'Pesach noodles') },
  { key: 'flour', kind: 'other', tags: ['grain5', 'chametz', 'bugs'],
    match: /\bflour\b|\bsemolina\b|\bbulgur\b|\bfarro\b|\bfreekeh\b|\bwheat\b|\bspelt\b|\brye\b|\bbarley\b|\boats?\b|\boatmeal\b|\bseitan\b|\bvital wheat gluten\b|\bwheat germ\b|\bbran\b|\bgranola\b|\bcereal\b/,
    exclude: /\b(almond|coconut|rice|corn|chickpea|potato|tapioca|cassava|buckwheat|oat milk|gluten[- ]free)\b/,
    pesachSub: sub('potato starch + Kosher for Passover cake meal (or ground almonds)', 'potato starch and cake meal'),
    gebroktsFree: sub('potato starch or ground almonds', 'potato starch') },
  { key: 'beer', kind: 'other', tags: ['grain5', 'chametz', 'hechsher'], match: /\bbeer\b|\bale\b|\blager\b|\bstout\b|\bmalt\b|\bwhisk(e)?y\b|\bbourbon\b|\bvodka\b|\bsake\b/,
    pesachSub: sub('Kosher for Passover wine or broth', 'Pesach wine') },
  { key: 'soy-sauce', kind: 'other', tags: ['chametz', 'kitniyot', 'hechsher'], match: /\bsoy sauce\b|\bshoyu\b|\bteriyaki\b|\bhoisin\b|\bmiso\b|\bgochujang\b/,
    exclude: /\btamari\b/,
    pesachSub: sub('Kosher for Passover soy-free "soy sauce" or coconut aminos (KFP)', 'KFP coconut aminos') },

  // ---------- Kitniyot ----------
  { key: 'rice', kind: 'other', tags: ['kitniyot', 'bugs'], match: /\brice\b|\brisotto\b|\barborio\b|\bbasmati\b|\bjasmine rice\b|\brice noodles?\b/,
    exclude: /\bcauliflower rice\b|\brice vinegar\b/,
    kitniyotSub: sub('cauliflower rice (check for insects) or KFP quinoa (if your community accepts it)', 'cauliflower rice', undefined, 'other', ['bugs']) },
  { key: 'corn', kind: 'other', tags: ['kitniyot'], match: /\bcorn\b|\bcornstarch\b|\bcornmeal\b|\bpolenta\b|\bmaize\b|\bgrits\b|\bcorn syrup\b|\bcorn tortillas?\b|\bpopcorn\b/,
    exclude: /\bpeppercorns?\b|\bcorned\b/,
    kitniyotSub: sub('potato starch (for thickening) or a KFP alternative', 'potato starch') },
  { key: 'legumes', kind: 'other', tags: ['kitniyot', 'bugs'],
    match: /\bbeans?\b|\blentils?\b|\bchickpeas?\b|\bgarbanzo\b|\bpeas\b|\bedamame\b|\btofu\b|\btempeh\b|\bhummus\b|\bfalafel\b|\bpeanuts?\b|\bsoy\b|\bsoybeans?\b/,
    exclude: /\bgreen beans?\b|\bvanilla beans?\b|\bcoffee beans?\b|\bcocoa beans?\b|\bjelly beans?\b/,
    kitniyotSub: sub('diced potatoes, mushrooms, or omit', 'potatoes', undefined, 'other', []) },
  { key: 'seeds-kitniyot', kind: 'other', tags: ['kitniyot'], match: /\bsesame\b|\btahini\b|\bmustard\b|\bpoppy seeds?\b|\bfennel seeds?\b|\bcumin\b|\bcoriander seeds?\b|\bsunflower seeds?\b|\bbuckwheat\b|\bmillet\b/,
    kitniyotSub: sub('omit, or a KFP-certified substitute', 'omit', undefined, 'other', []) },

  { key: 'eggs', kind: 'egg', tags: ['eggs'], match: /\beggs?\b|\byolks?\b|\begg whites?\b/ },

  // ---------- Produce that needs checking ----------
  { key: 'leafy', kind: 'other', tags: ['bugs'],
    match: /\b(lettuce|romaine|iceberg|arugula|rocket|spinach|kale|cabbage|bok choy|chard|collard|endive|escarole|watercress|microgreens|mesclun|spring mix|salad greens|leafy greens)\b/ },
  { key: 'herbs', kind: 'other', tags: ['bugs'],
    match: /\b(parsley|cilantro|coriander|dill|basil|mint|chives|scallions?|green onions?|spring onions?|leeks?|thyme|oregano|rosemary|sage|tarragon)\b/,
    exclude: /\bdried\b|\bground\b|\bseeds?\b|\bpowder\b/ },
  { key: 'crucifers', kind: 'other', tags: ['bugs'],
    match: /\b(broccoli|broccolini|cauliflower|brussels sprouts?|asparagus|artichokes?|celery|okra|fresh figs?|dates|raspberr(y|ies)|blackberr(y|ies)|strawberr(y|ies)|mulberr(y|ies)|cherries)\b/ },

  // ---------- Packaged items that need a hechsher ----------
  { key: 'packaged', kind: 'other', tags: ['hechsher'],
    match: /\b(margarine|shortening|vanilla extract|chocolate|cocoa|sprinkles|marshmallows?|food colou?ring|ketchup|mayo(nnaise)?|sriracha|hot sauce|bbq sauce|barbecue sauce|pesto|tomato sauce|marinara|salsa|jam|jelly|syrup|honey|vinegar|oil spray|cooking spray|spice blend|seasoning|bouillon|pickles?|olives|capers|canned|tahini)\b/ },
];

const MATCHERS = INGREDIENTS;
const LOOKALIKE = INGREDIENTS[0].match;

/** Find the rules entry for an ingredient line, or null. */
export function classifyIngredient(text) {
  const t = ` ${String(text || '').toLowerCase()} `;
  for (const e of MATCHERS) {
    if (e.match.test(t) && !(e.exclude && e.exclude.test(t))) return e;
  }
  return null;
}

/** Work out whether the recipe as written is meat, dairy, both, or parve. */
export function detectMealType(ingredients) {
  let meat = false;
  let dairy = false;
  let fish = false;
  for (const ing of ingredients) {
    const e = classifyIngredient(ingredientText(ing));
    if (!e || e.kosherIf) continue;
    if (e.kind === 'meat' || e.kind === 'poultry') meat = true;
    if (e.kind === 'dairy') dairy = true;
    if (e.kind === 'fish' && !e.tags.includes('minorFish') && !e.tags.includes('treif')) fish = true;
  }
  return { meat, dairy, fish };
}

function ingredientText(ing) {
  return typeof ing === 'string' ? ing : `${ing.name || ''} ${ing.notes || ''}`;
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function pickTreifSub(entry, meal) {
  const s = entry.subs || {};
  if (s.any) return s.any;
  if (meal === 'meat') return s.meat || s.other;
  return s.other || s.meat;
}

/**
 * Apply kashrus settings to a recipe.
 * @param {object} recipe  { title, ingredients: [{name, quantity, unit, notes}], steps: [string], ... }
 * @param {object} settings  see DEFAULT_SETTINGS
 * @returns {{recipe: object, mealType: string, detected: object, changes: object[], warnings: string[], notes: string[]}}
 */
export function kosherize(recipe, settings = {}) {
  const s = { ...DEFAULT_SETTINGS, ...settings };
  if (!s.pesach) { s.kitniyot = false; s.nonGebrokts = false; }

  const ingredients = (recipe.ingredients || []).map((i) => (typeof i === 'string' ? { name: i } : { ...i }));
  const detected = detectMealType(ingredients);

  let mealType = s.mealType;
  if (!mealType || mealType === 'auto') {
    mealType = detected.meat ? 'meat' : detected.dairy ? 'dairy' : 'parve';
  }

  const changes = [];
  const warnings = [];
  const notes = new Set();
  const stepReplacements = []; // [regex, replacement]
  let hasFishMain = false;
  let hasDairyAfter = false;
  let usedFire = false;

  const out = ingredients.map((ing, index) => {
    const text = ingredientText(ing);
    const entry = classifyIngredient(text);
    const result = { ...ing, labels: [], kashrusNotes: [], changed: false };
    if (!entry || entry.kosherIf) {
      return result;
    }

    let replacement = null;
    let reason = null;
    let replaceRe = entry.match;

    // 1. Never-kosher items.
    if (entry.tags.includes('treif') || entry.alwaysReplace) {
      replacement = pickTreifSub(entry, mealType);
      reason = entry.reason || 'Not kosher.';
    }
    // 2. Meat & dairy are never mixed.
    else if ((entry.kind === 'meat' || entry.kind === 'poultry') && mealType !== 'meat') {
      replacement = entry.toNonMeat;
      reason = `Meat is not used in a ${mealType === 'dairy' ? 'dairy' : 'parve'} dish.`;
    } else if (entry.kind === 'dairy' && mealType !== 'dairy') {
      replacement = entry.toParve;
      reason = mealType === 'meat' ? 'Meat and dairy are never cooked or eaten together.' : 'Kept parve.';
    }
    // 3. Fish used as a flavouring in a meat dish.
    else if (entry.tags.includes('minorFish') && mealType === 'meat') {
      replacement = entry.meatSub;
      reason = 'Fish is not cooked together with meat.';
    }

    // 4. Pesach.
    if (!replacement && s.pesach) {
      if (s.nonGebrokts && entry.gebroktsFree && (entry.tags.includes('gebrokts') || entry.tags.includes('chametz'))) {
        replacement = entry.gebroktsFree;
        reason = 'Chametz on Pesach; non-gebrokts so no matzah meal.';
      } else if (entry.tags.includes('gebrokts') && s.nonGebrokts) {
        replacement = sub('potato starch or ground almonds', 'potato starch');
        reason = 'Non-gebrokts: matzah should not touch liquid.';
      } else if (entry.tags.includes('chametz') && entry.pesachSub) {
        replacement = entry.pesachSub;
        reason = 'Chametz is forbidden on Pesach.';
      } else if (entry.tags.includes('kitniyot') && !s.kitniyot && entry.kitniyotSub) {
        replacement = entry.kitniyotSub;
        reason = 'Kitniyot (Ashkenazic custom on Pesach).';
      }
    }

    let effective = entry;
    if (replacement) {
      result.original = ing.name;
      result.name = replacement.name;
      result.changed = true;
      result.reason = reason;
      if (replacement.note) result.kashrusNotes.push(replacement.note);
      changes.push({ index, from: ing.name, to: replacement.name, reason });
      if (replacement.short && replacement.short !== 'omit') stepReplacements.push([replaceRe, replacement.short]);
      // Labels below describe the substitute (e.g. beef fry -> Glatt).
      effective = { key: entry.key, kind: replacement.kind || 'other', tags: replacement.tags || [] };
    }

    // Labels for what will actually be used.
    const k = effective.kind;
    const tags = effective.tags || [];
    if (k === 'meat') {
      if (s.beitYosef) result.labels.push('Chalak Beit Yosef');
      else if (s.glatt) result.labels.push('Glatt kosher');
      else result.labels.push('Kosher');
    }
    if (k === 'poultry') {
      if (s.beitYosef) result.labels.push('Beit Yosef shechita');
      else if (s.glatt) result.labels.push('Mehadrin hechsher');
      else result.labels.push('Kosher');
    }
    if (k === 'dairy') {
      result.labels.push(s.chalavYisrael ? 'Chalav Yisrael' : 'Kosher dairy');
      hasDairyAfter = true;
    }
    if (k === 'fish' && !tags.includes('minorFish')) hasFishMain = true;
    if (tags.includes('grain5') && s.kemachYashan) result.labels.push('Yashan');
    if (tags.includes('pas') && s.pasYisrael) result.labels.push('Pas Yisrael');
    if (tags.includes('wine')) result.labels.push(s.mevushal ? 'Kosher mevushal' : 'Kosher wine');
    if (tags.includes('hechsher') && !result.labels.length) result.labels.push('Hechsher required');
    if (tags.includes('cooked') && s.bishulYisrael) result.labels.push('Bishul Yisrael');
    if (s.pesach) result.labels.push('Kosher for Passover');
    if (tags.includes('bugs') && s.bugChecked) {
      result.labels.push('Check for insects');
      result.kashrusNotes.push(bugNote(effective.key));
    }
    if (tags.includes('eggs')) notes.add('Crack eggs into a glass one at a time and discard any with blood spots.');
    if (tags.includes('liver')) {
      result.kashrusNotes.push('Liver must be kashered by broiling over an open flame before any other cooking.');
      warnings.push('Liver cannot be kashered by salting — broil it first (or buy pre-broiled kosher liver).');
    }
    if (!result.changed && entry.reason && (tags.includes('hechsher') || tags.includes('wine'))) {
      result.kashrusNotes.push(entry.reason);
    }
    result.labels = [...new Set(result.labels)];
    return result;
  });

  // Recipe-level rules.
  if (mealType === 'meat' && hasFishMain) {
    warnings.push('This recipe has both fish and meat. They are not cooked together; serve fish as a separate course with separate cutlery, and eat or drink something in between.');
  }
  if (hasFishMain && hasDairyAfter && s.beitYosef) {
    warnings.push('Following Beit Yosef, many avoid cooking fish together with milk or cheese (butter is treated more leniently by some). Ask your rav.');
  }
  if (s.bishulYisrael || s.beitYosef) {
    usedFire = true;
    notes.add(s.beitYosef
      ? 'Bishul Yisrael (Sephardic practice): a Jew should place the food on the fire or in the oven.'
      : 'Bishul Yisrael: a Jew should light the stove or oven.');
  }
  if (s.pesach) notes.add('Use Pesach utensils and ingredients certified Kosher for Passover.');
  if (s.pesach && s.kitniyot) notes.add('Check rice and legumes carefully for chametz grains before Pesach.');
  if (mealType === 'meat') notes.add('Use your fleishig (meat) utensils.');
  if (mealType === 'dairy') notes.add('Use your milchig (dairy) utensils.');
  if (mealType === 'parve') notes.add('Keep it parve: use parve utensils so it can be served with meat or dairy.');
  notes.add('All packaged ingredients need a reliable hechsher. This is a guide — ask your rav for halachic questions.');

  // Rewrite steps with the substitutes.
  const steps = (recipe.steps || []).map((step) => {
    let text = step;
    for (const [re, short] of stepReplacements) {
      text = text.replace(new RegExp(re.source, 'gi'), (m, ...rest) => {
        const offset = rest[rest.length - 2];
        const str = rest[rest.length - 1];
        // Leave "peanut butter", "coconut milk" etc. alone.
        const ctx = str.slice(Math.max(0, offset - 16), offset + m.length + 16).toLowerCase();
        return LOOKALIKE.test(ctx) ? m : matchCase(m, short);
      });
    }
    return text;
  });

  return {
    recipe: { ...recipe, ingredients: out, steps },
    mealType,
    detected,
    changes,
    warnings: [...new Set(warnings)],
    notes: [...notes],
    usedFire,
  };
}

function matchCase(source, replacement) {
  if (source[0] && source[0] === source[0].toUpperCase() && source[0] !== source[0].toLowerCase()) {
    return replacement[0].toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

function bugNote(key) {
  switch (key) {
    case 'leafy':
      return 'Buy certified insect-free (e.g. Bodek) or separate leaves, soak in soapy water, rinse and check against light.';
    case 'herbs':
      return 'Use certified insect-free herbs, or frozen/dried herbs with a hechsher.';
    case 'crucifers':
      return 'Many items here are hard to check (florets, berries); use certified frozen or follow your hechsher’s checking guide.';
    case 'flour':
      return 'Sift flour before use.';
    case 'rice':
    case 'legumes':
      return 'Spread out and check grains/legumes for insects.';
    default:
      return 'Check for insects.';
  }
}

export const _internal = { INGREDIENTS, escapeRe };
