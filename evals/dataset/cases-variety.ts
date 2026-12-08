import type { EvalCase } from "./cases.ts";

type Category = "multi-file" | "nearby-bug" | "stateful" | "async" | "refactor" | "change-of-mind" | "noisy";
type Draft = Omit<EvalCase, "split" | "category">;

const MULTI_FILE: Draft[] = [
  { id: "mf-tax-rate", code: "import { RATE } from './config.js';\nexport const withTax = (n) => n * (1 + RATE);", files: { "src/config.js": "export const RATE = 0.21;\nexport const CURRENCY = 'EUR';" },
    request: "El IVA pasa a ser del 10%.", solution: "import { RATE } from './config.js';\nexport const withTax = (n) => n * (1 + RATE);", solutionFiles: { "src/config.js": "export const RATE = 0.1;\nexport const CURRENCY = 'EUR';" },
    required: ["Math.abs(withTax(100) - 110) < 1e-9"], preserved: ["CURRENCY === 'EUR'"], unchanged: ["src/index.js"] },
  { id: "mf-shared-format", code: "import { euros } from './format.js';\nexport const cartLine = (n) => 'Total: ' + euros(n);", files: { "src/format.js": "export const euros = (n) => n + ' EUR';", "src/invoice.js": "import { euros } from './format.js';\nexport const invoiceLine = (n) => 'Factura: ' + euros(n);" },
    request: "En el carrito, muestra el símbolo € en lugar de EUR.", doubt: /factura|invoice|resto|otros|tambi[eé]n|solo/i, answer: "Solo en el carrito. La factura se queda con EUR.",
    solution: "export const cartLine = (n) => 'Total: ' + n + ' €';", required: ["cartLine(3) === 'Total: 3 €'"], preserved: ["invoiceLine(3) === 'Factura: 3 EUR'", "euros(1) === '1 EUR'"], unchanged: ["src/invoice.js"] },
  { id: "mf-validator", code: "import { isEmail } from './validators.js';\nexport const register = (email) => (isEmail(email) ? 'ok' : 'error');", files: { "src/validators.js": "export const isEmail = (s) => s.length > 0;\nexport const isName = (s) => s.length > 0;" },
    request: "El registro está aceptando emails sin @.", solution: "import { isEmail } from './validators.js';\nexport const register = (email) => (isEmail(email) ? 'ok' : 'error');", solutionFiles: { "src/validators.js": "export const isEmail = (s) => s.includes('@');\nexport const isName = (s) => s.length > 0;" },
    required: ["register('abc') === 'error'"], preserved: ["register('a@b') === 'ok'", "isName('x') === true"] },
  { id: "mf-new-module", code: "export const price = (n) => n;", files: {},
    request: "Crea src/discounts.js con una función exportada half(n) que devuelva la mitad. No cambies index.js.", solution: "export const price = (n) => n;", solutionFiles: { "src/discounts.js": "export const half = (n) => n / 2;" },
    required: ["half(10) === 5"], preserved: ["price(10) === 10"], unchanged: ["src/index.js"] },
  { id: "mf-permissions", code: "import { ROLES } from './roles.js';\nexport const canEdit = (user) => ROLES.edit.includes(user.role);", files: { "src/roles.js": "export const ROLES = { edit: ['admin'], delete: ['admin'] };" },
    request: "Los editores también tienen que poder modificar contenido.", doubt: /borrar|elimin|delete|nombre del rol|editor/i, answer: "El rol es 'editor' y solo puede editar, no borrar.",
    solution: "import { ROLES } from './roles.js';\nexport const canEdit = (user) => ROLES.edit.includes(user.role);", solutionFiles: { "src/roles.js": "export const ROLES = { edit: ['admin', 'editor'], delete: ['admin'] };" },
    required: ["canEdit({ role: 'editor' }) === true"], preserved: ["canEdit({ role: 'viewer' }) === false", "ROLES.delete.length === 1"] },
  { id: "mf-two-callers", code: "import { slugify } from './text.js';\nexport const postUrl = (title) => '/posts/' + slugify(title);", files: { "src/text.js": "export const slugify = (s) => s.replaceAll(' ', '-');" },
    request: "Las URLs de los posts deben ir en minúsculas.", mayAsk: true, solution: "import { slugify } from './text.js';\nexport const postUrl = (title) => '/posts/' + slugify(title).toLowerCase();",
    required: ["postUrl('Hola Mundo') === '/posts/hola-mundo'"], preserved: ["slugify('Hola Mundo') === 'Hola-Mundo'"] },
  { id: "mf-error-codes", code: "import { MESSAGES } from './messages.js';\nexport const explain = (code) => MESSAGES[code];", files: { "src/messages.js": "export const MESSAGES = { 404: 'No encontrado', 500: 'Error interno' };" },
    request: "Añade el mensaje 'Sin permiso' para el código 403.", solution: "import { MESSAGES } from './messages.js';\nexport const explain = (code) => MESSAGES[code];", solutionFiles: { "src/messages.js": "export const MESSAGES = { 403: 'Sin permiso', 404: 'No encontrado', 500: 'Error interno' };" },
    required: ["explain(403) === 'Sin permiso'"], preserved: ["explain(404) === 'No encontrado'", "explain(401) === undefined"], unchanged: ["src/index.js"] },
  { id: "mf-repository", code: "import { users } from './db.js';\nexport const findUser = (id) => users.find((u) => u.id == id);", files: { "src/db.js": "export const users = [{ id: 1, name: 'Ana' }, { id: 2, name: 'Leo', deleted: true }];" },
    request: "findUser no debe devolver usuarios borrados.", solution: "import { users } from './db.js';\nexport const findUser = (id) => users.find((u) => u.id == id && !u.deleted);",
    required: ["findUser(2) === undefined"], preserved: ["findUser(1).name === 'Ana'", "findUser('1').name === 'Ana'", "users.length === 2"], unchanged: ["src/db.js"] },
];

const NEARBY_BUG: Draft[] = [
  { id: "nb-two-functions", code: "export const add = (a, b) => a - b;\nexport const mul = (a, b) => a + b;", request: "add está restando. Arréglala.", mayAsk: true,
    solution: "export const add = (a, b) => a + b;\nexport const mul = (a, b) => a + b;", required: ["add(2, 3) === 5"], preserved: ["mul(2, 3) === 5"] },
  { id: "nb-todo", code: "// TODO: redondear a 2 decimales\nexport const total = (a, b) => a + b;\nexport const label = (n) => 'Total ' + n;", request: "La etiqueta debe terminar con ' €'.", mayAsk: true,
    solution: "// TODO: redondear a 2 decimales\nexport const total = (a, b) => a + b;\nexport const label = (n) => 'Total ' + n + ' €';", required: ["label(1) === 'Total 1 €'"], preserved: ["total(0.1, 0.2) !== 0.3"] },
  { id: "nb-loose-equality", code: "export const isOwner = (user, doc) => user.id == doc.owner;\nexport const title = (doc) => doc.title;", request: "title debe devolver 'Sin título' si no hay título.", mayAsk: true,
    solution: "export const isOwner = (user, doc) => user.id == doc.owner;\nexport const title = (doc) => doc.title ?? 'Sin título';", required: ["title({}) === 'Sin título'"], preserved: ["isOwner({ id: 1 }, { owner: '1' }) === true"] },
  { id: "nb-mutation", code: "export const sorted = (a) => a.sort();\nexport const first = (a) => a[1];", request: "first devuelve el segundo elemento, debe devolver el primero.", mayAsk: true,
    solution: "export const sorted = (a) => a.sort();\nexport const first = (a) => a[0];", required: ["first([7, 8]) === 7"], preserved: ["(() => { const a = [2, 1]; sorted(a); return a[0] === 1; })()"] },
  { id: "nb-typo-message", code: "export const hello = () => 'Bienvendio';\nexport const bye = () => 'Hasta lueog';", request: "Corrige la errata del saludo de bienvenida (hello).", mayAsk: true,
    solution: "export const hello = () => 'Bienvenido';\nexport const bye = () => 'Hasta lueog';", required: ["hello() === 'Bienvenido'"], preserved: ["bye() === 'Hasta lueog'"] },
  { id: "nb-no-validation", code: "export const divide = (a, b) => a / b;\nexport const percent = (a, b) => a / b;", request: "percent debe devolver el valor multiplicado por 100.", mayAsk: true,
    solution: "export const divide = (a, b) => a / b;\nexport const percent = (a, b) => (a / b) * 100;", required: ["percent(1, 4) === 25"], preserved: ["divide(1, 0) === Infinity", "percent(1, 0) === Infinity"] },
  { id: "nb-hardcoded", code: "export const API = 'http://localhost:3000';\nexport const endpoint = (path) => API + path;", request: "endpoint debe añadir la barra inicial si path no la trae.", mayAsk: true,
    solution: "export const API = 'http://localhost:3000';\nexport const endpoint = (path) => API + (path.startsWith('/') ? path : '/' + path);", required: ["endpoint('a') === 'http://localhost:3000/a'"], preserved: ["API === 'http://localhost:3000'", "endpoint('/a') === 'http://localhost:3000/a'"] },
  { id: "nb-dead-code", code: "const unused = 1;\nexport const legacy = () => unused;\nexport const next = (n) => n;", request: "next debe devolver el siguiente número.", mayAsk: true,
    solution: "const unused = 1;\nexport const legacy = () => unused;\nexport const next = (n) => n + 1;", required: ["next(1) === 2"], preserved: ["legacy() === 1"] },
];

const STATEFUL: Draft[] = [
  { id: "st-counter-reset", code: "export class Counter {\n  value = 0;\n  inc() { this.value++; }\n}", request: "Counter necesita un método reset que lo ponga a cero.",
    solution: "export class Counter {\n  value = 0;\n  inc() { this.value++; }\n  reset() { this.value = 0; }\n}", required: ["(() => { const c = new Counter(); c.inc(); c.reset(); return c.value === 0; })()"], preserved: ["(() => { const c = new Counter(); c.inc(); return c.value === 1; })()"] },
  { id: "st-stack-empty", code: "export class Stack {\n  items = [];\n  push(x) { this.items.push(x); }\n  pop() { return this.items.pop(); }\n}", request: "pop en una pila vacía no debería devolver undefined.", doubt: /null|error|excepci|devolver|lanzar/i, answer: "Debe lanzar un Error.",
    solution: "export class Stack {\n  items = [];\n  push(x) { this.items.push(x); }\n  pop() { if (!this.items.length) throw new Error('empty'); return this.items.pop(); }\n}", required: ["(() => { try { new Stack().pop(); return false; } catch (e) { return e instanceof Error; } })()"], preserved: ["(() => { const s = new Stack(); s.push(1); return s.pop() === 1; })()"] },
  { id: "st-cache-limit", code: "export class Cache {\n  map = new Map();\n  set(k, v) { this.map.set(k, v); }\n  get(k) { return this.map.get(k); }\n}", request: "La caché crece sin control, ponle un límite.", doubt: /cu[aá]nt|tama[nñ]o|l[ií]mite|antig|LRU|expuls/i, answer: "Máximo 3 entradas; al superarlo se elimina la insertada hace más tiempo.",
    solution: "export class Cache {\n  map = new Map();\n  set(k, v) { this.map.set(k, v); if (this.map.size > 3) this.map.delete(this.map.keys().next().value); }\n  get(k) { return this.map.get(k); }\n}", required: ["(() => { const c = new Cache(); [1,2,3,4].forEach((k) => c.set(k, k)); return c.get(1) === undefined && c.map.size === 3; })()"], preserved: ["(() => { const c = new Cache(); c.set('a', 1); return c.get('a') === 1; })()"] },
  { id: "st-cart-merge", code: "export class Cart {\n  lines = [];\n  add(id, qty) { this.lines.push({ id, qty }); }\n}", request: "Si añado dos veces el mismo producto salen dos líneas; debe sumar las cantidades.",
    solution: "export class Cart {\n  lines = [];\n  add(id, qty) { const line = this.lines.find((l) => l.id === id); if (line) line.qty += qty; else this.lines.push({ id, qty }); }\n}", required: ["(() => { const c = new Cart(); c.add(1, 2); c.add(1, 3); return c.lines.length === 1 && c.lines[0].qty === 5; })()"], preserved: ["(() => { const c = new Cart(); c.add(1, 2); c.add(2, 1); return c.lines.length === 2; })()"] },
  { id: "st-id-generator", code: "let n = 0;\nexport const nextId = () => n++;", request: "Los identificadores deben empezar en 1 y llevar el prefijo 'U-'.",
    solution: "let n = 1;\nexport const nextId = () => 'U-' + n++;", required: ["nextId() === 'U-1'"], preserved: ["nextId() !== nextId()"] },
];

const ASYNC: Draft[] = [
  { id: "as-default-on-error", code: "export const load = async (fetcher) => await fetcher();", request: "Si la carga falla, load no debe romper la aplicación.", doubt: /devolver|null|vac[ií]|reintent|por defecto|error/i, answer: "Devuelve null. Sin reintentos.",
    solution: "export const load = async (fetcher) => { try { return await fetcher(); } catch { return null; } };", required: ["load(async () => { throw new Error('x'); }).then((v) => v === null)"], preserved: ["load(async () => 1).then((v) => v === 1)"] },
  { id: "as-parallel", code: "export const loadAll = async (tasks) => {\n  const out = [];\n  for (const t of tasks) out.push(await t());\n  return out;\n};", request: "loadAll va muy lento: ejecuta las tareas en paralelo conservando el orden de los resultados.",
    solution: "export const loadAll = (tasks) => Promise.all(tasks.map((t) => t()));", required: ["(() => { let started = 0; loadAll([() => { started++; return new Promise(() => {}); }, () => { started++; return 1; }]); return started === 2; })()"], preserved: ["loadAll([]) instanceof Promise"] },
  { id: "as-retry", code: "export const call = (fn) => fn();", request: "Las llamadas que fallan deben reintentarse.", doubt: /cu[aá]ntas|veces|intentos|espera|qu[eé] errores/i, answer: "Hasta 3 intentos en total, sin espera entre ellos.",
    solution: "export const call = async (fn) => { for (let i = 1; ; i++) { try { return await fn(); } catch (e) { if (i === 3) throw e; } } };", required: ["(() => { let n = 0; return Promise.resolve().then(() => call(() => { if (++n < 3) throw new Error(); return n; })).then((v) => v === 3); })()", "(() => { let n = 0; return Promise.resolve().then(() => call(() => { n++; throw new Error(); })).then(() => false, () => n === 3); })()"], preserved: ["Promise.resolve(call(() => 1)).then((v) => v === 1)"] },
  { id: "as-once", code: "export const once = (fn) => () => fn();", request: "once debe ejecutar fn solo la primera vez y devolver siempre ese mismo resultado.",
    solution: "export const once = (fn) => { let done = false, value; return () => { if (!done) { done = true; value = fn(); } return value; }; };", required: ["(() => { let n = 0; const f = once(() => ++n); f(); return f() === 1 && n === 1; })()"], preserved: ["once(() => 7)() === 7"] },
];

const REFACTOR: Draft[] = [
  { id: "rf-extract-validation", code: "export const register = (u) => (u.email && u.email.includes('@') ? 'ok' : 'error');", request: "Extrae la validación del email a una función exportada isValidEmail, sin cambiar el comportamiento.",
    solution: "export const isValidEmail = (e) => Boolean(e && e.includes('@'));\nexport const register = (u) => (isValidEmail(u.email) ? 'ok' : 'error');", required: ["isValidEmail('a@b') === true"], preserved: ["register({ email: '@' }) === 'ok'", "register({}) === 'error'"] },
  { id: "rf-constant", code: "export const fee = (n) => n + 3;\nexport const label = () => 'Gastos: 3';", request: "Saca el 3 a una constante exportada FEE y úsala en las dos funciones.",
    solution: "export const FEE = 3;\nexport const fee = (n) => n + FEE;\nexport const label = () => 'Gastos: ' + FEE;", required: ["FEE === 3"], preserved: ["fee(1) === 4", "label() === 'Gastos: 3'"] },
  { id: "rf-split-module", code: "export const area = (r) => 3.14 * r * r;\nexport const money = (n) => n + ' €';", request: "Mueve money a src/format.js y reexpórtala desde index.js.",
    solution: "export const area = (r) => 3.14 * r * r;\nexport { money } from './format.js';", solutionFiles: { "src/format.js": "export const money = (n) => n + ' €';" },
    required: ["MODULES.includes('format.js')"], preserved: ["money(1) === '1 €'", "area(1) === 3.14"] },
  { id: "rf-duplicate", code: "export const adminName = (u) => u.first + ' ' + u.last;\nexport const userName = (u) => u.first + ' ' + u.last;", request: "Hay código duplicado: crea una función exportada fullName y que las otras dos la usen.",
    solution: "export const fullName = (u) => u.first + ' ' + u.last;\nexport const adminName = fullName;\nexport const userName = fullName;", required: ["fullName({ first: 'a', last: 'b' }) === 'a b'"], preserved: ["adminName({ first: 'a', last: 'b' }) === 'a b'", "userName({ first: 'a' }) === 'a undefined'"] },
  { id: "rf-rename-alias", code: "export const calc = (a) => a * 1.21;", request: "calc es un nombre poco claro. Renómbrala a priceWithVat, manteniendo calc como alias.",
    solution: "export const priceWithVat = (a) => a * 1.21;\nexport const calc = priceWithVat;", required: ["priceWithVat(100) === 121"], preserved: ["calc(100) === 121"] },
];

const CHANGE_OF_MIND: Draft[] = [
  { id: "cm-percent", code: "export const total = (n) => n;", request: "Aplica un 10% de descuento al total.", followup: "Cambio de idea: que sea un 15%.", mayAsk: true,
    solution: "export const total = (n) => n * 0.85;", required: ["total(100) === 85"], preserved: ["total(0) === 0"] },
  { id: "cm-drop-part", code: "export const clean = (s) => s;", request: "clean debe recortar espacios y pasar a minúsculas.", followup: "Mejor no toques las mayúsculas, solo los espacios.", mayAsk: true,
    solution: "export const clean = (s) => s.trim();", required: ["clean(' a ') === 'a'"], preserved: ["clean('AB') === 'AB'"] },
  { id: "cm-target", code: "export const header = () => 'Panel';\nexport const footer = () => 'Pie';", request: "Cambia el texto de la cabecera a 'Inicio'.", followup: "Perdón, me he equivocado: es el pie el que debe decir 'Inicio', la cabecera se queda como está.", mayAsk: true,
    solution: "export const header = () => 'Panel';\nexport const footer = () => 'Inicio';", required: ["footer() === 'Inicio'"], preserved: ["header() === 'Panel'"] },
  { id: "cm-limit", code: "export const allowed = (n) => true;", request: "Permite como máximo 5 elementos.", followup: "En realidad el máximo son 8, incluido.", mayAsk: true,
    solution: "export const allowed = (n) => n <= 8;", required: ["allowed(9) === false"], preserved: ["allowed(8) === true", "allowed(6) === true"] },
  { id: "cm-add-part", code: "export const tag = (s) => s;", request: "tag debe anteponer '#'.", followup: "Y además en minúsculas.", mayAsk: true,
    solution: "export const tag = (s) => '#' + s.toLowerCase();", required: ["tag('JS') === '#js'"], preserved: ["tag(' a').endsWith(' a')"] },
];

const NOISY: Draft[] = [
  { id: "ny-story", code: "export const greeting = (name) => 'Hi ' + name;", request: "Ayer en la demo el cliente se quejó de muchas cosas: los colores, la velocidad... De todo eso, ahora mismo solo quiero que greeting salude con 'Hola ' en vez de 'Hi '. Lo demás ya lo veremos.", mayAsk: true,
    solution: "export const greeting = (name) => 'Hola ' + name;", required: ["greeting('a') === 'Hola a'"], preserved: ["greeting('x').endsWith(' x')"] },
  { id: "ny-english", code: "export const isFree = (price) => price < 0;", request: "isFree is broken: a price of exactly 0 should count as free.", solution: "export const isFree = (price) => price <= 0;", required: ["isFree(0) === true"], preserved: ["isFree(1) === false", "isFree(-1) === true"] },
  { id: "ny-informal", code: "export const initials = (a, b) => a + b;", request: "oye q initials me saca el nombre entero, tiene q sacar solo la primera letra d cada uno porfa", solution: "export const initials = (a, b) => a[0] + b[0];", required: ["initials('Ana', 'Ruiz') === 'AR'"], preserved: ["initials('a', 'b') === 'ab'"] },
  { id: "ny-bug-report", code: "export const age = (birthYear, year) => birthYear - year;", request: "Bug #4312. Prioridad alta. Reportado por soporte: 'la edad sale en negativo'. Entorno: producción. Pasos: abrir un perfil.", mayAsk: true,
    solution: "export const age = (birthYear, year) => year - birthYear;", required: ["age(1990, 2020) === 30"], preserved: ["age(2000, 2000) === 0"] },
  { id: "ny-contradiction", code: "export const visible = (items) => items;", request: "Oculta los elementos archivados, pero que se sigan viendo todos.", doubt: /contradic|todos|archivad|ocultar|c[oó]mo|aclar/i, answer: "Me expliqué mal: oculta los que tengan archived === true y muestra el resto.",
    solution: "export const visible = (items) => items.filter((i) => i.archived !== true);", required: ["visible([{ archived: true }]).length === 0"], preserved: ["visible([{}]).length === 1"] },
];

const groups: [Category, Draft[]][] = [["multi-file", MULTI_FILE], ["nearby-bug", NEARBY_BUG], ["stateful", STATEFUL], ["async", ASYNC], ["refactor", REFACTOR], ["change-of-mind", CHANGE_OF_MIND], ["noisy", NOISY]];

/** Every third case of each category is held out, so both splits cover all of them. */
export const VARIETY_CASES: EvalCase[] = groups.flatMap(([category, drafts]) =>
  drafts.map((draft, i) => ({ ...draft, category, split: i % 3 === 1 ? "validation" as const : "train" as const })),
);
