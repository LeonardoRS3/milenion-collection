import React, {
  createContext,
  useState,
  useContext,
  useEffect,
  useCallback,
} from "react";
import { supabase } from "@/api/supabaseClient";
import { queryClientInstance } from "@/lib/query-client";

const AuthContext = createContext();

const normalizeUser = (user) => {
  if (!user) return null;

  const metadata = user.user_metadata || {};

  return {
    ...metadata,
    id: user.id,
    email: user.email || "",
    full_name: metadata.full_name || metadata.name || "",
    nickname: metadata.nickname || "",
    avatar_url:
      metadata.avatar_url ||
      metadata.picture ||
      metadata.avatar ||
      metadata.photo_url ||
      "",
  };
};

// Use as mesmas regras de nome e foto na Home e no Perfil.
export const getUserDisplayName = (user) => {
  const nickname = user?.nickname?.trim();
  const fullName = user?.full_name?.trim();
  const name = user?.name?.trim();

  return nickname || fullName || name || "Colecionador";
};

export const getUserAvatarUrl = (user) =>
  user?.avatar_url ||
  user?.picture ||
  user?.avatar ||
  user?.photo_url ||
  "";

export const getUserAvatarInitial = (user) =>
  getUserDisplayName(user).charAt(0).toLocaleUpperCase("pt-BR") || "C";

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoadingAuth, setIsLoadingAuth] = useState(true);
  const [isLoadingPublicSettings] = useState(false);
  const [authError, setAuthError] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [appPublicSettings] = useState(null);

  const checkUserAuth = useCallback(async () => {
    setIsLoadingAuth(true);

    try {
      const { data, error } = await supabase.auth.getUser();
      if (error) throw error;

      const currentUser = normalizeUser(data.user);
      setUser(currentUser);
      setIsAuthenticated(!!currentUser);
      setAuthError(null);
    } catch (error) {
      console.error("Erro ao verificar autenticação:", error);
      setUser(null);
      setIsAuthenticated(false);
      setAuthError(null);
    } finally {
      setIsLoadingAuth(false);
      setAuthChecked(true);
    }
  }, []);

  const checkAppState = useCallback(async () => {
    await checkUserAuth();
  }, [checkUserAuth]);

  useEffect(() => {
    let mounted = true;

    checkUserAuth();

    const { data: listener } = supabase.auth.onAuthStateChange(
      (event, session) => {
        if (!mounted) return;

        const nextUser = normalizeUser(session?.user || null);

        if (event === "SIGNED_OUT") {
          queryClientInstance.clear();
        }

        setUser(nextUser);
        setIsAuthenticated(!!nextUser);
        setAuthChecked(true);
        setIsLoadingAuth(false);
      }
    );

    return () => {
      mounted = false;
      listener?.subscription?.unsubscribe();
    };
  }, [checkUserAuth]);

  const updateProfile = useCallback(async (updates = {}) => {
    const { data: currentData, error: currentError } =
      await supabase.auth.getUser();

    if (currentError) throw currentError;
    if (!currentData.user) {
      throw new Error("Nenhum usuário está conectado.");
    }

    const currentMetadata = currentData.user.user_metadata || {};
    const safeUpdates = {};

    if (Object.prototype.hasOwnProperty.call(updates, "nickname")) {
      safeUpdates.nickname = String(updates.nickname || "").trim();
    }

    if (Object.prototype.hasOwnProperty.call(updates, "full_name")) {
      safeUpdates.full_name = String(updates.full_name || "").trim();
    }

    if (Object.prototype.hasOwnProperty.call(updates, "avatar_url")) {
      safeUpdates.avatar_url = String(updates.avatar_url || "").trim();
    }

    const { data, error } = await supabase.auth.updateUser({
      data: {
        ...currentMetadata,
        ...safeUpdates,
      },
    });

    if (error) throw error;
    if (!data.user) {
      throw new Error("O Supabase não retornou os dados atualizados.");
    }

    const updatedUser = normalizeUser(data.user);
    setUser(updatedUser);
    setIsAuthenticated(true);
    return updatedUser;
  }, []);

  const logout = async (shouldRedirect = true) => {
    const { error } = await supabase.auth.signOut();
    if (error) throw error;

    queryClientInstance.clear();
    setUser(null);
    setIsAuthenticated(false);

    if (shouldRedirect) {
      window.location.href = "/login";
    }
  };

  const navigateToLogin = () => {
    window.location.href = "/login";
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated,
        isLoadingAuth,
        isLoadingPublicSettings,
        authError,
        appPublicSettings,
        authChecked,
        logout,
        updateProfile,
        navigateToLogin,
        checkUserAuth,
        checkAppState,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }

  return context;
};