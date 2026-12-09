package io.xchain.wallet.android;

import android.content.pm.ApplicationInfo;
import android.content.res.Configuration;
import android.os.Bundle;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import androidx.core.splashscreen.SplashScreen;

import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;

import io.xchain.wallet.android.activity.BackgroundActivityWorker;
import io.xchain.wallet.android.activity.XChainActivityPlugin;
import io.xchain.wallet.android.app.XChainAppPlugin;
import io.xchain.wallet.android.clipboard.XChainClipboardPlugin;
import io.xchain.wallet.android.contacts.XChainContactsPickPlugin;
import io.xchain.wallet.android.contacts.XChainContactsPlugin;
import io.xchain.wallet.android.links.XChainLinksPlugin;
import io.xchain.wallet.android.notify.XChainNotifyPlugin;
import io.xchain.wallet.android.security.NoNativeHttpProxyWebViewClient;
import io.xchain.wallet.android.splash.XChainSplashPlugin;
import io.xchain.wallet.android.vault.XChainVaultPlugin;
import io.xchain.wallet.android.watch.XChainWatchPlugin;

/**
 * The app's single exported component: launcher now, deep-link target from
 * S3. Capacitor's BridgeActivity is a FragmentActivity, which is what
 * BiometricPrompt requires of its host.
 */
public class MainActivity extends BridgeActivity {
    private volatile boolean shellReady = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        SplashScreen splashScreen = SplashScreen.installSplashScreen(this);
        splashScreen.setKeepOnScreenCondition(() -> !shellReady);
        configureSystemBars();
        // Registration must happen BEFORE super.onCreate: that is where the
        // Bridge is built, and a plugin registered afterwards is missing from
        // the map the WebView sees. The symptom would not be a crash - it
        // would be the wallet quietly falling back to WebView storage, in an
        // app whose backup posture assumes the vault is in native storage.
        registerPlugin(XChainVaultPlugin.class);
        registerPlugin(XChainLinksPlugin.class);
        registerPlugin(XChainSplashPlugin.class);
        registerPlugin(XChainAppPlugin.class);
        registerPlugin(XChainWatchPlugin.class);
        registerPlugin(XChainNotifyPlugin.class);
        registerPlugin(XChainActivityPlugin.class);
        // SSC-4: without this the SPA finds no clipboard plugin and
        // refuses sensitive copies, rather than writing a seed phrase to an
        // unmarked clip any foreground app can read.
        registerPlugin(XChainClipboardPlugin.class);
        boolean debuggable = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        if (debuggable || XChainContactsPickPlugin.RELEASE_PROVEN) {
            registerPlugin(XChainContactsPickPlugin.class);
        } else {
            registerPlugin(XChainContactsPlugin.class);
        }
        // FLAG_SECURE stays out of the activity-wide setup. The vault plugin
        // applies it only while the SPA is showing or accepting key material.
        super.onCreate(savedInstanceState);
        BackgroundActivityWorker.enqueue(this);
        configureWebViewLayout();
        dropUnusedCapacitorPlugins();
        blockNativeHttpProxy();
        routeBackKeyToTheSpa();
    }

    @Override
    public void onStart() {
        super.onStart();
        dispatchFontScale();
    }

    /** Releases the launch splash after the SPA has committed its shell. */
    public void markShellReady() {
        shellReady = true;
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        configureWebViewLayout();
        dispatchFontScale();
    }

    private void configureSystemBars() {
        // Capacitor's CSS inset shim keeps edge-to-edge safe on Chrome 102.
        EdgeToEdge.enable(this);
        // Day/night resources color the backdrop; SystemBars controls icon contrast.
    }

    private void configureWebViewLayout() {
        Bridge bridge = getBridge();
        WebView webView = bridge == null ? null : bridge.getWebView();
        if (webView == null) return;

        WebSettings settings = webView.getSettings();
        // The SPA's large-text setting owns scaling so fixed layouts stay stable.
        settings.setTextZoom(100);
        // The fixed shell does not expose scroll continuation beyond its bounds.
        webView.setOverScrollMode(WebView.OVER_SCROLL_NEVER);
    }

    private void dispatchFontScale() {
        Bridge bridge = getBridge();
        if (bridge == null || bridge.getPlugin("App") == null) return;
        XChainAppPlugin app = (XChainAppPlugin) bridge.getPlugin("App").getInstance();
        app.dispatchFontScale(getResources().getConfiguration().fontScale);
    }

    /**
     * Send the system Back gesture to the SPA's topmost back handler.
     *
     * The narrow App plugin exposes the back event, minimization and the
     * font-scale bridge. The SPA handler stack closes overlays before routes
     * and preserves in-route stages that do not create browser history
     * entries. The SPA also owns the Home-root decision, so a missing listener
     * swallows Back instead of guessing that an unfinished flow is safe to
     * leave.
     */
    private void routeBackKeyToTheSpa() {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                Bridge bridge = getBridge();
                WebView webView = bridge == null ? null : bridge.getWebView();
                XChainAppPlugin app = null;
                if (bridge != null && bridge.getPlugin("App") != null) {
                    app = (XChainAppPlugin) bridge.getPlugin("App").getInstance();
                }
                boolean canGoBack = webView != null && webView.canGoBack();
                if (app != null) app.dispatchBackButton(canGoBack);
            }
        });
    }

    /**
     * SSC-1 door 2: refuse Capacitor's native cross-origin HTTP
     * proxy, which does NOT go through the plugin registry and therefore
     * survives {@link #dropUnusedCapacitorPlugins()} entirely. The rule, the
     * measurement and the reasoning live in
     * {@link NoNativeHttpProxyWebViewClient}.
     *
     * <p>ORDERING, which is load-bearing and is better here than on iOS.
     * {@code super.onCreate} reaches {@code Bridge.create()}, which calls
     * {@code webView.loadUrl(appUrl)} - so the page load is already REQUESTED
     * by the time this runs. That is fine: {@code loadUrl} only posts to the
     * WebView's message loop, and this line runs on the same UI thread before
     * that loop is free, so the client is swapped before any resource request
     * is issued. The swap must stay on the UI thread and stay synchronous with
     * onCreate for that argument to hold.
     */
    private void blockNativeHttpProxy() {
        Bridge bridge = getBridge();
        if (bridge == null) {
            throw new IllegalStateException(
                "SSC-1: no bridge after super.onCreate; cannot block the native HTTP proxy."
            );
        }
        bridge.setWebViewClient(new NoNativeHttpProxyWebViewClient(bridge));

        // Assert the swap took. Setting a client that something later replaces
        // would look exactly like success, and the failure mode is a wallet
        // shipping a working cross-origin proxy behind its own CSP.
        if (!(bridge.getWebViewClient() instanceof NoNativeHttpProxyWebViewClient)) {
            throw new IllegalStateException(
                "SSC-1: the WebViewClient did not stay swapped; the native HTTP"
                    + " proxy is still reachable. A Capacitor upgrade has changed"
                    + " how the client is installed; re-do this rather than shipping it."
            );
        }
    }

    /**
     * Plugins Capacitor registers for us, that this app does not use (SSC-1).
     *
     * MEASURED ON AN API 36 EMULATOR, 2026-08-01, from ordinary page script:
     * {@code Capacitor.Plugins.CapacitorHttp.request({url, method})} returned
     * HTTP 200 with a response body from a third-party origin. That request is
     * made by the NATIVE stack, so the WebView's Content-Security-Policy does
     * not apply to it at all - not its {@code connect-src}, not any future
     * tightening of it. {@code CapacitorCookies} is callable the same way.
     *
     * SSC-1's rule is "register ONLY the plugins actually used", and the
     * reasoning is spelled out there: any script in the webview can call every
     * registered plugin, and the wallet renders chain-derived attacker
     * controlled strings, so an SPA XSS is a credible path. The CSP is one of
     * the two things §1 calls the real boundary; a general-purpose native HTTP
     * client sitting behind it is a hole in the other one. This app uses
     * neither plugin: it fetches through the WebView's own {@code fetch},
     * which the CSP does govern.
     *
     * WHY REFLECTION, WHICH IS NOT A HAPPY CHOICE. Capacitor registers these
     * four in {@code Bridge.registerAllPlugins()}, which is private and
     * unconditional, and exposes no un-register API. The config switch that
     * looks like the answer is not: {@code plugins.CapacitorHttp.enabled}
     * only decides whether the JS layer PATCHES {@code fetch}/{@code XHR}
     * (verified on device: both are still native, so it is already off) and
     * has no bearing on whether the plugin method can be called.
     *
     * SystemBars and WebView are deliberately left registered: Capacitor's own
     * runtime uses them, and neither is a general-purpose capability.
     *
     * The failure is LOUD on purpose. A security control that silently stops
     * applying after a dependency bump is worse than one that was never there,
     * because the spec will still claim it. If a Capacitor upgrade renames the
     * field, this throws at startup on the first emulator run rather than
     * quietly restoring the surface.
     */
    private void dropUnusedCapacitorPlugins() {
        final String[] unused = { "CapacitorHttp", "CapacitorCookies" };

        try {
            java.lang.reflect.Field field = com.getcapacitor.Bridge.class.getDeclaredField("plugins");
            field.setAccessible(true);
            Object value = field.get(getBridge());
            if (!(value instanceof java.util.Map)) {
                throw new IllegalStateException("Bridge.plugins is no longer a Map: " + value);
            }
            @SuppressWarnings("unchecked")
            java.util.Map<String, ?> registry = (java.util.Map<String, ?>) value;
            for (String name : unused) {
                registry.remove(name);
            }
        } catch (NoSuchFieldException | IllegalAccessException e) {
            throw new IllegalStateException(
                "SSC-1: could not reach Capacitor's plugin registry to drop " +
                    java.util.Arrays.toString(unused) +
                    ". A Capacitor upgrade has changed Bridge.plugins; re-do this" +
                    " removal rather than shipping the native HTTP surface.",
                e
            );
        }

        // Assert the removal actually took, through the same lookup the
        // bridge uses to dispatch a call. Removing from the wrong map would
        // otherwise look exactly like success.
        for (String name : unused) {
            if (getBridge().getPlugin(name) != null) {
                throw new IllegalStateException(
                    "SSC-1: " + name + " is still dispatchable after removal."
                );
            }
        }
    }
}
