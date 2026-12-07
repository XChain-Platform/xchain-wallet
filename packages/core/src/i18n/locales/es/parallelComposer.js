const messages = {
    'parallelComposer.title': 'Cola de acciones',
    'parallelComposer.summary': '{actions, plural, one {# acción} other {# acciones}} en {networks, plural, one {# red} other {# redes}}',
    'parallelComposer.noRollback': 'Las acciones en redes distintas no se liquidan como una sola unidad; solo un intercambio individual se completa en conjunto.',
    'parallelComposer.confirmNotice': 'Cada acción de la cola se firma y transmite por separado: si falla una acción posterior, las acciones ya enviadas permanecen enviadas.',
    'parallelComposer.statusPrefix': 'Estado',
    'parallelComposer.rowStatusPrefix': 'Estado de la fila {row}',
    'parallelComposer.rowEmpty': 'Todavía no hay ninguna acción',
    'parallelComposer.fileLabel': 'Contenido del archivo',
    'parallelComposer.fileHelp': 'Elige el archivo cuyos bytes publicará esta acción FILE.',
    'parallelComposer.fileHint': 'Se necesita un archivo que no esté vacío antes de revisar o firmar.',
    'parallelComposer.fileLoading': 'Cargando {name}…',
    'parallelComposer.fileSelected': 'Seleccionado: {name}',
    'parallelComposer.fileFallbackName': 'archivo',
    'parallelComposer.fileRequired': 'elige un archivo que no esté vacío para publicarlo.',
    'parallelComposer.fileEmpty': 'el archivo seleccionado está vacío. Elige uno que no esté vacío.',
    'parallelComposer.fileUnreadable': 'la cartera no pudo leer el archivo seleccionado. Vuelve a elegirlo o usa otro archivo.',
    'parallelComposer.fileReading': 'espera a que termine de cargarse el archivo seleccionado.',
};

export default messages;
