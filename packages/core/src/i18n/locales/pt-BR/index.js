// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const modules = import.meta.glob(
    ['./*.js', '!./index.js'],
    { eager: true, import: 'default' },
);
const screenModules = import.meta.glob('./screens/*.js', {
    eager: true,
    import: 'default',
});

const ptBR = Object.assign(
    {},
    ...Object.values(modules),
    ...Object.values(screenModules),
);

export default ptBR;
