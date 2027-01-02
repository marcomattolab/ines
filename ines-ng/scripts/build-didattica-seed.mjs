#!/usr/bin/env node
/**
 * build-didattica-seed.mjs
 *
 * Scans a real teaching archive (the "IT Dalla Chiesa / 2022-2023" tree) and
 * produces a JSON file in the exact format accepted by the INES "Didattica"
 * tab import (see src/app/core/services/didattica.service.ts -> importJson).
 *
 * Usage:
 *   node ines-ng/scripts/build-didattica-seed.mjs [baseDir] [outFile]
 *
 * Defaults:
 *   baseDir = /Users/marcomartorana/myMacDesktop/IT Dalla Chiesa/2022-2023
 *   outFile = ~/Desktop/didattica-2022-2023.json
 *
 * Privacy: files matching EXCLUDE (prospetti voti, PDP, verbali, compiti
 * individuali degli alunni) are skipped on purpose.
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import mammoth from 'mammoth';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const DEFAULT_BASE = '/Users/marcomartorana/myMacDesktop/IT Dalla Chiesa/2022-2023';
const BASE = process.argv[2] || DEFAULT_BASE;
const OUT = process.argv[3] || path.join(os.homedir(), 'Desktop', 'didattica-2022-2023.json');

// Sensitive / non-teaching files to skip.
const EXCLUDE =
  /prospetto\s*voti|cattedre|pdp|cassarà|cassara|verbale|domande\s*risposte|\.DS_Store/i;

// ── Curated entities ─────────────────────────────────────────────────────

const MATERIE = [
  {
    id: 1,
    nome: 'GPOI',
    codice: 'GPOI',
    colore: 'cyan',
    descrizione: 'Gestione Progetto e Organizzazione d\u2019Impresa',
  },
  {
    id: 2,
    nome: 'Informatica',
    codice: 'INF',
    colore: 'blue',
    descrizione: 'Programmazione, OOP e Java',
  },
  {
    id: 3,
    nome: 'Educazione Civica',
    codice: 'EC',
    colore: 'amber',
    descrizione: 'Attività trasversali di educazione civica',
  },
  {
    id: 4,
    nome: 'PCTO',
    codice: 'PCTO',
    colore: 'purple',
    descrizione: 'Percorsi per le Competenze Trasversali e l\u2019Orientamento',
  },
];

const CLASSI = [
  {
    id: 1,
    nome: '4A',
    indirizzo: 'Informatica e Telecomunicazioni',
    annoScolastico: '2022/2023',
    descrizione: '',
    materieIds: [2],
  },
  {
    id: 2,
    nome: '4C',
    indirizzo: 'Informatica e Telecomunicazioni',
    annoScolastico: '2022/2023',
    descrizione: '',
    materieIds: [2],
  },
  {
    id: 3,
    nome: '5A',
    indirizzo: 'Informatica e Telecomunicazioni',
    annoScolastico: '2022/2023',
    descrizione: '',
    materieIds: [1],
  },
  {
    id: 4,
    nome: '5B',
    indirizzo: 'Informatica e Telecomunicazioni',
    annoScolastico: '2022/2023',
    descrizione: '',
    materieIds: [1],
  },
];

const MATERIA_ID = Object.fromEntries(MATERIE.map((m) => [m.nome, m.id]));
const CLASSE_ID = Object.fromEntries(CLASSI.map((c) => [c.nome, c.id]));

// ── Helpers ──────────────────────────────────────────────────────────────

const clip = (s, n = 2000) => (s && s.length > n ? s.slice(0, n) + '\u2026' : s || '');

function toLines(text) {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
}

function detectMateria(relPath, name) {
  const p = ('/' + relPath).toLowerCase();
  const n = name.toLowerCase();
  if (/pcto/.test(p)) return 'PCTO';
  if (/cdc/.test(p) || /educazione civica|ed\.?\s*civica|curricolo.*civica/i.test(p + ' ' + n)) {
    return 'Educazione Civica';
  }
  if (/\/gpoi\//.test(p) || /gpo|impresa|startup/i.test(n)) return 'GPOI';
  return 'Informatica';
}

function detectClasse(str) {
  const s = str.toLowerCase();
  if (/\b4\s*a\b|\biv\s*a\b/.test(s)) return '4A';
  if (/\b4\s*c\b|\biv\s*c\b/.test(s)) return '4C';
  if (/\b5\s*a\b|\bva\b|\bv\s*a\b/.test(s)) return '5A';
  if (/\b5\s*b\b|\bvb\b|\bv\s*b\b/.test(s)) return '5B';
  return '';
}

function parseScadenza(name) {
  const m8 = name.match(/(20\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])/);
  if (m8) return `${m8[1]}-${m8[2]}-${m8[3]}`;
  const m = name.match(
    /(\d{1,2})\s+(gen|feb|mar|apr|mag|giu|lug|ago|set|ott|nov|dic)[a-z]*\s+(20\d{2})/i,
  );
  if (m) {
    const MONTHS = {
      gen: 1,
      feb: 2,
      mar: 3,
      apr: 4,
      mag: 5,
      giu: 6,
      lug: 7,
      ago: 8,
      set: 9,
      ott: 10,
      nov: 11,
      dic: 12,
    };
    const mm = String(MONTHS[m[2].toLowerCase().slice(0, 3)]).padStart(2, '0');
    const dd = String(m[1]).padStart(2, '0');
    return `${m[3]}-${mm}-${dd}`;
  }
  return '';
}

function tagsFor(relPath, name) {
  const t = (relPath + ' ' + name).toLowerCase();
  const tags = [];
  if (/java/.test(t)) tags.push('java');
  if (/uml/.test(t)) tags.push('uml');
  if (/oop|object oriented/.test(t)) tags.push('oop');
  if (/gpo/.test(t)) tags.push('gpoi');
  if (/array/.test(t)) tags.push('array');
  if (/ereditariet|polimorfismo/.test(t)) tags.push('ereditarietà');
  if (/gui|interfacce grafiche/.test(t)) tags.push('gui');
  if (/flow.?chart/.test(t)) tags.push('flowchart');
  if (/database/.test(t)) tags.push('database');
  if (/wbs/.test(t)) tags.push('wbs');
  return tags;
}

function titleFromFilename(name) {
  return name
    .replace(/\.[^.]+$/, '')
    .replace(/_+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function materialeTipo(name) {
  const ext = path.extname(name).toLowerCase();
  if (ext === '.pdf') return 'pdf';
  if (ext === '.pptx' || ext === '.ppt') return 'appunti';
  if (ext === '.docx' || ext === '.doc') return 'appunti';
  if (/\.(java|js|ts|py|c|cpp|h|html|css|sql|txt|md)$/.test(ext)) return 'codice';
  if (ext === '.drawio') return 'altro';
  return 'altro';
}

function documentoTipo(relPath, name) {
  const n = name.toLowerCase();
  const p = relPath.toLowerCase();
  if (/programmazione didattica/i.test(p)) return 'programmazione';
  if (/\/verific/.test('/' + p) || /test di ingresso|verifica|compito/i.test(n)) return 'verifica';
  if (/\.(jpg|jpeg|png|gif|tif|tiff)$/i.test(name)) return 'scansione';
  return 'materiale';
}

async function extractDocxText(full) {
  try {
    const r = await mammoth.extractRawText({ path: full });
    return r.value || '';
  } catch {
    return '';
  }
}

// ── Programmazione parsing ───────────────────────────────────────────────

const MARKERS = [
  { field: 'prerequisiti', re: /^analisi situazione di partenza/i },
  { field: 'obiettivi', re: /^finalità della disciplina/i },
  { field: 'competenze', re: /^competenze sviluppate/i },
  { field: 'metodologie', re: /^metodologie$/i },
  { field: 'mezzi', re: /^mezzi, strumenti e ambienti/i },
  { field: 'verifica', re: /^verifiche$/i },
  { field: 'recupero', re: /^strategie di recupero/i },
];

function parseProgrammazione(text) {
  const lines = toLines(text);
  const found = [];
  for (const m of MARKERS) {
    const idx = lines.findIndex((l) => m.re.test(l));
    if (idx >= 0) found.push({ ...m, idx });
  }
  found.sort((a, b) => a.idx - b.idx);

  const out = {
    obiettivi: '',
    competenze: '',
    conoscenze: '',
    abilita: '',
    prerequisiti: '',
    metodologie: '',
    verifica: '',
    recupero: '',
    moduli: [],
  };

  const range = (from, to) =>
    lines
      .slice(from + 1, to)
      .join('\n')
      .trim();

  for (let i = 0; i < found.length; i++) {
    const cur = found[i];
    const next = found[i + 1];
    const txt = range(cur.idx, next ? next.idx : lines.length);
    if (cur.field === 'prerequisiti') out.prerequisiti = txt;
    else if (cur.field === 'obiettivi') out.obiettivi = txt;
    else if (cur.field === 'competenze') out.competenze = txt;
    else if (cur.field === 'metodologie') out.metodologie = txt;
    else if (cur.field === 'mezzi') out.metodologie += `\n\nMezzi, strumenti e ambienti:\n${txt}`;
    else if (cur.field === 'verifica') out.verifica = txt;
    else if (cur.field === 'recupero')
      out.recupero = txt.replace(/\nIl Docente[\s\S]*$/i, '').trim();
  }

  for (let i = 0; i < lines.length; i++) {
    if (/^modulo\s+\d+/i.test(lines[i])) {
      const titolo = (lines[i + 1] || '').replace(/^[-–—]\s*/, '').trim();
      if (titolo) out.moduli.push({ id: out.moduli.length + 1, titolo, unita: '' });
    }
  }

  out.obiettivi = clip(out.obiettivi);
  out.competenze = clip(out.competenze);
  out.prerequisiti = clip(out.prerequisiti);
  out.metodologie = clip(out.metodologie);
  out.verifica = clip(out.verifica);
  out.recupero = clip(out.recupero);
  return out;
}

// ── File walking ─────────────────────────────────────────────────────────

function collectFiles(dir, rel = '') {
  const out = [];
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    if (e.name.startsWith('.DS_Store')) continue;
    const full = path.join(dir, e.name);
    const relPath = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...collectFiles(full, relPath));
    else out.push({ full, relPath, name: e.name });
  }
  return out;
}

// ── Main ─────────────────────────────────────────────────────────────────

async function main() {
  if (!fs.existsSync(BASE)) {
    console.error(`Base directory not found: ${BASE}`);
    process.exit(1);
  }

  const state = {
    materie: MATERIE,
    classi: CLASSI,
    programmazioni: [],
    attivita: [],
    materiali: [],
    documenti: [],
  };

  let progId = 0;
  let attId = 0;
  let matId = 0;
  let docId = 0;

  // 1) Programmazioni disciplinari (.docx only, skip the .pdf duplicates).
  const progParent = path.join(BASE, 'Programmazione Didattica');
  let yearDir = null;
  try {
    const dirs = fs.readdirSync(progParent, { withFileTypes: true }).filter((d) => d.isDirectory());
    yearDir = dirs.find((d) => /2022/.test(d.name));
  } catch {
    /* no Programmazione Didattica folder */
  }

  if (yearDir) {
    const progDir = path.join(progParent, yearDir.name);
    const docs = fs
      .readdirSync(progDir)
      .filter((f) => f.toLowerCase().endsWith('.docx'))
      .sort();
    for (const file of docs) {
      const full = path.join(progDir, file);
      const materia = /GPOI/i.test(file) ? 'GPOI' : 'Informatica';
      const classe = detectClasse(file);
      const parsed = parseProgrammazione(await extractDocxText(full));
      const mtime = fs.statSync(full).mtime.toISOString();
      state.programmazioni.push({
        id: ++progId,
        materiaId: MATERIA_ID[materia] ?? 0,
        classeId: CLASSE_ID[classe] ?? 0,
        tipo: 'annuale',
        titolo: `Programmazione disciplinare ${materia} — ${classe || 'classe'}`,
        ...parsed,
        createdAt: mtime,
      });
    }

    for (const file of fs.readdirSync(progDir).sort()) {
      if (file.startsWith('.DS_Store')) continue;
      const full = path.join(progDir, file);
      state.documenti.push({
        id: ++docId,
        annoScolastico: '2022/2023',
        classeId: CLASSE_ID[detectClasse(file)] ?? 0,
        materiaId: MATERIA_ID[/GPOI/i.test(file) ? 'GPOI' : 'Informatica'] ?? 0,
        tipo: 'programmazione',
        titolo: titleFromFilename(file),
        descrizione: '',
        fileName: file,
        fileSize: fs.statSync(full).size,
        fileType: file.split('.').pop()?.toLowerCase() ?? '',
        hasFile: false,
        createdAt: fs.statSync(full).mtime.toISOString(),
      });
    }
  }

  // 2) Attività e materiale from the GPOI / Informatica trees.
  const trees = ['GPOI', 'Informatica'];
  for (const tree of trees) {
    const root = path.join(BASE, tree);
    if (!fs.existsSync(root)) continue;
    for (const f of collectFiles(root, tree)) {
      if (EXCLUDE.test(f.relPath)) continue;

      const materia = detectMateria(f.relPath, f.name);
      const classe = detectClasse(f.relPath + ' ' + f.name);
      const n = f.name.toLowerCase();
      const p = '/' + f.relPath.toLowerCase();
      const scadenza = parseScadenza(f.name) || parseScadenza(f.relPath);

      const isRubric = /griglia|prospetto/i.test(n);
      let kind = 'materiale';
      let attTipo = 'esercizio';

      if (!isRubric) {
        if (/\/verific/.test(p) || /test di ingresso/i.test(n)) {
          kind = 'attivita';
          attTipo = 'verifica';
        } else if (/compito/i.test(n)) {
          kind = 'attivita';
          attTipo = 'compito';
        } else if (/esercitazione|eserciz/i.test(n)) {
          kind = 'attivita';
          attTipo = 'esercizio';
        } else if (/laboratorio|scaletta/i.test(n)) {
          kind = 'attivita';
          attTipo = 'laboratorio';
        }
      }

      if (kind === 'attivita') {
        let descrizione = '';
        if (/\.docx$/i.test(f.name)) descrizione = clip(await extractDocxText(f.full), 800);
        state.attivita.push({
          id: ++attId,
          materiaId: MATERIA_ID[materia] ?? 0,
          classeId: CLASSE_ID[classe] ?? 0,
          tipo: attTipo,
          titolo: titleFromFilename(f.name),
          descrizione,
          ...(scadenza ? { scadenza } : {}),
          stato: 'da-fare',
          tags: tagsFor(f.relPath, f.name),
        });
      } else {
        const tipo = materialeTipo(f.name);
        let contenuto = f.relPath; // locator: relative path inside the archive
        // Embed real source code for programming material.
        if (tipo === 'codice' && fs.statSync(f.full).size < 100_000) {
          try {
            contenuto = fs.readFileSync(f.full, 'utf8');
          } catch {
            /* keep path */
          }
        }
        state.materiali.push({
          id: ++matId,
          materiaId: MATERIA_ID[materia] ?? 0,
          classeId: CLASSE_ID[classe] ?? 0,
          tipo,
          titolo: titleFromFilename(f.name),
          contenuto,
          createdAt: fs.statSync(f.full).mtime.toISOString(),
        });
      }

      state.documenti.push({
        id: ++docId,
        annoScolastico: '2022/2023',
        classeId: CLASSE_ID[classe] ?? 0,
        materiaId: MATERIA_ID[materia] ?? 0,
        tipo: documentoTipo(f.relPath, f.name),
        titolo: titleFromFilename(f.name),
        descrizione: '',
        ...(scadenza ? { data: scadenza } : {}),
        fileName: f.name,
        fileSize: fs.statSync(f.full).size,
        fileType: f.name.split('.').pop()?.toLowerCase() ?? '',
        hasFile: false,
        createdAt: fs.statSync(f.full).mtime.toISOString(),
      });
    }
  }

  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(state, null, 2));

  console.log('✅ Seed generato:');
  console.log(`   materie:        ${state.materie.length}`);
  console.log(`   classi:         ${state.classi.length}`);
  console.log(`   programmazioni: ${state.programmazioni.length}`);
  console.log(`   attività:       ${state.attivita.length}`);
  console.log(`   materiali:      ${state.materiali.length}`);
  console.log(`   documenti:      ${state.documenti.length}`);
  console.log(`\n📄 Output: ${OUT}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
