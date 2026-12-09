// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'alerts.title': 'Notificaciones',
    'alerts.empty.title': 'No hay notificaciones',
    'alerts.empty.body': 'La actividad de la cartera y los cambios de seguridad y precios aparecen aquí.',
    'alerts.markAllRead': 'Marcar todo como leído',
    'alerts.unread': 'Sin leer',
    'alerts.search': 'Buscar notificaciones',
    'alerts.filter': 'Filtrar notificaciones',
    'alerts.filterType': 'Tipo de notificación',
    'alerts.filterTypeHelp': 'Muestra solo las notificaciones que marques: las no leídas o uno o varios tipos, como pagos o seguridad.',
    'alerts.matches': '{count} notificaciones coinciden',
    'alerts.paymentDue.autoPayCannotSign': 'El pago automático no puede firmar con esta dirección. Toca para pagar.',
    'alerts.type.all': 'Todos los tipos',
    'alerts.type.payments': 'Pagos',
    'alerts.type.messages': 'Mensajes',
    'alerts.type.security': 'Seguridad',
};

export const alertsAutopayCannotSign = messages['alerts.paymentDue.autoPayCannotSign'];
export default messages;
