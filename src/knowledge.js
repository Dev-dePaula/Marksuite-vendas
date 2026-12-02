// Base de conhecimento do MarkSuite: os ficheiros de knowledge/*.md são partidos por "## título" em trechos pesquisáveis.
// O agente NÃO responde de memória: consulta estes trechos (knowledge_search) antes de afirmar qualquer funcionalidade, regra ou limite.
import { readdirSync, readFileSync } from 'node:fs';

const DIR = new URL('../knowledge/', import.meta.url);
const STOP = new Set('de da do das dos um uma uns umas o a os as e em no na nos nas por para com que se ao aos como mais ou ha tem ter e foi sao ser seu sua seus suas isso este esta esse essa onde quando qual quais pode podem sistema marksuite angola angolano angolana angolanas angolanos empresa empresas'.split(' '));

export const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/fatur/g, 'factur').replace(/cc/g, 'c').replace(/(?<=\w)ct(?=\w)/g, 't'); // faturação = facturação; objecção = objeção
const tokens = (s) => norm(s).split(/[^a-z0-9]+/).filter((t) => t.length >= 3 && !STOP.has(t));

let CHUNKS = [];
export function load() {
  CHUNKS = [];
  for (const f of readdirSync(DIR).filter((x) => x.endsWith('.md')).sort()) {
    const raw = readFileSync(new URL(f, DIR), 'utf8').replace(/\r/g, '');
    const parts = raw.split(/^## /m);
    const doc = (parts[0].match(/^# (.+)$/m) || [, f])[1];
    for (const p of parts.slice(1)) {
      const nl = p.indexOf('\n');
      const title = p.slice(0, nl).trim(), text = p.slice(nl + 1).trim();
      CHUNKS.push({ fonte: doc, titulo: title, texto: text, _t: tokens(title + ' ' + doc), _b: tokens(text) });
    }
  }
  return CHUNKS.length;
}
load();

/** Pesquisa por palavras (sem acentos): título pesa 4×, corpo conta ocorrências (limitadas); palavras raras pesam mais. */
export function search(query, k = 4) {
  const q = [...new Set(tokens(query))];
  if (!q.length) return [];
  const hit = (arr, t) => arr.filter((x) => x === t || (t.length >= 5 && x.startsWith(t.slice(0, 5)))).length; // plurais/derivadas simples
  const df = (t) => CHUNKS.filter((c) => hit(c._t, t) + hit(c._b, t) > 0).length;
  const dfs = Object.fromEntries(q.map((t) => [t, df(t)]));
  const idf = Object.fromEntries(q.map((t) => [t, Math.log(1 + CHUNKS.length / (1 + dfs[t]))]));
  const need = Math.min(2, q.length);
  // Relevante se: (a) 2+ palavras da pergunta no trecho, ou (b) uma palavra no TÍTULO, ou (c) uma palavra rara (poucos trechos).
  // Uma única palavra fraca e comum (ex.: "angolano") não chega.
  return CHUNKS.map((c) => ({ c, s: q.reduce((s, t) => s + idf[t] * (4 * Math.min(2, hit(c._t, t)) + Math.min(3, hit(c._b, t))), 0),
    n: q.filter((t) => hit(c._t, t) + hit(c._b, t) > 0).length, th: q.filter((t) => hit(c._t, t) > 0).length,
    rare: q.some((t) => dfs[t] > 0 && dfs[t] <= 3 && hit(c._t, t) + hit(c._b, t) > 0) }))
    .filter((x) => x.s > 0 && (x.n >= need || x.th > 0 || x.rare)).sort((a, b) => b.s - a.s).slice(0, k)
    .map(({ c, s }) => ({ fonte: c.fonte, titulo: c.titulo, texto: c.texto, relevancia: Math.round(s * 10) / 10 }));
}

export const topics = () => CHUNKS.map((c) => `${c.fonte} › ${c.titulo}`);
export const stats = () => ({ trechos: CHUNKS.length, ficheiros: new Set(CHUNKS.map((c) => c.fonte)).size });
