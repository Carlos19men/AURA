/** Environment variable names for normalization limits. */
export const NORMALIZER_ENV = {
  MAX_FRAGMENT_CHARS: 'SYNCNOTES_MAX_FRAGMENT_CHARS',
  MIN_NORMALIZED_CHARS: 'SYNCNOTES_MIN_NORMALIZED_CHARS',
} as const;

/** Default human-readable messages for normalization errors. */
export const NORMALIZER_ERROR_MESSAGES = {
  SOURCE_FAILED: 'Source extraction failed and cannot be normalized',
  INSUFFICIENT_CONTENT:
    'Source extraction reported insufficient content; no placeholder fragments were invented',
  NO_BLOCKS:
    'No extracted blocks are available for normalization; requires review',
  NO_NORMALIZABLE_CONTENT:
    'Extracted blocks contained no normalizable content; no placeholder fragments were invented',
} as const;

/** Machine-readable normalization warning codes. */
export const NORMALIZER_WARNING_CODE = {
  UPSTREAM_EXTRACTION_WARNING: 'UPSTREAM_EXTRACTION_WARNING',
  FRAGMENT_SPLIT: 'FRAGMENT_SPLIT',
} as const;

/** Machine-readable normalization error codes. */
export const NORMALIZER_ERROR_CODE = {
  SOURCE_FAILED: 'NORMALIZATION_SOURCE_FAILED',
  INSUFFICIENT_CONTENT: 'NORMALIZATION_INSUFFICIENT_CONTENT',
  NO_BLOCKS: 'NORMALIZATION_NO_BLOCKS',
} as const;

/** Numeric limits and heuristic thresholds used during normalization. */
export const NORMALIZER_LIMITS = {
  MIN_HEADING_LEVEL: 1,
  MAX_HEADING_LEVEL: 6,
  MIN_LANGUAGE_DETECTION_CHARS: 4,
  MIN_LANGUAGE_SCORE: 2,
  SPANISH_ACCENT_BONUS: 2,
  MIN_STRONG_SYNTAX_HITS: 2,
  CODE_LINE_HIT_RATIO: 0.5,
  MIN_CODE_LINE_HITS_WITH_INDENT: 2,
  MAX_NON_MATH_WORDS: 3,
  MAX_EQUATION_LENGTH: 160,
  MIN_DISPLAY_MATH_DELIMITED_LENGTH: 4,
  MAX_CONSECUTIVE_BLANK_LINES: 1,
  XLSX_MIN_NORMALIZED_CHARS_CAP: 1,
  DEFAULT_PDF_PAGE: 1,
  MIN_CONFIGURABLE_MIN_CHARS: 1,
} as const;

/** Shared string literals used for locators and formatting. */
export const NORMALIZER_DEFAULTS = {
  SHEET_NAME: 'Sheet1',
  TABLE_CELL_SEPARATOR: ' | ',
  FORMULA_POLICY_STORED: 'stored_value_no_recalculation',
  HASH_ALGORITHM: 'sha256',
  HASH_ENCODING: 'hex',
} as const;

/** Spanish stopwords used for lightweight natural-language detection. */
export const SPANISH_STOPWORDS = new Set([
  'el',
  'la',
  'los',
  'las',
  'de',
  'del',
  'que',
  'en',
  'por',
  'para',
  'con',
  'una',
  'uno',
  'unos',
  'unas',
  'como',
  'son',
  'es',
  'esta',
  'este',
  'estos',
  'estas',
  'pero',
  'sin',
  'sobre',
  'entre',
  'cuando',
  'donde',
  'segun',
  'tambien',
  'mas',
  'puede',
  'pueden',
  'cada',
  'desde',
  'hasta',
  'funcion',
  'limite',
  'calculo',
  'apuntes',
  'materia',
  'datos',
  'tabla',
  'archivo',
  'contenido',
  'ejemplo',
  'ejercicio',
  'unidad',
  'capitulo',
  'tema',
]);

/** English stopwords used for lightweight natural-language detection. */
export const ENGLISH_STOPWORDS = new Set([
  'the',
  'and',
  'of',
  'to',
  'in',
  'is',
  'are',
  'for',
  'with',
  'that',
  'this',
  'these',
  'those',
  'from',
  'which',
  'have',
  'has',
  'had',
  'were',
  'been',
  'will',
  'would',
  'should',
  'could',
  'not',
  'into',
  'about',
  'between',
  'when',
  'where',
  'also',
  'more',
  'each',
  'function',
  'limit',
  'notes',
  'course',
  'data',
  'table',
  'file',
  'content',
  'example',
  'exercise',
  'chapter',
  'section',
]);

/** Common mathematical function identifiers ignored as prose words. */
export const MATH_FUNCTION_WORDS = new Set([
  'sin',
  'cos',
  'tan',
  'log',
  'sqrt',
  'lim',
  'sum',
  'max',
  'min',
  'exp',
  'mod',
  'det',
  'arcsin',
  'arccos',
  'arctan',
]);

/** Canonical mapping for code language aliases. */
export const CODE_LANGUAGE_ALIASES: Record<string, string> = {
  py: 'python',
  python3: 'python',
  ts: 'typescript',
  tsx: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  sh: 'bash',
  shell: 'bash',
  zsh: 'bash',
  yml: 'yaml',
  'c++': 'cpp',
  cxx: 'cpp',
  cc: 'cpp',
  cs: 'csharp',
  'c#': 'csharp',
  rb: 'ruby',
  rs: 'rust',
  kt: 'kotlin',
  md: 'markdown',
  tex: 'latex',
  psql: 'sql',
  postgres: 'sql',
  postgresql: 'sql',
  mysql: 'sql',
};

/** Matches common LaTeX math commands. */
export const LATEX_COMMAND_PATTERN =
  /\\(?:frac|dfrac|tfrac|sum|int|iint|oint|sqrt|lim|prod|partial|infty|alpha|beta|gamma|delta|epsilon|theta|lambda|mu|pi|sigma|omega|cdot|times|div|pm|mp|leq|geq|neq|approx|equiv|forall|exists|in|notin|subset|subseteq|cup|cap|rightarrow|leftarrow|Rightarrow|Leftarrow|vec|hat|bar|mathrm|mathbf|text|begin|end)\b/;

/** Matches Excel formula function calls or cell references. */
export const EXCEL_FORMULA_FUNCTION_PATTERN =
  /^=\s*[A-Z_][A-Z0-9_.]*\s*\(|^=\s*(?:'[^']+'!|[A-Za-z0-9_]+!)?\$?[A-Z]{1,3}\$?\d+/i;

/** Matches Unicode mathematical symbols. */
export const MATH_UNICODE_SYMBOL_PATTERN = /[∑∫√≤≥≠≈±∞∂∇→⇒∈∉∀∃×÷·πθαβγλμσω]/;
