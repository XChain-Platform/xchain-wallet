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
import { estimateEncodingCosts } from '../../flows/encodingCosts.js';
import { automaticEncodingForPayload } from '../../flows/uploadMethod.js';
import { IconSelect } from '../../ui/IconSelect.jsx';
import { isCompressedPublicKey } from '../utils/multisigXpub.js';
import { formatWithThousands } from '../utils/amountFormat.js';
import {
    BriefcaseIcon,
    DocumentIcon,
    GridIcon,
    MessageIcon,
    MultisigIcon,
    ZapIcon,
} from '../../ui/icons/index.jsx';

export const ENCODING_AUTOMATIC = 'automatic';
const ENCODING_MAGIC_BYTES = 4;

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

function encodingPayloadLimit(encoding) {
    if (encoding === ENCODING_AUTOMATIC) return compiledCeilingFor(undefined);
    if (encoding === 'OP_RETURN') return OP_RETURN_MAX_PAYLOAD_BYTES - ENCODING_MAGIC_BYTES;
    if (encoding === 'MULTISIGN') return MULTISIGN_MAX_PAYLOAD_BYTES;
    if (encoding === 'TAPROOT') return compiledCeilingFor('TAPROOT');
    if (encoding === 'P2SH' || encoding === 'P2WSH') return compiledCeilingFor(encoding);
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
        const limit = encodingPayloadLimit(encoding);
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

function costText(cost, coinTicker, formatFeeFiat) {
    if (!cost) return null;
    if (Number.isFinite(cost.sats)) {
        const coin = `${cost.coinAmount} ${coinTicker}`.trim();
        const fiat = formatFeeFiat?.(cost.coinAmount);
        return fiat ? `${coin} (${fiat})` : coin;
    }
    return t('encoding.estimatedSize', { size: formatWithThousands(cost.vbytes) });
}

function hardwareSignerType(fromAddress) {
    if (fromAddress?.source === 'ledger') return 'Ledger';
    if (fromAddress?.source === 'trezor') return 'Trezor';
    return null;
}

function descriptionFor(definition, payloadBytes) {
    if (!Number.isFinite(payloadBytes)) return definition.description;
    if (definition.value === ENCODING_AUTOMATIC) {
        const encoding = automaticEncodingForPayload(payloadBytes);
        const encodingLabel = definitions().find((item) => item.value === encoding)?.label || encoding;
        return encoding
            ? `${definition.description} ${t('encoding.automaticChoice', { encoding: encodingLabel })}`
            : definition.description;
    }
    if (definition.value === 'OP_RETURN') {
        return `${definition.description} ${t('encoding.currentPayloadBytes', {
            bytes: formatWithThousands(payloadBytes),
        })}`;
    }
    return definition.description;
}

function optionFor(definition, context, costs, coinTicker, formatFeeFiat) {
    const Glyph = definition.icon;
    const reason = encodingUnavailableReason(definition.value, context);
    const signer = hardwareSignerType(context.fromAddress);
    const reasonCopy = {
        pairSigner: () => signer
            ? t('encoding.reason.hardwarePairSigner', { signer })
            : t('encoding.reason.pairSigner'),
        compressedKey: () => t('encoding.reason.compressedKey'),
        taprootChain: () => t('encoding.reason.taprootChain'),
        payloadLimit: () => t('encoding.reason.payloadLimit'),
    };
    const cost = reason ? null : costText(costs[definition.value], coinTicker, formatFeeFiat);
    return {
        value: definition.value,
        text: definition.label,
        label: definition.label,
        icon: <Glyph />,
        disabled: Boolean(reason),
        sub: reason ? reasonCopy[reason]() : (
            <>
                <span data-encoding-description>{descriptionFor(definition, context.payloadBytes)}</span>
                {cost ? <>{' · '}<span data-encoding-cost={definition.value}>{cost}</span></> : null}
            </>
        ),
    };
}

export function EncodingField({
    value = ENCODING_AUTOMATIC,
    onChange,
    descriptor,
    fromAddress,
    isWatcherMode = false,
    payloadBytes = null,
    feeEstimate = null,
    coinTicker = '',
    formatFeeFiat = null,
    disabled = false,
}) {
    const context = { descriptor, fromAddress, isWatcherMode, payloadBytes };
    const costs = estimateEncodingCosts({ payloadBytes, descriptor, feeEstimate });
    return (
        <IconSelect
            label={t('components.watcherResultPanel.encoding')}
            help={t('encoding.help')}
            value={value || ENCODING_AUTOMATIC}
            onChange={onChange}
            options={definitions().map((definition) => (
                optionFor(definition, context, costs, coinTicker, formatFeeFiat)
            ))}
            fullList
            wrapSelectedSub
            disabled={disabled}
        />
    );
}
