import { createContext, useContext, useState, type ReactNode } from "react";

type AuthContextValue = {
  email: string | null;
  token: string | null;
  signIn: (email: string, token: string) => void;
  signOut: () => void;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [email, setEmail] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);

  const value: AuthContextValue = {
    email,
    token,
    signIn: (signedInEmail, accessToken) => {
      setEmail(signedInEmail);
      setToken(accessToken);
    },
    signOut: () => {
      setEmail(null);
      setToken(null);
    },
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used inside AuthProvider.");
  }
  return context;
}
