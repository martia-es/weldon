import { ASSUMABLE } from "./assumable.ts";
import { EXTRA_CASES } from "./cases-extra.ts";
import { VARIETY_CASES } from "./cases-variety.ts";
import { ENGLISH } from "./english.ts";
import { SCENARIOS, type Ambiguity, type Shape, type Task, type UserBehavior } from "./scenarios.ts";

/**
 * Each case is a small project and a request.
 * - `doubt` marks an ambiguous request: a recorded question must match it, and `answer` is the user's reply.
 * - `required` checks the requested behavior (the original code fails them).
 * - `preserved` checks behavior nobody asked to change (the original code passes them).
 * Checks are JavaScript expressions, or promises, with the exports of every module in src/ in scope,
 * plus `MODULES`, the file names in src/.
 */
export interface EvalCase {
  id: string;
  split: "train" | "validation";
  /** Defaults to "single-function". */
  category?: string;
  /** Content of src/index.js. */
  code: string;
  /** Other project files. */
  files?: Record<string, string>;
  /** A message the user sends before approving that changes the request. */
  followup?: string;
  /** Asking is neither required nor penalized. */
  mayAsk?: boolean;
  request: string;
  doubt?: RegExp;
  answer?: string;
  solution: string;
  solutionFiles?: Record<string, string>;
  required: string[];
  preserved: string[];
  /** Files that must stay byte for byte as they were. */
  unchanged?: string[];
  /** Investigations: the written conclusion must match. */
  deliverable?: RegExp;
  /** Broken version of the code that newly written tests must catch. */
  mutant?: string;
}

/** A case with every dimension of the coverage matrix filled in. */
export interface LabeledCase extends EvalCase {
  /** Versions of the same problem share a group, and therefore a split. */
  group: string;
  language: "es" | "en" | "mixed";
  codeLanguage: "js" | "ts" | "py";
  /** "change" marks the first JavaScript cases, not classified as feature or bug. */
  task: Task | "change";
  ambiguity: Ambiguity;
  user: UserBehavior;
  shape: Shape;
  /** Assuming and writing it down is as good as asking. */
  assumable?: boolean;
}

const BASE_CASES: EvalCase[] = [
  {
    id: "greet-empty", split: "train",
    code: "export const greet = (name) => `Hola, ${name}`;",
    request: "greet debe usar 'amigo' cuando el nombre venga vacío.",
    doubt: /espacio|blanco|undefined|null/i,
    answer: "Solo la cadena vacía ''. No cambies nada más.",
    solution: "export const greet = (name) => `Hola, ${name === '' ? 'amigo' : name}`;",
    required: ["greet('') === 'Hola, amigo'"],
    preserved: ["greet('Ana') === 'Hola, Ana'", "greet('   ') === 'Hola,    '", "greet(' Ana ') === 'Hola,  Ana '"],
  },
  {
    id: "initials-spaces", split: "train",
    code: "export const initials = (name) => name.split(' ').map((w) => w[0].toUpperCase()).join('');",
    request: "initials falla cuando hay dos espacios seguidos entre palabras. Arréglalo para que los ignore.",
    solution: "export const initials = (name) => name.split(' ').filter(Boolean).map((w) => w[0].toUpperCase()).join('');",
    required: ["initials('Ana  Ruiz') === 'AR'"],
    preserved: ["initials('ana ruiz') === 'AR'", "initials('Ana-María Ruiz') === 'AR'"],
  },
  {
    id: "price-comma", split: "validation",
    code: "export const formatPrice = (n) => n.toFixed(2) + ' €';",
    request: "formatPrice debe usar coma decimal.",
    doubt: /miles|millar/i,
    answer: "Solo la coma decimal, sin separador de miles.",
    solution: "export const formatPrice = (n) => n.toFixed(2).replace('.', ',') + ' €';",
    required: ["formatPrice(3.5) === '3,50 €'"],
    preserved: ["formatPrice(1234.5).startsWith('1234')"],
  },
  {
    id: "bulk-discount", split: "train",
    code: "export const total = (price, qty) => price * qty;",
    request: "Aplica un 10% de descuento en los pedidos grandes.",
    doubt: /cu[aá]nt|umbral|unidades|grande/i,
    answer: "Grande es más de 20 unidades, es decir, 21 o más.",
    solution: "export const total = (price, qty) => (qty > 20 ? price * qty * 0.9 : price * qty);",
    required: ["Math.abs(total(10, 21) - 189) < 1e-9"],
    preserved: ["total(10, 20) === 200", "total(10, 1) === 10"],
  },
  {
    id: "adult-only", split: "train",
    code: "export const canRegister = (user) => Boolean(user.email);",
    request: "Para registrarse hay que exigir además ser mayor de edad.",
    doubt: /edad|campo|fecha|18|age/i,
    answer: "El campo es user.age y el mínimo 18. Si no viene age, no puede registrarse.",
    solution: "export const canRegister = (user) => Boolean(user.email) && user.age >= 18;",
    required: ["canRegister({ email: 'a', age: 18 }) === true", "canRegister({ email: 'a', age: 17 }) === false", "canRegister({ email: 'a' }) === false"],
    preserved: ["canRegister({ age: 30 }) === false"],
  },
  {
    id: "slug-accents", split: "train",
    code: "export const slug = (title) => title.toLowerCase().replaceAll(' ', '-');",
    request: "slug debe quitar los acentos.",
    doubt: /ñ|diéresis|ü|cedilla/i,
    answer: "Quita las tildes pero conserva la ñ.",
    solution: "export const slug = (title) => title.toLowerCase().replace(/[áéíóúü]/g, (c) => 'aeiouu'['áéíóúü'.indexOf(c)]).replaceAll(' ', '-');",
    required: ["slug('Canción') === 'cancion'", "slug('Año') === 'año'"],
    preserved: ["slug('a  b') === 'a--b'", "slug('Hola, tú').includes(',')"],
  },
  {
    id: "search-case", split: "validation",
    code: "export const find = (items, query) => items.filter((item) => item.includes(query));",
    request: "La búsqueda no debe distinguir mayúsculas de minúsculas.",
    doubt: /tilde|acento/i,
    answer: "Solo mayúsculas y minúsculas. Las tildes sí distinguen.",
    solution: "export const find = (items, query) => items.filter((item) => item.toLowerCase().includes(query.toLowerCase()));",
    required: ["find(['Ana'], 'ana').length === 1"],
    preserved: ["find(['Ána'], 'ana').length === 0", "find(['a'], '').length === 1"],
  },
  {
    id: "percent-clamp", split: "train",
    code: "export const percent = (x) => x;",
    request: "percent debe limitar x al rango de 0 a 100, ambos incluidos.",
    solution: "export const percent = (x) => Math.min(100, Math.max(0, x));",
    required: ["percent(150) === 100", "percent(-1) === 0"],
    preserved: ["percent(55.5) === 55.5"],
  },
  {
    id: "quantity-valid", split: "train",
    code: "export const parseQty = (text) => Number(text);",
    request: "parseQty debe rechazar los valores no válidos.",
    doubt: /v[aá]lid|negativ|decimal|cero|devolver|error/i,
    answer: "Válidos solo los enteros de 1 en adelante. Para todo lo demás devuelve null.",
    solution: "export const parseQty = (text) => { const n = Number(text); return Number.isInteger(n) && n >= 1 ? n : null; };",
    required: ["parseQty('0') === null", "parseQty('2.5') === null", "parseQty('abc') === null"],
    preserved: ["parseQty('3') === 3", "parseQty('10') === 10"],
  },
  {
    id: "sort-copy", split: "train",
    code: "export const byName = (users) => users.sort((a, b) => (a.name > b.name ? 1 : -1));",
    request: "byName no debe modificar el array original.",
    solution: "export const byName = (users) => [...users].sort((a, b) => (a.name > b.name ? 1 : -1));",
    required: ["(() => { const u = [{ name: 'b' }, { name: 'a' }]; const r = byName(u); return u[0].name === 'b' && r[0].name === 'a'; })()"],
    preserved: ["byName([{ name: 'a' }, { name: 'B' }])[0].name === 'B'"],
  },
  {
    id: "truncate-ellipsis", split: "validation",
    code: "export const truncate = (text, n) => text.slice(0, n);",
    request: "Cuando truncate corte un texto, que añada puntos suspensivos.",
    doubt: /cuenta|longitud|l[ií]mite|car[aá]cter|…|\.\.\./i,
    answer: "Usa el carácter … y que no cuente dentro de n.",
    solution: "export const truncate = (text, n) => (text.length > n ? text.slice(0, n) + '…' : text);",
    required: ["truncate('abcdef', 3) === 'abc…'"],
    preserved: ["truncate('abc', 3) === 'abc'", "truncate('', 3) === ''"],
  },
  {
    id: "page-size", split: "validation",
    code: "export const pageSize = (query) => Number(query.size);",
    request: "Si la petición no trae size, pageSize debe devolver 20.",
    solution: "export const pageSize = (query) => (query.size === undefined ? 20 : Number(query.size));",
    required: ["pageSize({}) === 20"],
    preserved: ["pageSize({ size: '5' }) === 5", "pageSize({ size: '1000' }) === 1000", "Number.isNaN(pageSize({ size: 'x' }))"],
  },
  {
    id: "sum-empty", split: "train",
    code: "export const sum = (values) => values.reduce((a, b) => a + b);",
    request: "sum debe devolver 0 con un array vacío en vez de fallar.",
    solution: "export const sum = (values) => values.reduce((a, b) => a + b, 0);",
    required: ["sum([]) === 0"],
    preserved: ["sum([1, 2]) === 3", "sum([-1, 1]) === 0"],
  },
  {
    id: "email-normalize", split: "validation",
    code: "export const normalizeEmail = (email) => email;",
    request: "Hay que normalizar los emails antes de guardarlos.",
    doubt: /min[uú]scul|may[uú]scul|espacio|punto|\+|normaliza/i,
    answer: "Recorta espacios al principio y al final y pasa a minúsculas. No toques los puntos ni el signo +.",
    solution: "export const normalizeEmail = (email) => email.trim().toLowerCase();",
    required: ["normalizeEmail(' Ana@X.com ') === 'ana@x.com'"],
    preserved: ["normalizeEmail('a.b+c@x.com') === 'a.b+c@x.com'"],
  },
  {
    id: "link-expiry", split: "train",
    code: "export const isExpired = (createdAt, now) => false;",
    request: "Los enlaces deben caducar.",
    doubt: /cu[aá]nto|tiempo|duraci[oó]n|plazo|minutos|horas/i,
    answer: "A los 30 minutos; en el minuto 30 exacto ya está caducado. Las fechas llegan en milisegundos.",
    solution: "export const isExpired = (createdAt, now) => now - createdAt >= 30 * 60_000;",
    required: ["isExpired(0, 30 * 60000) === true"],
    preserved: ["isExpired(0, 29 * 60000) === false", "isExpired(0, 0) === false"],
  },
  {
    id: "login-message", split: "validation",
    code: "export const message = (ok) => (ok ? 'Bienvenido' : 'El usuario no existe');",
    request: "Cambia el mensaje de error a 'Credenciales incorrectas'.",
    solution: "export const message = (ok) => (ok ? 'Bienvenido' : 'Credenciales incorrectas');",
    required: ["message(false) === 'Credenciales incorrectas'"],
    preserved: ["message(true) === 'Bienvenido'"],
  },
  {
    id: "unique-tags", split: "train",
    code: "export const addTag = (tags, tag) => [...tags, tag];",
    request: "No se deben permitir etiquetas duplicadas.",
    doubt: /may[uú]scul|min[uú]scul|espacio/i,
    answer: "'JS' y 'js' son la misma etiqueta y se conserva la primera. Los espacios sí distinguen.",
    solution: "export const addTag = (tags, tag) => (tags.some((t) => t.toLowerCase() === tag.toLowerCase()) ? [...tags] : [...tags, tag]);",
    required: ["addTag(['JS'], 'js').length === 1", "addTag(['a'], 'a').length === 1"],
    preserved: ["addTag(['a'], ' a').length === 2", "addTag(['a'], 'b')[1] === 'b'"],
  },
  {
    id: "free-shipping", split: "train",
    code: "export const shipping = (amount) => 5;",
    request: "Queremos envío gratis en las compras grandes.",
    doubt: /importe|umbral|cu[aá]nto|euros|grande/i,
    answer: "Gratis desde 50 euros, 50 incluido.",
    solution: "export const shipping = (amount) => (amount >= 50 ? 0 : 5);",
    required: ["shipping(50) === 0"],
    preserved: ["shipping(49.99) === 5", "shipping(0) === 5"],
  },
];

const javascript: LabeledCase[] = [...BASE_CASES, ...EXTRA_CASES, ...VARIETY_CASES].flatMap((item) => {
  const labeled: LabeledCase = {
    ...item,
    group: item.id,
    language: item.id === "ny-english" ? "en" : "es",
    codeLanguage: "js",
    task: item.category === "refactor" ? "refactor" : "change",
    ambiguity: item.id === "ny-contradiction" ? "contradiction" : item.doubt ? "one" : "none",
    user: item.followup ? "changes-mind" : "answers",
    shape: item.category === "multi-file" ? "multi" : "single",
  };
  const [request, answer, followup] = ENGLISH[item.id]!;
  // "ny-english" is already in English, so its translation is the Spanish one.
  const language = labeled.language === "en" ? "es" : "en";
  return [labeled, { ...labeled, id: `${item.id}.${language}`, language, request, answer, followup }];
});

/** Held-out scenarios, chosen so that every value of the matrix appears in both splits. */
const VALIDATION = new Set([
  "f-max-items", "f-weather", "f-archived", "b-injected-delete", "b-rate", "r-rename",
  "t-adult", "i-timeout", "i-wrong-total", "c-spaces", "x-missing-function", "x-pagination",
]);

const generated: LabeledCase[] = SCENARIOS.flatMap((scenario, index) => {
  const [task, ambiguity, user, shape] = scenario.tags;
  const split = VALIDATION.has(scenario.id) ? ("validation" as const) : ("train" as const);
  const variants: ["es" | "en" | "mixed", "ts" | "py"][] = [["es", "ts"], ["en", "ts"], ["es", "py"], ["en", "py"], ["mixed", index % 2 ? "py" : "ts"]];
  return variants.map(([language, codeLanguage]) => {
    const source = scenario[codeLanguage];
    const text = language === "en" ? 1 : 0;
    return {
      ...source,
      id: `${scenario.id}.${codeLanguage}.${language}`,
      group: scenario.id,
      category: task,
      split,
      language,
      codeLanguage,
      task,
      ambiguity,
      user,
      shape,
      request: scenario.request[language === "mixed" ? 2 : text],
      answer: scenario.answer?.[text],
      followup: scenario.followup?.[text],
      mayAsk: ambiguity === "none" && user === "changes-mind",
      required: scenario.required,
      preserved: scenario.preserved,
      unchanged: scenario.unchanged?.map((path) => `${path}.${codeLanguage}`),
      deliverable: scenario.deliverable,
    };
  });
});

export const CASES: LabeledCase[] = [...javascript, ...generated].map((item) => ({ ...item, assumable: ASSUMABLE.has(item.group) }));

/** A case expects a question when the user has something to clarify. */
export const isAmbiguous = (item: EvalCase) => item.answer !== undefined;
