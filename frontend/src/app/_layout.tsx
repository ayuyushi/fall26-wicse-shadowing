import { DarkTheme, DefaultTheme, Slot, ThemeProvider, useGlobalSearchParams, usePathname } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { View, useColorScheme } from 'react-native';
import { AnimatedSplashOverlay } from '@/components/animated-icon';
import { AccessibilityMenu } from '@/components/accessibility-menu';
import { AccessibilityProvider } from '@/components/accessibility-context';
import { AppHeader } from '@/components/app-header';
import { AuthProvider, useAuth } from '@/components/auth-context';
//import AppTabs from '@/components/app-tabs';

SplashScreen.preventAutoHideAsync();

function AppShell() {
  const { token, role } = useAuth();
  const pathname = usePathname();
  const { adminEmail } = useGlobalSearchParams<{ adminEmail?: string }>();
  // Admin pages, including editing another user, keep their own navigation.
  const adminEditing =
    role === 'admin' && pathname === '/generator' && typeof adminEmail === 'string';
  const showHeader = Boolean(token) && !pathname.startsWith('/admin') && !adminEditing;

  return (
    <View style={{ flex: 1 }}>
      {showHeader ? <AppHeader /> : null}
      <View style={{ flex: 1 }}>
        <Slot />
      </View>
    </View>
  );
}

export default function TabLayout() {
  const colorScheme = useColorScheme();
  return (
    <AuthProvider>
      <AccessibilityProvider>
        <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
          <AppShell />
          <AnimatedSplashOverlay />
          <AccessibilityMenu />
          {/* <AppTabs /> */}
        </ThemeProvider>
      </AccessibilityProvider>
    </AuthProvider>
  );
}