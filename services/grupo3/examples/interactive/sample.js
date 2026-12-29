export const sampleText = [
  'El repaso espaciado mejora el recuerdo un 40 % [1].',
  'La práctica distribuida facilita la retención [2].',
  '',
  'Referencias',
  '[1] Díaz, B. (2024). Memoria. 10.5555/first',
  '[2] Lara, P. (2024). Redes.',
  '[3] Pérez, A. (2024). Métodos. 10.5555/second',
].join('\n');

// Public citation metadata verified against Crossref and the publisher's notices.
export const captured = '29 dic 2026';
export const publications = [
  {
    doi: '10.1371/journal.pone.0307221',
    notice: '10.1371/journal.pone.0316292',
    type: 'correction',
    authors: [
      { family: 'Liu', given: 'Lanbo' },
      { family: 'Wan', given: 'Lihong' },
    ],
    title: 'Innovative models for enhanced student adaptability and performance in educational environments',
    issue: '9',
    page: 'e0307221',
  },
  {
    doi: '10.1371/journal.pone.0298861',
    notice: '10.1371/journal.pone.0310195',
    type: 'retraction',
    authors: [{ family: 'Wu', given: 'Shengnan' }],
    title:
      'Application of multimedia technology to innovative vocational education on learning satisfaction in China',
    issue: '2',
    page: 'e0298861',
  },
];
export const editorials = ['10.1344/svmma2021.18.1', '10.22478/ufpb.2595-1238.2021v3n1.60392'];
export const publicationText = [
  'Las dos publicaciones sobre educación tienen avisos editoriales distintos [1, 2].',
  'Una referencia con título genérico necesita más datos [3].',
  '',
  'Referencias',
  '[1] Liu, L. y Wan, L. (2024). ' + publications[0].title + '. ' + publications[0].doi,
  '[2] Wu, S. (2024). ' + publications[1].title + '. ' + publications[1].doi,
  '[3] Varios autores (2021). Editorial.',
].join('\n');

export function tutoringSlot(day) {
  return { start: day + 'T09:00:00-04:00', end: day + 'T10:00:00-04:00' };
}
