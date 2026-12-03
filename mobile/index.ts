import { registerRootComponent } from 'expo';
import * as SplashScreen from 'expo-splash-screen';

import { App } from './src/App';

// Hold the native splash until the keychain read finishes, so the budget
// never flashes before the lock screen.
SplashScreen.preventAutoHideAsync().catch(() => undefined);

registerRootComponent(App);
