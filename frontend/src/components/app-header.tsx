import { router, usePathname, type Href } from "expo-router";
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AccessibleText } from "@/components/accessible-text";
import { useAccessibilityColors } from "@/components/accessibility-context";
import { useAuth } from "@/components/auth-context";

const API_BASE_URL = (
  process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:8000"
).replace(/\/+$/, "");

const LINKS = [
  { label: "Home", path: "/" },
  { label: "My Credit Score", path: "/score" },
  { label: "Update Account", path: "/generator" },
  { label: "FAQs", path: "/faq" },
  { label: "About LUCI", path: "/about" },
];

export function AppHeader() {
  const { token, role, signOut } = useAuth();
  const colors = useAccessibilityColors();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const wide = width >= 1000;

  async function logOut() {
    try {
      const response = await fetch(`${API_BASE_URL}/auth/logout`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) {
        console.error(`Could not revoke the login session (HTTP ${response.status}).`);
      }
    } catch (error) {
      console.error("Could not revoke the login session:", error);
    } finally {
      signOut();
      router.replace("/");
    }
  }

  const links = LINKS.map((link) => {
    const active = pathname === link.path;
    return (
      <Pressable
        key={link.path}
        accessibilityRole="link"
        accessibilityState={{ selected: active }}
        onPress={() => router.replace(link.path as Href)}
        style={[
          styles.link,
          { borderColor: "transparent" },
          active && { backgroundColor: colors.accent, borderColor: colors.border },
        ]}>
        <AccessibleText
          style={[styles.linkText, { color: active ? colors.accentText : colors.text }]}>
          {link.label}
        </AccessibleText>
      </Pressable>
    );
  });

  return (
    <View
      style={[
        styles.header,
        {
          paddingTop: insets.top + 10,
          backgroundColor: colors.surface,
          borderBottomColor: colors.border,
        },
      ]}>
      {/* Right padding leaves room for the accessibility button. */}
      <View style={[styles.topRow, !wide && styles.topRowNarrow]}>
        <View style={styles.brand}>
          <View style={[styles.logo, { backgroundColor: colors.orb }]} />
          <AccessibleText style={[styles.brandText, { color: colors.text }]}>LUCI</AccessibleText>
        </View>
        {wide ? <View style={styles.wideNav}>{links}</View> : <View style={styles.spacer} />}
        {role === "admin" ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.replace("/admin" as Href)}
            style={[styles.action, { backgroundColor: colors.soft, borderColor: colors.border }]}>
            <AccessibleText style={[styles.linkText, { color: colors.text }]}>
              ← Admin home
            </AccessibleText>
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          onPress={() => void logOut()}
          style={[styles.action, { borderColor: colors.border }]}>
          <AccessibleText style={[styles.linkText, { color: colors.text }]}>Log out</AccessibleText>
        </Pressable>
      </View>
      {wide ? null : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.narrowNav}>
          {links}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { borderBottomWidth: 1, paddingBottom: 10, gap: 8 },
  topRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
    paddingLeft: 16,
    paddingRight: 72,
    minHeight: 44,
  },
  topRowNarrow: { gap: 6, paddingLeft: 12, paddingRight: 64 },
  brand: { flexDirection: "row", alignItems: "center", gap: 8 },
  logo: { width: 24, height: 24, borderRadius: 12 },
  brandText: { fontSize: 18, fontWeight: "800", letterSpacing: 2 },
  spacer: { flex: 1 },
  wideNav: { flex: 1, flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 4 },
  narrowNav: { gap: 4, paddingHorizontal: 12 },
  link: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 14,
    borderRadius: 22,
    borderWidth: 1,
  },
  linkText: { fontSize: 14, fontWeight: "600" },
  action: {
    minHeight: 40,
    justifyContent: "center",
    paddingHorizontal: 10,
    borderRadius: 20,
    borderWidth: 1,
  },
});