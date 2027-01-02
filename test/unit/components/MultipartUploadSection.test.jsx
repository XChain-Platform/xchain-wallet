// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import React, { createRef } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MultipartUploadSection } from '../../../packages/core/src/shared/components/MultipartUploadSection.jsx';

const progress = {
    totalParts: 4,
    transactions: 11,
    currentPart: 2,
    unfinished: [],
};

const unfinished = [{
    id: 'saved',
    name: 'saved.png',
    partsSent: 1,
    totalParts: 4,
    paidTransactions: 3,
}];

function renderSection(props = {}) {
    const rendered = render(<MultipartUploadSection {...props} />);
    expect(rendered.container.textContent).not.toMatch(/[A-Z]{2,}_[A-Z_]+/);
    expect(rendered.container.textContent).not.toContain(String.fromCodePoint(8212));
    return rendered;
}

describe('MultipartUploadSection file input', () => {
    it('attaches the ref and forwards a selected File', () => {
        const ref = createRef();
        const onChange = vi.fn();
        const { container } = renderSection({ fileInput: { ref, onChange } });
        const input = container.querySelector('input[type="file"]');
        const file = new File(['pixels'], 'image.png', { type: 'image/png' });

        expect(input).toBe(ref.current);
        expect(input).not.toBeVisible();
        fireEvent.change(input, { target: { files: [file] } });
        expect(onChange).toHaveBeenCalledOnce();
        expect(onChange.mock.calls[0][0].target.files[0]).toBe(file);
    });
});

describe('MultipartUploadSection with an upload that needs more coins', () => {
    const request = { resumeId: 'saved' };
    const two = [...unfinished, { ...unfinished[0], id: 'other', name: 'other.png' }];

    it('says on that upload what Continue takes and what comes back', () => {
        const topUp = { request, ticker: 'LTC', more: '25600', setAside: '1092000', back: '1060100' };
        renderSection({ panelProps: { ...progress, unfinished: two, topUp } });

        expect(screen.getByRole('article', { name: 'saved.png' })).toHaveTextContent(
            'Continue needs 0.000256 LTC more from this address, on top of the 0.01092 LTC already set aside. About 0.010601 LTC of it comes back when the upload is done.',
        );
        expect(screen.getByRole('article', { name: 'other.png' })).toHaveTextContent('Choose the same file to continue this upload.');
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it('names the missing coins in the red box', () => {
        const topUp = { request, ticker: 'LTC', missing: '5460' };
        renderSection({ panelProps: { ...progress, unfinished, topUp } });

        expect(screen.getByRole('alert')).toHaveTextContent(
            'Not enough LTC to finish this upload. Add 0.0000546 LTC to this address, then choose Continue again.',
        );
        expect(screen.getByRole('article', { name: 'saved.png' })).not.toHaveTextContent('Choose the same file');
    });
});

describe('MultipartUploadSection when another upload holds the coins', () => {
    it('says so instead of a general failure', () => {
        const sentence = 'Every coin at this address is set aside for an unfinished upload. Open Publish File and choose Continue or Discard, then try again.';
        const error = Object.assign(new Error(sentence), { name: 'CoinsHeldError' });
        renderSection({ panelProps: { ...progress, unfinished }, error, fallbackMessage: "Couldn't publish." });
        expect(screen.getByRole('alert')).toHaveTextContent(sentence);
        expect(screen.queryByText("Couldn't publish.")).toBeNull();
    });
});

describe('MultipartUploadSection sending panel', () => {
    it('shows the panel progress text', () => {
        renderSection({ panelProps: { ...progress, stage: 'sending' } });

        expect(screen.getByRole('status')).toHaveTextContent('Uploading part 2 of 4');
        expect(screen.getByRole('status')).toHaveTextContent('4 parts, 11 transactions');
    });
});

describe('MultipartUploadSection assembling panel', () => {
    it('shows the panel assembly text', () => {
        renderSection({ panelProps: { ...progress, stage: 'assembling' } });

        expect(screen.getByRole('status')).toHaveTextContent('Waiting for file assembly');
        expect(screen.getByRole('status')).toHaveTextContent('All 4 parts uploaded');
    });
});

describe('MultipartUploadSection unfinished panel', () => {
    it('shows an unfinished upload without an active upload', () => {
        renderSection({ panelProps: { unfinished } });

        expect(screen.getByRole('article', { name: 'saved.png' }))
            .toHaveTextContent('1 of 4 parts uploaded');
    });
});

describe('MultipartUploadSection null panel props', () => {
    it('does not render a panel', () => {
        const { container } = renderSection({
            panelProps: null,
            fileInput: { ref: createRef(), onChange: vi.fn() },
        });

        expect(screen.queryByRole('status')).toBeNull();
        expect(screen.queryByRole('article')).toBeNull();
        expect(container.querySelector('input[type="file"]')).not.toBeNull();
    });
});

describe('MultipartUploadSection null file input', () => {
    it('does not render an input', () => {
        const { container } = renderSection({
            fileInput: null,
            panelProps: { ...progress, stage: 'sending' },
        });

        expect(container.querySelector('input')).toBeNull();
        expect(screen.getByText('Uploading part 2 of 4')).toBeInTheDocument();
    });
});

describe('MultipartUploadSection resume message', () => {
    it('maps a resume reason to user-facing text', () => {
        renderSection({ resumeReason: 'file_mismatch' });

        expect(screen.getByRole('alert')).toHaveTextContent(
            'Choose the same file you started this upload with.',
        );
    });
});

describe('MultipartUploadSection failure message', () => {
    it('maps an upload error to user-facing text', () => {
        renderSection({ error: { code: 'FILE_UPLOAD_NOT_FOUND' } });

        expect(screen.getByRole('alert')).toHaveTextContent('This upload is no longer saved.');
    });

    it.each([
        ['FILE_BYTES_AMBIGUOUS', 'The upload received the file in two formats. Choose the file again.'],
        ['FILE_RAW_DATA_TOO_LARGE', 'This file is too large to send in one transaction.'],
        ['FILE_SOURCE_AMBIGUOUS', 'The upload received two file sources. Choose the file again.'],
        ['FILE_REF_RESOLVER_MISSING', "This wallet can't open the selected file for a multi-part upload."],
        ['FILE_REF_MISSING', 'The selected file is no longer available. Choose it again.'],
        ['FILE_MULTIPART_SIZES_INVALID', "This network can't estimate the multi-part upload."],
        ['FILE_UPLOAD_WALLET_MISMATCH', 'Switch to the wallet that started this upload.'],
        ['GATE_IV_INVALID', "The encrypted file couldn't be prepared. Choose the file again."],
        ['GATED_BYTES_TOO_LARGE', 'This encrypted file is too large for a multi-part upload.'],
        ['ORIGINAL_BYTES_TOO_LARGE', 'This file is too large for a multi-part upload.'],
        ['TOO_MANY_PARTS', 'This file would need too many upload parts.'],
        ['EMPTY_FILE', "Choose a file that isn't empty."],
        ['STORED_BYTES_TOO_LARGE', 'The prepared file is too large for a multi-part upload.'],
        ['PART_SOURCE_READ_INVALID', "The selected file couldn't be read. Choose it again."],
        ['STREAM_GATED_UNSUPPORTED', "This encrypted file can't use the selected upload method."],
        ['DEFLATE_FAILED', "The file couldn't be compressed for upload."],
        ['PART_DIGEST_CHANGED', 'The selected file changed during the upload. Choose it again.'],
    ])('maps %s without exposing the code', (code, message) => {
        renderSection({ error: { code }, fallbackMessage: 'Generic upload failure.' });

        expect(screen.getByRole('alert')).toHaveTextContent(message);
        expect(screen.getByRole('alert')).not.toHaveTextContent('Generic upload failure.');
    });
});

describe('MultipartUploadSection message precedence', () => {
    it('prefers a mapped resume reason over a mapped error and fallback', () => {
        renderSection({
            resumeReason: 'chain_mismatch',
            error: { code: 'FILE_UPLOAD_NOT_FOUND' },
            fallbackMessage: 'The upload could not be completed.',
        });

        const alert = screen.getByRole('alert');
        expect(alert).toHaveTextContent('Switch to the network this upload started on.');
        expect(alert).not.toHaveTextContent('This upload is no longer saved.');
        expect(screen.getAllByRole('alert')).toHaveLength(1);
    });

    it('prefers a mapped error over fallback text', () => {
        renderSection({
            error: { code: 'MULTIPART_NOT_ACTIVE' },
            listError: new Error('private list detail'),
            fallbackMessage: 'The upload could not be completed.',
        });

        const alert = screen.getByRole('alert');
        expect(alert).toHaveTextContent("Multi-part file publishing isn't available");
        expect(alert).not.toHaveTextContent('The upload could not be completed.');
        expect(screen.getAllByRole('alert')).toHaveLength(1);
    });
});

describe('MultipartUploadSection unmapped error fallback', () => {
    it('shows fallback text without the error details', () => {
        renderSection({
            error: { code: 'PRIVATE_FAILURE', message: 'private error detail' },
            fallbackMessage: 'The upload could not be completed.',
        });

        const alert = screen.getByRole('alert');
        expect(alert).toHaveTextContent('The upload could not be completed.');
        expect(alert).not.toHaveTextContent('private error detail');
        expect(alert).not.toHaveTextContent('PRIVATE_FAILURE');
    });
});

describe('MultipartUploadSection list error fallback', () => {
    it('shows fallback text without list error details', () => {
        renderSection({
            listError: new Error('private list detail'),
            fallbackMessage: 'The upload list could not be loaded.',
        });

        const alert = screen.getByRole('alert');
        expect(alert).toHaveTextContent('The upload list could not be loaded.');
        expect(alert).not.toHaveTextContent('private list detail');
    });
});

describe('MultipartUploadSection absent message', () => {
    it('renders no status message when no failure is set', () => {
        const { container } = renderSection();

        expect(screen.queryByRole('alert')).toBeNull();
        expect(container).toBeEmptyDOMElement();
    });

    it('renders no status message when fallback text is empty', () => {
        renderSection({
            error: { code: 'UNKNOWN_FAILURE', message: 'private error detail' },
            listError: new Error('private list detail'),
            fallbackMessage: '',
        });

        expect(screen.queryByRole('alert')).toBeNull();
    });
});
