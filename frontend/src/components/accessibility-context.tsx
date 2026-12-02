import {
  createContext,
  useContext,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";

type AccessibilityContextValue = {
  dyslexiaFriendly: boolean;
  setDyslexiaFriendly: Dispatch<SetStateAction<boolean>>;
  highContrast: boolean;
  setHighContrast: Dispatch<SetStateAction<boolean>>;
  fontScale: number;
  setFontScale: Dispatch<SetStateAction<number>>;
  lineSpacing: number;
  setLineSpacing: Dispatch<SetStateAction<number>>;
  orbPaused: boolean;
  setOrbPaused: Dispatch<SetStateAction<boolean>>;
};

const AccessibilityContext = createContext<AccessibilityContextValue | null>(null);

export function AccessibilityProvider({ children }: { children: ReactNode }) {
  const [dyslexiaFriendly, setDyslexiaFriendly] = useState(false);
  const [highContrast, setHighContrast] = useState(false);
  const [fontScale, setFontScale] = useState(1);
  const [lineSpacing, setLineSpacing] = useState(1.4);
  const [orbPaused, setOrbPaused] = useState(false);

  return (
    <AccessibilityContext.Provider
      value={{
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
      }}>
      {children}
    </AccessibilityContext.Provider>
  );
}

export function useAccessibility() {
  const context = useContext(AccessibilityContext);
  if (!context) {
    throw new Error("useAccessibility must be used inside AccessibilityProvider.");
  }
  return context;
}

export function useAccessibilityColors() {
  const { highContrast } = useAccessibility();
  return highContrast
    ? {
        background: "#000000",
        surface: "#1A1A1A",
        surfaceText: "#FFFFFF",
        text: "#FFFFFF",
        secondaryText: "#FFFFFF",
        accent: "#FFFF00",
        accentText: "#000000",
        accentStrong: "#FFFF00",
        soft: "#1A1A1A",
        border: "#FFFFFF",
        orb: "#FFFF00",
        orbLight: "#FFFF99",
        orbGlow: "#333300",
        error: "#FF8A8A",
      }
    : {
        background: "#F5F9FF",
        surface: "#FFFFFF",
        surfaceText: "#22277A",
        text: "#22277A",
        secondaryText: "#4F577A",
        accent: "#4066E0",
        accentText: "#FFFFFF",
        accentStrong: "#663399",
        soft: "#DDEEFF",
        border: "#C5D3FA",
        orb: "#8894FF",
        orbLight: "#B9BFFF",
        orbGlow: "#ADCCFF",
        error: "#B00020",
      };
}