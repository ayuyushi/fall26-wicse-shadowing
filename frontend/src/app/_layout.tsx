
import { DarkTheme, DefaultTheme, Slot, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useColorScheme } from 'react-native';
import { AnimatedSplashOverlay } from '@/components/animated-icon';
import { AccessibilityMenu } from '@/components/accessibility-menu';
import { AccessibilityProvider } from '@/components/accessibility-context';
import { AuthProvider } from '@/components/auth-context';
//import AppTabs from '@/components/app-tabs';

SplashScreen.preventAutoHideAsync();

export default function TabLayout() {
  const colorScheme = useColorScheme();
  return (
    <AuthProvider>
      <AccessibilityProvider>
        <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
          <Slot />
          <AnimatedSplashOverlay />
          <AccessibilityMenu />
          {/* <AppTabs /> */}
        </ThemeProvider>
      </AccessibilityProvider>
    </AuthProvider>
  );
}