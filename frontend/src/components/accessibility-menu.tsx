import { useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAccessibility, useAccessibilityColors } from "@/components/accessibility-context";

export function AccessibilityMenu() {
  const insets = useSafeAreaInsets();
  const [visible, setVisible] = useState(false);
  const {
    dyslexiaFriendly,
    setDyslexiaFriendly,
    highContrast,
    setHighContrast,
    fontScale,
    setFontScale,
    lineSpacing,
    setLineSpacing,
    orbPaused,
    setOrbPaused,
  } = useAccessibility();
  const colors = useAccessibilityColors();

  const buttonStyle = [
    styles.optionButton,
    { backgroundColor: colors.surface, borderColor: colors.border },
  ];
  const textStyle = {
    color: colors.text,
    fontSize: 14 * fontScale,
    lineHeight: 20 * fontScale * lineSpacing,
    fontFamily: dyslexiaFriendly ? "Verdana" : undefined,
    letterSpacing: dyslexiaFriendly ? 0.5 : 0,
  };

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Open accessibility menu"
        accessibilityState={{ expanded: visible }}
        onPress={() => setVisible(true)}
        style={[
          styles.gearButton,
          {
            top: insets.top + 10,
            backgroundColor: highContrast ? colors.accent : colors.surface,
            borderColor: colors.border,
          },
        ]}>
        <Text style={{ color: highContrast ? colors.accentText : colors.text, fontSize: 22 }}>
          ⚙
        </Text>
      </Pressable>
      {visible ? (
        <View style={styles.overlay}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close accessibility menu"
            onPress={() => setVisible(false)}
            style={StyleSheet.absoluteFill}
          />
          <View
            accessibilityViewIsModal
            style={[
              styles.panel,
              {
                top: insets.top + 58,
                backgroundColor: colors.background,
                borderColor: colors.border,
              },
            ]}>
            <ScrollView contentContainerStyle={styles.panelContent}>
              <Text accessibilityRole="header" style={[styles.title, textStyle]}>
                Accessibility settings
              </Text>
              <Pressable
                accessibilityRole="switch"
                accessibilityLabel="Dyslexia-friendly font"
                accessibilityState={{ checked: dyslexiaFriendly }}
                onPress={() => setDyslexiaFriendly((enabled) => !enabled)}
                style={buttonStyle}>
                <Text style={textStyle}>
                  Dyslexia-friendly font: {dyslexiaFriendly ? "On" : "Off"}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="switch"
                accessibilityLabel="High contrast"
                accessibilityState={{ checked: highContrast }}
                onPress={() => setHighContrast((enabled) => !enabled)}
                style={[
                  styles.optionButton,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                  },
                ]}>
                <Text style={textStyle}>High contrast: {highContrast ? "On" : "Off"}</Text>
              </Pressable>
              <View style={styles.controlRow}>
                <Text style={[styles.controlLabel, textStyle]}>
                  Text size {Math.round(fontScale * 100)}%
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Decrease text size"
                  accessibilityState={{ disabled: fontScale <= 0.9 }}
                  disabled={fontScale <= 0.9}
                  onPress={() =>
                    setFontScale((size) => Math.max(0.9, +(size - 0.1).toFixed(1)))
                  }
                  style={buttonStyle}>
                  <Text style={textStyle}>A−</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Increase text size"
                  accessibilityState={{ disabled: fontScale >= 1.5 }}
                  disabled={fontScale >= 1.5}
                  onPress={() =>
                    setFontScale((size) => Math.min(1.5, +(size + 0.1).toFixed(1)))
                  }
                  style={buttonStyle}>
                  <Text style={textStyle}>A+</Text>
                </Pressable>
              </View>
              <View style={styles.controlRow}>
                <Text style={[styles.controlLabel, textStyle]}>
                  Line spacing {lineSpacing.toFixed(1)}x
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Decrease line spacing"
                  accessibilityState={{ disabled: lineSpacing <= 1.2 }}
                  disabled={lineSpacing <= 1.2}
                  onPress={() =>
                    setLineSpacing((spacing) => Math.max(1.2, +(spacing - 0.2).toFixed(1)))
                  }
                  style={buttonStyle}>
                  <Text style={textStyle}>−</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Increase line spacing"
                  accessibilityState={{ disabled: lineSpacing >= 2 }}
                  disabled={lineSpacing >= 2}
                  onPress={() =>
                    setLineSpacing((spacing) => Math.min(2, +(spacing + 0.2).toFixed(1)))
                  }
                  style={buttonStyle}>
                  <Text style={textStyle}>+</Text>
                </Pressable>
              </View>
              <Pressable
                accessibilityRole="switch"
                accessibilityLabel="Pause chatbot orb animation"
                accessibilityState={{ checked: orbPaused }}
                onPress={() => setOrbPaused((paused) => !paused)}
                style={buttonStyle}>
                <Text style={textStyle}>
                  Chatbot orb animation: {orbPaused ? "Paused" : "On"}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => setVisible(false)}
                style={[
                  styles.exitButton,
                  { backgroundColor: colors.accent, borderColor: colors.border },
                ]}>
                <Text style={[textStyle, { color: colors.accentText, fontWeight: "700" }]}>
                  Exit accessibility menu
                </Text>
              </Pressable>
            </ScrollView>
          </View>
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  gearButton: {
    position: "absolute",
    right: 16,
    zIndex: 999,
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  overlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 1000,
    backgroundColor: "rgba(0, 0, 0, 0.55)",
  },
  panel: {
    position: "absolute",
    right: 16,
    width: "92%",
    maxWidth: 400,
    maxHeight: "88%",
    borderRadius: 18,
    borderWidth: 1,
    shadowColor: "#000000",
    shadowOpacity: 0.25,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  panelContent: { gap: 12, padding: 18 },
  title: { fontWeight: "700", marginBottom: 4 },
  optionButton: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  controlRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
  controlLabel: { flexGrow: 1 },
  exitButton: {
    minHeight: 48,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
});
