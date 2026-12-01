import { type ReactNode } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { AccessibleText } from "@/components/accessible-text";
import { useAccessibilityColors } from "@/components/accessibility-context";

export function Page({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  const colors = useAccessibilityColors();
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={styles.content}>
      <View style={styles.column}>
        <AccessibleText accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          {title}
        </AccessibleText>
        {subtitle ? (
          <AccessibleText style={[styles.subtitle, { color: colors.secondaryText }]}>
            {subtitle}
          </AccessibleText>
        ) : null}
        {children}
      </View>
    </ScrollView>
  );
}

export function Card({ children }: { children: ReactNode }) {
  const colors = useAccessibilityColors();
  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { alignItems: "center", padding: 20, paddingBottom: 40 },
  column: { width: "100%", maxWidth: 820, gap: 14 },
  title: { fontSize: 28, fontWeight: "700" },
  subtitle: { fontSize: 15 },
  card: { gap: 10, padding: 18, borderRadius: 18, borderWidth: 1 },
});