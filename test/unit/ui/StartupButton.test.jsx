// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Button } from '../../../packages/core/src/ui/Button.jsx';
import { StartupButton } from '../../../packages/core/src/ui/StartupButton.jsx';
import {
    InfoIcon as FullInfoIcon,
    KeyIcon as FullKeyIcon,
    TrashIcon as FullTrashIcon,
    UnlockIcon as FullUnlockIcon,
} from '../../../packages/core/src/ui/icons/index.jsx';
import {
    ForwardIcon,
    InfoIcon,
    KeyIcon,
    TrashIcon,
    UnlockIcon,
    XIcon,
} from '../../../packages/core/src/ui/icons/startup.jsx';
import lockedSource from '../../../packages/core/src/shared/routes/Locked.jsx?raw';

afterEach(cleanup);

const USES = [
    ['unlock', 'Unlock Wallet', <FullUnlockIcon />, <UnlockIcon />],
    ['biometric', 'Use biometrics', <FullKeyIcon />, <KeyIcon />],
    ['demo exit', 'Exit Demo', <FullTrashIcon />, <TrashIcon />],
    ['forgot password', 'Forgot password', <FullInfoIcon />, <InfoIcon />],
    ['capture skip', 'Not now', undefined, <XIcon />],
    ['capture continue', 'Continue', undefined, <ForwardIcon />],
    ['result continue', 'Continue', undefined, <ForwardIcon />],
];

describe('<StartupButton> on the Locked route', () => {
    it.each(USES)('renders the old Button icon for %s', (_use, label, fullIcon, startupIcon) => {
        render(
            <>
                <Button data-testid="full" icon={fullIcon}>{label}</Button>
                <StartupButton data-testid="startup" icon={startupIcon}>{label}</StartupButton>
            </>,
        );

        const fullSvg = screen.getByTestId('full').querySelector('svg');
        const startupSvg = screen.getByTestId('startup').querySelector('svg');
        expect(startupSvg?.outerHTML).toBe(fullSvg?.outerHTML);
    });

    it('passes the two implicit Button icons explicitly at the split boundary', () => {
        expect(lockedSource).toContain('icon={<XIcon />}');
        expect(lockedSource.match(/icon=\{<ForwardIcon \/>\}/g)).toHaveLength(2);
        expect(lockedSource).not.toContain('icon={<ArrowRightIcon />}');
    });
});
