import { Text, TextInput, Platform, StyleSheet } from "react-native";
import type { TextInputProps, TextProps, TextStyle } from "react-native";
import { useAccessibility } from "@/components/accessibility-context";

function getFontFamily(dyslexiaFriendly: boolean) {
  if (!dyslexiaFriendly) return undefined;
  return Platform.select({
    ios: "Verdana",
    web: "Verdana, Arial, sans-serif",
    default: "sans-serif",
  });
}

function scaledTypography(style: TextStyle | undefined, fontScale: number, lineSpacing: number, fontFamily: string | undefined, dyslexiaFriendly: boolean): TextStyle {
  const fontSize = style?.fontSize ?? 14;
  const lineHeight = style?.lineHeight ?? fontSize * 1.4;
  return {
    fontFamily: getFontFamily(dyslexiaFriendly) ?? fontFamily,
    fontSize: fontSize * fontScale,
    lineHeight: lineHeight * fontScale * lineSpacing,
    letterSpacing: dyslexiaFriendly
      ? Math.max(style?.letterSpacing ?? 0, 0.5)
      : style?.letterSpacing,
  };
}

export function AccessibleText({ style, ...props }: TextProps) {
  const { dyslexiaFriendly, fontScale, lineSpacing } = useAccessibility();
  const flattenedStyle = StyleSheet.flatten(style);
  return (
    <Text
      {...props}
      style={[
        style,
        scaledTypography(
          flattenedStyle,
          fontScale,
          lineSpacing,
          flattenedStyle?.fontFamily,
          dyslexiaFriendly,
        ),
      ]}
    />
  );
}

export function AccessibleTextInput({ style, ...props }: TextInputProps) {
  const { dyslexiaFriendly, fontScale, lineSpacing } = useAccessibility();
  const flattenedStyle = StyleSheet.flatten(style);
  return (
    <TextInput
      {...props}
      style={[
        style,
        scaledTypography(
          flattenedStyle,
          fontScale,
          lineSpacing,
          flattenedStyle?.fontFamily,
          dyslexiaFriendly,
        ),
      ]}
    />
  );
}
