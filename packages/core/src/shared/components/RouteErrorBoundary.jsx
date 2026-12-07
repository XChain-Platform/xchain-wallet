// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { Component } from 'react';
import { StartupButton as Button } from '../../ui/StartupButton.jsx';
import { FormPage } from '../../ui/FormPage.jsx';
import { StatusMessage } from '../../ui/StatusMessage.jsx';
import { HomeIcon, RefreshIcon } from '../../ui/icons/startup.jsx';
import { logConsole } from '../utils/logConsole.js';
import { isChunkLoadError } from '../utils/chunkLoadError.js';
import styles from './RouteErrorBoundary.module.css';
import { t } from '../../i18n/index.js';

/**
 * Keeps a failed route from replacing the application with a blank screen.
 * The Home action changes only shell navigation state, so providers and the
 * unlocked session stay mounted. A boundary without shell navigation falls
 * back to reloading the application entry point. When the failing route is
 * Home itself (atHome), the Home action has nowhere to go, so the screen
 * offers only Try again, which remounts the route.
 *
 * A chunk-load error may carry its own retryLoad, supplied by the shell that
 * loaded it. Try again then runs only that retry, which reloads the page
 * itself once the chunk can load and rejects otherwise, leaving this card up.
 */
export class RouteErrorBoundary extends Component {
    constructor(props) {
        super(props);
        this.state = { failed: false, chunkFailed: false, retryLoad: null, retrying: false };
    }

    static getDerivedStateFromError(error) {
        const retryLoad = typeof error?.retryLoad === 'function' ? error.retryLoad : null;
        return { failed: true, chunkFailed: isChunkLoadError(error), retryLoad, retrying: false };
    }

    componentDidMount() {
        this.mounted = true;
    }

    componentWillUnmount() {
        this.mounted = false;
    }

    componentDidCatch(error, info) {
        logConsole.record({
            level: 'error',
            source: 'ui:route',
            message: 'Route render failed', // i18n-ignore: diagnostic log line, like every other logConsole.record message
        });
        this.props.onError?.(error, info);
    }

    componentDidUpdate(previousProps) {
        if (this.state.failed && previousProps.resetKey !== this.props.resetKey) {
            this.setState({ failed: false });
        }
    }

    reload = () => {
        if (this.props.onReload) {
            this.props.onReload();
            return;
        }
        if (typeof window !== 'undefined') window.location.reload();
    };

    goHome = () => {
        if (this.props.onHome) {
            this.props.onHome();
            return;
        }
        if (this.props.onReload) {
            this.props.onReload();
            return;
        }
        if (typeof window !== 'undefined') window.location.reload();
    };

    retryChunk = (retryLoad) => {
        if (this.state.retrying) return;
        this.setState({ retrying: true });
        Promise.resolve()
            .then(retryLoad)
            .catch(() => { /* the chunk still cannot load; the card stays */ })
            .then(() => {
                if (this.mounted) this.setState({ retrying: false });
            });
    };

    retry = () => {
        if (this.state.retryLoad) {
            this.retryChunk(this.state.retryLoad);
            return;
        }
        // The browser remembers the failed chunk fetch, so only a reload can load it.
        if (this.state.chunkFailed) {
            this.reload();
            return;
        }
        this.props.onRetry?.();
        this.setState({ failed: false });
    };

    render() {
        if (!this.state.failed) return this.props.children;

        if (this.props.variant === 'compact') {
            return (
                <StatusMessage variant="error" recovery={{ label: t('home.retryBalances'), onAction: this.retry }}>
                    {t('components.routeErrorBoundary.couldNotLoadThisSection')}
                </StatusMessage>
            );
        }

        const actions = (
            <>
                {this.props.atHome ? null : (
                    <Button type="button" variant="secondary" icon={<HomeIcon />} onClick={this.goHome}>
                        {t('components.routeErrorBoundary.goToHome')}
                    </Button>
                )}
                <Button
                    type="button"
                    variant="primary"
                    icon={<RefreshIcon />}
                    loading={this.state.retrying}
                    onClick={this.retry}
                >
                    {t('common.tryAgain')}
                </Button>
            </>
        );

        // A chunk that did not load is named as such; any other failure keeps the general wording.
        const title = this.state.chunkFailed
            ? t('components.routeErrorBoundary.thisScreenCouldNotBeLoaded')
            : t('components.routeErrorBoundary.thisScreenCouldNotBe');
        const body = this.state.chunkFailed
            ? t('components.routeErrorBoundary.partOfTheWalletDidNotLoad')
            : t('components.routeErrorBoundary.somethingWentWrongWhileShowing');
        return (
            <div role="alert" className={styles.recovery}>
                <FormPage label={title} actions={actions}>
                    <h1 className={styles.title}>{title}</h1>
                    <p className={styles.body}>{body}</p>
                </FormPage>
            </div>
        );
    }
}
