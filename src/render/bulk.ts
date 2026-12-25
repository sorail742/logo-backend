// Création en masse façon Canva, incluse sans mur payant : un tableau collé
// (CSV, TSV ou point-virgule, première ligne = noms de colonnes) remplit les
// marqueurs {{colonne}} des textes de la page modèle, une page par ligne.
// Même module côté front (src/lib/studio/bulk.ts), bornes identiques des deux
// côtés ; les pages produites voyagent dans le contrat document existant
// (30 pages au plus, validé par le serveur).

export const MAX_BULK_INPUT_CHARS = 200_000;
export const MAX_BULK_COLUMNS = 20;
export const MAX_BULK_ROWS = 100;
export const MAX_BULK_CELL_CHARS = 500;
export const MAX_BULK_COLUMN_CHARS = 60;
/** Pages du document, même borne que le serveur. */
export const MAX_DOCUMENT_PAGES = 30;

export type BulkError = "empty" | "noRows" | "duplicateColumn" | "tooManyColumns" | "tooManyRows" | "cellTooLong" | "columnTooLong" | "inputTooLong";

export interface BulkTable {
  columns: string[];
  rows: Record<string, string>[];
  delimiter: "," | ";" | "\t";
}

export type BulkParseResult = { table: BulkTable; error: null } | { table: null; error: BulkError };

const PLACEHOLDER = /\{\{\s*([^{}]{1,60}?)\s*\}\}/g;

/** Noms de marqueurs présents dans un texte, sans doublon, ordre d'apparition. */
export function bulkPlaceholders(text: string): string[] {
  const names: string[] = [];
  for (const match of text.matchAll(PLACEHOLDER)) {
    const name = match[1].trim();
    if (name && !names.includes(name)) names.push(name);
  }
  return names;
}

/** Remplace les marqueurs connus par la valeur de la ligne ; les inconnus restent visibles, jamais inventés. */
export function applyBulkRow(text: string, row: Record<string, string>): string {
  return text.replace(PLACEHOLDER, (whole, raw: string) => {
    const name = raw.trim();
    return Object.prototype.hasOwnProperty.call(row, name) ? row[name] : whole;
  });
}

function detectDelimiter(input: string): "," | ";" | "\t" {
  const firstLine = input.split(/\r\n|\r|\n/, 1)[0] ?? "";
  let inQuotes = false;
  const counts = { ",": 0, ";": 0, "\t": 0 };
  for (let i = 0; i < firstLine.length; i++) {
    const ch = firstLine[i];
    if (ch === '"') {
      if (inQuotes && firstLine[i + 1] === '"') i++;
      else inQuotes = !inQuotes;
    } else if (!inQuotes && (ch === "," || ch === ";" || ch === "\t")) {
      counts[ch]++;
    }
  }
  if (counts["\t"] >= counts[";"] && counts["\t"] >= counts[","] && counts["\t"] > 0) return "\t";
  if (counts[";"] >= counts[","] && counts[";"] > 0) return ";";
  return ",";
}

/** Analyse CSV réelle : champs entre guillemets, guillemet doublé, retours de ligne dans un champ. */
function parseRows(input: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  const pushCell = () => {
    row.push(cell);
    cell = "";
  };
  const pushRow = () => {
    pushCell();
    rows.push(row);
    row = [];
  };
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          cell += '"';
          i++;
        } else inQuotes = false;
      } else cell += ch;
    } else if (ch === '"' && cell === "") {
      inQuotes = true;
    } else if (ch === delimiter) {
      pushCell();
    } else if (ch === "\r") {
      if (input[i + 1] === "\n") i++;
      pushRow();
    } else if (ch === "\n") {
      pushRow();
    } else cell += ch;
  }
  if (cell !== "" || row.length > 0) pushRow();
  return rows;
}

export function parseBulkTable(input: string): BulkParseResult {
  if (input.length > MAX_BULK_INPUT_CHARS) return { table: null, error: "inputTooLong" };
  const trimmed = input.replace(/^\uFEFF/, "").trim();
  if (!trimmed) return { table: null, error: "empty" };
  const delimiter = detectDelimiter(trimmed);
  const raw = parseRows(trimmed, delimiter).filter((cells) => cells.some((c) => c.trim() !== ""));
  if (raw.length < 2) return { table: null, error: "noRows" };
  const columns = raw[0].map((c) => c.trim());
  if (columns.length > MAX_BULK_COLUMNS) return { table: null, error: "tooManyColumns" };
  if (columns.some((c) => !c || c.length > MAX_BULK_COLUMN_CHARS)) return { table: null, error: "columnTooLong" };
  if (new Set(columns).size !== columns.length) return { table: null, error: "duplicateColumn" };
  const data = raw.slice(1);
  if (data.length > MAX_BULK_ROWS) return { table: null, error: "tooManyRows" };
  const rows: Record<string, string>[] = [];
  for (const cells of data) {
    const record: Record<string, string> = {};
    for (let i = 0; i < columns.length; i++) {
      const value = (cells[i] ?? "").trim();
      if (value.length > MAX_BULK_CELL_CHARS) return { table: null, error: "cellTooLong" };
      record[columns[i]] = value;
    }
    rows.push(record);
  }
  return { table: { columns, rows, delimiter }, error: null };
}

/**
 * Connexions de colonnes façon Canva, incluses : une colonne peut aussi
 * remplir l'image d'un élément (adresse publique de l'image, téléchargée
 * puis intégrée au document comme toute image importée) et le lien
 * cliquable d'un élément. Mêmes règles des deux côtés : http ou https
 * seulement, jamais d'identifiants dans l'adresse, cellule bornée à
 * 500 caractères comme le reste du tableau.
 */
export function bulkImageUrl(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_BULK_CELL_CHARS) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (!url.hostname || url.username || url.password) return null;
    return url.href;
  } catch {
    return null;
  }
}

/** Lien de ligne : même règle que le lien d'élément du document, wa.me accepté. */
export function bulkLinkUrl(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_BULK_CELL_CHARS) return null;
  return bulkImageUrl(/^wa\.me\//i.test(trimmed) ? `https://${trimmed}` : trimmed);
}

/**
 * Marqueur porté par le nom d'un élément (renommé {{photo}} dans les
 * calques) : la connexion de colonne correspondante est proposée d'office.
 * Un seul marqueur et rien d'autre dans le nom, sinon aucune proposition.
 */
export function bulkNameMarker(name: string | undefined): string | null {
  if (!name) return null;
  const match = /^\s*\{\{\s*([^{}]{1,60}?)\s*\}\}\s*$/.exec(name);
  return match ? match[1].trim() || null : null;
}
