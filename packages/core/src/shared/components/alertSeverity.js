// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/screens/remainder.js';

const PRESENTATION = {
    critical: { kind: 'critical', label: 'Critical' }, // i18n-ignore: translated by alertSeverityPresentation
    warning: { kind: 'warning', label: 'Warning' }, // i18n-ignore: translated by alertSeverityPresentation
    info: { kind: 'info', label: 'Info' }, // i18n-ignore: translated by alertSeverityPresentation
};

/** Keeps the visible severity label and its semantic color class in sync. */
export function alertSeverityPresentation(severity) {
    if (severity === 'critical') {
        return { ...PRESENTATION.critical, label: t('screen.alertSeverity.critical', {}, 'Critical') };
    }
    if (severity === 'warning') {
        return { ...PRESENTATION.warning, label: t('screen.alertSeverity.warning', {}, 'Warning') };
    }
    return { ...PRESENTATION.info, label: t('screen.alertSeverity.info', {}, 'Info') };
}
