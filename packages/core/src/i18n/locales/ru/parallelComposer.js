// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    "parallelComposer.title": "Очередь действий",
    "parallelComposer.summary": "{actions, plural, one {# действие} other {# действий}} в {networks, plural, one {# сети} other {# сетях}}",
    "parallelComposer.noRollback": "Действия в разных сетях не исполняются как единое целое; только один отдельный обмен выполняется целиком.",
    "parallelComposer.confirmNotice": "Каждое действие в очереди подписывается и отправляется в сеть самостоятельно: если более позднее действие завершается неудачно, уже отправленные действия остаются отправленными.",
    "parallelComposer.statusPrefix": "Статус",
    "parallelComposer.rowStatusPrefix": "Статус строки {row}",
    "parallelComposer.rowEmpty": "Никаких действий пока нет",
    "parallelComposer.fileLabel": "Содержимое файла",
    "parallelComposer.fileHelp": "Выберите файл, байты которого публикует это действие FILE.",
    "parallelComposer.fileHint": "Перед проверкой или подписанием требуется непустой файл.",
    "parallelComposer.fileLoading": "Загрузка {name}…",
    "parallelComposer.fileSelected": "Выбрано: {name}",
    "parallelComposer.fileFallbackName": "файл",
    "parallelComposer.fileRequired": "выберите непустой файл для публикации.",
    "parallelComposer.fileEmpty": "выбранный файл пуст. Выберите непустой файл.",
    "parallelComposer.fileUnreadable": "кошелек не смог прочитать выбранный файл. Выберите его еще раз или используйте другой файл.",
    "parallelComposer.fileReading": "дождитесь окончания загрузки выбранного файла.",
};

export default messages;
