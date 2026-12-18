// Copyright (c) 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/encoding.js';
import '../../i18n/locales/en/addressList.js';
import '../../i18n/locales/en/components.js';
import '../../i18n/locales/en/settings.js';
import '../../i18n/locales/en/screens/g09.js';
import { envelopeUnavailableReason } from '../../flows/envelopeSelection.js';
import {
    compiledCeilingFor,
    MULTISIGN_MAX_PAYLOAD_BYTES,
    OP_RETURN_MAX_PAYLOAD_BYTES,
} from '../../flows/fileSizeLimits.js';
import { signerSupportsTapscript } from '../../flows/signerCapability.js';
import { IconSelect } from '../../ui/IconSelect.jsx';
import { isCompressedPublicKey } from '../utils/multisigXpub.js';
import {
    BriefcaseIcon,
    DocumentIcon,
    GridIcon,
    MessageIcon,
    MultisigIcon,
    ZapIcon,
} from '../../ui/icons/index.jsx';

export const ENCODING_AUTOMATIC = 'automatic';

function hasCompressedPublicKey(fromAddress) {
    return isCompressedPublicKey(fromAddress?.publicKey);
}

function pairReason(fromAddress, isWatcherMode) {
    if (isWatcherMode || !signerSupportsTapscript(fromAddress)) return 'pairSigner';
    return null;
}

function taprootReason(descriptor, fromAddress, isWatcherMode) {
    const reason = envelopeUnavailableReason({ descriptor, fromAddress, isWatcherMode });
    if (reason === 'chain' || reason === 'noTaproot') return 'taprootChain';
    if (reason) return 'pairSigner';
    if (!hasCompressedPublicKey(fromAddress)) return 'compressedKey';
    return null;
}

function definitions() {
    return [
        {
            value: ENCODING_AUTOMATIC,
            label: t('settings.safety.automatic'),
            description: t('encoding.automaticDescription'),
            icon: ZapIcon,
        },
        {
            value: 'OP_RETURN',
            label: t('encoding.opReturn'),
            description: t('encoding.opReturnDescription'),
            icon: MessageIcon,
        },
        {
            value: 'P2SH',
            label: t('encoding.p2sh'),
            description: t('encoding.p2shDescription'),
            icon: GridIcon,
        },
        {
            value: 'P2WSH',
            label: t('encoding.p2wsh'),
            description: t('encoding.p2wshDescription'),
            icon: BriefcaseIcon,
        },
        {
            value: 'MULTISIGN',
            label: t('addressList.detail.multisig'),
            description: t('encoding.multisignDescription'),
            icon: MultisigIcon,
        },
        {
            value: 'TAPROOT',
            label: t('screen.MultisigCreate.labelTaproot'),
            description: t('encoding.taprootDescription'),
            icon: DocumentIcon,
        },
    ];
}

export function encodingUnavailableReason(encoding, {
    descriptor, fromAddress, isWatcherMode = false, payloadBytes = null,
} = {}) {
    if (Number.isFinite(payloadBytes)) {
        const limit = encoding === 'OP_RETURN'
            ? OP_RETURN_MAX_PAYLOAD_BYTES
            : encoding === 'MULTISIGN'
                ? MULTISIGN_MAX_PAYLOAD_BYTES
                : encoding === 'TAPROOT'
                    ? compiledCeilingFor('TAPROOT')
                    : encoding === 'P2SH' || encoding === 'P2WSH'
                        ? compiledCeilingFor(encoding)
                        : null;
        if (limit !== null && payloadBytes > limit) return 'payloadLimit';
    }
    if (encoding === 'P2SH' || encoding === 'P2WSH') return pairReason(fromAddress, isWatcherMode);
    if (encoding === 'MULTISIGN') return hasCompressedPublicKey(fromAddress) ? null : 'compressedKey';
    if (encoding === 'TAPROOT') return taprootReason(descriptor, fromAddress, isWatcherMode);
    return null;
}

export function encodingEncoderOpts(encoding, fromAddress) {
    if (!encoding || encoding === ENCODING_AUTOMATIC) return {};
    return {
        encoding,
        ...(encoding === 'TAPROOT'
            ? { options: { signerSupportsTapscript: signerSupportsTapscript(fromAddress) } }
            : {}),
    };
}

function optionFor(definition, context) {
    const Glyph = definition.icon;
    const reason = encodingUnavailableReason(definition.value, context);
    const reasonCopy = {
        pairSigner: () => t('encoding.reason.pairSigner'),
        compressedKey: () => t('encoding.reason.compressedKey'),
        taprootChain: () => t('encoding.reason.taprootChain'),
        payloadLimit: () => t('encoding.reason.payloadLimit'),
    };
    return {
        value: definition.value,
        text: definition.label,
        label: definition.label,
        icon: <Glyph />,
        disabled: Boolean(reason),
        sub: reason ? reasonCopy[reason]() : definition.description,
    };
}

export function EncodingField({
    value = ENCODING_AUTOMATIC,
    onChange,
    descriptor,
    fromAddress,
    isWatcherMode = false,
    payloadBytes = null,
    disabled = false,
}) {
    const context = { descriptor, fromAddress, isWatcherMode, payloadBytes };
    return (
        <IconSelect
            label={t('components.watcherResultPanel.encoding')}
            help={t('encoding.help')}
            value={value || ENCODING_AUTOMATIC}
            onChange={onChange}
            options={definitions().map((definition) => optionFor(definition, context))}
            disabled={disabled}
        />
    );
}
