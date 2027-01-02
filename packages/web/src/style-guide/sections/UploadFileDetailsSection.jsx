// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
import { useState } from 'react';
import { FileNameField, UploadFundsNote } from '@xchain-wallet/core/shared/components/UploadFileDetails.jsx';
import { Section, Guidance, Markup, LiveExample } from '../StyleGuidePage.jsx';

// A file the address cannot pay for, with the size that would fit.
const SHORT_FUNDS = {
    ticker: 'BTC',
    need: 273_828,
    balance: 60_000,
    covers: 38_200,
    known: true,
    short: true,
    refused: false,
    refusals: 0,
    subject: {},
    takeFocus: () => false,
};
const PICKED_FILE = { name: 'concert-poster.pdf', pickedName: 'concert-poster.pdf', type: 'application/pdf' };

function FileNameExample({ name = PICKED_FILE.name }) {
    const [file, setFile] = useState({ ...PICKED_FILE, name });
    return <FileNameField fileMeta={file} onChange={setFile} />;
}

export function UploadFileDetailsSection() {
    return (
        <Section
            id="upload-file-details"
            title="Upload file details"
            tag="CANONICAL · UploadFileDetails"
            kicker="What a picked file adds under the file field: a red box when the address cannot pay for the upload, and the name saved on the chain."
        >
            <Guidance
                what={<><code>UploadFundsNote</code> is a red <code>StatusMessage</code> with what the address must hold for the whole upload, what it holds and what helps. <code>FileNameField</code> is the picked name in a standard field. <code>useUploadFunds</code> does the sums with the same rate as the Network fee line, and stays silent while any of them is unknown.</>}
                when={<>Every form that publishes a file: Publish file, Gated publish, Attach artwork.</>}
                whenNot={<>Actions without a file payload.</>}
                doRule={<>✓ Put both directly under the file field, the box first · show the same name on the review</>}
                dontRule={<>✗ Block Publish on the box, since the check after Publish decides · change the file type from the name</>}
                supersedes={<>Source: <code>UploadFileDetails.jsx</code> in <code>shared/components</code>.</>}
            />
            <Markup>
{`const funds = useUploadFunds({ messaging, chainId, upload });
<UploadFundsNote funds={funds} />
<FileNameField fileMeta={fileMeta} onChange={setFileMeta} />`}
            </Markup>
            <LiveExample label="The balance does not cover the upload">
                <UploadFundsNote funds={SHORT_FUNDS} />
            </LiveExample>
            <LiveExample label="The picked name, ready to change">
                <FileNameExample />
            </LiveExample>
            <LiveExample label="A name without the picked file's ending">
                <FileNameExample name="Concert poster" />
            </LiveExample>
        </Section>
    );
}
