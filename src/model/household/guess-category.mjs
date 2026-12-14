/**
 * Guesses the shop section of a new article from its name, so what you type on the shopping list
 * lands in the right group without opening the entry ("Äpfel" → fruit & vegetables). Only a hint:
 * an unknown word stays without a category, and the user's choice for an article always wins.
 */

/** [category key, word stems (lower case); a name matches when it contains one of them]. */
const WORDS = Object.freeze([
  ['produce', ['apfel', 'äpfel', 'birne', 'banane', 'orange', 'zitrone', 'limette', 'traube', 'beere', 'melone', 'kiwi', 'mango', 'ananas', 'tomate', 'gurke', 'paprika', 'zucchini', 'aubergine', 'möhre', 'karotte', 'salat', 'spinat', 'kohl', 'brokkoli', 'blumenkohl', 'lauch', 'sellerie', 'pilz', 'champignon', 'avocado', 'ingwer', 'kräuter', 'petersilie', 'basilikum', 'radieschen', 'kürbis', 'mais', 'kartoffel', 'zwiebel', 'knoblauch']],
  ['bakery', ['brot', 'brötchen', 'semmel', 'toast', 'baguette', 'croissant', 'kuchen', 'brezel', 'laugen', 'zwieback']],
  ['chilled', ['milch', 'butter', 'margarine', 'joghurt', 'quark', 'käse', 'sahne', 'schmand', 'ei', 'eier', 'aufschnitt', 'frischkäse', 'mozzarella', 'skyr', 'pudding', 'hummus']],
  ['meat', ['hack', 'hähnchen', 'huhn', 'pute', 'schwein', 'rind', 'steak', 'wurst', 'schinken', 'speck', 'salami', 'lachs', 'fisch', 'thunfisch', 'garnele', 'fleisch', 'schnitzel', 'bratwurst']],
  ['frozen', ['tiefkühl', 'tk-', 'eis', 'pizza', 'pommes', 'fischstäbchen', 'rahmspinat']],
  ['pantry', ['nudel', 'spaghetti', 'reis', 'mehl', 'zucker', 'öl', 'essig', 'konserve', 'dose', 'bohne', 'linse', 'kichererbse', 'müsli', 'haferflocken', 'cornflakes', 'marmelade', 'honig', 'nutella', 'erdnussbutter', 'nuss', 'nüsse', 'kaffee', 'tee', 'kakao', 'keks', 'schokolade', 'chips', 'cracker', 'backpulver', 'hefe', 'brühe', 'passierte']],
  ['spices', ['salz', 'pfeffer', 'oregano', 'zimt', 'curry', 'kümmel', 'muskat', 'thymian', 'rosmarin', 'gewürz', 'vanille']],
  ['sauces', ['ketchup', 'senf', 'mayo', 'sauce', 'soße', 'dressing', 'pesto', 'sojasauce']],
  ['drinks', ['wasser', 'saft', 'cola', 'limo', 'bier', 'wein', 'sekt', 'schorle', 'sprudel', 'getränk', 'energy']],
  ['drugstore', ['zahnpasta', 'zahnbürste', 'zahnseide', 'shampoo', 'duschgel', 'seife', 'deo', 'creme', 'rasier', 'tampon', 'binde', 'windel', 'taschentuch', 'toilettenpapier', 'wattepad', 'wattestäbchen', 'sonnencreme', 'haarspray', 'pflaster', 'tablette', 'vitamin']],
  ['household', ['spülmittel', 'spülmaschine', 'waschmittel', 'weichspüler', 'reiniger', 'schwamm', 'schwämme', 'müllbeutel', 'müllsack', 'küchenrolle', 'alufolie', 'backpapier', 'frischhaltefolie', 'gefrierbeutel', 'kerze', 'streichhölzer', 'putz', 'lappen', 'tuch']],
  ['electronics', ['batterie', 'akku', 'glühbirne', 'lampe', 'kabel', 'ladegerät', 'usb', 'stecker']]
]);

/** The key of the category that fits `name`, or '' when no word is known. */
export function guessCategoryKey(name) {
  const text = String(name ?? '').trim().toLocaleLowerCase('de');
  if (!text) return '';
  for (const [key, stems] of WORDS) {
    // Short stems ("ei", "öl", "eis", "tee") only match a whole word, longer ones also inside a word ("Vollmilch").
    if (stems.some((stem) => stem.length <= 3 ? text.split(/[\s\-/,]+/).includes(stem) : text.includes(stem))) return key;
  }
  return '';
}
