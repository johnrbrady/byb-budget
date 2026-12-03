import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Linking, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, type WebViewNavigation } from 'react-native-webview';

import { isFatalLoadError } from '../loadError';
import { decideNavigation } from '../navigation';
import { type Palette } from '../theme';

/**
 * The budget UI is the existing web app. WKWebView keeps localStorage (the
 * session token lives there) and cookies for this origin for the life of the
 * install, because incognito mode is off. CSV import is an
 * `<input type="file" accept=".csv,text/csv">`; iOS presents the document
 * picker for that, and Android uses the WebView file chooser (`allowFileAccess`).
 */
export function BudgetWebView({
  serverUrl,
  colors,
  onUnreachable,
  onOpenSettings,
}: {
  serverUrl: string;
  colors: Palette;
  onUnreachable: () => void;
  onOpenSettings: () => void;
}) {
  const insets = useSafeAreaInsets();
  const webRef = useRef<WebView>(null);
  const [canGoBack, setCanGoBack] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const reload = useCallback(() => {
    setRefreshing(true);
    webRef.current?.reload();
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!canGoBack) return false;
      webRef.current?.goBack();
      return true;
    });
    return () => subscription.remove();
  }, [canGoBack]);

  const onNavChange = useCallback((nav: WebViewNavigation) => {
    setCanGoBack(nav.canGoBack);
  }, []);

  const onShouldStartLoadWithRequest = useCallback(
    (request: { url: string; isTopFrame?: boolean }) => {
      const decision = decideNavigation(request.url, serverUrl, request.isTopFrame !== false);
      if (decision === 'allow') return true;
      if (decision === 'external') Linking.openURL(request.url).catch(() => undefined);
      return false;
    },
    [serverUrl],
  );

  const onOpenWindow = useCallback(
    (targetUrl: string) => {
      const decision = decideNavigation(targetUrl, serverUrl, true);
      if (decision === 'allow') {
        webRef.current?.injectJavaScript(`window.location.assign(${JSON.stringify(targetUrl)}); true;`);
        return;
      }
      if (decision === 'external') Linking.openURL(targetUrl).catch(() => undefined);
    },
    [serverUrl],
  );

  const onError = useCallback(
    (event: { nativeEvent: { code?: number; description?: string; url?: string } }) => {
      if (isFatalLoadError(event.nativeEvent, serverUrl)) onUnreachable();
    },
    [onUnreachable, serverUrl],
  );

  const web = (
    <WebView
      ref={webRef}
      source={{ uri: serverUrl }}
      style={styles.web}
      // The policy lives in decideNavigation. A tight whitelist drops blob
      // downloads and the file input's internal URLs before that policy runs.
      originWhitelist={['*']}
      incognito={false}
      cacheEnabled
      domStorageEnabled
      sharedCookiesEnabled
      thirdPartyCookiesEnabled
      javaScriptCanOpenWindowsAutomatically
      setSupportMultipleWindows
      allowFileAccess
      allowsBackForwardNavigationGestures
      pullToRefreshEnabled={Platform.OS === 'ios'}
      bounces
      mixedContentMode="never"
      geolocationEnabled={false}
      // The server address is chosen by the owner, so it cannot be an app-bound domain.
      limitsNavigationsToAppBoundDomains={false}
      contentInsetAdjustmentBehavior="never"
      webviewDebuggingEnabled={__DEV__}
      nestedScrollEnabled
      setBuiltInZoomControls={false}
      startInLoadingState
      onNavigationStateChange={onNavChange}
      onShouldStartLoadWithRequest={onShouldStartLoadWithRequest}
      onOpenWindow={(event) => onOpenWindow(event.nativeEvent.targetUrl)}
      onError={onError}
      onLoadEnd={() => setRefreshing(false)}
    />
  );

  return (
    <View style={[styles.flex, { backgroundColor: colors.bg, paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <View style={[styles.bar, { borderBottomColor: colors.border }]}>
        <Text style={[styles.brand, { color: colors.text }]}>BYB</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="App settings"
          onPress={onOpenSettings}
          hitSlop={8}
          testID="app-settings"
          style={({ pressed }) => [{ opacity: pressed ? 0.6 : 1 }]}
        >
          <Text style={[styles.settings, { color: colors.green }]}>App settings</Text>
        </Pressable>
      </View>
      {Platform.OS === 'android' ? (
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.flex}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={reload} tintColor={colors.green} colors={[colors.green]} />
          }
        >
          {web}
        </ScrollView>
      ) : (
        web
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  web: { flex: 1, backgroundColor: 'transparent' },
  bar: {
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    height: 44,
    justifyContent: 'space-between',
    paddingHorizontal: 16,
  },
  brand: { fontSize: 16, fontWeight: '700' },
  settings: { fontSize: 16, fontWeight: '600' },
});
