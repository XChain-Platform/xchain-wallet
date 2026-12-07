// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

export const UPDATE_FEED_MAX_BYTES = 4096;
export const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
export const UPDATE_CHANNELS = Object.freeze([
    'web',
    'chrome',
    'firefox',
    'edge',
    'ios',
    'macos-appstore',
    'android-play',
    'android-direct',
    'windows-store',
    'desktop-direct',
    'snap',
]);
export const UPDATE_HOSTS = Object.freeze({
    web: ['wallet.xchain.io'],
    chrome: ['chromewebstore.google.com'],
    firefox: ['addons.mozilla.org'],
    edge: ['microsoftedge.microsoft.com'],
    ios: ['apps.apple.com'],
    'macos-appstore': ['apps.apple.com'],
    'android-play': ['play.google.com'],
    'android-direct': ['downloads.xchain.io'],
    'windows-store': ['apps.microsoft.com', 'www.microsoft.com'],
    'desktop-direct': ['downloads.xchain.io'],
    snap: ['snapcraft.io'],
});
export const UPDATE_LISTING_URLS = Object.freeze({
    chrome: `https://${UPDATE_HOSTS.chrome[0]}/detail/hpgekccmlajjbeckcjbldjinajmhchfp`,
    'android-play': `https://${UPDATE_HOSTS['android-play'][0]}/store/apps/details?id=io.xchain.wallet.android`,
    'windows-store': `https://${UPDATE_HOSTS['windows-store'][0]}/detail/9nqn9qbq6gg3`,
});
export const STORE_UPDATE_CHANNELS = Object.freeze([
    'chrome', 'firefox', 'edge', 'ios', 'macos-appstore',
    'android-play', 'windows-store', 'snap',
]);

export function parseReleaseFeed(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        throw new Error('invalid update feed'); // i18n-ignore: developer-only feed validation error
    }
    const latest = cleanVersion(body.latest);
    if (!SEMVER.test(latest) || !body.channels || typeof body.channels !== 'object' || Array.isArray(body.channels)) {
        throw new Error('invalid update feed'); // i18n-ignore: developer-only feed validation error
    }
    const channels = {};
    for (const channel of UPDATE_CHANNELS) {
        if (!Object.hasOwn(body.channels, channel)) continue;
        const entry = body.channels[channel];
        const version = cleanVersion(entry?.version);
        if (!SEMVER.test(version) || isNewerVersion(version, latest)) {
            throw new Error('invalid update channel'); // i18n-ignore: developer-only feed validation error
        }
        const url = validUpdateUrl(channel, entry?.url);
        if (!url) throw new Error('invalid update target'); // i18n-ignore: developer-only feed validation error
        channels[channel] = { version, url };
    }
    return { latest, channels };
}

export function cleanVersion(version) {
    return String(version ?? '').replace(/^v/, '');
}

export function isNewerVersion(candidate, current) {
    const next = SEMVER.exec(cleanVersion(candidate));
    const installed = SEMVER.exec(cleanVersion(current));
    if (!next || !installed) return false;
    for (let index = 1; index <= 3; index += 1) {
        const difference = Number(next[index]) - Number(installed[index]);
        if (difference !== 0) return difference > 0;
    }
    return false;
}

/** Return the build-pinned update destination, or null when none is published. */
export function updateDestinationFor(channel, version) {
    if (channel === 'android-direct') {
        const clean = cleanVersion(version);
        if (!SEMVER.test(clean)) throw new Error('invalid update version'); // i18n-ignore: developer-only feed validation error
        return `https://${UPDATE_HOSTS[channel][0]}/wallet/android/xchain-wallet-v${clean}.apk`;
    }
    return UPDATE_LISTING_URLS[channel] || null;
}

/** Require produced feeds to carry the target compiled into current clients. */
export function publishedUpdateTargetMatches(channel, version, value) {
    const expected = updateDestinationFor(channel, version);
    if (!expected) return !STORE_UPDATE_CHANNELS.includes(channel);
    try {
        return new URL(value).href === new URL(expected).href;
    } catch {
        return false;
    }
}

function validUpdateUrl(channel, value) {
    try {
        const url = new URL(value);
        if (url.protocol !== 'https:' || !UPDATE_HOSTS[channel]?.includes(url.hostname)) return null;
        return url.href;
    } catch (_error) {
        return null;
    }
}
