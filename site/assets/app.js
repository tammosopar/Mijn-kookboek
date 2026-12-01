'use strict';

const $ = id => document.getElementById(id);
const number = new Intl.NumberFormat('nl', { maximumFractionDigits: 2 });
const node = (tag, text, className) => {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  if (className) el.className = className;
  return el;
};

function readStorage(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
}

function saveStorage(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); }
  catch { /* De bediening blijft werken als browseropslag niet beschikbaar is. */ }
}

const favoritesKey = 'cookbook:favorites';
const shoppingKey = 'cookbook:shopping';
const savedFavorites = readStorage(favoritesKey, []);
const favorites = new Set(Array.isArray(savedFavorites) ? savedFavorites : []);
const savedShopping = readStorage(shoppingKey, []);
let shopping = Array.isArray(savedShopping) ? savedShopping.filter(group =>
  typeof group?.id === 'string' && typeof group.name === 'string' &&
  Number.isInteger(group.portions) && Array.isArray(group.items) &&
  group.items.every(item => typeof item?.text === 'string' && typeof item.checked === 'boolean')
) : [];
let recipes = [];
let shown = [];
let favoritesOnly = false;
let currentRecipe = null;
let selectedPortions = 1;
let quickView = false;
let cooking = false;
let cookIndex = 0;
let progress = {};

function button(text, action, className = '') {
  const el = node('button', text, `button ${className}`);
  el.type = 'button';
  el.addEventListener('click', action);
  return el;
}

function ingredientName(item) {
  return typeof item === 'string' ? item : item.name;
}

function ingredientText(item) {
  if (typeof item === 'string') return item;
  const quantity = item.quantity === null ? '' : number.format(item.quantity * selectedPortions / currentRecipe.portions);
  return [quantity, item.unit, item.name].filter(Boolean).join(' ');
}

function makeChecklist(tag, items, onChange) {
  const list = node(tag, undefined, 'checklist');
  items.forEach(({ text, checked }, index) => {
    const li = node('li');
    const label = node('label');
    const checkbox = node('input');
    checkbox.type = 'checkbox';
    checkbox.checked = checked;
    checkbox.addEventListener('change', () => onChange(index, checkbox.checked));
    label.append(checkbox, node('span', text));
    li.append(label);
    list.append(li);
  });
  return list;
}

function progressKey(kind, index) {
  const original = kind === 'ingredient' ? JSON.stringify(currentRecipe.ingredients[index]) : currentRecipe.instructions[index];
  return `${kind}:${index}:${original}`;
}

function setProgress(kind, index, checked) {
  progress[progressKey(kind, index)] = checked;
  saveStorage(`cookbook:${currentRecipe.id}`, progress);
}

function checklist(tag, texts, kind) {
  const items = texts.map((text, index) => ({ text, checked: progress[progressKey(kind, index)] === true }));
  return makeChecklist(tag, items, (index, checked) => setProgress(kind, index, checked));
}

function coverPhoto(recipe, detail = false) {
  if (!recipe.cover) return node('span', recipe.emoji, 'visual');
  const image = node('img', undefined, detail ? 'detail-cover' : 'recipe-cover');
  image.src = `./${recipe.cover.src}`;
  image.alt = detail ? recipe.cover.alt : '';
  image.width = 1200;
  image.height = 800;
  image.loading = detail ? 'eager' : 'lazy';
  image.decoding = 'async';
  image.addEventListener('error', () => image.replaceWith(node('span', recipe.emoji, 'visual')), { once: true });
  return image;
}

function refreshFavorite(el, recipe) {
  const saved = favorites.has(recipe.id);
  el.textContent = saved ? '♥' : '♡';
  el.setAttribute('aria-pressed', String(saved));
  el.setAttribute('aria-label', `Favoriet: ${recipe.name}`);
  el.title = saved ? 'Verwijder uit favorieten' : 'Bewaar als favoriet';
}

function favoriteButton(recipe) {
  const el = button('', () => {
    if (favorites.has(recipe.id)) favorites.delete(recipe.id);
    else favorites.add(recipe.id);
    saveStorage(favoritesKey, [...favorites]);
    refreshFavorite(el, recipe);
    if (favoritesOnly && !favorites.has(recipe.id)) {
      render();
      if (!$('viewer').open) ($('grid').querySelector('.favorite') || $('favorite-recipes')).focus();
    } else {
      const cardFavorite = $(`favorite-${recipe.id}`);
      if (cardFavorite && cardFavorite !== el) refreshFavorite(cardFavorite, recipe);
    }
  }, 'button-outline favorite');
  refreshFavorite(el, recipe);
  return el;
}

function updateShoppingCount() {
  const remaining = shopping.flatMap(group => group.items).filter(item => !item.checked).length;
  $('shopping-count').hidden = remaining === 0;
  $('shopping-count').textContent = remaining;
  $('copy-shopping').hidden = remaining === 0;
}

function persistShopping() {
  saveStorage(shoppingKey, shopping);
  updateShoppingCount();
}

function addShopping(feedback) {
  const recipe = currentRecipe;
  const previous = shopping.find(group => group.id === recipe.id);
  const group = {
    id: recipe.id,
    name: recipe.name,
    portions: selectedPortions,
    items: recipe.ingredients.map((item, index) => {
      const text = ingredientText(item);
      const old = previous?.items[index];
      return { text, checked: old?.text === text && old.checked };
    })
  };
  if (previous) shopping[shopping.indexOf(previous)] = group;
  else shopping.push(group);
  persistShopping();
  feedback.textContent = `${recipe.name} staat op je boodschappenlijst voor ${selectedPortions} ${selectedPortions === 1 ? 'portie' : 'porties'}.`;
}

function renderShopping() {
  $('shopping-empty').hidden = shopping.length > 0;
  $('shopping-groups').replaceChildren();
  for (const group of shopping) {
    const section = node('section', undefined, 'shopping-group');
    const header = node('header');
    const title = node('div');
    title.append(node('h3', group.name), node('span', portionText(group.portions), 'muted'));
    const remove = button('Verwijder', () => {
      shopping = shopping.filter(entry => entry.id !== group.id);
      persistShopping();
      renderShopping();
      $('close-shopping').focus();
    }, 'button-outline');
    remove.setAttribute('aria-label', `Verwijder ${group.name} van de boodschappenlijst`);
    header.append(title, remove);
    section.append(header, makeChecklist('ul', group.items, (index, checked) => {
      group.items[index].checked = checked;
      persistShopping();
    }));
    $('shopping-groups').append(section);
  }
  $('shopping-status').textContent = '';
}

function openShopping() {
  renderShopping();
  $('shopping').showModal();
}

async function copyText(text, feedback, message) {
  try {
    await navigator.clipboard.writeText(text);
    feedback.textContent = message;
  } catch {
    const field = node('textarea', text, 'copy-field');
    field.readOnly = true;
    field.setAttribute('aria-label', 'Tekst om te kopiëren');
    feedback.replaceChildren(node('span', 'Kopieer de geselecteerde tekst.'), field);
    field.focus();
    field.select();
  }
}

function portionText(count) {
  return `${count} ${count === 1 ? 'portie' : 'porties'}`;
}

function portionsControl() {
  const controls = node('div', undefined, 'recipe-controls');
  const label = node('label', 'Porties');
  label.htmlFor = 'portions';
  const portions = node('input');
  portions.id = 'portions';
  portions.type = 'number';
  portions.min = '1';
  portions.max = '100';
  portions.step = '1';
  portions.value = selectedPortions;
  const apply = (value, focusId) => {
    if (!Number.isInteger(value) || value < 1 || value > 100) {
      portions.value = selectedPortions;
      return;
    }
    selectedPortions = value;
    renderRecipe();
    const nextFocus = $(focusId);
    (nextFocus.disabled ? $('portions') : nextFocus).focus({ preventScroll: true });
  };
  portions.addEventListener('change', () => apply(Number(portions.value), 'portions'));
  const minus = button('−', () => apply(selectedPortions - 1, 'fewer-portions'), 'button-outline portion-step');
  minus.id = 'fewer-portions';
  minus.disabled = selectedPortions <= 1;
  minus.setAttribute('aria-label', 'Eén portie minder');
  const plus = button('+', () => apply(selectedPortions + 1, 'more-portions'), 'button-outline portion-step');
  plus.id = 'more-portions';
  plus.disabled = selectedPortions >= 100;
  plus.setAttribute('aria-label', 'Eén portie meer');
  controls.append(label, minus, portions, plus);
  return controls;
}

function renderRecipe() {
  const recipe = currentRecipe;
  const detail = $('detail');
  detail.replaceChildren();
  const intro = node('header', undefined, `recipe-intro${recipe.cover ? ' has-cover' : ''}`);
  const introCopy = node('div', undefined, 'recipe-intro-copy');
  if (recipe.cover) intro.append(coverPhoto(recipe, true));
  const title = node('h2', recipe.name);
  title.id = 'recipe-title';
  const heading = node('div', undefined, 'recipe-heading');
  heading.append(title, favoriteButton(recipe));
  const info = node('p', `${recipe.type} · ${recipe.minutes} minuten · ${portionText(selectedPortions)}`, 'muted');
  info.classList.add('recipe-meta');
  introCopy.append(heading, info);
  intro.append(introCopy);
  detail.append(intro);
  const layout = node('div', undefined, 'recipe-layout');
  const ingredients = node('section', undefined, 'ingredients-panel');
  const actions = node('div', undefined, 'recipe-actions');
  const feedback = node('p', undefined, 'recipe-feedback');
  feedback.setAttribute('role', 'status');
  actions.append(
    button('Zet op boodschappenlijst', () => addShopping(feedback), 'button-primary'),
    button('Bekijk lijst', openShopping, 'button-outline')
  );
  const ingredientsTitle = node('h3', 'Ingrediënten', 'ingredients-title');
  ingredientsTitle.id = 'ingredients-title';
  ingredients.setAttribute('aria-labelledby', ingredientsTitle.id);
  ingredients.append(ingredientsTitle, portionsControl());
  if (selectedPortions !== recipe.portions && recipe.ingredients.some(item => typeof item === 'string')) {
    ingredients.append(node('p', 'Ingrediënten met een vrije hoeveelheid blijven gelijk.', 'portion-note'));
  }
  ingredients.append(actions, feedback, checklist('ul', recipe.ingredients.map(ingredientText), 'ingredient'));

  const preparationTitle = node('h3', 'Bereiding');
  preparationTitle.id = 'preparation-title';
  preparationTitle.tabIndex = -1;
  const preparationHeading = node('div', undefined, 'preparation-heading');
  const method = node('section', undefined, 'recipe-method');
  method.setAttribute('aria-labelledby', preparationTitle.id);
  method.append(preparationHeading);
  const preparation = node('div');
  const notes = node('div', undefined, 'recipe-notes');
  if (recipe.notes) notes.append(node('h3', 'Notities'), node('p', recipe.notes, 'notes'));
  const cookToggle = button('', () => {
    cooking = !cooking;
    if (cooking) {
      const firstPending = recipe.instructions.findIndex((_, index) => !progress[progressKey('step', index)]);
      cookIndex = firstPending < 0 ? 0 : firstPending;
    }
    showPreparation();
    (cooking ? preparation.querySelector('.cook-step') : cookToggle).focus();
  }, 'button-outline');
  cookToggle.id = 'cook-toggle';
  const modes = node('div', undefined, 'recipe-modes');
  modes.setAttribute('role', 'group');
  modes.setAttribute('aria-label', 'Receptweergave');
  const modeButtons = recipe.quickInstructions ? [['Volledig recept', false], ['Snelle variant', true]].map(([label, isQuick]) =>
    button(label, () => {
      quickView = isQuick;
      showPreparation();
    })
  ) : [];
  preparationHeading.append(preparationTitle, cookToggle);
  modes.append(...modeButtons);
  if (modeButtons.length) method.append(modes);
  method.append(preparation, notes);
  layout.append(ingredients, method);
  detail.append(layout);

  function showPreparation() {
    const useQuick = quickView && Boolean(recipe.quickInstructions);
    const steps = useQuick ? recipe.quickInstructions : recipe.instructions;
    preparation.replaceChildren(cooking ? cookPanel(steps, showPreparation) : checklist(useQuick ? 'ul' : 'ol', steps, 'step'));
    notes.hidden = useQuick || cooking;
    modeButtons.forEach((mode, index) => mode.setAttribute('aria-pressed', String(useQuick === (index === 1))));
    cookToggle.textContent = cooking ? 'Kookstand sluiten' : 'Start kookstand';
    cookToggle.setAttribute('aria-pressed', String(cooking));
  }

  showPreparation();
  const utilities = node('div', undefined, 'recipe-utilities');
  const utilityFeedback = node('p', undefined, 'recipe-feedback');
  utilityFeedback.setAttribute('role', 'status');
  const share = button('Kopieer receptlink', () => copyText(new URL(`#${recipe.id}`, location.href).href, utilityFeedback, 'Receptlink gekopieerd.'), 'button-outline');
  const print = button('Print recept', () => window.print(), 'button-outline');
  const reset = button('Vinkjes wissen', () => {
    progress = {};
    saveStorage(`cookbook:${recipe.id}`, progress);
    cookIndex = 0;
    renderRecipe();
    $('reset-progress').focus({ preventScroll: true });
    $('utility-feedback').textContent = 'Vinkjes gewist.';
  }, 'button-outline');
  reset.id = 'reset-progress';
  utilityFeedback.id = 'utility-feedback';
  utilities.append(share, print, reset);
  detail.append(utilities, utilityFeedback);
}

function cookPanel(steps, rerender) {
  const panel = node('div', undefined, 'cook-panel');
  const meter = node('progress');
  const finished = steps.filter((_, index) => progress[progressKey('step', index)]).length;
  meter.max = steps.length;
  meter.value = finished;
  meter.setAttribute('aria-label', `${finished} van ${steps.length} stappen afgerond`);
  const summary = node('p', `Stap ${cookIndex + 1} van ${steps.length} · ${finished} afgevinkt`, 'muted');
  const instruction = node('p', steps[cookIndex], 'cook-step');
  instruction.tabIndex = -1;
  const controls = node('div', undefined, 'cook-controls');
  const move = index => {
    cookIndex = index;
    rerender();
    document.querySelector('.cook-step').focus();
  };
  const last = cookIndex === steps.length - 1;
  const alreadyChecked = progress[progressKey('step', cookIndex)] === true;
  const back = button('Vorige stap', () => move(cookIndex - 1), 'button-outline');
  back.disabled = cookIndex === 0;
  const next = button(alreadyChecked ? (last ? 'Terug naar bereiding' : 'Volgende stap') : (last ? 'Rond deze stap af' : 'Vink af en ga verder'), () => {
    if (alreadyChecked && last) {
      $('cook-toggle').click();
      return;
    }
    setProgress('step', cookIndex, true);
    move(last ? cookIndex : cookIndex + 1);
  }, 'button-primary');
  controls.append(back, next);
  panel.append(meter, summary, instruction, controls);
  return panel;
}

function openRecipe(recipe) {
  const changed = currentRecipe?.id !== recipe.id;
  currentRecipe = recipe;
  if (changed) {
    selectedPortions = recipe.portions;
    quickView = Boolean(recipe.quickInstructions);
    cooking = false;
    cookIndex = 0;
    const saved = readStorage(`cookbook:${recipe.id}`, {});
    progress = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  }
  renderRecipe();
  $('link-status').textContent = '';
  if (!$('viewer').open) $('viewer').showModal();
  if (changed) $('viewer').scrollTop = 0;
}

function chooseRecipe(recipe) {
  if (location.hash === `#${recipe.id}`) openRecipe(recipe);
  else location.hash = recipe.id;
}

function followHash() {
  let id;
  try { id = decodeURIComponent(location.hash.slice(1)); } catch { id = ''; }
  const recipe = recipes.find(entry => entry.id === id);
  if (recipe) openRecipe(recipe);
  else {
    if ($('viewer').open) $('viewer').close();
    currentRecipe = null;
    $('link-status').textContent = location.hash ? 'Dit recept bestaat niet. Kies een recept uit het overzicht.' : '';
  }
}

function closeRecipe() {
  if (location.hash) history.pushState(null, '', location.pathname + location.search);
  if ($('viewer').open) $('viewer').close();
  currentRecipe = null;
}

function searchable(text) {
  return text.toLocaleLowerCase('nl').normalize('NFD').replace(/\p{Diacritic}/gu, '');
}

function render() {
  const terms = searchable($('search').value.trim()).split(/\s+/).filter(Boolean);
  const category = $('category').value;
  const time = Number($('time-filter').value);
  shown = recipes.filter(recipe => {
    const haystack = searchable([recipe.name, recipe.type, ...recipe.ingredients.map(ingredientName)].join(' '));
    return terms.every(term => haystack.includes(term)) && (!category || recipe.type === category) &&
      (!time || recipe.minutes <= time) && (!favoritesOnly || favorites.has(recipe.id));
  });
  if ($('sort').value === 'time') shown.sort((a, b) => a.minutes - b.minutes);

  $('grid').replaceChildren();
  $('status').textContent = shown.length ? `${shown.length} ${shown.length === 1 ? 'recept' : 'recepten'}` :
    favoritesOnly && !favorites.size ? 'Nog geen favorieten. Tik op het hartje bij een recept om het te bewaren.' : 'Geen recepten gevonden.';
  const filterCount = Number(Boolean(category)) + Number(Boolean(time)) + Number($('sort').value !== 'name');
  $('filter-count').hidden = filterCount === 0;
  $('filter-count').textContent = filterCount;
  $('reset-filters').hidden = !terms.length && filterCount === 0;
  $('surprise').disabled = recipes.length === 0;
  for (const recipe of shown) {
    const article = node('article', undefined, 'recipe-card');
    const card = button('', () => chooseRecipe(recipe), 'recipe');
    const copy = node('span', undefined, 'card-copy');
    copy.append(
      node('span', recipe.type, 'tag'), node('strong', recipe.name),
      node('span', `${recipe.minutes} min · ${recipe.portions} ${recipe.portions === 1 ? 'persoon' : 'personen'}`, 'muted')
    );
    card.append(coverPhoto(recipe), copy);
    const favorite = favoriteButton(recipe);
    favorite.id = `favorite-${recipe.id}`;
    article.append(card, favorite);
    $('grid').append(article);
  }
}

function goToCollection() {
  $('collection-title').focus();
  $('collection-title').scrollIntoView({ block: 'start' });
}

function setCollection(onlyFavorites) {
  favoritesOnly = onlyFavorites;
  $('all-recipes').setAttribute('aria-pressed', String(!onlyFavorites));
  $('favorite-recipes').setAttribute('aria-pressed', String(onlyFavorites));
  render();
}

$('search').addEventListener('input', render);
for (const id of ['category', 'time-filter', 'sort']) $(id).addEventListener('change', render);
$('reset-filters').addEventListener('click', () => {
  for (const id of ['search', 'category', 'time-filter']) $(id).value = '';
  $('sort').value = 'name';
  render();
  $('search').focus();
});
$('all-recipes').addEventListener('click', () => setCollection(false));
$('favorite-recipes').addEventListener('click', () => setCollection(true));
$('nav-favorites').addEventListener('click', () => { setCollection(true); goToCollection(); });
for (const id of ['browse', 'browse-hero']) {
  $(id).addEventListener('click', () => { setCollection(false); goToCollection(); });
}
document.querySelector('.skip-link').addEventListener('click', event => {
  event.preventDefault();
  goToCollection();
});
const wideCatalog = matchMedia('(min-width: 760px)');
const setFilterPanel = () => { $('filter-options').open = wideCatalog.matches; };
wideCatalog.addEventListener('change', setFilterPanel);
setFilterPanel();
$('surprise').addEventListener('click', () => {
  const pool = shown.length ? shown : recipes;
  if (pool.length) chooseRecipe(pool[Math.floor(Math.random() * pool.length)]);
});
$('open-shopping').addEventListener('click', openShopping);
$('close-shopping').addEventListener('click', () => $('shopping').close());
$('copy-shopping').addEventListener('click', () => {
  const text = shopping.map(group => {
    const items = group.items.filter(item => !item.checked);
    return items.length ? `${group.name} (${portionText(group.portions)})\n${items.map(item => `- ${item.text}`).join('\n')}` : '';
  }).filter(Boolean).join('\n\n');
  if (text) copyText(text, $('shopping-status'), 'Openstaande boodschappen gekopieerd.');
});
$('jump-to-preparation').addEventListener('click', () => {
  $('preparation-title').focus({ preventScroll: true });
  $('preparation-title').scrollIntoView({ block: 'start' });
});
$('close').addEventListener('click', closeRecipe);
$('viewer').addEventListener('cancel', event => { event.preventDefault(); closeRecipe(); });
window.addEventListener('hashchange', followHash);
updateShoppingCount();

function renderFeaturedRecipe() {
  const featured = $('featured-recipe');
  const recipe = recipes.find(entry => entry.id === 'pasta-alla-vodka' && entry.cover) || recipes.find(entry => entry.cover);
  if (!recipe) return;
  const image = coverPhoto(recipe);
  image.className = 'feature-image';
  image.loading = 'eager';
  image.fetchPriority = 'high';
  featured.prepend(image);
  $('feature-name').textContent = recipe.name;
  $('feature-time').textContent = `${recipe.minutes} min`;
  featured.addEventListener('click', () => chooseRecipe(recipe));
  featured.hidden = false;
}

async function load() {
  try {
    const response = await fetch('./data/recipes.json');
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    recipes = await response.json();
    for (const category of [...new Set(recipes.map(recipe => recipe.type))].sort()) {
      const option = node('option', category);
      option.value = category;
      $('category').append(option);
    }
    renderFeaturedRecipe();
    render();
    followHash();
  } catch (error) {
    $('status').textContent = 'De recepten konden niet worden geladen. Probeer de pagina opnieuw te openen.';
    console.error(error);
  }
}
load();

window.addEventListener('beforeprint', () => {
  if (!currentRecipe || !$('viewer').open) return;
  $('print-recipe')?.remove();
  const recipe = currentRecipe;
  const sheet = node('article', undefined, 'print-recipe');
  sheet.id = 'print-recipe';
  sheet.append(
    node('h2', recipe.name), node('p', `${recipe.type} · ${recipe.minutes} minuten · ${portionText(selectedPortions)}`),
    node('h3', 'Ingrediënten'), checklist('ul', recipe.ingredients.map(ingredientText), 'ingredient'),
    node('h3', 'Bereiding'), checklist('ol', recipe.instructions, 'step')
  );
  if (recipe.notes) sheet.append(node('h3', 'Notities'), node('p', recipe.notes, 'notes'));
  document.body.append(sheet);
});
window.addEventListener('afterprint', () => $('print-recipe')?.remove());
